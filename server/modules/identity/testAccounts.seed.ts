import { getDb, withTransaction } from '../../db/client.ts';
import { ensureUserWallet, hashPassword } from './auth.service.ts';

export interface TemporaryTestAccountInfo {
  role: 'advertiser' | 'publisher' | 'agency' | 'super_admin';
  label: string;
  email: string;
  password: string;
  countryCode: string;
}

export const TEMPORARY_TEST_PASS = 'WhatsAds2026!';

export const TEMPORARY_TEST_ACCOUNTS: TemporaryTestAccountInfo[] = [
  {
    role: 'advertiser',
    label: 'Annonceur (Boutique / Marque)',
    email: 'test.annonceur@whatsads.test',
    password: TEMPORARY_TEST_PASS,
    countryCode: 'BJ',
  },
  {
    role: 'publisher',
    label: 'Éditeur (App Mobile Native)',
    email: 'test.editeur@whatsads.test',
    password: TEMPORARY_TEST_PASS,
    countryCode: 'BJ',
  },
  {
    role: 'agency',
    label: 'Agence Multi-Clients',
    email: 'test.agence@whatsads.test',
    password: TEMPORARY_TEST_PASS,
    countryCode: 'CI',
  },
  {
    role: 'super_admin',
    label: 'Super Administrateur',
    email: 'test.admin@whatsads.test',
    password: TEMPORARY_TEST_PASS,
    countryCode: 'BJ',
  },
];

