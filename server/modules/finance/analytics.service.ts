import { getDb } from '../../db/client.ts';
import { inspectTreasuryAnomalies, type TreasuryAnomalyReport } from './anomaly.service.ts';
import { getLedgerReconciliationSnapshot } from './ledger.service.ts';

export type FinancialPeriod = 'today' | '7d' | '30d' | '90d' | 'this_month' | 'quarter' | 'year' | 'all';

function getPeriodStartDate(period: FinancialPeriod): string | null {
  const now = new Date();
  if (period === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return start.toISOString();
  }
  if (period === '7d') {
    const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return start.toISOString();
  }
  if (period === '30d') {
    const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return start.toISOString();
  }
  if (period === '90d') {
    const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    return start.toISOString();
  }
  if (period === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return start.toISOString();
  }
  if (period === 'quarter') {
    const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), quarterMonth, 1);
    return start.toISOString();
  }
  if (period === 'year') {
    const start = new Date(now.getFullYear(), 0, 1);
    return start.toISOString();
  }
  return null; // all time
}

export interface AdminFinancialOverview {
  period: FinancialPeriod;
  currency: string;
  summary: {
    gmvMinor: number;
    advertiserDepositsMinor: number;
    campaignSpendMinor: number;
    activeEscrowMinor: number;
    publisherPayoutsPaidMinor: number;
    publisherPayoutsPendingMinor: number;
    platformGrossRevenueMinor: number;
    cogsMinor: number;
    gatewayFeesMinor: number;
    platformNetMarginMinor: number;
    takeRatePercent: number;
    cogsPercent: number;
    gatewayFeesPercent: number;
    avgOrderValueMinor: number;
    totalCampaignsCount: number;
    totalTransactionsCount: number;
  };
  turnoverMetrics: {
    todayRevenueMinor: number;
    weekRevenueMinor: number;
    prevWeekRevenueMinor: number;
    monthRevenueMinor: number;
    quarterRevenueMinor: number;
    yearRevenueMinor: number;
    growthPercentMoM: number;
    growthPercentWoW: number;
    estimatedMRRMinor: number;
    estimatedARRMinor: number;
  };
  timeSeries: Array<{
    date: string;
    label: string;
    depositsMinor: number;
    revenueMinor: number;
    payoutsMinor: number;
    marginMinor: number;
  }>;
  breakdownByService: Array<{
    serviceKey: string;
    serviceLabel: string;
    volumeMinor: number;
    marginMinor: number;
    percentage: number;
    campaignsCount: number;
  }>;
  breakdownByBillingModel: Array<{
    modelKey: string;
    modelLabel: string;
    volumeMinor: number;
    percentage: number;
    count: number;
  }>;
  breakdownByPaymentMethod: Array<{
    methodType: string;
    provider: string;
    volumeMinor: number;
    count: number;
    percentage: number;
  }>;
  breakdownByCountry: Array<{
    countryCode: string;
    countryName: string;
    volumeMinor: number;
    percentage: number;
  }>;
  recentOperations: Array<{
    id: string;
    type: 'DEPOSIT' | 'CAMPAIGN_PAYMENT' | 'PAYOUT' | 'ESCROW_RELEASE' | 'DISPUTE_LOCK' | 'BONUS';
    direction: 'INFLOW' | 'OUTFLOW' | 'NEUTRAL';
    userFullName: string;
    userEmail: string;
    userRole: string;
    amountMinor: number;
    currency: string;
    service: string;
    methodOrProvider: string;
    status: string;
    createdAt: string;
    description: string;
  }>;
  payoutsQueue?: Array<{
    id: string;
    userId: string;
    userFullName: string;
    userEmail: string;
    amountMinor: number;
    feeMinor: number;
    netMinor: number;
    currency: string;
    provider: string;
    methodOrProvider: string;
    destinationMasked: string;
    requiresDualApproval: boolean;
    firstApprovedBy: string | null;
    secondApprovedBy: string | null;
    rejectionReason: string | null;
    fastTrack?: boolean;
    slaLateWaiverApplied?: boolean;
    slaDelayCause?: string | null;
    externalRef?: string | null;
    providerStatus?: string | null;
    batchWaveLabel?: string | null;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
  anomalies?: TreasuryAnomalyReport | null;
  ledgerReconciliation?: ReturnType<typeof getLedgerReconciliationSnapshot>;
}

export function getAdminFinancialOverview(period: FinancialPeriod = '30d'): AdminFinancialOverview {
  const db = getDb();
  const startDate = getPeriodStartDate(period);
  const currency = 'XOF';

  // 1. Deposits (Paiements confirmés des annonceurs)
  const depositQuery = startDate
    ? db.prepare("SELECT * FROM payments WHERE status = 'confirmed' AND COALESCE(confirmed_at, created_at) >= ? ORDER BY created_at DESC").all(startDate)
    : db.prepare("SELECT * FROM payments WHERE status = 'confirmed' ORDER BY created_at DESC").all();
  const deposits = depositQuery as any[];
  const advertiserDepositsMinor = deposits.reduce((sum, p) => sum + Number(p.amount_minor || 0), 0);

  // 2. Payouts (Décaissements des éditeurs)
  const payoutQuery = startDate
    ? db.prepare('SELECT * FROM payouts WHERE created_at >= ? ORDER BY created_at DESC').all(startDate)
    : db.prepare('SELECT * FROM payouts ORDER BY created_at DESC').all();
  const payouts = payoutQuery as any[];
  const completedPayouts = payouts.filter((po) => ['paid', 'completed'].includes(po.status));
  const publisherPayoutsPaidMinor = completedPayouts.reduce((sum, po) => sum + Number(po.net_minor || 0), 0);
  const publisherPayoutsPendingMinor = payouts
    .filter((po) => ['requested', 'first_approved', 'processing'].includes(po.status))
    .reduce((sum, po) => sum + Number(po.net_minor || 0), 0);
  const payoutFeesCollectedMinor = completedPayouts.reduce((sum, po) => sum + Number(po.fee_minor || 0), 0);

  // 3. Campaigns & Active Escrow (Social + Web Ads)
  const campaignQuery = startDate
    ? db.prepare('SELECT * FROM campaigns WHERE created_at >= ? ORDER BY created_at DESC').all(startDate)
    : db.prepare('SELECT * FROM campaigns ORDER BY created_at DESC').all();
  const campaigns = campaignQuery as any[];
  const webCampaignQuery = startDate
    ? db.prepare('SELECT * FROM web_campaigns WHERE created_at >= ? ORDER BY created_at DESC').all(startDate)
    : db.prepare('SELECT * FROM web_campaigns ORDER BY created_at DESC').all();
  const webCampaigns = webCampaignQuery as any[];
  const webEventsAdminAgg = (
    startDate
      ? db
          .prepare(
            "SELECT COALESCE(SUM(cost_minor), 0) AS spend_minor, COALESCE(SUM(publisher_earning_minor), 0) AS pub_minor, COALESCE(SUM(platform_fee_minor), 0) AS fee_minor FROM web_ad_events WHERE is_billable = 1 AND created_at >= ?"
          )
          .get(startDate)
      : db
          .prepare(
            'SELECT COALESCE(SUM(cost_minor), 0) AS spend_minor, COALESCE(SUM(publisher_earning_minor), 0) AS pub_minor, COALESCE(SUM(platform_fee_minor), 0) AS fee_minor FROM web_ad_events WHERE is_billable = 1'
          )
          .get()
  ) as { spend_minor?: number; pub_minor?: number; fee_minor?: number } | undefined;

  const campaignSpendMinor =
    campaigns.reduce((sum, c) => sum + Number(c.budget_spent_minor || 0), 0) +
    webCampaigns.reduce((sum, wc) => sum + Number(wc.budget_spent_minor || 0), 0);
  const activeEscrowFromCampaigns =
    campaigns
      .filter((c) => ['active', 'paused', 'pending_review'].includes(String(c.status || '')))
      .reduce((sum, c) => sum + Math.max(0, Number(c.budget_total_minor || 0) - Number(c.budget_spent_minor || 0)), 0) +
    webCampaigns
      .filter((wc) => ['active', 'paused', 'pending_review'].includes(String(wc.status || '')))
      .reduce((sum, wc) => sum + Math.max(0, Number(wc.budget_total_minor || 0) - Number(wc.budget_spent_minor || 0)), 0);

  // Inclure aussi les soldes cantonnés dans les portefeuilles annonceurs si pas déjà dans campagnes actives
  const walletEscrowRow = db
    .prepare("SELECT COALESCE(SUM(reserved_minor), 0) as total FROM wallets WHERE owner_type = 'advertiser'")
    .get() as { total: number } | undefined;
  const activeEscrowMinor = Math.max(activeEscrowFromCampaigns, Number(walletEscrowRow?.total || 0));
  const totalCampaignsCount = campaigns.length + webCampaigns.length;

  // 4. Grand Livre Réel (Recettes, Commissions, Reversements Éditeurs, Frais Passerelle)
  const ledgerAggRows = (
    startDate
      ? db
          .prepare(`
            SELECT lt.tx_type, le.wallet_id, w.owner_type, le.bucket, le.direction,
                   COALESCE(SUM(le.amount_minor), 0) as total
            FROM ledger_entries le
            JOIN ledger_transactions lt ON lt.id = le.transaction_id
            LEFT JOIN wallets w ON w.id = le.wallet_id
            WHERE le.created_at >= ?
            GROUP BY lt.tx_type, le.wallet_id, w.owner_type, le.bucket, le.direction
          `)
          .all(startDate)
      : db
          .prepare(`
            SELECT lt.tx_type, le.wallet_id, w.owner_type, le.bucket, le.direction,
                   COALESCE(SUM(le.amount_minor), 0) as total
            FROM ledger_entries le
            JOIN ledger_transactions lt ON lt.id = le.transaction_id
            LEFT JOIN wallets w ON w.id = le.wallet_id
            GROUP BY lt.tx_type, le.wallet_id, w.owner_type, le.bucket, le.direction
          `)
          .all()
  ) as Array<{
    tx_type: string;
    wallet_id: string;
    owner_type: string | null;
    bucket: string;
    direction: string;
    total: number;
  }>;

  let ledgerCommissionsMinor = 0;
  let ledgerPublisherCreditsMinor = 0;
  let ledgerGatewayFeesMinor = 0;
  let ledgerAdvertiserSpendMinor = 0;

  for (const row of ledgerAggRows) {
    const amt = Number(row.total || 0);
    if (row.bucket === 'commissions_minor') {
      ledgerCommissionsMinor += row.direction === 'CREDIT' ? amt : -amt;
    } else if (row.bucket === 'fees_minor') {
      ledgerGatewayFeesMinor += row.direction === 'CREDIT' ? amt : -amt;
    } else if (row.owner_type === 'publisher' && ['available_minor', 'pending_minor'].includes(row.bucket) && row.direction === 'CREDIT' && row.tx_type !== 'PUBLISHER_PAYOUT_REJECTED_COMPENSATION') {
      ledgerPublisherCreditsMinor += amt;
    } else if (row.owner_type === 'advertiser' && row.bucket === 'spent_minor' && row.direction === 'CREDIT') {
      ledgerAdvertiserSpendMinor += amt;
    }
  }

  const effectiveSpendMinor = Math.max(campaignSpendMinor, ledgerAdvertiserSpendMinor);
  const platformGrossRevenueMinor = effectiveSpendMinor > 0 ? effectiveSpendMinor : advertiserDepositsMinor;

  // Coûts directs éditeurs et commissions nettes calculés depuis les écritures réelles ou les campagnes réelles (Social + Web)
  const estimatedCogsFromCampaigns =
    campaigns.reduce((sum, c) => {
      const spent = Number(c.budget_spent_minor || 0);
      if (spent <= 0) return sum;
      const commBps = Number(c.commission_bps || 1500);
      return sum + Math.round((spent * (10000 - commBps)) / 10000);
    }, 0) + Number(webEventsAdminAgg?.pub_minor || 0);

  const cogsMinor =
    ledgerPublisherCreditsMinor > 0
      ? Math.max(0, ledgerPublisherCreditsMinor)
      : estimatedCogsFromCampaigns;

  const gatewayFeesMinor = Math.max(0, ledgerGatewayFeesMinor + payoutFeesCollectedMinor);
  const platformNetMarginMinor =
    ledgerCommissionsMinor > 0
      ? Math.max(0, ledgerCommissionsMinor)
      : effectiveSpendMinor > 0
      ? Math.max(0, effectiveSpendMinor - cogsMinor - ledgerGatewayFeesMinor)
      : 0;

  const takeRatePercent =
    platformGrossRevenueMinor > 0
      ? Number(((platformNetMarginMinor / platformGrossRevenueMinor) * 100).toFixed(1))
      : 0;
  const cogsPercent =
    platformGrossRevenueMinor > 0
      ? Number(((cogsMinor / platformGrossRevenueMinor) * 100).toFixed(1))
      : 0;
  const gatewayFeesPercent =
    platformGrossRevenueMinor > 0
      ? Number(((gatewayFeesMinor / platformGrossRevenueMinor) * 100).toFixed(1))
      : 0;

  const gmvMinor = advertiserDepositsMinor + effectiveSpendMinor + activeEscrowMinor;
  const avgOrderValueMinor =
    totalCampaignsCount > 0 ? Math.round(platformGrossRevenueMinor / totalCampaignsCount) : 0;

  // 5. Turnover metrics by real database periods
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const weekStart = new Date(now.getTime() - 7 * 86400000).toISOString();
  const prevWeekStart = new Date(now.getTime() - 14 * 86400000).toISOString();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
  const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).toISOString();
  const yearStart = new Date(now.getFullYear(), 0, 1).toISOString();

