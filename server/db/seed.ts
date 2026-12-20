import { getDb } from './client.ts';
import { randomUUID } from 'node:crypto';
import { reconcileWalletsWithLedger } from '../modules/finance/ledger.service.ts';
import { DEFAULT_PUBLIC_SITE_CONFIG, isSettingAdminCustomized } from '../modules/site/siteConfig.service.ts';
import { hashPassword, verifyPassword } from '../modules/identity/auth.service.ts';
import { ensureGeniisBridgeClientSeeded } from '../modules/bridge/geniisBridge.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from './sync.service.ts';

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
        role: 'advertiser',
        category: 'general',
        badge: 'Création 3 min',
        title: 'Créez des campagnes performantes en 3 minutes',
        type: 'text',
        url: '',
        body: 'Définissez un ciblage précis par ville et un budget adapté. Testez toujours plusieurs accroches publicitaires pour identifier celle qui convertit le mieux.',
        copyTemplate: null,
      },
      {
        role: 'agency',
        category: 'general',
        badge: 'Multi-clients',
        title: 'Gérez vos clients avec transparence',
        type: 'text',
        url: '',
        body: 'Configurez votre commission d’agence (bps) dans vos paramètres d’organisation pour automatiser la refacturation et le suivi de vos portefeuilles clients.',
        copyTemplate: null,
      },
      {
        role: 'all',
        category: 'toolkit_payments',
        badge: 'Sécurité',
        title: 'Sécurité et double authentification (MFA)',
        type: 'text',
        url: '',
        body: 'Activez la double authentification (MFA) dans votre profil pour sécuriser l’ensemble de vos transactions et retraits de fonds.',
        copyTemplate: null,
      },
    ];
    const insertTip = db.prepare(`
      INSERT INTO tips_and_tricks (id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const t of tips) {
      insertTip.run(randomUUID(), t.role, t.category, t.title, t.badge, t.type, t.url, t.body, t.copyTemplate, now, now);
    }
  }

  // Seed complet du Guide des bonnes pratiques Éditeurs (PDF officiel + ajouts conformes procédures WhatsAds)
  const guideSeedApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v4_seed_publisher_guide_tips_pdf'")
    .get() as { version: string } | undefined;

  if (!guideSeedApplied) {
    const publisherGuideTips: Array<{
      id: string;
      role: string;
      category: string;
      badge: string | null;
      title: string;
      body: string;
      copyTemplate: string | null;
    }> = [
      // 1. Croissance d'audience propre
      {
        id: 'tip_pub_guide_rappel_groupes',
        role: 'publisher',
        category: 'audience_growth',
        badge: '1x / semaine · Sans spam',
        title: 'La « liste de rappel » dans vos groupes WhatsApp',
        body: 'Chaque semaine, publiez un message court et courtois dans 2 ou 3 groupes où vous êtes réellement actif. Rappel essentiel : sur WhatsApp, l’enregistrement mutuel des numéros est indispensable pour que vos contacts puissent voir vos statuts.',
        copyTemplate:
          'Salut la famille, je partage souvent des bons plans, infos utiles et astuces sur mon statut WhatsApp. Si vous voulez voir mes statuts, enregistrez mon numéro et dites-moi "OK" en privé, je vous enregistre en retour !',
      },
      {
        id: 'tip_pub_guide_lien_wa_partout',
        role: 'publisher',
        category: 'audience_growth',
        badge: 'Bio & QR Code',
        title: 'Placez votre lien WhatsApp (wa.me) et QR Code partout',
        body: 'Intégrez votre lien wa.me/... ou votre QR code dans vos biographies TikTok, Instagram et Facebook, ainsi qu’en signature de vos messages importants. Lorsqu’on vous demande votre contact, envoyez directement le lien cliquable plutôt que de dicter le numéro.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_entraide_propre',
        role: 'publisher',
        category: 'audience_growth',
        badge: 'Zéro fausse vue',
        title: 'L’entraide propre entre éditeurs actifs',
        body: 'Ajoutez-vous mutuellement entre éditeurs actifs d’une même ville ou partageant les mêmes centres d’intérêt. Consigne stricte : ajoutez uniquement de vrais contacts actifs, jamais de systèmes artificiels ni de fausses vues.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_reponse_auto_wa_business',
        role: 'publisher',
        category: 'audience_growth',
        badge: 'WhatsApp Business',
        title: 'Configurez un message automatique d’accueil ou d’absence malin',
        body: 'Sur WhatsApp Business (ou via votre réponse automatique), configurez un message d’accueil discret. Conseil d’utilisation : idéal en message d’absence ou en premier accueil lors d’un nouveau contact, sans jamais l’activer à répétition au milieu d’une conversation déjà en cours.',
        copyTemplate: 'Merci de regarder mes statuts pour découvrir plus d’opportunités !',
      },
      {
        id: 'tip_pub_whatsads_sonde_quartier',
        role: 'publisher',
        category: 'audience_growth',
        badge: 'Passeport Geo-Matrix',
        title: 'Certifiez vos quartiers avec la Sonde /c/... (Mes Audiences)',
        body: 'Activez votre Sonde Quartier /c/... dans l’onglet « Mes Audiences » et partagez-la ponctuellement à vos vrais contacts locaux. WhatsAds génère des badges quartiers certifiés (sous K-anonymat) qui vous rendent prioritaire sur les campagnes géolocalisées.',
        copyTemplate: null,
      },

      // 2. Engagement & Visibilité des statuts
      {
        id: 'tip_pub_guide_regle_3_pour_1',
        role: 'publisher',
        category: 'engagement',
        badge: 'Règle du 3 pour 1',
        title: 'Évitez le « mur de publicités » : appliquez la règle du 3 pour 1',
        body: 'Si vous ne publiez que des campagnes sponsorisées, vos contacts finiront par ignorer ou masquer vos statuts. Gardez un statut vivant avec la règle du 3 pour 1 : 3 statuts naturels (vie quotidienne, humour, astuce, question) pour 1 statut sponsorisé.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_heures_forte_audience',
        role: 'publisher',
        category: 'engagement',
        badge: '7h30–9h · 12h30–14h · 19h30–22h',
        title: 'Publiez aux heures de forte audience',
        body: 'Pour maximiser vos vues réelles dès la première heure, privilégiez les créneaux 7h30–9h (réveil et trajets), 12h30–14h (pause de midi) et 19h30–22h (détente en soirée).',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_creer_interaction',
        role: 'publisher',
        category: 'engagement',
        badge: 'Algorithme Statuts',
        title: 'Créez de l’interaction avec des questions et sondages',
        body: 'Ajoutez régulièrement une question simple ou un mini-sondage sur vos statuts personnels (« Team matin ou team nuit ? », « Quel est le meilleur spot de la ville ? »). Plus vos contacts répondent, plus WhatsApp place vos statuts en tête de leur liste.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_introduire_contexte',
        role: 'publisher',
        category: 'engagement',
        badge: 'Enchaînement naturel',
        title: 'Introduisez l’annonce avec un statut de contexte',
        body: 'Publiez un statut naturel ou une accroche utile juste avant une campagne sponsorisée ; les contacts qui ouvrent votre premier statut enchaînent naturellement sur la publicité suivante.',
        copyTemplate: null,
      },

      // 3. Validation, Preuves & Règles d'or
      {
        id: 'tip_pub_guide_captures_non_retouchees',
        role: 'publisher',
        category: 'validation_rules',
        badge: 'Anti-fraude & OCR',
        title: 'Ne retouchez jamais vos captures d’écran',
        body: 'Envoyez toujours une capture nette et originale : sans filtre, sans recadrage sur le compteur de vues et sans modification du visuel officiel. Des preuves intactes garantissent une validation rapide par l’OCR et l’équipe de contrôle.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_guide_statut_jusqu_au_bout',
        role: 'publisher',
        category: 'validation_rules',
        badge: 'Cycle 20h–24h',
        title: 'Laissez le statut actif jusqu’au bout du cycle (20h–24h)',
        body: 'Ne supprimez pas et ne masquez pas une campagne en cours avant la fin de sa durée prévue (20h à 24h pour un Statut WhatsApp) : laissez-la suivre son cycle complet pour que les vues et les clics /t/... s’accumulent normalement.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_whatsads_anti_vpn_authenticite',
        role: 'publisher',
        category: 'validation_rules',
        badge: 'Bouclier Anti-VPN',
        title: 'Zéro VPN, zéro proxy et zéro auto-clic sur vos liens /t/...',
        body: 'Ne testez jamais vos liens de suivi en cliquant en boucle et n’utilisez pas de VPN/proxy pendant vos diffusions. WhatsAds filtre automatiquement tout trafic artificiel à 0 F et protège votre Trust Score lorsque votre audience est 100 % authentique.',
        copyTemplate: null,
      },

      // 4. Maîtrise Multi-Canaux (TikTok & YouTube)
      {
        id: 'tip_pub_whatsads_tiktok_checklist',
        role: 'publisher',
        category: 'multichannel',
        badge: 'TikTok Relais & UGC',
        title: 'TikTok sans oubli : lien /t/... en Bio + 1er commentaire épinglé',
        body: 'Les liens n’étant pas cliquables dans les légendes TikTok, placez le lien /t/... dans votre Bio TikTok, ajoutez le Sticker PNG si demandé et épinglez manuellement votre code unique en 1er commentaire (Appui long → Épingler). En mode Brief UGC avec pré-validation, soumettez votre Brouillon 24h avant de publier.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_whatsads_youtube_regles',
        role: 'publisher',
        category: 'multichannel',
        badge: 'YouTube ≥ 30s & Verrou 30j',
        title: 'YouTube Power-Boost : règle des 30 secondes et maintien 30 jours',
        body: 'Chaque vue YouTube exige au moins 30 secondes de visionnage réel. De plus, un verrou anti-désabonnement de 30 jours s’applique : tout désabonnement ou retrait de like avant 30 jours entraîne une reprise du gain et un malus de -15 pts sur le score de confiance.',
        copyTemplate: null,
      },
      {
        id: 'tip_pub_whatsads_canaux_actifs',
        role: 'publisher',
        category: 'multichannel',
        badge: 'Multi-Canaux',
        title: 'Connectez tous vos canaux réels pour recevoir plus de campagnes',
        body: 'Règle WhatsAds : 0 canal activé = 0 annonce reçue sur ce canal. Ajoutez vos canaux vérifiés (Statut WhatsApp, Chaîne WhatsApp, TikTok, Instagram, Facebook, Telegram, YouTube) dans l’onglet Canaux pour débloquer toutes les campagnes disponibles.',
        copyTemplate: null,
      },

      // 5. Boîte à outils & Paiements Éditeur
      {
        id: 'tip_pub_guide_message_express_6_astuces',
        role: 'publisher',
        category: 'toolkit_payments',
        badge: 'Kit Groupe Prêt à Copier',
        title: 'Message express (6 astuces) prêt à copier-coller pour groupe d’éditeurs',
        body: 'Partagez ce récapitulatif complet dans votre communauté ou votre groupe d’entraide entre éditeurs pour aider tout le monde à obtenir des vues réelles et des validations rapides.',
        copyTemplate: `6 astuces express pour booster vos vues WhatsApp (et vos gains WhatsAds) :

1. Enregistrement mutuel : Demandez à vos contacts d'enregistrer votre numéro pour voir vos statuts, et enregistrez les leurs en retour.
2. 3 statuts naturels pour 1 pub : Gardez votre statut vivant (humour, quotidien, bons plans) pour que vos contacts ne zappent pas vos publications.
3. Les bons horaires : Publiez de préférence entre 7h30–9h, 12h30–14h et 19h30–22h.
4. Créez de l'interaction : Posez des questions simples ou lancez des sondages sur vos statuts perso pour rester en haut de la liste.
5. Message d'absence malin : Configurez en réponse automatique sur WhatsApp Business : « Merci de regarder mes statuts pour découvrir plus d'opportunités ! »
6. Preuves propres : Envoyez des captures nettes, sans retouche ni montage, et laissez le statut actif pendant toute la durée prévue.

Plus votre statut est vivant et suivi, plus vous cumulez de vues réelles et régulières !`,
      },
      {
        id: 'tip_pub_whatsads_retrait_pin_pioneer',
        role: 'publisher',
        category: 'toolkit_payments',
        badge: 'PIN 4 chiffres · Pioneer',
        title: 'Retraits rapides : Code PIN financier et seuil Pioneer 500 FCFA',
        body: 'Configurez votre Code PIN financier à 4 chiffres dans votre profil (sans aucun SMS payant) pour valider vos retraits Mobile Money en toute sécurité, dès 500 FCFA (compte Pioneer) ou 2 500 FCFA (Standard).',
        copyTemplate: null,
      },
    ];

    const upsertGuideTip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    for (const tip of publisherGuideTips) {
      upsertGuideTip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    // Classer l'éventuelle ancienne astuce générique éditeur si elle existe encore
    db.prepare(
      "UPDATE tips_and_tricks SET category = 'engagement', badge_label = COALESCE(badge_label, 'Heures clés') WHERE target_role = 'publisher' AND category = 'general'"
    ).run();

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v4_seed_publisher_guide_tips_pdf', ?)"
    ).run(now);
  }

  // Seed complet du Guide des bonnes pratiques Annonceurs (PDF officiel + ajouts conformes procédures WhatsAds)
  const advertiserGuideSeedApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v5_seed_advertiser_guide_tips_pdf'")
    .get() as { version: string } | undefined;

  if (!advertiserGuideSeedApplied) {
    const advertiserGuideTips: Array<{
      id: string;
      role: string;
      category: string;
      badge: string | null;
      title: string;
      body: string;
      copyTemplate: string | null;
    }> = [
      // 1. Offre & Création Visuelle 9:16
      {
        id: 'tip_adv_guide_prix_avantage_clair',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Accroche concrète',
        title: 'Affichez un prix ou un avantage clair dès la 1re seconde',
        body: 'Sur un statut WhatsApp qui ne reste que quelques secondes à l’écran, les messages vagues (« Découvrez nos nouveaux arrivages ») convertissent peu. Privilégiez une offre immédiate et chiffrée : « -20 % aujourd’hui uniquement », « Livraison gratuite à Cotonou/Calavi » ou « Pack complet à 5 000 FCFA ».',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_un_message_une_action',
        role: 'advertiser',
        category: 'offer_creative',
        badge: '1 Message = 1 Action',
        title: 'Un seul message, une seule action sur votre visuel',
        body: 'Ne surchargez jamais votre affiche de texte. Mettez en avant le bénéfice principal en gros caractères, le prix exact, et un appel à l’action direct (« Cliquez sur le lien pour commander sur WhatsApp »).',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_visuel_vertical_9_16',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Format 9:16 Mobile',
        title: 'Utilisez un visuel net et vertical (format 9:16)',
        body: 'Évitez les flyers trop chargés conçus pour l’impression papier : un visuel vertical 9:16, lumineux, aéré et pensé pour l’écran de téléphone retient beaucoup mieux l’attention et augmente votre taux de clic.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_whatsads_brief_ugc_brouillon_24h',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Brief UGC · Brouillon 24h',
        title: 'Pas de vidéo montée ? Lancez un Brief Créateur (UGC) avec pré-validation 24h',
        body: 'En mode TikTok Brief Créateur, envoyez simplement vos photos produit et votre Storyboard en 3 scènes. Activez le sas « Pré-validation Brouillon 24h » pour approuver la vidéo privée du créateur avant qu’elle ne soit publiée publiquement.',
        copyTemplate: null,
      },

      // 2. Conversion WhatsApp & Suivi Prospects
      {
        id: 'tip_adv_guide_message_prerempli_wa',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: 'Pont WhatsApp Pré-rempli',
        title: 'Configurez un message pré-rempli WhatsApp malin',
        body: 'Configurez votre lien WhatsApp de destination avec un texte d’accueil déjà prêt pour que le prospect n’ait plus qu’à appuyer sur Envoyer. Sur WhatsAds, le Pont WhatsApp inclut automatiquement le code créateur pour tracer d’où vient chaque client.',
        copyTemplate: 'Bonjour, j’ai vu votre offre sur statut WhatsApp et je suis intéressé(e) par...',
      },
      {
        id: 'tip_adv_guide_repondre_moins_5_min',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: 'Réactivité < 5 min',
        title: 'Répondez aux prospects en moins de 5 minutes',
        body: 'Un prospect qui clique depuis le statut d’un proche est « chaud » à l’instant T. S’il attend 2 heures une réponse sur WhatsApp, il passe à autre chose : organisez votre accueil pour répondre dès les 5 premières minutes.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_reponses_rapides_catalogue',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: 'Conclure en 3 messages',
        title: 'Préparez vos réponses rapides et votre catalogue WhatsApp Business',
        body: 'Préparez à l’avance vos photos produits, tarifs, zones et délais de livraison ainsi que vos moyens de paiement Mobile Money pour conclure la vente en 3 messages maximum.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_whatsads_plus_un_client_tiktok',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: 'Attribution +1 client',
        title: 'Attribuez vos ventes TikTok en 1 clic via « +1 client »',
        body: 'Lorsqu’un acheteur vous contacte en citant le code épinglé en 1er commentaire TikTok (ex. WA-7K2M), cliquez sur « +1 client » sur ce code dans votre campagne pour enregistrer la conversion réelle et suivre vos créateurs les plus rentables.',
        copyTemplate: null,
      },

      // 3. Paramétrage Campagne, A/B Testing & Ciblage
      {
        id: 'tip_adv_guide_ab_testing_80_20',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'A/B Testing 80/20',
        title: 'Testez 2 visuels différents (A/B Testing automatique 80 %)',
        body: 'Lancez deux variantes d’accroche ou de visuel sur une même campagne : WhatsAds évalue les signaux positifs et bascule automatiquement jusqu’à 80 % du trafic/budget sur la variante la plus performante.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_adapter_modele_facturation',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'CPV / Forfait vs CPC / CPA',
        title: 'Adaptez le modèle de facturation à votre objectif commercial',
        body: 'Choisissez CPV ou Forfait 24h pour faire connaître votre marque, un événement ou une boutique locale dans un quartier précis. Choisissez CPC (au clic) ou CPL/CPA (prospect ou vente) si vous avez un site web, un catalogue ou un tunnel WhatsApp et souhaitez payer uniquement au résultat vérifié.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_fin_semaine_paie',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'Ven–Dim & Jours de paie',
        title: 'Diffusez en fin de semaine ou en début de mois',
        body: 'Les jours de paie et les week-ends (vendredi–dimanche) génèrent généralement un taux d’achat nettement plus élevé sur les produits du quotidien (mode, beauté, restauration, high-tech).',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_whatsads_geomatrix_pays_xy',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'Geo-Matrix · Pays X/Y',
        title: 'Ciblez par quartiers certifiés ou diffusez à l’international dans votre devise',
        body: 'Utilisez le ciblage Geo-Matrix pour toucher les quartiers clés autour de votre boutique (ou rayon drive-to-store), ou ciblez un autre pays (Pays Y) tout en réglant vos campagnes dans votre devise locale habituelle (Pays X).',
        copyTemplate: null,
      },

      // 4. Séquestre, Preuves & Kit Express
      {
        id: 'tip_adv_whatsads_sequestre_arret_1_clic',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Séquestre #ESC · 0 F frais',
        title: 'Budget protégé sous séquestre #ESC & Arrêt en 1 clic sans frais',
        body: 'Votre budget est sécurisé sous séquestre pendant toute la diffusion. Si vous stoppez une campagne active en 1 clic, la part non engagée revient immédiatement sur votre solde disponible sans aucun frais d’annulation.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_whatsads_bouclier_antivpn_p1_p4',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Anti-VPN 0 F · Mesure P1–P4',
        title: 'Zéro franc facturé sur les bots/VPN et transparence P1–P4',
        body: 'Chaque clic VPN, bot ou doublon est filtré avant facturation (0 F CFA débité) et archivé dans votre suivi. De plus, en TikTok CPV/CPM, aucune facturation aux vues ne se déclenche sous 1 000 vues documentées, et vos mesures P1 à P4 restent strictement séparées.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_guide_kit_express_5_astuces',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Kit Express 5 Astuces',
        title: 'Mémo express Annonceur (5 astuces pour multiplier vos clients)',
        body: 'Retrouvez ou partagez à votre équipe commerciale les 5 réflexes essentiels avant chaque lancement de campagne sur WhatsAds.',
        copyTemplate: `5 astuces simples pour multiplier vos clients avec vos campagnes WhatsAds :

1. Soyez direct sur le visuel : Mettez en avant un prix clair, une promo ou un avantage immédiat (évitez les affiches trop chargées de texte).
2. Un appel à l'action précis : Indiquez clairement quoi faire (« Cliquez sur le lien pour commander maintenant »).
3. Message pré-rempli WhatsApp : Utilisez un lien avec texte d'accueil automatique pour que le client n'ait plus qu'à envoyer son message.
4. Réactivité express : Répondez dans les 5 premières minutes aux messages entrants pour conclure un maximum de ventes.
5. Testez 2 visuels : Comparez deux accroches sur votre campagne pour laisser l'algorithme WhatsAds privilégier celle qui attire le plus de vrais prospects.

Sur WhatsAds, vos vues et clics sont vérifiés : plus votre offre est claire et réactive, plus votre retour sur investissement explose !`,
      },
    ];

    const upsertAdvTip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    for (const tip of advertiserGuideTips) {
      upsertAdvTip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    // Classer l'éventuelle ancienne astuce générique annonceur si elle est encore en 'general'
    db.prepare(
      "UPDATE tips_and_tricks SET category = 'campaign_setup', badge_label = COALESCE(badge_label, 'Création 3 min') WHERE target_role = 'advertiser' AND category = 'general'"
    ).run();

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v5_seed_advertiser_guide_tips_pdf', ?)"
    ).run(now);
  }

  // Seed complet du Guide des bonnes pratiques Agences & CM (PDF officiel + ajouts conformes procédures WhatsAds)
  const agencyGuideSeedApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v6_seed_agency_guide_tips_pdf'")
    .get() as { version: string } | undefined;

  if (!agencyGuideSeedApplied) {
    const agencyGuideTips: Array<{
      id: string;
      role: string;
      category: string;
      badge: string | null;
      title: string;
      body: string;
      copyTemplate: string | null;
    }> = [
      // 1. Preuve, Anti-Fraude & ROI Client
      {
        id: 'tip_ag_guide_rapports_antifraude_roi',
        role: 'agency',
        category: 'agency_roi',
        badge: 'Argument ROI · Preuves',
        title: 'Vendez de la preuve et du ROI avec les rapports anti-fraude',
        body: 'Lors de vos bilans clients, mettez en avant les clics bots/VPN bloqués, les preuves vérifiées P1–P4 et le séquestre #ESC : c’est l’argument le plus fort pour rassurer les entreprises exigeantes sur la publicité locale.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_offre_test_montee_puissance',
        role: 'agency',
        category: 'agency_roi',
        badge: 'Test → Forfait mensuel',
        title: 'Proposez une offre « Test + Montée en puissance » aux clients frileux',
        body: 'Faites démarrer un nouveau client avec un petit budget test ciblé sur un quartier ou un objectif découverte, puis basculez vers un budget mensuel récurrent dès l’arrivée des premiers leads/messages WhatsApp.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_tunnel_whatsapp_prerempli',
        role: 'agency',
        category: 'agency_roi',
        badge: 'Tunnel & Capture',
        title: 'Couplez les statuts WhatsApp avec un tunnel ou message pré-rempli',
        body: 'Envoyez le trafic de vos clients vers une page de capture, un catalogue WhatsApp ou un lien avec message pré-rempli plutôt que vers une page d’accueil générique, afin de mesurer précisément ce qui génère des contacts.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_whatsads_cockpit_spectateurs_sans_marge',
        role: 'agency',
        category: 'agency_roi',
        badge: 'Cockpit Spectateurs · 0 F fraude',
        title: 'Prouvez « 100 % fraude bloquée à 0 F » via le Cockpit Spectateurs & Rapports publics',
        body: 'Ouvrez l’onglet Spectateurs & Trafic ou isolez la Carte des Visites pour un client donné : vous démontrez chaque interaction bloquée (VPN/bot/doublon) à 0 F CFA, tout en partageant un rapport public certifié qui n’expose jamais vos honoraires.',
        copyTemplate: null,
      },

      // 2. Gestion Multi-Clients & Performance
      {
        id: 'tip_ag_guide_plafond_budget_sous_client',
        role: 'agency',
        category: 'agency_ops',
        badge: 'Plafond budget_cap_minor',
        title: 'Fixez un plafond budgétaire par sous-client pour éviter tout dépassement',
        body: 'Définissez un plafond mensuel (budget_cap_minor) sur chaque dossier client : WhatsAds cloisonne les budgets entre marques gérées en parallèle et déclenche automatiquement une alerte à 80 % et 100 % du seuil.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_ab_testing_systematique',
        role: 'agency',
        category: 'agency_ops',
        badge: 'A/B Testing 80/20',
        title: 'Lancez systématiquement 2 variantes (A/B Testing) sur les campagnes clés',
        body: 'Testez deux accroches ou deux visuels (par exemple promotion chiffrée vs bénéfice/urgence) et laissez WhatsAds orienter automatiquement la majorité du budget vers la variante la plus performante.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_capi_postback_s2s',
        role: 'agency',
        category: 'agency_ops',
        badge: 'CAPI Server-to-Server',
        title: 'Branchez le suivi CAPI / Postback dès que le client a un site ou un tunnel',
        body: 'Activez le postback Server-to-Server (CAPI) pour remonter de manière fiable chaque lead et conversion vérifiée sans dépendre uniquement des approximations de navigation.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_whatsads_oauth_cloisonne_ugc_24h',
        role: 'agency',
        category: 'agency_ops',
        badge: 'OAuth cloisonné · UGC 24h',
        title: 'Cloisonnez vos mandats OAuth par client et sécurisez les Briefs UGC (Brouillon 24h)',
        body: 'Connectez séparément les comptes TikTok, YouTube ou Instagram de chaque client sans jamais mélanger jetons ni statistiques. En Brief Créateur UGC, activez la Pré-validation Brouillon 24h et validez les ventes via « +1 client ».',
        copyTemplate: null,
      },

      // 3. Marge Agence, Marque Blanche & Facturation
      {
        id: 'tip_ag_guide_pack_mensuel_cm',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Pack Récurrent CM',
        title: 'Intégrez WhatsAds dans vos packs mensuels de Community Management',
        body: 'Au lieu de facturer uniquement la création de visuels et la publication sur les pages sociales, proposez un pack « Visibilité locale & prospection directe » incluant des campagnes statuts/créateurs gérées via WhatsAds.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_portail_marque_blanche',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Marque Blanche & PDF',
        title: 'Utilisez les bilans et le portail en marque blanche pour valoriser l’agence',
        body: 'Présentez le suivi et les rapports PDF sous l’identité de votre agence pour renforcer votre positionnement professionnel auprès de vos clients (écoles, restaurants, boutiques, immobilier, événements).',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_guide_synchroniser_temps_forts',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Temps forts clients',
        title: 'Synchronisez les campagnes avec les temps forts commerciaux des clients',
        body: 'Lancements de collection, promotions de fin de mois, portes ouvertes, billetteries ou inscriptions : concentrez l’effort publicitaire exactement au moment où le client est prêt à encaisser.',
        copyTemplate: null,
      },
      {
        id: 'tip_ag_whatsads_honoraires_bps_factures',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Honoraires bps & Factures',
        title: 'Automatisez vos honoraires (bps) et factures Proforma / Mensuelles groupées',
        body: 'Configurez votre commission d’agence (bps) dans vos paramètres organisation ou par client pour générer automatiquement des factures proforma et mensuelles groupées sans passer des heures sur des tableaux manuels.',
        copyTemplate: null,
      },

      // 4. Kit Prospection Agence & CM
      {
        id: 'tip_ag_guide_kit_prospection_5_astuces',
        role: 'agency',
        category: 'agency_kit',
        badge: 'Kit Prospection Prêt à Copier',
        title: 'Message prêt à copier-coller : 5 astuces pour les agences & Community Managers',
        body: 'Utilisez ce message synthétique pour former vos équipes ou présenter votre offre d’accompagnement visibilité locale à des agences partenaires et Community Managers.',
        copyTemplate: `5 astuces pour les agences & Community Managers sur WhatsAds :

1. Portail en marque blanche : Suivez et présentez les campagnes de vos clients sous votre propre identité, avec des bilans clairs et un plafond budgétaire par client.
2. A/B testing systématique : Testez 2 visuels ou accroches sur une même campagne pour concentrer l'allocation sur ce qui performe le mieux.
3. Preuve & anti-fraude : Rassurez vos clients exigeants grâce au séquestre, au suivi des clics/vues et aux rapports détaillés.
4. Lien d'action direct : Envoyez vos prospects vers un WhatsApp avec message pré-rempli ou vers un suivi CAPI pour mesurer les vrais contacts et conversions.
5. Pack mensuel rentable : Ajoutez la diffusion locale vérifiée à vos offres de gestion de réseaux sociaux pour augmenter votre valeur perçue et votre récurrence.

Idéal pour les agences et CM qui veulent des résultats traçables sans passer des heures sur des tableaux manuels.`,
      },
    ];

    const upsertAgencyTip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    for (const tip of agencyGuideTips) {
      upsertAgencyTip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    // Classer l'éventuelle ancienne astuce générique agence si elle est encore en 'general'
    db.prepare(
      "UPDATE tips_and_tricks SET category = 'agency_margin', badge_label = COALESCE(badge_label, 'Multi-clients') WHERE target_role = 'agency' AND category = 'general'"
    ).run();

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v6_seed_agency_guide_tips_pdf', ?)"
    ).run(now);
  }

  // Seed des 14 astuces et bonnes pratiques Studio Créa pour les Annonceurs (Moteur Interne Local & IA)
  const studioCreaTipsApplied = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v7_seed_advertiser_studio_crea_tips'")
    .get() as { version: string } | undefined;

  if (!studioCreaTipsApplied) {
    const studioCreaTips: Array<{
      id: string;
      role: string;
      category: string;
      badge: string | null;
      title: string;
      body: string;
      copyTemplate: string | null;
    }> = [
      {
        id: 'tip_adv_studiocrea_local_vs_flux',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Retouche · Local vs IA',
        title: 'Retouche & Décor : choisissez Local pour la vitesse (0 coût API) ou IA FLUX pour la créativité',
        body: 'Dans l’onglet Retouche & Décor (Shoot Studio, Détourage, Retouche HD), utilisez le Système Interne (Local) pour un détourage et des retouches rapides à coût minimal sans altérer un pixel, ou basculez vers le Moteur IA FLUX lorsque vous voulez un décor photoréaliste inédit avec ombres et lumière harmonisées.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_zero_loss_brushes',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Pinceaux Zéro-Perte',
        title: 'Protégez bijoux, anses et étiquettes grâce aux Pinceaux Vert / Rouge Zéro-Perte',
        body: 'Avant de valider un détourage, encadrez votre article avec Cible Sujet puis passez le Pinceau Vert (Protéger, 0 crédit) sur les zones fines (anses, flacons transparents, logos) et le Pinceau Rouge (Effacer) sur les résidus. Vérifiez ensuite l’aperçu en direct sur damier, fond noir ou décor final et activez l’Anti-Halo.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_prompt_templates_copy',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Prompt · 2 modèles',
        title: 'Rédigez un prompt Studio Créa qui vend en 4 éléments (ou laissez Gemini l’optimiser)',
        body: 'Un bon prompt publicitaire précise toujours : 1) le produit exact, 2) l’ambiance/décor réel, 3) l’éclairage, 4) le cadrage vertical 9:16 avec zone haute libre pour votre prix. Utilisez l’Optimiseur de prompt interne gratuit ou l’IA Gemini Flash Lite pour structurer votre idée en 1 clic.',
        copyTemplate: `Modèle 1 — E-commerce Produit Luxe / Beauté :
« Flacon de sérum doré posé sur du travertin chaud sous une lumière matinale douce, quelques gouttes d'eau fraîches autour, arrière-plan épuré légèrement flouté (bokeh), cadrage vertical 9:16 avec large espace libre en haut pour afficher le prix promotionnel, style photo publicitaire haute netteté. »

Modèle 2 — Restauration / Offre Flash Locale :
« Assiette généreuse de grillades croustillantes fumantes sur table en bois sombre, éclairage chaleureux de restaurant, boisson fraîche à côté, prise de vue appétissante à 45 degrés, format vertical 9:16 pour Statut WhatsApp avec haut dégagé pour titre promo et appel à l'action. »`,
      },
      {
        id: 'tip_adv_studiocrea_mannequinat_mise_en_scene',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Mannequinat · Local/IA',
        title: 'Mettez votre produit en situation (Mannequinat) pour déclencher l’envie d’acheter',
        body: 'Un vêtement, un sac ou un accessoire convertit beaucoup mieux lorsqu’il est porté ou tenu en situation réelle. Utilisez l’onglet Mannequinat (Local ONNX + décor ou IA FLUX) en activant la préservation des pixels de votre article afin que le client reconnaisse exactement votre modèle et ses couleurs.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_templates_7couleurs_remix',
        role: 'advertiser',
        category: 'offer_creative',
        badge: '7 Couleurs & Remix A/B',
        title: 'Verrouillez vos 7 couleurs de marque et créez 2 variantes pour l’A/B Testing 80/20',
        body: 'Dans Templates & Remix, personnalisez les 7 couleurs maîtresses (fond haut/bas, cartes, bouton CTA, texte, titres, bordures) aux couleurs exactes de votre entreprise. Dupliquez ensuite la création en 2 variantes (ex. fond clair vs fond sombre ou accroche promo différente) pour laisser WhatsAds allouer 80 % au visuel gagnant.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_catalogue_qr_panier',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: 'Catalogue QR 2–6 articles',
        title: 'Doublez votre panier moyen avec une planche Catalogue QR (2 à 6 produits)',
        body: 'Au lieu de promouvoir un seul article sur un Statut WhatsApp ou un post, composez une planche Catalogue QR (Grille Verre, Bento ou Menu Gourmet) regroupant 2 à 6 best-sellers avec leur prix local exact et un QR Code pointant directement vers votre Pont WhatsApp ou votre lien traçable /t/....',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_video_3_vitesses',
        role: 'advertiser',
        category: 'offer_creative',
        badge: 'Vidéo 2.5D / Story / Wan',
        title: 'Choisissez la bonne vitesse vidéo : 2.5D HD, Storyboard 3 plans ou IA Wan 2.1',
        body: '• Vidéo 2.5D HD : idéale pour lancer vite une promo flash depuis une photo produit (incluse en illimité dans l’abonnement Pro). • Storyboard 3 scènes : parfait pour raconter une offre étape par étape (Problème → Solution → Offre). • Wan 2.1 (3s–15s) : réservé aux spots cinématiques à fort impact, avec remboursement automatique des crédits si la génération échoue.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_audio_voix_off_micro',
        role: 'advertiser',
        category: 'whatsapp_conversion',
        badge: '646+ Musiques & Voix Off',
        title: 'Enregistrez votre Voix Off au micro (0 crédit) sur l’une des 646+ musiques libres de droits',
        body: 'Une voix humaine authentique qui annonce clairement le prix, le quartier de livraison et la garantie rassure instantanément sur WhatsApp et TikTok. Enregistrez gratuitement votre Voix Off au micro (0 crédit) par-dessus une instrumentale du catalogue 646+ pistes sans droits d’auteur, ou générez une voix TTS IA multilingue.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_audio_regle_non_autonome',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'Audio mixé en Vidéo',
        title: 'Mixez toujours votre piste audio dans une Vidéo 2.5D ou un Storyboard avant diffusion',
        body: 'Pour garantir un impact maximal et respecter la politique des plateformes, aucune piste audio seule ne peut être lancée en campagne ni téléchargée isolément : sélectionnez votre visuel dans Studio Créa et mixez votre musique ou voix off dans une Vidéo 2.5D MP4 prête à diffuser.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_multi_ratios_canaux',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'Multi-Formats 9:16–16:9',
        title: 'Exportez chaque création au ratio exact de votre canal (zéro visuel coupé)',
        body: 'Recadrez vos créations dans Studio Créa selon le canal ciblé : 9:16 plein écran pour Statut WhatsApp et TikTok, 4:5 ou 1:1 pour Instagram/Facebook, et 16:9 pour YouTube Power-Boost. Des dimensions exactes évitent tout recadrage automatique disgracieux chez vos éditeurs.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_liaison_campagne_obligatoire',
        role: 'advertiser',
        category: 'campaign_setup',
        badge: 'Liaison Brouillon / Campagne',
        title: 'Rattachez chaque session Studio Créa à un brouillon pour injecter vos médias en 1 clic',
        body: 'Studio Créa relie automatiquement chaque création à votre campagne ou à un brouillon dédié : dès qu’un visuel ou une vidéo est prêt, cliquez sur « Utiliser dans la campagne » pour remplir directement votre créateur de campagne sans perte de qualité ni ré-import manuel.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_packs_vs_pro_cashback',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Packs, Pro 50% & Cashback',
        title: 'Maîtrisez votre budget Studio Créa : Essai gratuit, Packs permanents, Pro (report 50 %) & Cashback',
        body: 'Profitez du 1er déblocage gratuit après vérification OTP, privilégiez les Packs (1/10/50 crédits sans expiration) pour un usage ponctuel, ou passez en abonnement mensuel Pro pour débloquer Vidéo 2.5D + Audio illimités avec report de 50 % des crédits non utilisés. Bonus : chaque campagne lancée au seuil requis vous crédite automatiquement du cashback !',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_filigrane_download_1x',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Filigrane & Téléchargement 1×',
        title: 'Comprenez le filigrane et le téléchargement HD unique (1×) après publication',
        body: 'Le déblocage par crédit retire le filigrane pour diffuser votre média en toute liberté sur WhatsAds. Pour protéger les créations contre le détournement hors plateforme, le téléchargement HD externe (1 fois pour l’image, 1 fois pour la vidéo) se débloque uniquement après approbation de la campagne et publication par au moins un éditeur.',
        copyTemplate: null,
      },
      {
        id: 'tip_adv_studiocrea_retention_30j_brief_script',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Rétention 30j · Script 3 plans',
        title: 'Lancez vos médias sous 30 jours et structurez vos Storyboards / Voix Off en 3 temps',
        body: 'Les fichiers lourds non rattachés à une campagne active sont purgés des serveurs après 30 jours (les vignettes d’historique restent visibles). Avant de générer un Storyboard ou une Voix Off, copiez cette trame éprouvée en 3 séquences de 5 secondes pour maximiser vos messages WhatsApp.',
        copyTemplate: `Trame Storyboard & Voix Off Studio Créa (15 secondes qui convertissent) :

• Plan 1 (0–5s · Accroche visuelle + Problème) : « Vous cherchez [Nom du produit] authentique livré dès aujourd'hui sans mauvaise surprise ? »
• Plan 2 (5–10s · Démonstration Produit + Bénéfice) : « Voici notre [Modèle/Pack] garanti qualité, disponible maintenant à [Prix exact] avec [Bonus / Livraison]. »
• Plan 3 (10–15s · Urgence + Appel à l'action WhatsApp) : « Stock limité cette semaine ! Cliquez sur le lien ci-dessous ou scannez le QR Code pour commander sur WhatsApp en 1 clic. »`,
      },
    ];

    const upsertStudioCreaTip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `);
    for (const tip of studioCreaTips) {
      upsertStudioCreaTip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v7_seed_advertiser_studio_crea_tips', ?)"
    ).run(now);
  }

  // 5e. Seed Web Ads, Smart Links, App SDK, Geo-Matrix Pro, Anti-Bot & IP RBAC tips (Publisher / Advertiser / Agency)
  const webTipsMigration = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v8_seed_web_geomatrix_smartlinks_tips'")
    .get() as { version: string } | undefined;

  if (!webTipsMigration) {
    const webEcosystemTips = [
      // PUBLISHER TIPS
      {
        id: 'tip-pub-web-zero-cls-brand-safety',
        role: 'publisher',
        category: 'monetization',
        badge: 'Sites Web · Zero-CLS',
        title: 'Monétisez vos sites sans ralentir le SEO grâce à /whatsads.js (< 4 Ko) & Brand Safety',
        body: 'Intégrez le script asynchrone /whatsads.js et /whatsads-consent.js sur WordPress, Shopify ou React : zéro saut de mise en page (Zero-CLS). Activez les filtres Brand Safety (formats Image/Vidéo/Audio/Natif, blocage +18/concurrents/crypto) pour garder une audience fidèle et monter vers le palier Certifié puis Premium.',
        copyTemplate: `Astuce Monétisation Web WhatsAds :