export function seedTemporaryTestAccounts(): void {
  if (process.env.DISABLE_TEST_ACCOUNTS === 'true') return;

  const db = getDb();
  const purgedFlag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'temporary_test_accounts_purged'")
    .get() as { value: string } | undefined;
  if (purgedFlag?.value === 'true') return;

  const now = new Date().toISOString();
  const pwHash = hashPassword(TEMPORARY_TEST_PASS);

  withTransaction((database) => {
    const insertUser = database.prepare(`
      INSERT OR IGNORE INTO users (
        id, email, phone, password_hash, role, full_name, country_code, preferred_language,
        email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'fr', 1, 1, 0, 'verified', 'active', ?, ?)
    `);

    const insertConsent = database.prepare(`
      INSERT OR IGNORE INTO consents (id, user_id, policy_type, policy_version, accepted, ip_address, recorded_at)
      VALUES (?, ?, 'cgu_privacy', '2026.1', 1, '127.0.0.1', ?)
    `);

    // 1. Test Advertiser
    insertUser.run(
      'tmp_test_adv_user',
      'test.annonceur@whatsads.test',
      '+22990000101',
      pwHash,
      'advertiser',
      'Kossi Amoussou (Test Annonceur)',
      'BJ',
      now,
      now
    );
    insertConsent.run('tmp_test_cons_adv', 'tmp_test_adv_user', now);
    database
      .prepare(`
        INSERT OR IGNORE INTO advertiser_profiles (
          id, user_id, company_name, sector, country_code, city, verified_business, created_at, updated_at
        ) VALUES ('tmp_test_adv_prof', 'tmp_test_adv_user', 'Atelier Cotonou Commerce', 'commerce', 'BJ', 'Cotonou', 1, ?, ?)
      `)
      .run(now, now);

    // 2. Test Publisher (for testing Publisher Native App)
    insertUser.run(
      'tmp_test_pub_user',
      'test.editeur@whatsads.test',
      '+22990000102',
      pwHash,
      'publisher',
      'Nadia Koudjo (Test Éditeur)',
      'BJ',
      now,
      now
    );
    insertConsent.run('tmp_test_cons_pub', 'tmp_test_pub_user', now);
    database
      .prepare(`
        INSERT OR IGNORE INTO publisher_profiles (
          id, user_id, public_name, bio, country_code, region, city, district,
          contact_country_prefixes_json, audience_country_weights_json, calibration_token,
          languages_json, categories_json, interests_json,
          age_brackets_json, education_levels_json, professions_json,
          accepted_formats_json, refused_categories_json,
          availability_slots_per_day, availability_hours, declared_audience_size, audience_source,
          base_rate_cpc_minor, base_rate_cpl_minor, base_rate_cpa_minor, base_rate_forfait_minor,
          currency, verification_status, is_premium, onboarding_completed, trust_score, created_at, updated_at
        ) VALUES (
          'tmp_test_pub_prof', 'tmp_test_pub_user', 'Nadia Koudjo · Cotonou Sélection',
          'Communauté locale lifestyle, shopping et offres vérifiées.',
          'BJ', 'Littoral', 'Cotonou', 'Akpakpa',
          '["+229","+228"]', '{"BJ":75,"TG":25}', 'cal_demo_pub_bj',
          '["fr","en","fon"]', '["commerce","lifestyle","services"]',
          '["e-commerce","mode","restauration"]',
          '["18-24","25-34","35-44"]', '["universitaire","secondaire","lycee"]', '["commercant","etudiant","entrepreneur"]',
          '["image","text_image","story_status"]', '["paris_jeux","tabac"]',
          4, '08:00-21:00', 3400, 'DECLARED_BY_PUBLISHER',
          40, 200, 600, 2500,
          'XOF', 'verified', 1, 1, 78, ?, ?
        )
      `)
      .run(now, now);

    database
      .prepare(`
        UPDATE publisher_profiles
        SET contact_country_prefixes_json = CASE WHEN contact_country_prefixes_json = '[]' THEN '["+229","+228"]' ELSE contact_country_prefixes_json END,
            audience_country_weights_json = CASE WHEN audience_country_weights_json = '{}' THEN '{"BJ":75,"TG":25}' ELSE audience_country_weights_json END,
            calibration_token = COALESCE(calibration_token, 'cal_demo_pub_bj'),
            languages_json = CASE WHEN onboarding_completed = 0 THEN '["fr","en","fon"]' ELSE languages_json END,
            interests_json = CASE WHEN onboarding_completed = 0 THEN '["e-commerce","mode","restauration"]' ELSE interests_json END,
            age_brackets_json = CASE WHEN onboarding_completed = 0 THEN '["18-24","25-34","35-44"]' ELSE age_brackets_json END,
            education_levels_json = CASE WHEN onboarding_completed = 0 THEN '["universitaire","secondaire","lycee"]' ELSE education_levels_json END,
            professions_json = CASE WHEN onboarding_completed = 0 THEN '["commercant","etudiant","entrepreneur"]' ELSE professions_json END,
            refused_categories_json = CASE WHEN onboarding_completed = 0 THEN '["paris_jeux","tabac"]' ELSE refused_categories_json END,
            public_name = CASE WHEN public_name LIKE '%Bons Plans%' THEN 'Nadia Koudjo · Cotonou Sélection' ELSE public_name END,
            onboarding_completed = 1
        WHERE id = 'tmp_test_pub_prof'
      `)
      .run();

    database
      .prepare(`UPDATE users SET full_name = 'Nadia Koudjo (Test Éditeur)' WHERE id = 'tmp_test_pub_user' AND full_name LIKE '%Amina Bello%'`)
      .run();

    database
      .prepare(`
        INSERT OR IGNORE INTO publisher_channels (
          id, publisher_id, channel_type, handle_or_name, declared_reach, reach_source, active, created_at
        ) VALUES (?, 'tmp_test_pub_prof', ?, ?, ?, 'DECLARED_BY_PUBLISHER', 1, ?)
      `)
      .run('tmp_test_pub_ch1', 'whatsapp_status', 'Statut WhatsApp Cotonou', 2100, now);

    database
      .prepare(`
        INSERT OR IGNORE INTO publisher_channels (
          id, publisher_id, channel_type, handle_or_name, declared_reach, reach_source, active, created_at
        ) VALUES (?, 'tmp_test_pub_prof', ?, ?, ?, 'DECLARED_BY_PUBLISHER', 1, ?)
      `)
      .run('tmp_test_pub_ch2', 'whatsapp_channel', 'Chaîne Offres Vérifiées Bénin', 1300, now);

    database
      .prepare(`UPDATE publisher_channels SET handle_or_name = 'Chaîne Offres Vérifiées Bénin' WHERE id = 'tmp_test_pub_ch2' AND handle_or_name LIKE '%Bons Plans%'`)
      .run();

    // 3. Test Agency
    insertUser.run(
      'tmp_test_agy_user',
      'test.agence@whatsads.test',
      '+22507000103',
      pwHash,
      'agency',
      'Marc Kouassi (Test Agence)',
      'CI',
      now,
      now
    );
    insertConsent.run('tmp_test_cons_agy', 'tmp_test_agy_user', now);
    database
      .prepare(`
        INSERT OR IGNORE INTO organizations (
          id, name, org_type, owner_user_id, country_code, verified, created_at
        ) VALUES ('tmp_test_org_agy', 'Horizon Média Afrique (Test)', 'agency', 'tmp_test_agy_user', 'CI', 1, ?)
      `)
      .run(now);
    database
      .prepare(`
        INSERT OR IGNORE INTO organization_members (
          id, organization_id, user_id, member_role, client_scope_json, status, created_at
        ) VALUES ('tmp_test_org_mem', 'tmp_test_org_agy', 'tmp_test_agy_user', 'owner', '["Client Retail CI","Client Services BJ"]', 'active', ?)
      `)
      .run(now);

    // 4. Test Super Admin
    insertUser.run(
      'tmp_test_adm_user',
      'test.admin@whatsads.test',
      '+22990000104',
      pwHash,
      'super_admin',
      'Admin WhatsAds (Test)',
      'BJ',
      now,
      now
    );
    insertConsent.run('tmp_test_cons_adm', 'tmp_test_adm_user', now);
  });

  ensureUserWallet('advertiser', 'tmp_test_adv_user', 'XOF');
  ensureUserWallet('publisher', 'tmp_test_pub_user', 'XOF');
  ensureUserWallet('advertiser', 'tmp_test_agy_user', 'XOF');

  const insertWelcomeNotif = db.prepare(`
    INSERT OR IGNORE INTO notifications (
      id, user_id, dedup_key, channel, title, body, link_view, delivery_status, created_at
    ) VALUES (?, ?, ?, 'in_app', ?, ?, ?, 'delivered', ?)
  `);
  insertWelcomeNotif.run(
    'tmp_test_notif_adv_1',
    'tmp_test_adv_user',
    'seed_welcome_adv_1',
    'Bienvenue sur votre espace Annonceur WhatsAds',
    'Créez votre première campagne WhatsApp, TikTok ou Facebook et suivez vos clics validés en temps réel.',
    'overview',
    now
  );
  insertWelcomeNotif.run(
    'tmp_test_notif_pub_1',
    'tmp_test_pub_user',
    'seed_welcome_pub_1',
    'Espace Éditeur prêt à monétiser',
    'Consultez les campagnes disponibles et publiez vos captures de vues pour déclencher vos gains.',
    'campaigns',
    now
  );
  insertWelcomeNotif.run(
    'tmp_test_notif_agy_1',
    'tmp_test_agy_user',
    'seed_welcome_agy_1',
    'Agency Center activé',
    'Gérez vos comptes clients, liens de suivi et rapports partagés depuis votre tableau de bord Agence.',
    'agency',
    now
  );
  insertWelcomeNotif.run(
    'tmp_test_notif_adm_1',
    'tmp_test_adm_user',
    'seed_welcome_adm_1',
    'Console Super Admin opérationnelle',
    'Surveillez la trésorerie double-entrée, les coupe-circuits d’urgence et les files de modération.',
    'admin',
    now
  );
}