  const getSumSpentRange = (startIso: string, endIso?: string) => {
    const campRow = endIso
      ? (db
          .prepare('SELECT COALESCE(SUM(budget_spent_minor), 0) as total FROM campaigns WHERE created_at >= ? AND created_at < ?')
          .get(startIso, endIso) as { total: number } | undefined)
      : (db
          .prepare('SELECT COALESCE(SUM(budget_spent_minor), 0) as total FROM campaigns WHERE created_at >= ?')
          .get(startIso) as { total: number } | undefined);
    const webRow = endIso
      ? (db
          .prepare('SELECT COALESCE(SUM(cost_minor), 0) as total FROM web_ad_events WHERE is_billable = 1 AND created_at >= ? AND created_at < ?')
          .get(startIso, endIso) as { total: number } | undefined)
      : (db
          .prepare('SELECT COALESCE(SUM(cost_minor), 0) as total FROM web_ad_events WHERE is_billable = 1 AND created_at >= ?')
          .get(startIso) as { total: number } | undefined);
    const campSpent = Number(campRow?.total || 0) + Number(webRow?.total || 0);
    if (campSpent > 0) return campSpent;

    const depRow = endIso
      ? (db
          .prepare("SELECT COALESCE(SUM(amount_minor), 0) as total FROM payments WHERE status = 'confirmed' AND COALESCE(confirmed_at, created_at) >= ? AND COALESCE(confirmed_at, created_at) < ?")
          .get(startIso, endIso) as { total: number } | undefined)
      : (db
          .prepare("SELECT COALESCE(SUM(amount_minor), 0) as total FROM payments WHERE status = 'confirmed' AND COALESCE(confirmed_at, created_at) >= ?")
          .get(startIso) as { total: number } | undefined);
    return Number(depRow?.total || 0);
  };

