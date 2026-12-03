import { getDb } from './client.ts';
import { randomUUID } from 'node:crypto';
import { reconcileWalletsWithLedger } from '../modules/finance/ledger.service.ts';
import { DEFAULT_PUBLIC_SITE_CONFIG, isSettingAdminCustomized } from '../modules/site/siteConfig.service.ts';
import { hashPassword, verifyPassword } from '../modules/identity/auth.service.ts';

export function seedReferenceData(): void {
  const db = getDb();
  const now = new Date().toISOString();

  // 1. Seed platform wallets for supported currencies (zero fake user wallets or revenue)
  const currencies = ['XOF', 'XAF', 'EUR', 'USD', 'CAD'];
  const insertWallet = db.prepare(`
    INSERT OR IGNORE INTO wallets (id, owner_type, owner_id, currency, updated_at)
    VALUES (?, 'platform', 'whatsads_platform', ?, ?)
  `);
  for (const cur of currencies) {
    insertWallet.run(`plat_wallet_${cur}`, cur, now);
  }

  // 2. Seed Country Compliance Matrix (Reference rules only, versioned)
  const countries = [
    {
      code: 'BJ',
      name: 'Bénin',
      currency: 'XOF',
      factor: 1,
      minAge: 18,
      gender: 1,
      minAudience: 500,
      feexpay: 1,
      methods: ['MTN Mobile Money', 'Moov Money', 'Celtiis Cash', 'Carte Bancaire'],
      crypto: 0,
      kyc: 500000,
      dual: 1000000,
      restricted: ['jeux_argent_non_agrees', 'tabac', 'pharmacie_sans_visa'],
    },
    {
      code: 'TG',
      name: 'Togo',
      currency: 'XOF',
      factor: 1,
      minAge: 18,
      gender: 1,
      minAudience: 500,
      feexpay: 1,
      methods: ['Mixx by Yas (TMoney)', 'Flooz'],
      crypto: 0,
      kyc: 500000,
      dual: 1000000,
      restricted: ['jeux_argent_non_agrees', 'tabac'],
    },
    {
      code: 'CI',
      name: "Côte d'Ivoire",
      currency: 'XOF',
      factor: 1,
      minAge: 18,
      gender: 1,
      minAudience: 800,
      feexpay: 1,
      methods: ['Orange Money', 'MTN MoMo', 'Wave', 'Moov Money'],
      crypto: 0,
      kyc: 500000,
      dual: 1500000,
      restricted: ['jeux_argent_non_agrees', 'alcool_mineurs'],
    },
    {
      code: 'SN',
      name: 'Sénégal',
      currency: 'XOF',
      factor: 1,
      minAge: 18,
      gender: 1,
      minAudience: 800,
      feexpay: 1,
      methods: ['Wave', 'Orange Money', 'Free Money'],
      crypto: 0,
      kyc: 500000,
      dual: 1500000,
      restricted: ['jeux_argent_non_agrees', 'tabac'],
    },
    {
      code: 'CM',
      name: 'Cameroun',
      currency: 'XAF',
      factor: 1,
      minAge: 21,
      gender: 1,
      minAudience: 800,
      feexpay: 0,
      methods: ['Virement / Agrégateur partenaire'],
      crypto: 0,
      kyc: 500000,
      dual: 1500000,
      restricted: ['jeux_argent_non_agrees', 'alcool_mineurs'],
    },
    {
      code: 'FR',
      name: 'France',
      currency: 'EUR',
      factor: 100,
      minAge: 18,
      gender: 1,
      minAudience: 1000,
      feexpay: 0,
      methods: ['SEPA / Carte'],
      crypto: 1,
      kyc: 100000,
      dual: 250000,
      restricted: ['tabac', 'alcool_sans_mention', 'crypto_non_psan'],
    },
    {
      code: 'CA',
      name: 'Canada',
      currency: 'CAD',
      factor: 100,
      minAge: 18,
      gender: 1,
      minAudience: 1000,
      feexpay: 0,
      methods: ['Interac / Carte'],
      crypto: 1,
      kyc: 100000,
      dual: 250000,
      restricted: ['cannabis_reglemente', 'tabac'],
    },
  ];

  const insertCountry = db.prepare(`
    INSERT OR IGNORE INTO countries_compliance (
      country_code, country_name, currency, minor_unit_factor, min_legal_age,
      allow_gender_targeting, privacy_min_audience, feexpay_supported, feexpay_methods_json,
      crypto_allowed, kyc_threshold_minor, high_payout_dual_approval_minor,
      restricted_sectors_json, policy_version, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026.1', ?)
  `);

  for (const c of countries) {
    insertCountry.run(
      c.code,
      c.name,
      c.currency,
      c.factor,
      c.minAge,
      c.gender,
      c.minAudience,
      c.feexpay,
      JSON.stringify(c.methods),
      c.crypto,
      c.kyc,
      c.dual,
      JSON.stringify(c.restricted),
      now
    );
  }

  // 3. Seed hierarchical geography reference (Countries -> Regions -> Cities -> Districts)
  const existingGeo = db.prepare('SELECT COUNT(*) as cnt FROM geo_locations').get() as { cnt: number };
  if (existingGeo.cnt === 0) {
    const geos = [
      { id: 'geo_bj', code: 'BJ', level: 'country', name: 'Bénin', parent: null },
      { id: 'geo_bj_lit', code: 'BJ', level: 'region', name: 'Littoral', parent: 'geo_bj' },
      { id: 'geo_bj_cot', code: 'BJ', level: 'city', name: 'Cotonou', parent: 'geo_bj_lit' },
      { id: 'geo_bj_cot_akp', code: 'BJ', level: 'district', name: 'Akpakpa', parent: 'geo_bj_cot' },
      { id: 'geo_bj_cot_fid', code: 'BJ', level: 'district', name: 'Fidjrossè', parent: 'geo_bj_cot' },
      { id: 'geo_bj_cot_cad', code: 'BJ', level: 'district', name: 'Cadjèhoun', parent: 'geo_bj_cot' },
      { id: 'geo_bj_atl', code: 'BJ', level: 'region', name: 'Atlantique', parent: 'geo_bj' },
      { id: 'geo_bj_cal', code: 'BJ', level: 'city', name: 'Abomey-Calavi', parent: 'geo_bj_atl' },
      { id: 'geo_bj_oue', code: 'BJ', level: 'region', name: 'Ouémé', parent: 'geo_bj' },
      { id: 'geo_bj_pno', code: 'BJ', level: 'city', name: 'Porto-Novo', parent: 'geo_bj_oue' },

      { id: 'geo_ci', code: 'CI', level: 'country', name: "Côte d'Ivoire", parent: null },
      { id: 'geo_ci_abj', code: 'CI', level: 'city', name: 'Abidjan', parent: 'geo_ci' },
      { id: 'geo_ci_coc', code: 'CI', level: 'district', name: 'Cocody', parent: 'geo_ci_abj' },
      { id: 'geo_ci_pla', code: 'CI', level: 'district', name: 'Plateau', parent: 'geo_ci_abj' },
      { id: 'geo_ci_yop', code: 'CI', level: 'district', name: 'Yopougon', parent: 'geo_ci_abj' },

      { id: 'geo_tg', code: 'TG', level: 'country', name: 'Togo', parent: null },
      { id: 'geo_tg_lom', code: 'TG', level: 'city', name: 'Lomé', parent: 'geo_tg' },

      { id: 'geo_sn', code: 'SN', level: 'country', name: 'Sénégal', parent: null },
      { id: 'geo_sn_dkr', code: 'SN', level: 'city', name: 'Dakar', parent: 'geo_sn' },

      { id: 'geo_fr', code: 'FR', level: 'country', name: 'France', parent: null },
      { id: 'geo_fr_par', code: 'FR', level: 'city', name: 'Paris', parent: 'geo_fr' },
      { id: 'geo_fr_lyo', code: 'FR', level: 'city', name: 'Lyon', parent: 'geo_fr' },
    ];

    const insertGeo = db.prepare(`
      INSERT INTO geo_locations (id, country_code, level, name, parent_id, estimated_publishers, estimated_audience)
      VALUES (?, ?, ?, ?, ?, 0, 0)
    `);
    for (const g of geos) {
      insertGeo.run(g.id, g.code, g.level, g.name, g.parent);
    }
  }

  // 4. Seed Brand Safety baseline rules
  const existingSafety = db.prepare('SELECT COUNT(*) as cnt FROM brand_safety_rules').get() as { cnt: number };
  if (existingSafety.cnt === 0) {
    const rules = [
      { type: 'blocked_keyword', pattern: 'seed phrase', reason: 'Sécurité Web3 : interdiction de collecter des phrases de récupération.' },
      { type: 'blocked_keyword', pattern: 'rendement garanti 100%', reason: 'Allégation financière trompeuse interdite.' },
      { type: 'blocked_domain', pattern: 'bit.ly', reason: 'Raccourcisseurs tiers opaques bloqués ; utilisez Tracking WhatsAds.' },
      { type: 'restricted_category', pattern: 'contrefacon', reason: 'Produits contrefaits strictement interdits.' },
    ];
    const insertRule = db.prepare(`
      INSERT INTO brand_safety_rules (id, rule_type, pattern, reason, active, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);
    for (const r of rules) {
      insertRule.run(randomUUID(), r.type, r.pattern, r.reason, now);
    }
  }

  // 5. Seed Pricing Rules matrix (Reference baselines for ads pricing engine)
  const existingPricing = db.prepare('SELECT COUNT(*) as cnt FROM pricing_rules').get() as { cnt: number };
  if (existingPricing.cnt === 0) {
    const rulesMatrix = [
      // Bénin (XOF, TVA 18%)
      { country: 'BJ', channel: 'whatsapp_status', model: 'cpc', min: 10, rec: 25, max: 100, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_status', model: 'cpl', min: 100, rec: 250, max: 1000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_status', model: 'cpa', min: 500, rec: 1500, max: 5000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_status', model: 'forfait', min: 2500, rec: 5000, max: 25000, cur: 'XOF', tax: 18.0 },

      // Côte d'Ivoire (XOF, TVA 18%)
      { country: 'CI', channel: 'whatsapp_status', model: 'cpc', min: 15, rec: 35, max: 150, cur: 'XOF', tax: 18.0 },
      { country: 'CI', channel: 'whatsapp_status', model: 'cpl', min: 150, rec: 350, max: 1500, cur: 'XOF', tax: 18.0 },
      { country: 'CI', channel: 'whatsapp_status', model: 'cpa', min: 700, rec: 2000, max: 7000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', channel: 'whatsapp_status', model: 'forfait', min: 3000, rec: 7500, max: 35000, cur: 'XOF', tax: 18.0 },

      // Sénégal (XOF, TVA 18%)
      { country: 'SN', channel: 'whatsapp_status', model: 'cpc', min: 15, rec: 30, max: 120, cur: 'XOF', tax: 18.0 },
      { country: 'SN', channel: 'whatsapp_status', model: 'cpl', min: 150, rec: 300, max: 1200, cur: 'XOF', tax: 18.0 },
      { country: 'SN', channel: 'whatsapp_status', model: 'cpa', min: 600, rec: 1800, max: 6000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', channel: 'whatsapp_status', model: 'forfait', min: 3000, rec: 6000, max: 30000, cur: 'XOF', tax: 18.0 },

      // Togo (XOF, TVA 18%)
      { country: 'TG', channel: 'whatsapp_status', model: 'cpc', min: 10, rec: 20, max: 90, cur: 'XOF', tax: 18.0 },
      { country: 'TG', channel: 'whatsapp_status', model: 'cpl', min: 100, rec: 200, max: 900, cur: 'XOF', tax: 18.0 },
      { country: 'TG', channel: 'whatsapp_status', model: 'forfait', min: 2000, rec: 4500, max: 20000, cur: 'XOF', tax: 18.0 },

      // Cameroun (XAF, TVA 19.25%)
      { country: 'CM', channel: 'whatsapp_status', model: 'cpc', min: 15, rec: 30, max: 120, cur: 'XAF', tax: 19.25 },
      { country: 'CM', channel: 'whatsapp_status', model: 'cpl', min: 150, rec: 350, max: 1200, cur: 'XAF', tax: 19.25 },
      { country: 'CM', channel: 'whatsapp_status', model: 'cpa', min: 600, rec: 1800, max: 6000, cur: 'XAF', tax: 19.25 },
      { country: 'CM', channel: 'whatsapp_status', model: 'forfait', min: 3000, rec: 6000, max: 30000, cur: 'XAF', tax: 19.25 },

      // France (EUR, TVA 20%)
      { country: 'FR', channel: 'whatsapp_status', model: 'cpc', min: 20, rec: 50, max: 200, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'whatsapp_status', model: 'cpl', min: 200, rec: 500, max: 2000, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'whatsapp_status', model: 'cpa', min: 1000, rec: 2500, max: 10000, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'whatsapp_status', model: 'forfait', min: 5000, rec: 15000, max: 80000, cur: 'EUR', tax: 20.0 },

      // Canada (CAD, TVH/TPS 14.975%)
      { country: 'CA', channel: 'whatsapp_status', model: 'cpc', min: 25, rec: 60, max: 250, cur: 'CAD', tax: 14.975 },
      { country: 'CA', channel: 'whatsapp_status', model: 'cpl', min: 250, rec: 600, max: 2500, cur: 'CAD', tax: 14.975 },
      { country: 'CA', channel: 'whatsapp_status', model: 'cpa', min: 1200, rec: 3000, max: 12000, cur: 'CAD', tax: 14.975 },
      { country: 'CA', channel: 'whatsapp_status', model: 'forfait', min: 6000, rec: 18000, max: 90000, cur: 'CAD', tax: 14.975 },
    ];

    const insertPricing = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const p of rulesMatrix) {
      insertPricing.run(randomUUID(), p.country, p.channel, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // Ensure TikTok baseline pricing rules exist on both fresh and upgraded databases
  const existingTikTokPricing = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE channel_type = 'tiktok'")
    .get() as { cnt: number };
  if (existingTikTokPricing.cnt === 0) {
    const tikTokRules = [
      { country: 'BJ', model: 'cpc', min: 15, rec: 35, max: 140, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpl', min: 150, rec: 350, max: 1400, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpa', min: 600, rec: 1800, max: 6500, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'forfait', min: 4000, rec: 9000, max: 50000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'hybride', min: 15, rec: 30, max: 120, cur: 'XOF', tax: 18.0 },

      { country: 'CI', model: 'cpc', min: 20, rec: 45, max: 180, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'forfait', min: 5000, rec: 12000, max: 65000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpc', min: 20, rec: 40, max: 160, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'forfait', min: 5000, rec: 10000, max: 60000, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpc', min: 15, rec: 30, max: 120, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'forfait', min: 3500, rec: 8000, max: 40000, cur: 'XOF', tax: 18.0 },
      { country: 'CM', model: 'cpc', min: 20, rec: 40, max: 160, cur: 'XAF', tax: 19.25 },
      { country: 'CM', model: 'forfait', min: 5000, rec: 10000, max: 60000, cur: 'XAF', tax: 19.25 },
      { country: 'FR', model: 'cpc', min: 30, rec: 65, max: 250, cur: 'EUR', tax: 20.0 },
      { country: 'FR', model: 'forfait', min: 10000, rec: 25000, max: 150000, cur: 'EUR', tax: 20.0 },
      { country: 'CA', model: 'cpc', min: 35, rec: 75, max: 300, cur: 'CAD', tax: 14.975 },
      { country: 'CA', model: 'forfait', min: 12000, rec: 30000, max: 180000, cur: 'CAD', tax: 14.975 },
    ];
    const insertTikTokPricing = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, 'tiktok', ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of tikTokRules) {
      insertTikTokPricing.run(randomUUID(), p.country, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // Ensure YouTube baseline pricing rules exist (CPV video views >= 30s, CPA subscribe/action, CPC, CPM, CPL, FORFAIT, CPD)
  const existingYouTubePricing = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE channel_type = 'youtube'")
    .get() as { cnt: number };
  if (existingYouTubePricing.cnt === 0) {
    const youtubeRules = [
      { country: 'BJ', model: 'cpv', min: 4, rec: 6, max: 25, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpm', min: 3500, rec: 5500, max: 22000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpa', min: 60, rec: 85, max: 350, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpc', min: 20, rec: 40, max: 150, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpl', min: 180, rec: 380, max: 1500, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'forfait', min: 5000, rec: 12000, max: 75000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpd', min: 3500, rec: 7500, max: 45000, cur: 'XOF', tax: 18.0 },

      { country: 'CI', model: 'cpv', min: 5, rec: 8, max: 30, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpa', min: 75, rec: 100, max: 400, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpc', min: 25, rec: 50, max: 180, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpv', min: 5, rec: 8, max: 30, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpa', min: 75, rec: 100, max: 400, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpc', min: 25, rec: 45, max: 170, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpv', min: 4, rec: 6, max: 25, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpa', min: 60, rec: 85, max: 350, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpc', min: 20, rec: 35, max: 140, cur: 'XOF', tax: 18.0 },
      { country: 'CM', model: 'cpv', min: 5, rec: 8, max: 30, cur: 'XAF', tax: 19.25 },
      { country: 'CM', model: 'cpa', min: 75, rec: 100, max: 400, cur: 'XAF', tax: 19.25 },
      { country: 'CM', model: 'cpc', min: 25, rec: 45, max: 170, cur: 'XAF', tax: 19.25 },
      { country: 'FR', model: 'cpv', min: 8, rec: 15, max: 60, cur: 'EUR', tax: 20.0 },
      { country: 'FR', model: 'cpa', min: 150, rec: 300, max: 1000, cur: 'EUR', tax: 20.0 },
      { country: 'FR', model: 'cpc', min: 35, rec: 75, max: 280, cur: 'EUR', tax: 20.0 },
    ];
    const insertYoutubePricing = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, 'youtube', ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of youtubeRules) {
      insertYoutubePricing.run(randomUUID(), p.country, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // Seed tips & tricks
  const existingTips = db.prepare('SELECT COUNT(*) as cnt FROM tips_and_tricks').get() as { cnt: number };
  if (existingTips.cnt === 0) {
    const tips = [
      {
        role: 'publisher',
        title: 'Maximisez l’engagement de vos statuts WhatsApp',
        type: 'text',
        url: '',
        body: 'Publiez vos campagnes de statuts aux heures de forte affluence (12h-14h et 18h-21h) pour capter un maximum d’audience et augmenter votre score de confiance.',
      },
      {
        role: 'advertiser',
        title: 'Créez des campagnes performantes en 3 minutes',
        type: 'text',
        url: '',
        body: 'Définissez un ciblage précis par ville et un budget adapté. Testez toujours plusieurs accroches publicitaires pour identifier celle qui convertit le mieux.',
      },
      {
        role: 'agency',
        title: 'Gérez vos clients avec transparence',
        type: 'text',
        url: '',
        body: 'Configurez votre commission d’agence (bps) dans vos paramètres d’organisation pour automatiser la refacturation et le suivi de vos portefeuilles clients.',
      },
      {
        role: 'all',
        title: 'Sécurité et double authentification (MFA)',
        type: 'text',
        url: '',
        body: 'Activez la double authentification (MFA) dans votre profil pour sécuriser l’ensemble de vos transactions et retraits de fonds.',
      },
    ];
    const insertTip = db.prepare(`
      INSERT INTO tips_and_tricks (id, target_role, title, content_type, media_url, body_text, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const t of tips) {
      insertTip.run(randomUUID(), t.role, t.title, t.type, t.url, t.body, now);
    }
  }

  // 6. Seed & Consolidate Advertiser Payment Methods configurable by Admin
  // Unified Mobile Money (FeexPay) replaces separate operator cards while preserving Card & Bank Transfer untouched
  const legacyMobileRows = db
    .prepare(
      "SELECT id FROM advertiser_payment_methods WHERE code IN ('mtn_momo_feexpay', 'moov_money_feexpay', 'wave_mobile_money', 'orange_money')"
    )
    .all() as Array<{ id: string }>;

  const unifiedMobileRow = db
    .prepare("SELECT id FROM advertiser_payment_methods WHERE code = 'mobile_money_feexpay'")
    .get() as { id: string } | undefined;

  if (legacyMobileRows.length > 0) {
    const unifiedId = unifiedMobileRow?.id || randomUUID();
    if (!unifiedMobileRow) {
      db.prepare(`
        INSERT INTO advertiser_payment_methods (
          id, code, name, provider_type, gateway_provider,
          supported_countries_json, supported_currencies_json,
          account_details, instructions, fee_percent,
          min_amount_minor, max_amount_minor, sort_order, active, created_at, updated_at
        ) VALUES (?, 'mobile_money_feexpay', 'Mobile Money (FeexPay)', 'mobile_money', 'feexpay', ?, ?, ?, ?, 1.5, 500, 5000000, 1, 1, ?, ?)
      `).run(
        unifiedId,
        JSON.stringify(['ALL']),
        JSON.stringify(['XOF', 'XAF']),
        'MTN MoMo · Moov Money / Flooz · Celtiis · Orange Money · Wave · T-Money',
        'Sélectionnez votre opérateur (MTN, Moov, Celtiis, Orange, Wave, T-Money) puis validez le paiement sur votre mobile via FeexPay.',
        now,
        now
      );
    }
    const legacyIds = legacyMobileRows.map((r) => r.id);
    const placeholders = legacyIds.map(() => '?').join(',');
    try {
      db.prepare(
        `UPDATE campaigns SET payment_method_id = ?, payment_method_name = 'Mobile Money (FeexPay)' WHERE payment_method_id IN (${placeholders})`
      ).run(unifiedId, ...legacyIds);
    } catch {}
    try {
      db.prepare(
        `UPDATE payments SET payment_method_id = ?, payment_method_name = 'Mobile Money (FeexPay)' WHERE payment_method_id IN (${placeholders})`
      ).run(unifiedId, ...legacyIds);
    } catch {}
    db.prepare(`DELETE FROM advertiser_payment_methods WHERE id IN (${placeholders})`).run(...legacyIds);
  }

  const existingPayMethods = db.prepare('SELECT COUNT(*) as cnt FROM advertiser_payment_methods').get() as { cnt: number };
  if (existingPayMethods.cnt === 0) {
    const methods = [
      {
        code: 'mobile_money_feexpay',
        name: 'Mobile Money (FeexPay)',
        providerType: 'mobile_money',
        gateway: 'feexpay',
        countries: ['ALL'],
        currencies: ['XOF', 'XAF'],
        accountDetails: 'MTN MoMo · Moov Money / Flooz · Celtiis · Orange Money · Wave · T-Money',
        instructions:
          'Sélectionnez votre opérateur (MTN, Moov, Celtiis, Orange, Wave, T-Money) puis validez la demande sur votre téléphone via FeexPay.',
        feePercent: 1.5,
        minAmount: 500,
        maxAmount: 5000000,
        sortOrder: 1,
      },
      {
        code: 'card_visa_mastercard',
        name: 'Carte Bancaire (Visa / Mastercard)',
        providerType: 'card',
        gateway: 'feexpay',
        countries: ['ALL'],
        currencies: ['XOF', 'XAF', 'EUR', 'USD', 'CAD'],
        accountDetails: 'Paiement par carte internationale 3D-Secure',
        instructions: 'Accepte les cartes prépayées et bancaires Visa/Mastercard internationales.',
        feePercent: 2.5,
        minAmount: 1000,
        maxAmount: 15000000,
        sortOrder: 2,
      },
      {
        code: 'bank_transfer_sepa_uemoa',
        name: 'Virement Bancaire (UEMOA / SEPA)',
        providerType: 'bank_transfer',
        gateway: 'manual_bank',
        countries: ['ALL'],
        currencies: ['XOF', 'XAF', 'EUR', 'USD', 'CAD'],
        accountDetails: 'IBAN / RIB Entreprise Groupe Genuis Box (validation trésorerie)',
        instructions: 'Indiquez votre référence campagne/compte lors du virement bancaire.',
        feePercent: 0,
        minAmount: 10000,
        maxAmount: 50000000,
        sortOrder: 3,
      },
      {
        code: 'walletconnect_onchain',
        name: 'Crypto / WalletConnect On-Chain (USDC/USDT)',
        providerType: 'crypto',
        gateway: 'walletconnect_onchain',
        countries: ['FR', 'CA', 'US'],
        currencies: ['EUR', 'USD', 'CAD'],
        accountDetails: 'Polygon (137) · BSC (56) · Base (8453) — Zéro seed phrase',
        instructions: 'Envoyez le montant exact puis renseignez le hash de transaction (0x...) pour vérification.',
        feePercent: 0.5,
        minAmount: 1000,
        maxAmount: 50000000,
        sortOrder: 4,
      },
    ];

    const insertMethod = db.prepare(`
      INSERT INTO advertiser_payment_methods (
        id, code, name, provider_type, gateway_provider,
        supported_countries_json, supported_currencies_json,
        account_details, instructions, fee_percent,
        min_amount_minor, max_amount_minor, sort_order, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const m of methods) {
      insertMethod.run(
        randomUUID(),
        m.code,
        m.name,
        m.providerType,
        m.gateway,
        JSON.stringify(m.countries),
        JSON.stringify(m.currencies),
        m.accountDetails,
        m.instructions,
        m.feePercent,
        m.minAmount,
        m.maxAmount,
        m.sortOrder,
        now,
        now
      );
    }
  }

  // 7. Seed default Publisher Tier Configs (Particulier Simple par défaut, Micro-Créateur, Influenceur Certifié)
  const tiersSeed = [
    {
      tier_key: 'standard',
      label: 'Particulier Simple',
      price_percent: 100,
      commission_bps: 1500,
      min_audience_size: 0,
      min_calibration_clicks: 0,
      min_trust_score: 0,
      min_active_channels: 1,
      min_account_age_days: 0,
      requires_technical_review: 0,
      description: 'Statut attribué par défaut à tout nouvel éditeur WhatsAds (barème de référence 100%).',
      universal_rules: [
        'Compte actif avec adresse e-mail vérifiée et profil public complet',
        'Respect strict de la charte éthique & conformité WhatsAds (zéro clic artificiel ou trafic bot)',
        'Au moins 1 canal WhatsApp ou réseau social actif déclaré',
      ],
      specific_rules: [
        'Tarification standard au barème de base WhatsAds (100%)',
        'Accès immédiat aux campagnes locales et nationales sans validation technique préalable',
      ],
    },
    {
      tier_key: 'creator',
      label: 'Micro-Créateur',
      price_percent: 135,
      commission_bps: 1300,
      min_audience_size: 1000,
      min_calibration_clicks: 15,
      min_trust_score: 65,
      min_active_channels: 1,
      min_account_age_days: 7,
      requires_technical_review: 1,
      description: 'Créateur communautaire actif avec audience engagée et calibrée (+35% sur le barème de base après audit technique).',
      universal_rules: [
        'Identité et e-mail vérifiés, photo de profil (avatar) et biographie complète obligatoires',
        'Zéro litige perdu ni alerte de fraude active au cours des 30 derniers jours',
        'Engagement de transparence sur les liens Tracking WhatsAds et preuve de diffusion authentique',
      ],
      specific_rules: [
        'Audience cumulée vérifiable >= 1 000 contacts/abonnés réels',
        'Au moins 15 clics réels mesurés via le lien de calibrage WhatsApp WhatsAds',
        'Score de confiance >= 65/100 et au moins 1 canal actif relié à un lien public vérifiable',
      ],
    },
    {
      tier_key: 'influencer',
      label: 'Influenceur Certifié WhatsAds',
      price_percent: 200,
      commission_bps: 1200,
      min_audience_size: 5000,
      min_calibration_clicks: 50,
      min_trust_score: 75,
      min_active_channels: 2,
      min_account_age_days: 14,
      requires_technical_review: 1,
      description: 'Créateur d’influence certifié par le service technique WhatsAds : visibilité prioritaire et majoration tarifaire x2 (200%).',
      universal_rules: [
        'Identité KYC et e-mail vérifiés avec avatar public professionnel',
        'Ligne éditoriale propre respectant strictement la Brand Safety WhatsAds',
        'Historique sans fraude, sans trafic automatisé et acceptation d’un audit technique périodique',
      ],
      specific_rules: [
        'Audience cumulée réelle >= 5 000 abonnés/contacts sur vos canaux actifs',
        'Au moins 50 clics uniques authentifiés via votre Statut de Calibrage WhatsAds',
        'Au moins 2 canaux actifs (ex: Statut/Chaîne WhatsApp + Instagram/TikTok/Facebook/Telegram) vérifiables par URL',
        'Score de confiance >= 75/100 et ancienneté du compte >= 14 jours (ou validation exceptionnelle technique)',
      ],
    },
  ];

  const insertTier = db.prepare(`
    INSERT OR IGNORE INTO publisher_tier_configs (
      tier_key, label, price_percent, commission_bps,
      min_audience_size, min_calibration_clicks, min_trust_score, min_active_channels, min_account_age_days,
      universal_rules_json, specific_rules_json, requires_technical_review, description, active, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  for (const t of tiersSeed) {
    insertTier.run(
      t.tier_key,
      t.label,
      t.price_percent,
      t.commission_bps,
      t.min_audience_size,
      t.min_calibration_clicks,
      t.min_trust_score,
      t.min_active_channels,
      t.min_account_age_days,
      JSON.stringify(t.universal_rules),
      JSON.stringify(t.specific_rules),
      t.requires_technical_review,
      t.description,
      now
    );
  }

  // 8. Seed CPV (Coût par Vue Documentée WORTH) & CPM WORTH P3 pricing rules for WhatsApp Status
  const existingCpvPricing = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE channel_type = 'whatsapp_status' AND billing_model = 'cpv'")
    .get() as { cnt: number };
  if (existingCpvPricing.cnt === 0) {
    const cpvRules = [
      { country: 'BJ', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpm', min: 2500, rec: 2500, max: 10000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpv', min: 2.5, rec: 4, max: 20, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpm', min: 2500, rec: 3500, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpv', min: 2.5, rec: 4, max: 18, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpm', min: 2500, rec: 3000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpm', min: 2500, rec: 2500, max: 9000, cur: 'XOF', tax: 18.0 },
      { country: 'CM', model: 'cpv', min: 2.5, rec: 4, max: 18, cur: 'XAF', tax: 19.25 },
      { country: 'CM', model: 'cpm', min: 2500, rec: 3200, max: 12000, cur: 'XAF', tax: 19.25 },
      { country: 'FR', model: 'cpv', min: 2, rec: 5, max: 25, cur: 'EUR', tax: 20.0 },
      { country: 'FR', model: 'cpm', min: 1000, rec: 1500, max: 5000, cur: 'EUR', tax: 20.0 },
      { country: 'CA', model: 'cpv', min: 3, rec: 6, max: 30, cur: 'CAD', tax: 14.975 },
      { country: 'CA', model: 'cpm', min: 1200, rec: 1800, max: 6000, cur: 'CAD', tax: 14.975 },
    ];
    const insertCpv = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, 'whatsapp_status', ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of cpvRules) {
      insertCpv.run(randomUUID(), p.country, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // 8b. Seed TikTok CPV & CPM WhatsAds TikTok Proof pricing rules idempotently
  const existingTikTokCpv = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE channel_type = 'tiktok' AND billing_model = 'cpv'")
    .get() as { cnt: number };
  if (existingTikTokCpv.cnt === 0) {
    const tikTokCpvRules = [
      { country: 'BJ', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', model: 'cpm', min: 2500, rec: 3000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpv', min: 2.5, rec: 3.5, max: 18, cur: 'XOF', tax: 18.0 },
      { country: 'CI', model: 'cpm', min: 2500, rec: 3200, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpv', min: 2.5, rec: 3.5, max: 18, cur: 'XOF', tax: 18.0 },
      { country: 'SN', model: 'cpm', min: 2500, rec: 3000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'TG', model: 'cpm', min: 2500, rec: 2800, max: 10000, cur: 'XOF', tax: 18.0 },
      { country: 'CM', model: 'cpv', min: 2.5, rec: 3.5, max: 18, cur: 'XAF', tax: 19.25 },
      { country: 'CM', model: 'cpm', min: 2500, rec: 3200, max: 12000, cur: 'XAF', tax: 19.25 },
      { country: 'FR', model: 'cpv', min: 2, rec: 4, max: 20, cur: 'EUR', tax: 20.0 },
      { country: 'FR', model: 'cpm', min: 1000, rec: 1500, max: 5000, cur: 'EUR', tax: 20.0 },
      { country: 'CA', model: 'cpv', min: 3, rec: 5, max: 25, cur: 'CAD', tax: 14.975 },
      { country: 'CA', model: 'cpm', min: 1200, rec: 1800, max: 6000, cur: 'CAD', tax: 14.975 },
    ];
    const insertTkCpv = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, 'tiktok', ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of tikTokCpvRules) {
      insertTkCpv.run(randomUUID(), p.country, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // 8c. Seed Multi-Channel Pricing Rules (Telegram, Instagram, Facebook, Web Partner, WhatsApp Channel)
  const existingMultiChannelPricing = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE channel_type IN ('telegram', 'instagram', 'facebook', 'web_partner', 'whatsapp_channel')")
    .get() as { cnt: number };
  if (existingMultiChannelPricing.cnt === 0) {
    const multiChannelRules = [
      // Telegram
      { country: 'BJ', channel: 'telegram', model: 'cpc', min: 15, rec: 30, max: 120, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'telegram', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'telegram', model: 'cpm', min: 2500, rec: 3000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'telegram', model: 'forfait', min: 3000, rec: 7500, max: 40000, cur: 'XOF', tax: 18.0 },
      { country: 'FR', channel: 'telegram', model: 'cpc', min: 25, rec: 55, max: 200, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'telegram', model: 'cpv', min: 2, rec: 3, max: 15, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'telegram', model: 'cpm', min: 1000, rec: 1500, max: 5000, cur: 'EUR', tax: 20.0 },

      // Instagram
      { country: 'BJ', channel: 'instagram', model: 'cpc', min: 20, rec: 45, max: 180, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'instagram', model: 'cpv', min: 2.5, rec: 4, max: 18, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'instagram', model: 'cpm', min: 2500, rec: 3200, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'instagram', model: 'forfait', min: 5000, rec: 12000, max: 60000, cur: 'XOF', tax: 18.0 },
      { country: 'FR', channel: 'instagram', model: 'cpc', min: 30, rec: 70, max: 250, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'instagram', model: 'cpv', min: 2, rec: 5, max: 25, cur: 'EUR', tax: 20.0 },
      { country: 'FR', channel: 'instagram', model: 'cpm', min: 1000, rec: 1600, max: 5500, cur: 'EUR', tax: 20.0 },

      // Facebook
      { country: 'BJ', channel: 'facebook', model: 'cpc', min: 18, rec: 38, max: 150, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'facebook', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'facebook', model: 'cpm', min: 2500, rec: 3000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'facebook', model: 'cpl', min: 180, rec: 400, max: 1600, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'facebook', model: 'forfait', min: 4000, rec: 9000, max: 50000, cur: 'XOF', tax: 18.0 },

      // Web Partner
      { country: 'BJ', channel: 'web_partner', model: 'cpc', min: 12, rec: 25, max: 100, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'web_partner', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'web_partner', model: 'cpm', min: 2500, rec: 2800, max: 10000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'web_partner', model: 'cpa', min: 500, rec: 1500, max: 6000, cur: 'XOF', tax: 18.0 },

      // WhatsApp Channel
      { country: 'BJ', channel: 'whatsapp_channel', model: 'cpc', min: 15, rec: 32, max: 130, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_channel', model: 'cpv', min: 2.5, rec: 3, max: 15, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_channel', model: 'cpm', min: 2500, rec: 2800, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_channel', model: 'forfait', min: 3500, rec: 8500, max: 45000, cur: 'XOF', tax: 18.0 },
    ];

    const insertMulti = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of multiChannelRules) {
      insertMulti.run(randomUUID(), p.country, p.channel, p.model, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // 8d. Seed Pioneer 100, Fast-Track, SLA, Gateway Charges & Revenue Split defaults
  const defaultSystemSettings: Array<[string, string]> = [
    ['promo_low_payout_limit_count', '100'],
    ['promo_min_payout_minor', '500'],
    ['standard_min_payout_minor', '2500'],
    ['min_withdrawal_minor', '2500'],
    ['fast_track_enabled', 'true'],
    ['fast_track_payout_max_minor', '50000'],
    ['fast_track_min_trust_score', '75'],
    ['payout_late_sla_hours', '24'],
    ['gateway_charge_bps', '300'],
    ['split_cpv_cpm_platform_bps', '5000'],
    ['split_cpc_cpl_platform_bps', '3000'],
    ['split_cpa_forfait_cpd_platform_bps', '2500'],
    ['site_about_hero_image_url', DEFAULT_PUBLIC_SITE_CONFIG.aboutHeroImageUrl],
    ['seo_title', DEFAULT_PUBLIC_SITE_CONFIG.seoTitle],
    ['seo_description', DEFAULT_PUBLIC_SITE_CONFIG.seoDescription],
    ['seo_keywords', DEFAULT_PUBLIC_SITE_CONFIG.seoKeywords],
    ['seo_schema_jsonld_enabled', String(DEFAULT_PUBLIC_SITE_CONFIG.schemaJsonLdEnabled)],
    ['site_robots_txt', DEFAULT_PUBLIC_SITE_CONFIG.robotsTxt],
    ['youtube_price_per_1000_views_minor', '5000'],
    ['youtube_subscriber_price_minor', '150'],
    ['youtube_like_price_minor', '35'],
    ['youtube_comment_price_minor', '75'],
    ['youtube_default_view_quantities', '1000,1200,1500,2500,5000,10000'],
    ['youtube_default_sub_quantities', '25,50,100,250,500'],
    ['youtube_default_like_quantities', '50,100,250,500,1000'],
    ['youtube_default_comment_quantities', '10,25,50,100,250'],
  ];
  const insertSettingIgnore = db.prepare(
    'INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [k, v] of defaultSystemSettings) {
    insertSettingIgnore.run(k, v, now);
  }

  // One-time migration for legacy seeded WhatsApp Status pricing floors (without overwriting future admin edits)
  const currencyFloorMigrated = db
    .prepare("SELECT value FROM system_settings WHERE key = 'seed_currency_floor_sync_v1'")
    .get() as { value: string } | undefined;
  if (!currencyFloorMigrated) {
    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2.5,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2.5 THEN 3 ELSE recommended_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpv' AND UPPER(country_code) IN ('BJ', 'TG', 'CI', 'SN', 'CM')
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2.5
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2500,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2500 THEN 2500 ELSE recommended_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpm' AND UPPER(country_code) IN ('BJ', 'TG', 'CI', 'SN', 'CM')
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor <= 2500
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 1000,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 1000 THEN 1500 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 5000 THEN 5000 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpm' AND UPPER(country_code) = 'FR'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 1000
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 1200,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 1200 THEN 1800 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 6000 THEN 6000 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpm' AND UPPER(country_code) = 'CA'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 1200
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 1500,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 1500 THEN 2500 ELSE recommended_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpd' AND UPPER(country_code) = 'FR'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 1500
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2000,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2000 THEN 3000 ELSE recommended_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpd' AND UPPER(country_code) = 'CA'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2000
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2500,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2500 THEN 3500 ELSE recommended_rate_minor END,
          updated_at = created_at
      WHERE channel_type = 'whatsapp_status' AND LOWER(billing_model) = 'cpd' AND UPPER(country_code) IN ('BJ', 'TG', 'CI', 'SN', 'CM')
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2500
    `).run();

    insertSettingIgnore.run('seed_currency_floor_sync_v1', now, now);
  }

  // One-time migration to harmonize CPV & CPM floors across ALL channels (TikTok, Facebook, Instagram, Telegram, WhatsApp Channel, Web Partner)
  const allChannelsCpmCpvMigrated = db
    .prepare("SELECT value FROM system_settings WHERE key = 'seed_all_channels_cpm_cpv_sync_v2'")
    .get() as { value: string } | undefined;
  if (!allChannelsCpmCpvMigrated) {
    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2.5,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2.5 THEN 3 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 15 THEN 15 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpv'
        AND UPPER(currency) IN ('XOF', 'XAF')
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2.5
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2500,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2500 THEN 2800 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 10000 THEN 10000 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpm'
        AND UPPER(currency) IN ('XOF', 'XAF')
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2500
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 2,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 2 THEN 4 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 15 THEN 15 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpv'
        AND UPPER(currency) = 'EUR'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 2
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 1000,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 1000 THEN 1500 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 5000 THEN 5000 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpm'
        AND UPPER(currency) = 'EUR'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 1000
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 3,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 3 THEN 5 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 20 THEN 20 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpv'
        AND UPPER(currency) = 'CAD'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 3
    `).run();

    db.prepare(`
      UPDATE pricing_rules
      SET min_rate_minor = 1200,
          recommended_rate_minor = CASE WHEN recommended_rate_minor < 1200 THEN 1800 ELSE recommended_rate_minor END,
          max_rate_minor = CASE WHEN max_rate_minor < 6000 THEN 6000 ELSE max_rate_minor END,
          updated_at = created_at
      WHERE LOWER(billing_model) = 'cpm'
        AND UPPER(currency) = 'CAD'
        AND COALESCE(interest, 'ALL') = 'ALL' AND COALESCE(city, 'ALL') = 'ALL' AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0 AND min_rate_minor < 1200
    `).run();

    // Update legacy YouTube default view quantities if still containing 500
    db.prepare(`
      UPDATE system_settings
      SET value = '1000,1200,1500,2500,5000,10000', updated_at = ?
      WHERE key = 'youtube_default_view_quantities' AND value = '500,1000,1200,1500,2500,5000,10000'
    `).run(now);

    insertSettingIgnore.run('seed_all_channels_cpm_cpv_sync_v2', now, now);
  }

  // 8e. Seed segmented Interest CPM rules (WhatsApp Status) & CPD (Coût par Jour) rules across channels
  const existingCpdRules = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE LOWER(billing_model) = 'cpd'")
    .get() as { cnt: number };
  if (existingCpdRules.cnt === 0) {
    const cpdRules = [
      { country: 'BJ', channel: 'whatsapp_status', min: 2500, rec: 3500, max: 15000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', channel: 'whatsapp_status', min: 2500, rec: 3500, max: 25000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', channel: 'whatsapp_status', min: 2500, rec: 3500, max: 20000, cur: 'XOF', tax: 18.0 },
      { country: 'TG', channel: 'whatsapp_status', min: 2500, rec: 3500, max: 15000, cur: 'XOF', tax: 18.0 },
      { country: 'CM', channel: 'whatsapp_status', min: 2500, rec: 3500, max: 22000, cur: 'XAF', tax: 19.25 },
      { country: 'FR', channel: 'whatsapp_status', min: 1500, rec: 2500, max: 15000, cur: 'EUR', tax: 20.0 },
      { country: 'CA', channel: 'whatsapp_status', min: 2000, rec: 3000, max: 18000, cur: 'CAD', tax: 14.975 },
      { country: 'BJ', channel: 'tiktok', min: 3000, rec: 6500, max: 40000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', channel: 'tiktok', min: 4000, rec: 8500, max: 50000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'whatsapp_channel', min: 2500, rec: 5000, max: 30000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'telegram', min: 2500, rec: 5000, max: 30000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'instagram', min: 3500, rec: 7500, max: 45000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'facebook', min: 3000, rec: 6000, max: 35000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', channel: 'web_partner', min: 2000, rec: 4500, max: 25000, cur: 'XOF', tax: 18.0 },
    ];
    const insertCpd = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, ?, 'cpd', ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of cpdRules) {
      insertCpd.run(randomUUID(), p.country, p.channel, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  const existingInterestCpmRules = db
    .prepare("SELECT COUNT(*) as cnt FROM pricing_rules WHERE LOWER(billing_model) = 'cpm' AND COALESCE(interest, 'ALL') != 'ALL'")
    .get() as { cnt: number };
  if (existingInterestCpmRules.cnt === 0) {
    const interestCpmRules = [
      { country: 'BJ', interest: 'servicespro', min: 3000, rec: 4500, max: 14000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', interest: 'techdigital', min: 2800, rec: 4000, max: 12000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', interest: 'modebeaute', min: 2500, rec: 3200, max: 10000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', interest: 'ecommerce', min: 2500, rec: 3500, max: 11000, cur: 'XOF', tax: 18.0 },
      { country: 'BJ', interest: 'agroalimentaire', min: 2500, rec: 3000, max: 9000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', interest: 'servicespro', min: 3500, rec: 5500, max: 16000, cur: 'XOF', tax: 18.0 },
      { country: 'CI', interest: 'ecommerce', min: 3000, rec: 4500, max: 14000, cur: 'XOF', tax: 18.0 },
      { country: 'SN', interest: 'techdigital', min: 3000, rec: 4500, max: 14000, cur: 'XOF', tax: 18.0 },
    ];
    const insertInterestCpm = db.prepare(`
      INSERT INTO pricing_rules (id, country_code, channel_type, billing_model, interest, min_rate_minor, recommended_rate_minor, max_rate_minor, currency, tax_rate_percent, active, created_at, updated_at)
      VALUES (?, ?, 'whatsapp_status', 'cpm', ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of interestCpmRules) {
      insertInterestCpm.run(randomUUID(), p.country, p.interest, p.min, p.rec, p.max, p.cur, p.tax, now, now);
    }
  }

  // 9. Seed default WORTH PROOF INTELLIGENCE policy version (v1.0.0)
  const defaultWorthRules = {
    engineMode: 'local_zero_cost',
    allowOptionalGeminiTiebreaker: false,
    dailyExternalApiCapUsd: 0.0,
    minAuthenticityDecisionA: 82,
    minAuthenticityDecisionB: 68,
    minAuthenticityDecisionC: 55,
    minViewsDocDecisionA: 78,
    minViewsDocDecisionB: 60,
    challengeTtlMinutes: 15,
    rawProofRetentionDays: 30,
    minCreativeSimilarity: 0.45,
    minSharpnessScore: 22,
    maxViewsToClicksRatioAnomaly: 250,
    escrowHoldHoursDefault: 24,
    tamperSoftwareBlacklist: ['photoshop', 'adobe', 'canva', 'snapseed', 'picsart', 'gimp', 'lightroom', 'pixlr', 'capcut', 'inshot'],
    allowedOsCaptureProfiles: ['android_mediaprojection_png', 'ios_replaykit_png', 'native_mobile_screenshot', 'desktop_screen_capture'],
  };
  db.prepare(`
    INSERT INTO worth_policy_versions (id, version_code, title, rules_json, is_active, created_by, created_at)
    VALUES ('00000000-0000-4000-8000-000000000001', 'v1.0.0', 'Politique WhatsAds Proof Standard — Moteur Local Zero-Cost', ?, 1, 'system', ?)
    ON CONFLICT(version_code) DO UPDATE SET title = excluded.title, rules_json = excluded.rules_json
  `).run(JSON.stringify(defaultWorthRules), now);

  // Synchronisation idempotente des libellés existants WORTH -> WhatsAds en base
  db.prepare(`UPDATE worth_policy_versions SET title = REPLACE(title, 'WORTH', 'WhatsAds') WHERE title LIKE '%WORTH%'`).run();
  db.prepare(`UPDATE worth_campaign_profiles SET proof_mode = REPLACE(proof_mode, 'WORTH', 'WHATSADS') WHERE proof_mode LIKE '%WORTH%'`).run();

  // 10. Seed WhatsAds Community: Défis, Récompenses & Certifications Academy
  const defaultChallenges = [
    {
      id: 'chal_calibration_verified',
      code: 'FIRST_CALIBRATION',
      title: 'Audience Calibrée & Certifiée',
      description: 'Obtenez au moins 5 clics réels sur votre lien de calibrage audience pour fiabiliser votre profil.',
      category: 'worth',
      metricKey: 'calibration_clicks',
      targetValue: 5,
      rewardXp: 120,
      rewardBonusMinor: 250,
      rewardDiscountBps: 0,
      period: 'lifetime',
    },
    {
      id: 'chal_multi_channel',
      code: 'MULTI_CHANNEL_CREATOR',
      title: 'Créateur Multi-Canaux',
      description: 'Ajoutez au moins 2 canaux de diffusion actifs (WhatsApp, TikTok, Instagram ou Telegram).',
      category: 'social',
      metricKey: 'active_channels',
      targetValue: 2,
      rewardXp: 100,
      rewardBonusMinor: 0,
      rewardDiscountBps: 0,
      period: 'lifetime',
    },
    {
      id: 'chal_first_campaign_done',
      code: 'FIRST_CAMPAIGN_DELIVERED',
      title: 'Première Mission Accomplie',
      description: 'Complétez et validez votre 1ère campagne publicitaire avec zéro litige.',
      category: 'reliability',
      metricKey: 'completed_reservations',
      targetValue: 1,
      rewardXp: 150,
      rewardBonusMinor: 500,
      rewardDiscountBps: 0,
      period: 'lifetime',
    },
    {
      id: 'chal_reliability_5',
      code: 'RELIABILITY_SPRINT_5',
      title: 'Sprint Fiabilité (5 Campagnes)',
      description: 'Livrez 5 campagnes validées avec un score de confiance supérieur à 70.',
      category: 'reliability',
      metricKey: 'completed_reservations',
      targetValue: 5,
      rewardXp: 350,
      rewardBonusMinor: 1500,
      rewardDiscountBps: 100,
      period: 'monthly',
    },
    {
      id: 'chal_worth_clean_3',
      code: 'WORTH_ZERO_REJECT_3',
      title: 'Excellence Preuve WhatsAds',
      description: 'Faites approuver 3 captures ou preuves vidéo sans aucune alerte de fraude.',
      category: 'worth',
      metricKey: 'approved_proofs',
      targetValue: 3,
      rewardXp: 200,
      rewardBonusMinor: 500,
      rewardDiscountBps: 0,
      period: 'monthly',
    },
    {
      id: 'chal_ambassador_2',
      code: 'AMBASSADOR_2_REFERRALS',
      title: 'Ambassadeur Local',
      description: 'Parrainez 2 nouveaux annonceurs ou éditeurs actifs sur WhatsAds.',
      category: 'referral',
      metricKey: 'active_referrals',
      targetValue: 2,
      rewardXp: 250,
      rewardBonusMinor: 1000,
      rewardDiscountBps: 100,
      period: 'lifetime',
    },
  ];

  const insertChallenge = db.prepare(`
    INSERT OR IGNORE INTO community_challenges (
      id, code, title, description, category, metric_key, target_value,
      reward_xp, reward_bonus_minor, reward_commission_discount_bps, period, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const ch of defaultChallenges) {
    insertChallenge.run(
      ch.id,
      ch.code,
      ch.title,
      ch.description,
      ch.category,
      ch.metricKey,
      ch.targetValue,
      ch.rewardXp,
      ch.rewardBonusMinor,
      ch.rewardDiscountBps,
      ch.period,
      now
    );
  }

  const defaultRewards = [
    {
      id: 'rew_marketplace_boost_7d',
      code: 'MARKETPLACE_BOOST_7D',
      title: 'Boost Visibilité Marketplace (7 jours)',
      description: 'Propulse votre profil en haut des recommandations Marketplace auprès des annonceurs.',
      rewardType: 'marketplace_boost',
      costXp: 150,
      valueMinor: 0,
      durationDays: 7,
    },
    {
      id: 'rew_fee_waiver_1',
      code: 'FREE_WITHDRAWAL_1X',
      title: '1 Retrait Sans Frais (0% Fee)',
      description: 'Supprime les frais réseau WhatsAds sur votre prochain retrait Mobile Money ou bancaire.',
      rewardType: 'fee_waiver',
      costXp: 200,
      valueMinor: 0,
      durationDays: 30,
    },
    {
      id: 'rew_commission_cut_200',
      code: 'COMMISSION_DISCOUNT_2PCT',
      title: 'Réduction Commission -2% (14 jours)',
      description: 'Réduit temporairement la commission plateforme de 200 bps sur vos prochaines campagnes.',
      rewardType: 'commission_discount',
      costXp: 350,
      valueMinor: 200,
      durationDays: 14,
    },
    {
      id: 'rew_wallet_bonus_1000',
      code: 'WALLET_BONUS_1000',
      title: 'Prime Fidélité Wallet (+1 000)',
      description: 'Convertissez vos points XP en bonus crédité directement sur votre solde disponible.',
      rewardType: 'wallet_bonus',
      costXp: 500,
      valueMinor: 1000,
      durationDays: 1,
    },
  ];

  const insertReward = db.prepare(`
    INSERT OR IGNORE INTO community_rewards (
      id, code, title, description, reward_type, cost_xp, value_minor, duration_days, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const rw of defaultRewards) {
    insertReward.run(
      rw.id,
      rw.code,
      rw.title,
      rw.description,
      rw.rewardType,
      rw.costXp,
      rw.valueMinor,
      rw.durationDays,
      now
    );
  }

  const defaultCertifications = [
    {
      id: 'cert_whatsapp_mastery',
      code: 'CERT_WHATSAPP_PRO',
      title: 'Éditeur Certifié WhatsApp & Commerce Local',
      subtitle: 'Maîtrise du Statut WhatsApp, liens trackés et conversion locale',
      description: 'Validez les bonnes pratiques de publication sans spam, insertion du lien WhatsAds et preuve brute WORTH.',
      track: 'local_business',
      passingScore: 75,
      rewardXp: 180,
      questions: [
        {
          id: 'q1',
          prompt: 'Quelle capture d’écran est acceptée par le moteur anti-fraude WhatsAds Proof Intelligence ?',
          options: [
            'Une capture brute originale prise directement sur votre téléphone avec le compteur de vues visible',
            'Une capture recadrée et retouchée sur Canva pour améliorer les couleurs',
            'Une capture envoyée par un ami sur un autre appareil',
          ],
          correctIndex: 0,
        },
        {
          id: 'q2',
          prompt: 'Pourquoi devez-vous toujours utiliser le lien court WhatsAds (/t/...) dans votre publication ?',
          options: [
            'Pour raccourcir visuellement uniquement',
            'Pour mesurer précisément les clics uniques, filtrer les bots et créditer vos gains en temps réel',
            'Pour contourner la limite de caractères de WhatsApp',
          ],
          correctIndex: 1,
        },
        {
          id: 'q3',
          prompt: 'Que faut-il faire pour maintenir un Score de Confiance élevé auprès des annonceurs ?',
          options: [
            'Acheter du trafic automatisé pour gonfler ses clics',
            'Calibrer régulièrement son audience réelle et publier dans les délais convenus',
            'Partager des messages en masse à des contacts non consentants',
          ],
          correctIndex: 1,
        },
        {
          id: 'q4',
          prompt: 'Quel format garantit la meilleure conversion pour un commerçant local sur Statut WhatsApp ?',
          options: [
            'Visuel net + offre claire avec prix/ville + appel à l’action direct vers le lien tracké',
            'Un pavé de texte de 800 mots sans lien',
            'Une image floue sans aucune indication géographique',
          ],
          correctIndex: 0,
        },
      ],
    },
    {
      id: 'cert_multi_social_growth',
      code: 'CERT_SOCIAL_ATTRIBUTION',
      title: 'Expert Attribution TikTok, Instagram & Telegram',
      subtitle: 'Connexion officielle API, transparence des vues et attribution multi-réseaux',
      description: 'Comprenez la différence entre vues API natives, captures consenties et clics/conversions WhatsAds Attribution.',
      track: 'tiktok_attribution',
      passingScore: 75,
      rewardXp: 200,
      questions: [
        {
          id: 'q1',
          prompt: 'Sur Instagram et Telegram sans API connectée, que mesure automatiquement WhatsAds en temps réel ?',
          options: [
            'Uniquement les clics sur le lien WhatsAds, la télémétrie WebView et les conversions',
            'Toutes les vues natives des stories Instagram automatiquement sans capture',
            'Les messages privés lus dans l’application',
          ],
          correctIndex: 0,
        },
        {
          id: 'q2',
          prompt: 'Comment vérifier officiellement un canal Telegram auprès des annonceurs ?',
          options: [
            'En déclarant un chiffre au hasard',
            'Via la vérification Telegram Bot API (@BotFather) pour attester l’existence du canal et ses abonnés',
            'En changeant le nom du canal chaque jour',
          ],
          correctIndex: 1,
        },
        {
          id: 'q3',
          prompt: 'Comment sont facturées les campagnes TikTok CPV/CPM sur WhatsAds ?',
          options: [
            'Sur tous les abonnés totaux du compte même anciens',
            'Uniquement sur les incréments validés par les snapshots API officiels et le moteur anti-fraude',
            'Sans aucune vérification',
          ],
          correctIndex: 1,
        },
        {
          id: 'q4',
          prompt: 'À quoi sert le Kit QR Boutique (O2O) ?',
          options: [
            'À relier les clients d’un point de vente physique au suivi publicitaire et WhatsApp',
            'À remplacer le mot de passe du compte',
            'À supprimer l’historique du portefeuille',
          ],
          correctIndex: 0,
        },
      ],
    },
  ];

  const insertCert = db.prepare(`
    INSERT OR IGNORE INTO community_certifications (
      id, code, title, subtitle, description, track, questions_json, passing_score, reward_xp, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const cert of defaultCertifications) {
    insertCert.run(
      cert.id,
      cert.code,
      cert.title,
      cert.subtitle,
      cert.description,
      cert.track,
      JSON.stringify(cert.questions),
      cert.passingScore,
      cert.rewardXp,
      now
    );
  }

  // 11. Normalisation idempotente des libellés de version historique (WhatsAds V2.3 / V2.0 -> WhatsAds V1)
  db.prepare(
    "UPDATE notifications SET title = REPLACE(title, 'WhatsAds V2.3', 'WhatsAds V1'), body = REPLACE(body, 'WhatsAds V2.3', 'WhatsAds V1') WHERE title LIKE '%V2.3%' OR body LIKE '%V2.3%'"
  ).run();
  db.prepare(
    "UPDATE notifications SET title = REPLACE(title, 'WhatsAds V2.0', 'WhatsAds V1'), body = REPLACE(body, 'WhatsAds V2.0', 'WhatsAds V1') WHERE title LIKE '%V2.0%' OR body LIKE '%V2.0%'"
  ).run();
  db.prepare(
    "UPDATE notifications SET title = REPLACE(title, 'V2.3', 'V1'), body = REPLACE(body, 'V2.3', 'V1') WHERE title LIKE '%V2.3%' OR body LIKE '%V2.3%'"
  ).run();
  db.prepare(
    "UPDATE tips_and_tricks SET title = REPLACE(REPLACE(title, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1'), body_text = REPLACE(REPLACE(body_text, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1') WHERE title LIKE '%V2.%' OR body_text LIKE '%V2.%'"
  ).run();
  db.prepare(
    "UPDATE faq_items SET question = REPLACE(REPLACE(question, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1'), answer = REPLACE(REPLACE(answer, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1') WHERE question LIKE '%V2.%' OR answer LIKE '%V2.%'"
  ).run();
  db.prepare(
    "UPDATE worth_policy_versions SET title = REPLACE(REPLACE(title, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1'), rules_json = REPLACE(REPLACE(rules_json, 'WhatsAds V2.3', 'WhatsAds V1'), 'WhatsAds V2.0', 'WhatsAds V1') WHERE title LIKE '%V2.%' OR rules_json LIKE '%V2.%'"
  ).run();
  db.prepare("UPDATE consents SET policy_type = 'CGU_PRIVACY_V1' WHERE policy_type = 'CGU_PRIVACY_V2_3'").run();
  if (!isSettingAdminCustomized('site_about_hero_image_url')) {
    const currentHeroRow = db
      .prepare("SELECT value FROM system_settings WHERE key = 'site_about_hero_image_url'")
      .get() as { value: string } | undefined;
    const currentHeroVal = String(currentHeroRow?.value || '');
    if (
      !currentHeroRow ||
      !currentHeroVal ||
      currentHeroVal.includes('hero_whatsads_studio') ||
      currentHeroVal.includes('about_genuis_team_1795994640816')
    ) {
      db.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('site_about_hero_image_url', '/src/assets/images/african_corporate_team_1795994884519.jpg', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).run(now);
    }
  }

  // 12. Réconciliation idempotente des portefeuilles avec le Grand Livre (double entrée)
  const reconciledFlag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'ledger_wallets_reconciled_v1'")
    .get() as { value: string } | undefined;
  if (reconciledFlag?.value !== 'true') {
    try {
      const rec = reconcileWalletsWithLedger();
      if (rec.ledgerBalanced) {
        db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('ledger_wallets_reconciled_v1', 'true', ?)
          ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
        `).run(now);
      }
    } catch {
      // Ne bloque pas le démarrage si une migration ultérieure complète les tables
    }
  }

  // 13. Super Administrateur Principal Souverain (asthedio@gmail.com)
  ensurePrimarySuperAdmin(db, now);
}

export function ensurePrimarySuperAdmin(db = getDb(), now = new Date().toISOString()): void {
  const primaryAdminEmail = (process.env.ADMIN_EMAIL?.trim() || 'asthedio@gmail.com').toLowerCase();
  const primaryAdminPassword =
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim() ||
    'WhatsAdsAdmin2026!#Secure@Thedio';

  const existing = db
    .prepare('SELECT id, password_hash, role, status FROM users WHERE LOWER(email) = ?')
    .get(primaryAdminEmail) as { id: string; password_hash: string; role: string; status: string } | undefined;

  if (!existing) {
    const adminId = 'super_admin_asthedio';
    const pwHash = hashPassword(primaryAdminPassword);
    db.prepare(`
      INSERT INTO users (
        id, email, password_hash, role, full_name, country_code, preferred_language,
        email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at
      ) VALUES (?, ?, ?, 'super_admin', 'Directeur Général - Super Admin (Thedio)', 'BJ', 'fr', 1, 0, 0, 'verified', 'active', ?, ?)
    `).run(adminId, primaryAdminEmail, pwHash, now, now);

    db.prepare(`
      INSERT INTO notification_preferences (user_id, updated_at)
      VALUES (?, ?)
      ON CONFLICT(user_id) DO NOTHING
    `).run(adminId, now);

    db.prepare(`
      INSERT INTO consents (id, user_id, policy_type, policy_version, accepted, ip_address, recorded_at)
      VALUES (?, ?, 'cgu_privacy', '2026.1', 1, '127.0.0.1', ?)
      ON CONFLICT(id) DO NOTHING
    `).run(`consent_${adminId}`, adminId, now);

    console.log(`[WhatsAds Admin] Super Admin principal configuré: ${primaryAdminEmail}`);
  } else {
    const isPasswordValid = verifyPassword(primaryAdminPassword, existing.password_hash);
    if (!isPasswordValid || existing.role !== 'super_admin' || existing.status !== 'active') {
      const pwHash = hashPassword(primaryAdminPassword);
      db.prepare(`
        UPDATE users
        SET password_hash = ?, role = 'super_admin', status = 'active', email_verified = 1, kyc_status = 'verified', updated_at = ?
        WHERE id = ?
      `).run(pwHash, now, existing.id);
      console.log(`[WhatsAds Admin] Super Admin principal mis à jour: ${primaryAdminEmail}`);
    }
  }
}