• Ajoutez vos sites dans « Sites Web → Sites, Filtres & Emplacements »
• Copiez le script < 4 Ko + le bandeau consentement (/whatsads-consent.js)
• Bloquez les thématiques sensibles pour préserver la confiance de vos lecteurs
• Vos gains Web arrivent automatiquement dans l'onglet « Gains » (canal Sites Web & QR) !`,
      },
      {
        id: 'tip-pub-web-antibot-strikes',
        role: 'publisher',
        category: 'compliance',
        badge: 'Anti-Bot · 0 payé',
        title: 'Protégez votre compte : évitez les échanges de clics, VPN et autosurfs (0 payé)',
        body: 'Le bouclier anti-bot WhatsAds analyse l’User-Agent, le VPN/proxy, les fuites WebRTC, le fuseau horaire et la latence. Tout trafic artificiel est payé 0 et déclenche des strikes automatiques (avertissement → gel des gains → suspension). Privilégiez toujours le trafic organique et les emplacements au-dessus de la ligne de flottaison pour maximiser votre eCPM.',
        copyTemplate: `Règle d'or Éditeur Web :
Ne partagez jamais vos bannières dans des groupes d'échange de clics. Un trafic naturel vérifié débloque un meilleur eCPM, des Direct Deals rémunérateurs et le palier Premium sans risque de gel !`,
      },
      {
        id: 'tip-pub-web-direct-deals-sdk',
        role: 'publisher',
        category: 'earnings_boost',
        badge: 'Direct Deals & SDK',
        title: 'Multipliez vos revenus avec les Direct Deals forfaitaires et l’App Growth SDK',
        body: 'En plus des enchères CPM/CPC, activez l’option Direct Deal ou Sponsoring sur vos emplacements phares (header, milieu d’article). Vous êtes notifié dès qu’un annonceur signe. Vous avez une app mobile (Android/iOS/Flutter/Unity) ? Reliez-la via l’onglet App Growth & SDK pour monétiser aussi vos écrans in-app.',
        copyTemplate: `Proposition Direct Deal à envoyer à un commerce local :
« Bonjour, mon site [Nom du site] reçoit [Volume] lecteurs locaux par mois sur [Ville/Quartier]. Je peux vous réserver une bannière exclusive 7 ou 30 jours via WhatsAds avec preuve Geo-Matrix Pro certifiée et blocage anti-bot inclus. Intéressé ? »`,
      },
      // ADVERTISER TIPS
      {
        id: 'tip-adv-web-geomatrix-isochrones',
        role: 'advertiser',
        category: 'targeting',
        badge: 'Geo-Matrix Pro Web',
        title: 'Ciblez vos campagnes Web par quartiers & isochrones (5–30 min) sans payer les bots',
        body: 'Dans « Campagnes Web → Carte Geo-Matrix Pro », vérifiez la provenance réelle de vos impressions, visites uniques et revisites jusqu’au niveau quartier. Chaque événement est scellé en SHA-256 et vérifié anti-VPN/WebRTC : les bots sont bloqués à 0 et les fonds non dépensés sont restitués automatiquement lorsque vous clôturez la campagne.',
        copyTemplate: `Checklist Lancement Campagne Web Rentable :
1. Définir un objectif clair (trafic, lead, achat ou WhatsApp)
2. Sélectionner les pays/appareils/catégories de sites compatibles
3. Exclure les domaines non pertinents et fixer un frequency cap/jour
4. Contrôler les visites uniques vs revisites et les IP suspectes dans la carte Geo-Matrix Pro`,
      },
      {
        id: 'tip-adv-smart-links-qr',
        role: 'advertiser',
        category: 'conversion',
        badge: 'Smart Links & QR',
        title: 'Centralisez vos campagnes physiques & digitales avec les Smart Links & QR Codes',
        body: 'Un Smart Link WhatsAds redirige intelligemment selon l’appareil et le pays, génère un QR Code haute définition pour vos flyers/boutiques et consolide chaque scan dans la Carte des Visites unifiée (source « Smart Links & QR »). Vous distinguez facilement les visites uniques des revisites et les objectifs atteints.',
        copyTemplate: `Idée de déploiement Smart Link & QR :
• Flyer / Packaging / Vitrine boutique : QR Code relié au Smart Link WhatsAds
• Bio Instagram / TikTok / Statut WA : même lien court pour suivre les clics
• Consultez « Carte des Visites → Smart Links & QR » pour voir quels quartiers convertissent le mieux !`,
      },
      {
        id: 'tip-adv-web-direct-deal-vcpm',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'vCPM & Séquestre',
        title: 'Combinez vCPM, exclusions de domaines et clôture propre pour maîtriser votre ROI',
        body: 'Utilisez le modèle vCPM (facturé uniquement quand la bannière est réellement visible à l’écran) pour tester de nouveaux sites médias, puis passez en Direct Deal sur les domaines les plus rentables. À la fin de l’opération, passez la campagne sur « Clôturée » pour libérer instantanément le séquestre non consommé.',
        copyTemplate: `Routine Hebdomadaire Annonceur Web :
• Mettre en pause les formats à faible CTR
• Vérifier l’onglet « Bots & VPN bloqués » (vous devez voir 0 facturé)
• Réinvestir sur les 3 meilleurs sites/quartiers via un Direct Deal 7 jours`,
      },
      // AGENCY TIPS
      {
        id: 'tip-agency-web-ip-sha256-proof',
        role: 'agency',
        category: 'client_trust',
        badge: 'Preuve IP & SHA-256',
        title: 'Prouvez la transparence totale de vos achats Web avec IP visible et scellé SHA-256',
        body: 'Dans l’onglet « Carte des Visites » de l’espace Agence, vous accédez en exclusivité (avec Annonceurs et Admins) aux adresses IP visiteurs, au score de risque VPN/WebRTC, à la latence et aux empreintes SHA-256 des campagnes Web et Smart Links de vos clients. Exportez ou présentez ces preuves pour démontrer que 100 % du budget va à de vrais humains.',
        copyTemplate: `Message bilan client Agence (Web Ads & Smart Links) :
« Bonjour [Client], voici le point transparence de votre campagne Web :
• Trafic filtré anti-bot/VPN/WebRTC : [X] bots bloqués à 0
• Visites réelles certifiées (scellées SHA-256) : [Y]
• Top quartiers performants : [Quartier 1], [Quartier 2]
• Budget non dépensé : 100 % sécurisé sous séquestre WhatsAds. »`,
      },
      {
        id: 'tip-agency-cross-channel-web-wa',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Synergie Multi-Canaux',
        title: 'Vendez des packs hybrides Statut WhatsApp + Sites Web + Smart Links QR à vos clients',
        body: 'Combinez la puissance de proximité des Statuts WhatsApp avec le volume récurrent des Sites Web (/whatsads.js) et des Smart Links QR en magasin. Grâce au filtre unifié de la Carte des Visites (« Tous Réseaux », « Sites Web », « Smart Links & QR »), vous pilotez l’ensemble du tunnel d’acquisition depuis un seul cockpit.',
        copyTemplate: `Offre Pack Agence 360° WhatsAds :
1. Notoriété locale : Statuts WhatsApp & Chaînes ciblées quartiers
2. Trafic continu : Bannières Web Brand Safety (facturation CPM/vCPM/CPC)
3. Conversion boutique : Smart Links & QR Codes comptoir
4. Bilan unifié : Carte Geo-Matrix Pro + preuve SHA-256 anti-fraude`,
      },
      {
        id: 'tip-agency-web-brand-safety-audit',
        role: 'agency',
        category: 'quality_control',
        badge: 'Brand Safety Premium',
        title: 'Sécurisez l’image des marques exigeantes avec le ciblage Brand Safety & score qualité',
        body: 'Avant de lancer une campagne Web pour un client bancaire, santé ou corporate, relevez le score qualité minimal des sites ciblés, excluez les catégories sensibles et utilisez le suivi par appareil, OS, navigateur et langue. Cette rigueur réduit le gaspillage budgétaire et valorise votre accompagnement agence.',
        copyTemplate: `Protocole Qualité Agence avant mise en ligne :
• Score qualité site minimum ≥ 70
• Catégories sensibles exclues (+18, jeux d'argent, etc.)
• Langue et appareils alignés sur la page de destination mobile
• Alerte SEO Guard / Smart Links vérifiée avant diffusion`,
      },
    ];

    const upsertWebTip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        badge_label = excluded.badge_label,
        body_text = excluded.body_text,
        copy_template = excluded.copy_template,
        updated_at = excluded.updated_at
    `);
    for (const tip of webEcosystemTips) {
      upsertWebTip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v8_seed_web_geomatrix_smartlinks_tips', ?)"
    ).run(now);
  }

  // 5f. Seed v9 — 16 rich tips covering the complete Website Campaigns refonte (4 Publisher / 4 Advertiser / 4 Agency / 4 Admin)
  const webTipsV9Migration = db
    .prepare("SELECT version FROM schema_migrations WHERE version = 'v9_seed_web_refonte_16_tips'")
    .get() as { version: string } | undefined;

  if (!webTipsV9Migration) {
    const webRefonte16Tips = [
      // PUBLISHER (4)
      {
        id: 'tip-v9-pub-channels-redirect',
        role: 'publisher',
        category: 'onboarding',
        badge: 'Canaux ↔ Sites Web',
        title: 'Ajoutez votre site depuis « Mes Canaux » pour tout synchroniser automatiquement',
        body: 'En choisissant « Site Web / Blog » dans Mes Canaux, vous êtes redirigé vers un assistant en 3 étapes (Domaine & Brand Safety → Vérification & Emplacement → Script /whatsads.js). Une fois terminé, cliquez sur « Terminer et revenir à Mes Canaux » : votre site apparaît aussitôt avec son statut réel et son badge Direct Deal.',
        copyTemplate: `Astuce rapide Éditeur :