  const todayRevenueMinor = getSumSpentRange(todayStart);
  const weekRevenueMinor = getSumSpentRange(weekStart);
  const prevWeekRevenueMinor = getSumSpentRange(prevWeekStart, weekStart);
  const monthRevenueMinor = getSumSpentRange(monthStart);
  const prevMonthRevenueMinor = getSumSpentRange(prevMonthStart, monthStart);
  const quarterRevenueMinor = getSumSpentRange(quarterStart);
  const yearRevenueMinor = getSumSpentRange(yearStart);

  const growthPercentWoW =
    prevWeekRevenueMinor > 0
      ? Number((((weekRevenueMinor - prevWeekRevenueMinor) / prevWeekRevenueMinor) * 100).toFixed(1))
      : 0;
  const growthPercentMoM =
    prevMonthRevenueMinor > 0
      ? Number((((monthRevenueMinor - prevMonthRevenueMinor) / prevMonthRevenueMinor) * 100).toFixed(1))
      : 0;

  const estimatedMRRMinor = monthRevenueMinor;
  const estimatedARRMinor = estimatedMRRMinor * 12;

  // 6. Time series
  const numDays = period === '7d' ? 7 : period === 'today' ? 1 : 30;
  const timeSeries: AdminFinancialOverview['timeSeries'] = [];
  for (let i = numDays - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const dateStr = d.toISOString().slice(0, 10);
    const label = `${d.getDate()}/${d.getMonth() + 1}`;

    const dayDep = deposits
      .filter((p) => (p.confirmed_at || p.created_at || '').startsWith(dateStr))
      .reduce((sum, p) => sum + Number(p.amount_minor || 0), 0);

    const dayCamps = campaigns.filter((c) => (c.created_at || '').startsWith(dateStr));
    const dayWebCamps = webCampaigns.filter((wc) => (wc.created_at || '').startsWith(dateStr));
    const dayCamp =
      dayCamps.reduce((sum, c) => sum + Number(c.budget_spent_minor || 0), 0) +
      dayWebCamps.reduce((sum, wc) => sum + Number(wc.budget_spent_minor || 0), 0);
    const dayMargin =
      dayCamps.reduce((sum, c) => {
        const s = Number(c.budget_spent_minor || 0);
        const bps = Number(c.commission_bps || 1500);
        return sum + Math.round((s * bps) / 10000);
      }, 0) +
      dayWebCamps.reduce((sum, wc) => sum + Math.round(Number(wc.budget_spent_minor || 0) * 0.25), 0);

    const dayPo = completedPayouts
      .filter((po) => (po.completed_at || po.created_at || '').startsWith(dateStr))
      .reduce((sum, po) => sum + Number(po.net_minor || 0), 0);

    timeSeries.push({
      date: dateStr,
      label,
      depositsMinor: dayDep,
      revenueMinor: dayCamp,
      payoutsMinor: dayPo,
      marginMinor: dayMargin,
    });
  }