export function getActiveTemporaryTestAccounts(): TemporaryTestAccountInfo[] {
  if (process.env.DISABLE_TEST_ACCOUNTS === 'true') return [];
  const db = getDb();
  const purgedFlag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'temporary_test_accounts_purged'")
    .get() as { value: string } | undefined;
  if (purgedFlag?.value === 'true') return [];

  const rows = db
    .prepare("SELECT email FROM users WHERE id LIKE 'tmp_test_%'")
    .all() as Array<{ email: string }>;
  const existingEmails = new Set(rows.map((r) => r.email));
  return TEMPORARY_TEST_ACCOUNTS.filter((a) => existingEmails.has(a.email));
}

export function purgeTemporaryTestAccounts(): { deletedUsers: number } {
  const db = getDb();
  const now = new Date().toISOString();

  return withTransaction((database) => {
    database.prepare("DELETE FROM organization_members WHERE id LIKE 'tmp_test_%' OR user_id LIKE 'tmp_test_%'").run();
    database.prepare("DELETE FROM organizations WHERE id LIKE 'tmp_test_%' OR owner_user_id LIKE 'tmp_test_%'").run();
    database.prepare("DELETE FROM publisher_channels WHERE id LIKE 'tmp_test_%'").run();
    database.prepare("DELETE FROM publisher_profiles WHERE id LIKE 'tmp_test_%'").run();
    database.prepare("DELETE FROM advertiser_profiles WHERE id LIKE 'tmp_test_%'").run();
    database.prepare("DELETE FROM wallets WHERE owner_id LIKE 'tmp_test_%'").run();
    const res = database.prepare("DELETE FROM users WHERE id LIKE 'tmp_test_%'").run();
    database
      .prepare(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ('temporary_test_accounts_purged', 'true', ?)
         ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at`
      )
      .run(now);
    return { deletedUsers: Number(res.changes || 0) };
  });
}