1. Mes Canaux → Ajouter un canal → Site Web / Blog
2. Saisissez votre domaine & configurez vos filtres Brand Safety
3. Copiez le script /whatsads.js (< 4 Ko) puis revenez en 1 clic à Mes Canaux !`,
      },
      {
        id: 'tip-v9-pub-tier-upgrade',
        role: 'publisher',
        category: 'earnings_boost',
        badge: 'Paliers Qualité',
        title: 'Passez de Standard à Certifié puis Premium pour maximiser vos revenus Web',
        body: 'Votre palier éditeur Web évolue selon la vérification du domaine, le taux de vue réelle (vCPM), l’absence de fraude et vos Direct Deals actifs. Consultez votre grille exacte dans « Sites Web & Scripts » : plus votre score qualité est élevé, plus vos emplacements attirent des annonceurs exigeants et des forfaits rentables.',
        copyTemplate: `Checklist pour débloquer le palier Premium Web :
• Vérifier le domaine (DNS / meta / fichier)
• Placer l'emplacement au-dessus de la ligne de flottaison (Zero-CLS)
• Maintenir 0 strike anti-bot et activer le consentement /whatsads-consent.js
• Ouvrir l'option Direct Deal Express sur vos pages phares`,
      },
      {
        id: 'tip-v9-pub-community-xp-web',
        role: 'publisher',
        category: 'community',
        badge: 'XP & Bonus Web',
        title: 'Vos sites vérifiés et événements Web valides font grimper votre XP Communauté',
        body: 'Chaque site vérifié, vos 50 premiers événements Web valides (verts) et votre 1er Direct Deal débloquent des défis XP et la certification « Expert Sites Web & Brand Safety ». Les réductions de commission débloquées dans la Boutique Communauté s’appliquent désormais aussi sur vos gains Web Ads !',
        copyTemplate: `Défi Communauté Sites Web :
Vérifiez votre site + validez 50 événements humains + signez 1 Direct Deal = XP bonus, badge certifié sur le Catalogue et réduction de commission active sur vos campagnes Web !`,
      },
      {
        id: 'tip-v9-pub-domain-spoof-safe',
        role: 'publisher',
        category: 'compliance',
        badge: 'Sécurité Domaine',
        title: 'Un seul script par domaine vérifié : évitez le blocage anti-usurpation',
        body: 'Le script /whatsads.js contrôle désormais la correspondance entre l’URL source et votre domaine vérifié. Ne réutilisez jamais la clé d’emplacement d’un site A sur un site B : tout événement hors domaine est bloqué à 0 et consigné automatiquement au Service Juridique. Créez plutôt une fiche dédiée par site.',
        copyTemplate: `Bonne pratique multi-sites :
1 domaine = 1 fiche Site Web vérifiée = 1 clé d'emplacement dédiée. Zéro risque de blocage anti-usurpation !`,
      },
      // ADVERTISER (4)
      {
        id: 'tip-v9-adv-catalog-direct-deal',
        role: 'advertiser',
        category: 'targeting',
        badge: 'Catalogue Vérifié',
        title: 'Filtrez le Catalogue Éditeurs par « Site Web vérifié » pour réserver en Direct Deal',
        body: 'Dans le Catalogue Éditeurs, cochez le nouveau filtre « Possède un Site Web vérifié » pour repérer d’un coup d’œil les médias vérifiés, leurs catégories acceptées et leur badge Direct Deal Express. Réservez un emplacement exclusif 7 ou 30 jours avec budget garanti sous séquestre #ESC.',
        copyTemplate: `Trouver le meilleur média local en 30 secondes :
Catalogue Éditeurs → Filtre « Site Web vérifié » → Vérifiez la catégorie + le score qualité → Cliquez sur « Réserver un Direct Deal » !`,
      },
      {
        id: 'tip-v9-adv-worldmap-web-filter',
        role: 'advertiser',
        category: 'analytics',
        badge: 'Carte par Site',
        title: 'Isolez chaque réseau ou site Web sur la Carte des Visites en un clic',
        body: 'La Carte des Visites dispose désormais des filtres cliquables « Toutes », « Réseaux Sociaux », « Campagnes Sites Web » et « Smart Links & QR », suivis de la liste de vos réseaux et sites Web précis. Comparez instantanément les villes, quartiers, appareils et bots bloqués (0 facturé) entre vos canaux.',
        copyTemplate: `Routine d'analyse Annonceur :
Carte des Visites → « Campagnes Sites Web » → Sélectionnez le site X → Vérifiez le ratio visites uniques / revisites et la ville top 1 !`,
      },
      {
        id: 'tip-v9-adv-wallet-filter',
        role: 'advertiser',
        category: 'budget_protection',
        badge: 'Grand Livre Web',
        title: 'Suivez vos dépenses Social vs Sites Web dans le Journal Financier (Wallet)',
        body: 'Le Wallet Ledger affiche désormais des badges dédiés « Sites Web » et « Social » ainsi qu’un filtre par domaine. Vous vérifiez immédiatement chaque débit de campagne Web, chaque remboursement de séquestre à la clôture et vos bonus XP sans jamais mélanger vos budgets.',
        copyTemplate: `Contrôle budget mensuel :
Portefeuille → Filtre « Sites Web » → Exportez ou vérifiez chaque ligne de dépense et chaque restitution de séquestre #ESC.`,
      },
      {
        id: 'tip-v9-adv-sponsoring-vcpm',
        role: 'advertiser',
        category: 'conversion',
        badge: 'vCPM vs Sponsoring',
        title: 'Testez en vCPM puis verrouillez vos meilleurs médias en Sponsoring Exclusif',
        body: 'Consultez le Guide des Modèles de Facturation mis à jour : démarrez en vCPM pour ne payer que les bannières réellement vues à l’écran, identifiez les 2–3 sites les plus rentables sur la Carte, puis passez en Sponsoring / Direct Deal forfaitaire pour dominer l’audience à coût maîtrisé.',
        copyTemplate: `Stratégie Web 2 temps :
Semaine 1 : Test vCPM sur 5 sites vérifiés (vue réelle garantie)
Semaine 2–4 : Direct Deal / Sponsoring sur les 2 sites les plus performants !`,
      },
      // AGENCY (4)
      {
        id: 'tip-v9-agency-client-report-split',
        role: 'agency',
        category: 'client_trust',
        badge: 'Rapport Client Split',
        title: 'Présentez un bilan client unifié Social / Sites Web / Smart Links',
        body: 'Les rapports publics partageables (sans exposition de vos marges) distinguent clairement les performances Réseaux Sociaux, Campagnes Sites Web et Smart Links QR. Vos clients voient en un coup d’œil l’apport de chaque canal et les bots neutralisés à 0 F CFA.',
        copyTemplate: `À partager à votre client après lancement :
« Voici votre lien de rapport temps réel WhatsAds : vous y suivez séparément vos résultats WhatsApp/TikTok, vos impressions/clics Sites Web vérifiés et vos scans Smart Links QR — zéro marge interne exposée. »`,
      },
      {
        id: 'tip-v9-agency-portfolio-direct-deal',
        role: 'agency',
        category: 'agency_margin',
        badge: 'Direct Deal Agence',
        title: 'Sécurisez des emplacements premium exclusifs pour vos comptes clés',
        body: 'Grâce au filtre « Site Web vérifié » du Catalogue Éditeurs, négociez des Direct Deals Express pour plusieurs clients sur des sites à forte crédibilité éditoriale. Vous verrouillez les emplacements phares tout en bénéficiant de la preuve Geo-Matrix Pro et du filtrage anti-fraude.',
        copyTemplate: `Argument commercial Agence :
« Nous réservons pour votre marque un habillage exclusif sur des médias locaux vérifiés WhatsAds, avec filtre Brand Safety et garantie anti-bot certifiée SHA-256. »`,
      },
      {
        id: 'tip-v9-agency-map-network-drill',
        role: 'agency',
        category: 'analytics',
        badge: 'Drill-down Géo',
        title: 'Diagnostiquez chaque canal client grâce aux filtres cliquables de la Carte',
        body: 'En comité client, passez en direct de « Tous » à « Campagnes Sites Web » puis au nom du site média ciblé pour montrer la couverture quartier par quartier. Les adresses IP et scores anti-VPN restent accessibles exclusivement aux Annonceurs, Agences et Admins.',
        copyTemplate: `Démo comité client (2 min) :
1. Vue globale : Réseaux Sociaux + Sites Web
2. Clic « Campagnes Sites Web » → preuve anti-VPN/WebRTC
3. Zoom quartier HD sur la zone cible du client !`,
      },
      {
        id: 'tip-v9-agency-brand-safety-doc',
        role: 'agency',
        category: 'quality_control',
        badge: 'Brand Safety Guide',
        title: 'Intégrez la charte Brand Safety Web dans vos briefs créatifs clients',
        body: 'Rappelez à vos clients banque, assurance, éducation ou santé que chaque campagne Web est classée par verticale (standard, sensible, +18 opt-in). Un brief propre accélère la modération et évite tout refus consigné dans l’historique de conformité.',
        copyTemplate: `Vérification avant soumission Web Agence :
• Catégorie déclarée fidèle au visuel et à la landing page
• Format adapté (Image, Vidéo, Natif, Audio)
• Sites sensibles ou hors-thème exclus avant activation`,
      },
      // ADMIN (4)
      {
        id: 'tip-v9-admin-legal-web-events',
        role: 'admin',
        category: 'compliance',
        badge: 'Service Juridique Web',
        title: 'Contrôlez les événements /whatsads.js et usurpations dans le Registre Juridique',
        body: 'L’onglet « Suivi Spectateurs & Télémétrie Géo » du Service Juridique agrège désormais les événements web_ad_events avec ville, quartier, GPS, FAI/ASN, WebRTC et empreinte SHA-256. Les usurpations de domaine, rafales de clics et refus de modération créent automatiquement un incident consigné.',
        copyTemplate: `Protocole Juridique Web :
Service Juridique → Suivi Spectateurs → Filtrer « web_ads » pour examiner les preuves SHA-256, IP masquées et rejets avant toute escalade.`,
      },
      {
        id: 'tip-v9-admin-verdict-website-sync',
        role: 'admin',
        category: 'compliance',
        badge: 'Sanction Synchronisée',
        title: 'Suspendre ou bannir un compte suspend automatiquement tous ses sites Web',
        body: 'Depuis un Dossier Utilisateur Juridique, les actions « Suspendre », « Bannir » et « Réactiver » mettent désormais à jour atomiquement la table websites (statut + sanction_status). Plus aucun site ne peut continuer à monétiser après suspension du compte propriétaire.',
        copyTemplate: `Rappel Opérationnel Admin :
Un verdict Juridique « suspend » ou « ban » coupe instantanément le compte, ses sessions ET tous ses sites Web associés.`,
      },
      {
        id: 'tip-v9-admin-sanctions-tab-web',
        role: 'admin',
        category: 'operations',
        badge: 'Onglet Web Shield',
        title: 'Pilotez les strikes anti-bot depuis l’onglet « 6. Sites Web Sanctionnés »',
        body: 'Le Centre de Conformité & Sanctions intègre désormais un onglet dédié listant tous les domaines avertis, gelés à 0 FCFA ou suspendus par le Bouclier Anti-Bot. Vous pouvez avertir, geler les gains, suspendre ou réhabiliter un site en un seul clic avec traçabilité d’audit.',
        copyTemplate: `Revue quotidienne Modération :
Admin → Conformité & Sanctions → 6. Sites Web Sanctionnés → Traiter les domaines à ≥ 2 strikes ou réhabiliter après correction vérifiée.`,
      },
      {
        id: 'tip-v9-admin-revshare-confidential',
        role: 'admin',
        category: 'governance',
        badge: 'Confidentialité Option A',
        title: 'Protégez la grille interne de partage de revenus (Option A active)',
        body: 'Conformément à la politique Option A, les pourcentages exacts de partage éditeur Web ne figurent plus sur la page d’accueil, les métadonnées SEO, la FAQ publique ni les guides Annonceur/Agence. Seuls les espaces authentifiés Éditeur et Admin affichent la grille chiffrée par palier.',
        copyTemplate: `Consigne équipe Support & Com :
En public ou face aux annonceurs, parlez toujours de « paliers qualité évolutifs (Standard → Certifié → Premium) » sans communiquer les pourcentages internes.`,
      },
    ];

    const upsertV9Tip = db.prepare(`
      INSERT INTO tips_and_tricks (
        id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'text', NULL, ?, ?, 1, NULL, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        badge_label = excluded.badge_label,
        body_text = excluded.body_text,
        copy_template = excluded.copy_template,
        updated_at = excluded.updated_at
    `);
    for (const tip of webRefonte16Tips) {
      upsertV9Tip.run(
        tip.id,
        tip.role,
        tip.category,
        tip.title,
        tip.badge,
        tip.body,
        tip.copyTemplate,
        now,
        now
      );
    }

    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v9_seed_web_refonte_16_tips', ?)"
    ).run(now);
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
    for (const legacyId of legacyIds) {
      void deleteRemotePostgresRow('advertiser_payment_methods', legacyId).catch(() => {});
    }
    schedulePostgresTablesSync(['advertiser_payment_methods', 'campaigns', 'payments'], 800);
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
    {
      id: 'chal_web_verified_site',
      code: 'WEB_SITE_VERIFIED_1',
      title: 'Éditeur Web Vérifié',
      description: 'Connectez et faites vérifier votre premier site Web (/whatsads.js Zero-CLS) avec filtres Brand Safety.',
      category: 'web_ads',
      metricKey: 'verified_websites',
      targetValue: 1,
      rewardXp: 160,
      rewardBonusMinor: 300,
      rewardDiscountBps: 0,
      period: 'lifetime',
    },
    {
      id: 'chal_web_50_valid_events',
      code: 'WEB_TRAFFIC_QUALITY_50',
      title: 'Trafic Humain Web Certifié (50)',
      description: 'Cumulez 50 impressions, clics ou conversions Web validés (statut vert, zéro bot) via /whatsads.js.',
      category: 'web_ads',
      metricKey: 'web_events_valid',
      targetValue: 50,
      rewardXp: 240,
      rewardBonusMinor: 600,
      rewardDiscountBps: 100,
      period: 'monthly',
    },
    {
      id: 'chal_web_direct_deal_1',
      code: 'WEB_DIRECT_DEAL_1',
      title: 'Pionnier Direct Deal Express',
      description: 'Signez ou réservez votre 1er Direct Deal Express sur un site Web vérifié du Catalogue.',
      category: 'web_ads',
      metricKey: 'web_deals_count',
      targetValue: 1,
      rewardXp: 280,
      rewardBonusMinor: 750,
      rewardDiscountBps: 150,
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
    {
      id: 'cert_web_ads_brand_safety',
      code: 'CERT_WEB_BRAND_SAFETY',
      title: 'Expert Sites Web & Brand Safety',
      subtitle: 'Maîtrise du tag Zero-CLS (< 4 Ko), vCPM, Direct Deal Express & Bouclier Anti-Bot',
      description: 'Validez les règles d’intégration /whatsads.js, de classification Brand Safety et de protection anti-fraude Web.',
      track: 'web_ads',
      passingScore: 75,
      rewardXp: 220,
      questions: [
        {
          id: 'q1',
          prompt: 'Pourquoi utiliser le script asynchrone /whatsads.js (< 4 Ko) en mode Zero-CLS ?',
          options: [
            'Pour éviter les sauts de mise en page et préserver les performances SEO / Core Web Vitals du site',
            'Pour contourner le blocage des campagnes en modération',
            'Pour désactiver la vérification du domaine',
          ],
          correctIndex: 0,
        },
        {
          id: 'q2',
          prompt: 'Que facture le modèle vCPM sur les campagnes Sites Web ?',
          options: [
            'Uniquement les impressions réellement visibles à l’écran chez un visiteur humain vérifié',
            'Chaque bot ou crawler qui charge la page en arrière-plan',
            'Le nombre total d’abonnés WhatsApp de l’éditeur',
          ],
          correctIndex: 0,
        },
        {
          id: 'q3',
          prompt: 'Que se passe-t-il si la clé d’emplacement d’un site vérifié A est réutilisée sur un site B non autorisé ?',
          options: [
            'Les gains sont doublés automatiquement',
            'L’événement est bloqué à 0 (anti-usurpation domaine) et consigné au Service Juridique',
            'Il est transféré sur WhatsApp Statut',
          ],
          correctIndex: 1,
        },
        {
          id: 'q4',
          prompt: 'Comment une campagne sensible ou +18 opt-in peut-elle être diffusée sur le réseau Web ?',
          options: [
            'Uniquement sur les sites éditeurs ayant explicitement activé cette catégorie dans leurs filtres Brand Safety',
            'Automatiquement sur tous les sites du réseau',
            'Sans déclaration lors de la création de campagne',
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

  // 14. Client OAuth 2.0 Geniis Native Bridge
  ensureGeniisBridgeClientSeeded();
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