  // 7. Breakdown by Service (tous les canaux WhatsAds)
  const serviceStats: Record<string, { label: string; volumeMinor: number; marginMinor: number; count: number }> = {
    whatsapp_status: { label: 'Statuts WhatsApp', volumeMinor: 0, marginMinor: 0, count: 0 },
    whatsapp_channel: { label: 'Chaînes WhatsApp', volumeMinor: 0, marginMinor: 0, count: 0 },
    tiktok: { label: 'TikTok Créateurs & Vidéos', volumeMinor: 0, marginMinor: 0, count: 0 },
    youtube: { label: 'YouTube Vidéos, Shorts & Actions', volumeMinor: 0, marginMinor: 0, count: 0 },
    telegram: { label: 'Canaux Telegram', volumeMinor: 0, marginMinor: 0, count: 0 },
    instagram: { label: 'Instagram Stories & Reels', volumeMinor: 0, marginMinor: 0, count: 0 },
    facebook: { label: 'Pages & Groupes Facebook', volumeMinor: 0, marginMinor: 0, count: 0 },
    web_partner: { label: 'Sites Web & Kit QR Boutique', volumeMinor: 0, marginMinor: 0, count: 0 },
  };

  for (const c of campaigns) {
    const ch = (c.channel_type || '').toLowerCase();
    let target = 'whatsapp_status';
    if (ch === 'whatsapp_channel' || ch.includes('channel')) target = 'whatsapp_channel';
    else if (ch.includes('tiktok')) target = 'tiktok';
    else if (ch.includes('youtube')) target = 'youtube';
    else if (ch.includes('telegram')) target = 'telegram';
    else if (ch.includes('instagram')) target = 'instagram';
    else if (ch.includes('facebook')) target = 'facebook';
    else if (ch.includes('web') || ch.includes('qr')) target = 'web_partner';

    const vol = Number(c.budget_spent_minor || c.budget_total_minor || 0);
    const bps = Number(c.commission_bps || 1500);
    serviceStats[target].volumeMinor += vol;
    serviceStats[target].marginMinor += Math.round((vol * bps) / 10000);
    serviceStats[target].count += 1;
  }

  for (const wc of webCampaigns) {
    const vol = Number(wc.budget_spent_minor || wc.budget_total_minor || 0);
    serviceStats.web_partner.volumeMinor += vol;
    serviceStats.web_partner.marginMinor += Math.round(vol * 0.25);
    serviceStats.web_partner.count += 1;
  }
  if (Number(webEventsAdminAgg?.fee_minor || 0) > 0 && serviceStats.web_partner.marginMinor === 0) {
    serviceStats.web_partner.marginMinor = Number(webEventsAdminAgg?.fee_minor || 0);
  }

  const totalServiceVolume = Object.values(serviceStats).reduce((s, x) => s + x.volumeMinor, 0);
  const breakdownByService = Object.entries(serviceStats).map(([key, item]) => ({
    serviceKey: key,
    serviceLabel: item.label,
    volumeMinor: item.volumeMinor,
    marginMinor: item.marginMinor,
    percentage: totalServiceVolume > 0 ? Math.round((item.volumeMinor / totalServiceVolume) * 100) : 0,
    campaignsCount: item.count,
  }));

  // 8. Breakdown by Billing Model
  const modelStats: Record<string, { label: string; volumeMinor: number; count: number }> = {
    CPV: { label: 'CPV (Coût par Vue)', volumeMinor: 0, count: 0 },
    CPM: { label: 'CPM (Coût par Mille)', volumeMinor: 0, count: 0 },
    CPC: { label: 'CPC (Coût par Clic)', volumeMinor: 0, count: 0 },
    CPL: { label: 'CPL (Coût par Lead)', volumeMinor: 0, count: 0 },
    CPA: { label: 'CPA (Coût par Action)', volumeMinor: 0, count: 0 },
    CPD: { label: 'CPD (Coût par Jour)', volumeMinor: 0, count: 0 },
    FORFAIT: { label: 'Forfait Fixe / Package', volumeMinor: 0, count: 0 },
    HYBRIDE: { label: 'Hybride (Clic + Vente)', volumeMinor: 0, count: 0 },
  };

  for (const c of campaigns) {
    const m = (c.billing_model || 'CPC').toUpperCase();
    const key = modelStats[m] ? m : 'CPV';
    const vol = Number(c.budget_spent_minor || c.budget_total_minor || 0);
    modelStats[key].volumeMinor += vol;
    modelStats[key].count += 1;
  }

  const totalModelVolume = Object.values(modelStats).reduce((s, x) => s + x.volumeMinor, 0);
  const breakdownByBillingModel = Object.entries(modelStats).map(([key, item]) => ({
    modelKey: key,
    modelLabel: item.label,
    volumeMinor: item.volumeMinor,
    count: item.count,
    percentage: totalModelVolume > 0 ? Math.round((item.volumeMinor / totalModelVolume) * 100) : 0,
  }));

  // 9. Breakdown by Payment Method
  const pmStats: Record<string, { provider: string; volumeMinor: number; count: number }> = {};
  for (const p of deposits) {
    const name = p.payment_method_name || p.provider || 'Mobile Money';
    if (!pmStats[name]) pmStats[name] = { provider: name, volumeMinor: 0, count: 0 };
    pmStats[name].volumeMinor += Number(p.amount_minor || 0);
    pmStats[name].count += 1;
  }
  const totalPmVolume = Object.values(pmStats).reduce((s, x) => s + x.volumeMinor, 0);
  const breakdownByPaymentMethod = Object.entries(pmStats).map(([k, v]) => ({
    methodType: k,
    provider: v.provider,
    volumeMinor: v.volumeMinor,
    count: v.count,
    percentage: totalPmVolume > 0 ? Math.round((v.volumeMinor / totalPmVolume) * 100) : 0,
  }));

  // 10. Breakdown by Country (from countries_compliance)
  const countryRows = db
    .prepare('SELECT country_code, country_name FROM countries_compliance')
    .all() as Array<{ country_code: string; country_name: string }>;
  const countryNames: Record<string, string> = Object.fromEntries(
    countryRows.map((r) => [String(r.country_code).toUpperCase(), String(r.country_name)])
  );
  const countryStats: Record<string, number> = {};
  for (const c of campaigns) {
    const code = (c.country_code || 'BJ').toUpperCase();
    countryStats[code] = (countryStats[code] || 0) + Number(c.budget_spent_minor || c.budget_total_minor || 0);
  }
  const totalCountryVolume = Object.values(countryStats).reduce((s, x) => s + x, 0);
  const breakdownByCountry = Object.entries(countryStats).map(([code, vol]) => ({
    countryCode: code,
    countryName: countryNames[code] || code,
    volumeMinor: vol,
    percentage: totalCountryVolume > 0 ? Math.round((vol / totalCountryVolume) * 100) : 0,
  }));

  // 11. Recent Unified Operations
  const recentOperations: AdminFinancialOverview['recentOperations'] = [];

  for (const p of deposits.slice(0, 15)) {
    const user = db.prepare('SELECT full_name, email, role FROM users WHERE id = ?').get(p.user_id) as any;
    recentOperations.push({
      id: p.id,
      type: 'DEPOSIT',
      direction: 'INFLOW',
      userFullName: user?.full_name || 'Annonceur',
      userEmail: user?.email || '',
      userRole: user?.role || 'advertiser',
      amountMinor: p.amount_minor,
      currency: p.currency,
      service: 'Recharge Portefeuille',
      methodOrProvider: p.payment_method_name || p.provider || 'Passerelle',
      status: p.status,
      createdAt: p.confirmed_at || p.created_at,
      description: `Recharge de compte annonceur via ${p.payment_method_name || p.provider}`,
    });
  }

  for (const po of payouts.slice(0, 15)) {
    const user = db.prepare('SELECT full_name, email, role FROM users WHERE id = ?').get(po.user_id) as any;
    recentOperations.push({
      id: po.id,
      type: 'PAYOUT',
      direction: 'OUTFLOW',
      userFullName: user?.full_name || 'Éditeur',
      userEmail: user?.email || '',
      userRole: user?.role || 'publisher',
      amountMinor: po.net_minor,
      currency: po.currency,
      service: 'Retrait Gains Éditeur',
      methodOrProvider: po.provider || po.destination_masked || 'Mobile Money',
      status: po.status,
      createdAt: po.created_at,
      description: `Versement des gains éditeur vers ${po.destination_masked}`,
    });
  }

  for (const c of campaigns.slice(0, 15)) {
    const user = db.prepare('SELECT full_name, email, role FROM users WHERE id = ?').get(c.advertiser_user_id) as any;
    recentOperations.push({
      id: c.id,
      type: 'CAMPAIGN_PAYMENT',
      direction: 'NEUTRAL',
      userFullName: user?.full_name || 'Annonceur',
      userEmail: user?.email || '',
      userRole: 'advertiser',
      amountMinor: c.budget_spent_minor || c.budget_total_minor || 0,
      currency: c.currency,
      service: c.channel_type || 'Campagne Publique',
      methodOrProvider: `Modèle ${c.billing_model}`,
      status: c.status,
      createdAt: c.created_at,
      description: `Facturation campagne "${c.title}" (${c.billing_model})`,
    });
  }

  recentOperations.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const payoutsQueueRows = db
    .prepare(`
      SELECT p.*, u.full_name, u.email
      FROM payouts p
      LEFT JOIN users u ON u.id = p.user_id
      ORDER BY CASE
        WHEN p.status IN ('requested', 'first_approved', 'processing') THEN 0
        ELSE 1
      END, p.created_at DESC
      LIMIT 50
    `)
    .all() as Array<Record<string, unknown>>;

  const payoutsQueue = payoutsQueueRows.map((po) => ({
    id: String(po.id),
    userId: String(po.user_id),
    userFullName: String(po.full_name || 'Éditeur'),
    userEmail: String(po.email || ''),
    amountMinor: Number(po.amount_minor || 0),
    feeMinor: Number(po.fee_minor || 0),
    netMinor: Number(po.net_minor || 0),
    currency: String(po.currency || currency),
    provider: String(po.provider || 'Mobile Money'),
    methodOrProvider: String(po.provider || po.destination_masked || 'Mobile Money'),
    destinationMasked: String(po.destination_masked || ''),
    requiresDualApproval: Number(po.requires_dual_approval || 0) === 1,
    firstApprovedBy: po.first_approved_by ? String(po.first_approved_by) : null,
    secondApprovedBy: po.second_approved_by ? String(po.second_approved_by) : null,
    rejectionReason: po.rejection_reason ? String(po.rejection_reason) : null,
    fastTrack: Number(po.fast_track || 0) === 1,
    slaLateWaiverApplied: Number(po.sla_late_waiver_applied || 0) === 1,
    slaDelayCause: po.sla_delay_cause ? String(po.sla_delay_cause) : null,
    externalRef: po.external_ref ? String(po.external_ref) : null,
    providerStatus: po.provider_status ? String(po.provider_status) : null,
    batchWaveLabel: po.batch_wave_label ? String(po.batch_wave_label) : null,
    status: String(po.status || 'requested'),
    createdAt: String(po.created_at || ''),
    updatedAt: String(po.updated_at || ''),
  }));

  let anomalies = null;
  try {
    anomalies = inspectTreasuryAnomalies();
  } catch {
    anomalies = null;
  }

  let ledgerReconciliation;
  try {
    ledgerReconciliation = getLedgerReconciliationSnapshot();
  } catch {
    ledgerReconciliation = undefined;
  }

  return {
    period,
    currency,
    summary: {
      gmvMinor,
      advertiserDepositsMinor,
      campaignSpendMinor: effectiveSpendMinor,
      activeEscrowMinor,
      publisherPayoutsPaidMinor,
      publisherPayoutsPendingMinor,
      platformGrossRevenueMinor,
      cogsMinor,
      gatewayFeesMinor,
      platformNetMarginMinor,
      takeRatePercent,
      cogsPercent,
      gatewayFeesPercent,
      avgOrderValueMinor,
      totalCampaignsCount,
      totalTransactionsCount: deposits.length + payouts.length + campaigns.length,
    },
    turnoverMetrics: {
      todayRevenueMinor,
      weekRevenueMinor,
      prevWeekRevenueMinor,
      monthRevenueMinor,
      quarterRevenueMinor,
      yearRevenueMinor,
      growthPercentMoM,
      growthPercentWoW,
      estimatedMRRMinor,
      estimatedARRMinor,
    },
    timeSeries,
    breakdownByService,
    breakdownByBillingModel,
    breakdownByPaymentMethod,
    breakdownByCountry,
    recentOperations: recentOperations.slice(0, 40),
    payoutsQueue,
    anomalies,
    ledgerReconciliation,
  };
}

export interface PublisherFinancialOverview {
  period: FinancialPeriod;
  currency: string;
  summary: {
    lifetimeEarnedMinor: number;
    availableMinor: number;
    pendingEscrowMinor: number;
    reservedWithdrawalMinor: number;
    totalWithdrawnMinor: number;
    lockedDisputeMinor: number;
    penaltiesDeductedMinor: number;
    bonusesEarnedMinor: number;
    completedCampaignsCount: number;
  };
  timeSeries: Array<{
    date: string;
    label: string;
    earnedMinor: number;
    viewsCount: number;
    clicksCount: number;
  }>;
  breakdownByCampaign: Array<{
    campaignId: string;
    campaignTitle: string;
    billingModel: string;
    channelType: string;
    earnedMinor: number;
    status: string;
    createdAt: string;
  }>;
  breakdownByChannel: Array<{
    channelKey: string;
    channelLabel: string;
    earnedMinor: number;
    percentage: number;
  }>;
  detailedLedger: Array<{
    id: string;
    txType: string;
    description: string;
    direction: 'CREDIT' | 'DEBIT';
    amountMinor: number;
    createdAt: string;
    receiptId: string;
  }>;
}

export function getPublisherFinancialOverview(userId: string, period: FinancialPeriod = '30d'): PublisherFinancialOverview {
  const db = getDb();
  const startDate = getPeriodStartDate(period);

  const user = db.prepare('SELECT country_code FROM users WHERE id = ?').get(userId) as { country_code?: string } | undefined;
  const country = db.prepare('SELECT currency FROM countries_compliance WHERE country_code = ?').get(user?.country_code || 'BJ') as { currency?: string } | undefined;
  const defaultCurrency = country?.currency || 'XOF';

  const pubWallets = db
    .prepare("SELECT * FROM wallets WHERE owner_type = 'publisher' AND owner_id = ?")
    .all(userId) as any[];
  let wallet =
    pubWallets.find((w) => String(w.currency || '').toUpperCase() === defaultCurrency.toUpperCase()) ||
    pubWallets[0] ||
    (db.prepare('SELECT * FROM wallets WHERE owner_id = ?').get(userId) as any);
  const currency = wallet?.currency || defaultCurrency;

  const pubProfile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(userId) as any;
  const publisherId = pubProfile?.id;

  const reservationsQuery = publisherId
    ? startDate
      ? db.prepare('SELECT r.*, c.title as campaign_title, c.billing_model, c.channel_type FROM reservations r JOIN campaigns c ON r.campaign_id = c.id WHERE r.publisher_id = ? AND r.created_at >= ? ORDER BY r.created_at DESC').all(publisherId, startDate)
      : db.prepare('SELECT r.*, c.title as campaign_title, c.billing_model, c.channel_type FROM reservations r JOIN campaigns c ON r.campaign_id = c.id WHERE r.publisher_id = ? ORDER BY r.created_at DESC').all(publisherId)
    : [];
  const reservations = reservationsQuery as any[];

  // Real Web Ads events & revenue earned by this publisher's websites
  const webEventsPub = (
    startDate
      ? db
          .prepare(`
            SELECT e.id, e.web_campaign_id, e.event_type, e.is_billable, e.quality_status,
                   e.publisher_earning_minor, e.created_at,
                   COALESCE(wc.title, 'Diffusion Web · ' || w.domain) AS campaign_title,
                   COALESCE(wc.billing_model, 'CPM') AS billing_model,
                   COALESCE(wc.status, 'active') AS campaign_status
            FROM web_ad_events e
            INNER JOIN websites w ON w.id = e.website_id
            LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
            WHERE w.publisher_user_id = ? AND e.is_preview = 0 AND e.created_at >= ?
            ORDER BY e.created_at DESC
          `)
          .all(userId, startDate)
      : db
          .prepare(`
            SELECT e.id, e.web_campaign_id, e.event_type, e.is_billable, e.quality_status,
                   e.publisher_earning_minor, e.created_at,
                   COALESCE(wc.title, 'Diffusion Web · ' || w.domain) AS campaign_title,
                   COALESCE(wc.billing_model, 'CPM') AS billing_model,
                   COALESCE(wc.status, 'active') AS campaign_status
            FROM web_ad_events e
            INNER JOIN websites w ON w.id = e.website_id
            LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
            WHERE w.publisher_user_id = ? AND e.is_preview = 0
            ORDER BY e.created_at DESC
          `)
          .all(userId)
  ) as Array<{
    id: string;
    web_campaign_id: string | null;
    event_type: string;
    is_billable: number;
    quality_status: string;
    publisher_earning_minor: number;
    created_at: string;
    campaign_title: string;
    billing_model: string;
    campaign_status: string;
  }>;

  const entriesQuery = wallet?.id
    ? startDate
      ? db.prepare(`
          SELECT le.*, lt.tx_type, lt.description
          FROM ledger_entries le
          JOIN ledger_transactions lt ON le.transaction_id = lt.id
          WHERE le.wallet_id = ? AND le.created_at >= ?
          ORDER BY le.created_at DESC
        `).all(wallet.id, startDate)
      : db.prepare(`
          SELECT le.*, lt.tx_type, lt.description
          FROM ledger_entries le
          JOIN ledger_transactions lt ON le.transaction_id = lt.id
          WHERE le.wallet_id = ?
          ORDER BY le.created_at DESC
        `).all(wallet.id)
    : [];
  const entries = entriesQuery as any[];

  const payoutsQuery = startDate
    ? db.prepare('SELECT * FROM payouts WHERE user_id = ? AND created_at >= ?').all(userId, startDate)
    : db.prepare('SELECT * FROM payouts WHERE user_id = ?').all(userId);
  const payouts = payoutsQuery as any[];
  const totalWithdrawnMinor = payouts.filter((p) => ['paid', 'completed'].includes(p.status)).reduce((sum, p) => sum + Number(p.net_minor || 0), 0);

  const availableMinor = Number(wallet?.available_minor || 0);
  const reservedWithdrawalMinor = Number(wallet?.reserved_minor || 0);
  const pendingEscrowMinor = Number(wallet?.pending_minor || 0);
  const lockedDisputeMinor = Number(wallet?.locked_dispute_minor || 0);
  const paidMinor = Number(wallet?.paid_minor || 0);
  const lifetimeEarnedMinor = availableMinor + reservedWithdrawalMinor + pendingEscrowMinor + lockedDisputeMinor + paidMinor;

  const penalties = entries.filter((e) => e.direction === 'DEBIT' && (e.description || '').toLowerCase().includes('sanction'));
  const penaltiesDeductedMinor = penalties.reduce((s, p) => s + Number(p.amount_minor || 0), 0);

  const bonuses = entries.filter((e) => e.direction === 'CREDIT' && ((e.description || '').toLowerCase().includes('bonus') || (e.description || '').toLowerCase().includes('community')));
  const bonusesEarnedMinor = bonuses.reduce((s, b) => s + Number(b.amount_minor || 0), 0);

  const now = new Date();
  const numDays = period === '7d' ? 7 : period === 'today' ? 1 : period === '90d' ? 90 : 30;
  const timeSeries: PublisherFinancialOverview['timeSeries'] = [];

  for (let i = numDays - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const dateStr = d.toISOString().slice(0, 10);
    const label = `${d.getDate()}/${d.getMonth() + 1}`;

    const dayCredits = entries
      .filter((e) => e.direction === 'CREDIT' && (e.created_at || '').startsWith(dateStr))
      .reduce((sum, e) => sum + Number(e.amount_minor || 0), 0);

    const dayRes = reservations.filter((r) => (r.created_at || '').startsWith(dateStr));
    const dayWebEv = webEventsPub.filter((ev) => (ev.created_at || '').startsWith(dateStr) && ev.quality_status !== 'blocked');
    const webViewsDay = dayWebEv.filter((ev) =>
      ev.event_type === 'web_ad_impression' || ev.event_type === 'web_ad_viewable_impression'
    ).length;
    const webClicksDay = dayWebEv.filter((ev) => ev.event_type === 'web_ad_click').length;
    const viewsCount = dayRes.reduce((s, r) => s + (r.verified_views || r.reported_views || 0), 0) + webViewsDay;

    timeSeries.push({
      date: dateStr,
      label,
      earnedMinor: dayCredits,
      viewsCount,
      clicksCount: webClicksDay,
    });
  }

  const webByCampMap = new Map<
    string,
    { campaignId: string; campaignTitle: string; billingModel: string; channelType: string; earnedMinor: number; status: string; createdAt: string }
  >();
  let totalWebEarnedMinor = 0;
  for (const ev of webEventsPub) {
    if (ev.quality_status === 'blocked') continue;
    const earned = ev.is_billable ? Number(ev.publisher_earning_minor || 0) : 0;
    totalWebEarnedMinor += earned;
    const key = ev.web_campaign_id || 'direct_web';
    const existing = webByCampMap.get(key);
    if (existing) {
      existing.earnedMinor += earned;
      if (ev.created_at > existing.createdAt) existing.createdAt = ev.created_at;
    } else {
      webByCampMap.set(key, {
        campaignId: key,
        campaignTitle: ev.campaign_title || 'Diffusion Web & Médias',
        billingModel: ev.billing_model || 'CPM',
        channelType: 'web_partner',
        earnedMinor: earned,
        status: ev.campaign_status || 'active',
        createdAt: ev.created_at,
      });
    }
  }

  const breakdownByCampaign = [
    ...reservations.map((r) => ({
      campaignId: r.campaign_id,
      campaignTitle: r.campaign_title || 'Campagne Publique',
      billingModel: r.billing_model || 'CPV',
      channelType: r.channel_type || 'whatsapp_status',
      earnedMinor: r.allocated_budget_minor || 0,
      status: r.status,
      createdAt: r.created_at,
    })),
    ...Array.from(webByCampMap.values()).filter((c) => c.earnedMinor > 0),
  ].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const channelTotals: Record<string, { label: string; amount: number }> = {
    whatsapp_status: { label: 'Statuts WhatsApp', amount: 0 },
    whatsapp_channel: { label: 'Chaînes WhatsApp', amount: 0 },
    tiktok: { label: 'TikTok Vidéos', amount: 0 },
    telegram: { label: 'Canaux Telegram', amount: 0 },
    instagram: { label: 'Instagram Stories', amount: 0 },
    facebook: { label: 'Pages Facebook', amount: 0 },
    web_partner: { label: 'Sites Web & QR', amount: totalWebEarnedMinor },
    bonuses: { label: 'Bonus & Récompenses', amount: bonusesEarnedMinor },
  };

  for (const r of reservations) {
    const ch = (r.channel_type || '').toLowerCase();
    let key = 'whatsapp_status';
    if (ch === 'whatsapp_channel' || ch.includes('channel')) key = 'whatsapp_channel';
    else if (ch.includes('tiktok')) key = 'tiktok';
    else if (ch.includes('telegram')) key = 'telegram';
    else if (ch.includes('instagram')) key = 'instagram';
    else if (ch.includes('facebook')) key = 'facebook';
    else if (ch.includes('web') || ch.includes('qr')) key = 'web_partner';
    channelTotals[key].amount += Number(r.allocated_budget_minor || 0);
  }

  const totalChannelAmount = Object.values(channelTotals).reduce((s, x) => s + x.amount, 0);
  const breakdownByChannel = Object.entries(channelTotals)
    .filter(([k, v]) => v.amount > 0 || ['whatsapp_status', 'whatsapp_channel', 'tiktok', 'telegram', 'web_partner'].includes(k))
    .map(([k, v]) => ({
      channelKey: k,
      channelLabel: v.label,
      earnedMinor: v.amount,
      percentage: totalChannelAmount > 0 ? Math.round((v.amount / totalChannelAmount) * 100) : 0,
    }));

  const detailedLedger = entries.slice(0, 50).map((e) => ({
    id: e.id,
    txType: e.tx_type || 'TRANSACTION',
    description: e.description || 'Rémunération campagne',
    direction: e.direction as 'CREDIT' | 'DEBIT',
    amountMinor: e.amount_minor,
    createdAt: e.created_at,
    receiptId: `REC-${e.id.slice(0, 8).toUpperCase()}`,
  }));

  return {
    period,
    currency,
    summary: {
      lifetimeEarnedMinor,
      availableMinor,
      pendingEscrowMinor,
      reservedWithdrawalMinor,
      totalWithdrawnMinor,
      lockedDisputeMinor,
      penaltiesDeductedMinor,
      bonusesEarnedMinor,
      completedCampaignsCount:
        reservations.filter((r) => r.status === 'completed' || r.status === 'validated').length +
        Array.from(webByCampMap.values()).filter((c) => c.earnedMinor > 0).length,
    },
    timeSeries,
    breakdownByCampaign: breakdownByCampaign.slice(0, 20),
    breakdownByChannel,
    detailedLedger,
  };
}
