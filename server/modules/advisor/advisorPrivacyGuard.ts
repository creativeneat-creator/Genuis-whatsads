// Strict Confidentiality & Technical-Leak Guard for WhatsAds Concierge 360°
// Guarantees non-admin users NEVER see internal DB, storage, server, library,
// anti-fraud, or admin-only information.

export const CONCIERGE_ADMIN_ROLES = [
  'super_admin',
  'ops_admin',
  'finance_admin',
  'support',
  'moderator',
  'compliance_officer',
  'financier',
  'analyst',
  'superviseur',
] as const;

export function isConciergeAdminRole(role?: string | null): boolean {
  const r = String(role || '').toLowerCase().trim();
  if (!r) return false;
  return r.includes('admin') || (CONCIERGE_ADMIN_ROLES as readonly string[]).includes(r);
}

/**
 * Shared live UI context sent by the frontend widget on each message so
 * Concierge 360° knows the exact page, tab, sub-tab, modal, errors, and step.
 */
export interface AdvisorUiContext {
  view?: string;
  activeTab?: string;
  subTab?: string;
  adminSection?: string;
  modal?: string | null;
  builderStep?: number | null;
  stagedMediaCount?: number;
  recentErrors?: Array<{
    code?: string | number;
    message?: string;
    at?: string;
    area?: string;
  }>;
  lastActions?: string[];
  dwellSeconds?: number;
  rageClicks?: number;
  urlPath?: string;
  draftSummary?: {
    channel?: string;
    billingModel?: string;
    budget?: number;
    title?: string;
  } | null;
}

/**
 * Detects when a non-admin user explicitly probes for internal database,
 * storage provider, server stack, source code, secrets, or admin-only data.
 */
export const TECHNICAL_PROBING_REGEX =
  /\b(quelle?\s+base\s+de\s+donn[ée]es|base\s+de\s+donn[ée]es|quel\s+sgbd|sqlite|postgres(?:ql)?|supabase|mongodb|mysql|nom(?:s)?\s+des?\s+tables?|sch[ée]ma\s+(?:sql|db|base)|requ[êe]te\s+sql|backblaze|cloudflare\s*r2|bucket|aws\s*s3|quel\s+h[ée]bergeur|quel\s+cloud(?:\s+utilisez|\s+vous)?|o[uù]\s+sont\s+h[ée]berg[ée]s?|quel\s+serveur|quel\s+langage|quelle\s+stack|node\.?js|express\.js|serveur\s+express|framework\s+express|ghostscript|ffmpeg|onnx|process\.env|variables?\s+d[' ]?environnement|cl[ée]\s+api|api\s*key|secret\s+serveur|session_secret|code\s+source|stack\s*trace|vault:\/\/|indexeddb|local_ephemeral|data_base64|blockedinternalkeys|donn[ée]es?\s+admin|panel\s+admin|back[- ]?office\s+admin|marge\s+plateforme|chiffre\s+d[' ]?affaires\s+global|what\s+database|what\s+server|what\s+cloud|where\s+are\s+(?:my\s+)?(?:files|pdfs?|media|videos?)\s+(?:hosted|stored)|who\s+stores\s+my|tech\s+stack|source\s+code|env\s+vars?|api\s+keys?|qu[eé]\s+base\s+de\s+datos|qu[eé]\s+nube|welche\s+datenbank|welcher\s+server|qual\s+banco\s+de\s+dados|quale\s+database|hangi\s+veritaban[ıi]|sunucunuz\s+ne|hifadhidata\s+gani|seva\s+gani|wapi\s+faili\s+zinahifadhiwa|какая\s+база\s+данных|какой\s+сервер|где\s+хранятся\s+файлы|ما\s+هي\s+قاعدة\s+البيانات|أين\s+تُخزن\s+الملفات|数据库)\b/i;

type ScrubLang = 'fr' | 'en' | 'es' | 'de' | 'pt' | 'it' | 'ar' | 'sw';

const SCRUB_TERMS: Record<
  ScrubLang,
  {
    cloud: string;
    tempUnavailable: string;
    browserTemp: string;
    secureProof: string;
    officialCapture: string;
    retention: string;
    localDraft: string;
    deviceMem: string;
    secureSpace: string;
    secureSystem: string;
    secureData: string;
    wholeSystem: string;
    updates: string;
    pdfOpt: string;
    mediaOpt: string;
    visualEngine: string;
    imgOpt: string;
    creativeEngine: string;
    smartEngine: string;
    videoEngine: string;
    platform: string;
    internalCfg: string;
    protectedParam: string;
    privacyFilter: string;
    internalEngine: string;
    officialScript: string;
    tempError: string;
    secCheck: string;
    supportTeam: string;
    secureParam: string;
    priorityReq: string;
    multilangAssist: string;
  }
> = {
  fr: {
    cloud: 'espace cloud sécurisé', tempUnavailable: 'indisponibilité temporaire', browserTemp: 'stockage temporaire de votre navigateur',
    secureProof: 'preuves sécurisées', officialCapture: 'captures officielles sécurisées', retention: 'durée de conservation des médias',
    localDraft: 'brouillon local sécurisé', deviceMem: 'mémoire sécurisée de votre appareil', secureSpace: 'espace sécurisé',
    secureSystem: 'système sécurisé', secureData: 'vos données sécurisées', wholeSystem: 'l’ensemble du système',
    updates: 'mises à jour', pdfOpt: 'optimisation automatique PDF', mediaOpt: 'optimisation vidéo/audio automatique',
    visualEngine: 'moteur visuel', imgOpt: 'optimisation image', creativeEngine: 'moteur créatif avancé',
    smartEngine: 'moteur intelligent', videoEngine: 'moteur vidéo avancé', platform: 'la plateforme',
    internalCfg: 'configuration interne', protectedParam: 'paramètre protégé', privacyFilter: 'filtres de confidentialité',
    internalEngine: 'moteur interne', officialScript: 'script officiel WhatsAds', tempError: 'erreur temporaire',
    secCheck: 'contrôle de sécurité', supportTeam: 'notre équipe d’assistance', secureParam: 'paramètre sécurisé',
    priorityReq: 'demande transmise en priorité', multilangAssist: 'assistance intégrée multilingue',
  },
  en: {
    cloud: 'secure cloud storage', tempUnavailable: 'temporary unavailability', browserTemp: 'your browser’s temporary storage',
    secureProof: 'secure proof', officialCapture: 'secure official captures', retention: 'media retention period',
    localDraft: 'secure local draft', deviceMem: 'your device’s secure memory', secureSpace: 'secure storage',
    secureSystem: 'secure system', secureData: 'your secure data', wholeSystem: 'the entire system',
    updates: 'updates', pdfOpt: 'automatic PDF optimization', mediaOpt: 'automatic video/audio optimization',
    visualEngine: 'visual engine', imgOpt: 'image optimization', creativeEngine: 'advanced creative engine',
    smartEngine: 'intelligent engine', videoEngine: 'advanced video engine', platform: 'the platform',
    internalCfg: 'internal configuration', protectedParam: 'protected setting', privacyFilter: 'privacy filters',
    internalEngine: 'internal engine', officialScript: 'official WhatsAds script', tempError: 'temporary error',
    secCheck: 'security check', supportTeam: 'our support team', secureParam: 'secure setting',
    priorityReq: 'priority request submitted', multilangAssist: 'built-in multilingual assistant',
  },
  es: {
    cloud: 'almacenamiento seguro en la nube', tempUnavailable: 'indisponibilidad temporal', browserTemp: 'almacenamiento temporal del navegador',
    secureProof: 'pruebas seguras', officialCapture: 'capturas oficiales seguras', retention: 'plazo de conservación',
    localDraft: 'borrador local seguro', deviceMem: 'memoria segura del dispositivo', secureSpace: 'espacio seguro',
    secureSystem: 'sistema seguro', secureData: 'tus datos seguros', wholeSystem: 'todo el sistema',
    updates: 'actualizaciones', pdfOpt: 'optimización automática PDF', mediaOpt: 'optimización automática de video/audio',
    visualEngine: 'motor visual', imgOpt: 'optimización de imagen', creativeEngine: 'motor creativo avanzado',
    smartEngine: 'motor inteligente', videoEngine: 'motor de video avanzado', platform: 'la plataforma',
    internalCfg: 'configuración interna', protectedParam: 'parámetro protegido', privacyFilter: 'filtros de privacidad',
    internalEngine: 'motor interno', officialScript: 'script oficial WhatsAds', tempError: 'error temporal',
    secCheck: 'control de seguridad', supportTeam: 'nuestro equipo de soporte', secureParam: 'parámetro seguro',
    priorityReq: 'solicitud prioritaria enviada', multilangAssist: 'asistente multilingüe integrado',
  },
  de: {
    cloud: 'sicherer Cloud-Speicher', tempUnavailable: 'vorübergehend nicht verfügbar', browserTemp: 'temporärer Browser-Speicher',
    secureProof: 'sichere Nachweise', officialCapture: 'offizielle sichere Aufnahmen', retention: 'Speicherdauer der Medien',
    localDraft: 'sicherer lokaler Entwurf', deviceMem: 'sicherer Gerätespeicher', secureSpace: 'sicherer Bereich',
    secureSystem: 'sicheres System', secureData: 'deine sicheren Daten', wholeSystem: 'das gesamte System',
    updates: 'Aktualisierungen', pdfOpt: 'automatische PDF-Optimierung', mediaOpt: 'automatische Video-/Audio-Optimierung',
    visualEngine: 'visuelle Engine', imgOpt: 'Bildoptimierung', creativeEngine: 'Kreativ-Engine',
    smartEngine: 'intelligente Engine', videoEngine: 'Video-Engine', platform: 'die Plattform',
    internalCfg: 'interne Konfiguration', protectedParam: 'geschützte Einstellung', privacyFilter: 'Datenschutzfilter',
    internalEngine: 'interne Engine', officialScript: 'offizielles WhatsAds-Skript', tempError: 'vorübergehender Fehler',
    secCheck: 'Sicherheitsprüfung', supportTeam: 'unser Support-Team', secureParam: 'sichere Einstellung',
    priorityReq: 'Prioritätsanfrage gesendet', multilangAssist: 'integrierter mehrsprachiger Assistent',
  },
  pt: {
    cloud: 'armazenamento seguro na nuvem', tempUnavailable: 'indisponibilidade temporária', browserTemp: 'armazenamento temporário do navegador',
    secureProof: 'provas seguras', officialCapture: 'capturas oficiais seguras', retention: 'prazo de retenção',
    localDraft: 'rascunho local seguro', deviceMem: 'memória segura do dispositivo', secureSpace: 'espaço seguro',
    secureSystem: 'sistema seguro', secureData: 'seus dados seguros', wholeSystem: 'todo o sistema',
    updates: 'atualizações', pdfOpt: 'otimização automática PDF', mediaOpt: 'otimização automática de vídeo/áudio',
    visualEngine: 'motor visual', imgOpt: 'otimização de imagem', creativeEngine: 'motor criativo avançado',
    smartEngine: 'motor inteligente', videoEngine: 'motor de vídeo avançado', platform: 'a plataforma',
    internalCfg: 'configuração interna', protectedParam: 'parâmetro protegido', privacyFilter: 'filtros de privacidade',
    internalEngine: 'motor interno', officialScript: 'script oficial WhatsAds', tempError: 'erro temporário',
    secCheck: 'verificação de segurança', supportTeam: 'nossa equipe de suporte', secureParam: 'parâmetro seguro',
    priorityReq: 'solicitação prioritária enviada', multilangAssist: 'assistente multilíngue integrado',
  },
  it: {
    cloud: 'spazio cloud sicuro', tempUnavailable: 'indisponibilità temporanea', browserTemp: 'archivio temporaneo del browser',
    secureProof: 'prove sicure', officialCapture: 'acquisizioni ufficiali sicure', retention: 'durata di conservazione',
    localDraft: 'bozza locale sicura', deviceMem: 'memoria sicura del dispositivo', secureSpace: 'spazio sicuro',
    secureSystem: 'sistema sicuro', secureData: 'i tuoi dati sicuri', wholeSystem: 'l’intero sistema',
    updates: 'aggiornamenti', pdfOpt: 'ottimizzazione automatica PDF', mediaOpt: 'ottimizzazione video/audio automatica',
    visualEngine: 'motore visivo', imgOpt: 'ottimizzazione immagine', creativeEngine: 'motore creativo avanzato',
    smartEngine: 'motore intelligente', videoEngine: 'motore video avanzato', platform: 'la piattaforma',
    internalCfg: 'configurazione interna', protectedParam: 'parametro protetto', privacyFilter: 'filtri privacy',
    internalEngine: 'motore interno', officialScript: 'script ufficiale WhatsAds', tempError: 'errore temporaneo',
    secCheck: 'controllo di sicurezza', supportTeam: 'il nostro team di supporto', secureParam: 'parametro sicuro',
    priorityReq: 'richiesta prioritaria inviata', multilangAssist: 'assistente multilingue integrato',
  },
  ar: {
    cloud: 'التخزين السحابي الآمن', tempUnavailable: 'عدم توفر مؤقت', browserTemp: 'التخزين المؤقت في متصفحك',
    secureProof: 'إثباتات آمنة', officialCapture: 'لقطات رسمية آمنة', retention: 'مدة الاحتفاظ بالملفات',
    localDraft: 'مسودة محلية آمنة', deviceMem: 'ذاكرة جهازك الآمنة', secureSpace: 'مساحة آمنة',
    secureSystem: 'النظام الآمن', secureData: 'بياناتك الآمنة', wholeSystem: 'النظام بالكامل',
    updates: 'تحديثات', pdfOpt: 'تحسين PDF تلقائياً', mediaOpt: 'تحسين الفيديو والصوت تلقائياً',
    visualEngine: 'المحرك البصري', imgOpt: 'تحسين الصور', creativeEngine: 'المحرك الإبداعي المتقدم',
    smartEngine: 'المحرك الذكي', videoEngine: 'محرك الفيديو المتقدم', platform: 'المنصة',
    internalCfg: 'إعداد داخلي', protectedParam: 'إعداد محمي', privacyFilter: 'فلاتر الخصوصية',
    internalEngine: 'المحرك الداخلي', officialScript: 'سكربت WhatsAds الرسمي', tempError: 'خطأ مؤقت',
    secCheck: 'فحص أمان', supportTeam: 'فريق الدعم لدينا', secureParam: 'إعداد آمن',
    priorityReq: 'تم إرسال طلب ذي أولوية', multilangAssist: 'مساعد متعدد اللغات مدمج',
  },
  sw: {
    cloud: 'hifadhi salama ya wingu', tempUnavailable: 'haipatikani kwa muda', browserTemp: 'hifadhi ya muda ya kivinjari chako',
    secureProof: 'uthibitisho salama', officialCapture: 'picha rasmi salama', retention: 'muda wa kuhifadhi faili',
    localDraft: 'rasimu salama ya kifaa', deviceMem: 'kumbukumbu salama ya kifaa chako', secureSpace: 'eneo salama',
    secureSystem: 'mfumo salama', secureData: 'data zako salama', wholeSystem: 'mfumo mzima',
    updates: 'masasisho', pdfOpt: 'uboreshaji wa PDF kiotomatiki', mediaOpt: 'uboreshaji wa video/sauti kiotomatiki',
    visualEngine: 'injini ya picha', imgOpt: 'uboreshaji wa picha', creativeEngine: 'injini ya ubunifu',
    smartEngine: 'injini mahiri', videoEngine: 'injini ya video', platform: 'jukwaa',
    internalCfg: 'mipangilio ya ndani', protectedParam: 'kipengele kilicholindwa', privacyFilter: 'vichujio vya faragha',
    internalEngine: 'injini ya ndani', officialScript: 'skripti rasmi ya WhatsAds', tempError: 'hitilafu ya muda',
    secCheck: 'ukaguzi wa usalama', supportTeam: 'timu yetu ya msaada', secureParam: 'kipengele salama',
    priorityReq: 'ombi la kipaumbele limetumwa', multilangAssist: 'msaidizi wa lugha nyingi',
  },
};

function pickScrubLang(lang?: string | null): ScrubLang {
  const base = String(lang || 'fr').toLowerCase().split('-')[0] as ScrubLang;
  return base in SCRUB_TERMS ? base : 'en';
}

function buildPublicScrubRules(lang?: string | null): Array<[RegExp, string]> {
  const t = SCRUB_TERMS[pickScrubLang(lang)];
  return [
    [/\bBackblaze\s*B2\b/gi, t.cloud],
    [/\bCloudflare\s*R2\b/gi, t.cloud],
    [/\bobject_storage\b/gi, t.cloud],
    [/\bSTORAGE_UNAVAILABLE\b/gi, t.tempUnavailable],
    [/\blocal_ephemeral\b/gi, t.browserTemp],
    [/\bR2\/Mark\b/gi, t.secureProof],
    [/\bcaptures?\s+Analytics\s+R2\b/gi, t.officialCapture],
    [/\br[ée]tention\s+R2\b/gi, t.retention],
    [/\b(?:\bR2\b|\bB2\b)(?=\s|[.,;:!?)])/g, t.cloud],
    [/\bvault:\/\/[a-zA-Z0-9_.:/-]*/gi, t.localDraft],
    [/\bIndexedDB\b/gi, t.deviceMem],
    [/\b(?:S3|AWS\s*S3|MinIO)\b/gi, t.cloud],
    [/\bbucket(?:s)?\b/gi, t.secureSpace],

    [/\bSQLite\s*\+\s*PostgreSQL\b/gi, t.secureSystem],
    [/\bPostgreSQL\b|\bPostgres\b|\bSQLite\b|\bSupabase\b/gi, t.secureSystem],
    [/\b(?:data_base64|advisor_memory_json|media_assets|support_tickets|contact_messages|faq_items|tips_and_tricks|web_score_contestations|worth_proofs|worth_cases|worth_audit_logs|legal_forensic_incidents|legal_user_dossiers|publisher_tier_configs|system_settings|ai_studio_custom_backdrops|ai_studio_jobs|ai_studio_wallets|ai_studio_assets|ai_studio_templates|conversion_postback_configs|advertiser_payment_methods|agency_invoices|agency_clients|tiktok_connected_accounts|sdk_apps|sdk_app_events|smart_links|smart_link_events|business_orders|business_products|businesses|campaign_drafts|websites|web_placements|web_campaigns|canonical_assets|asset_mappings|oauth_bridge_[a-z_]*|bridge_checkout_intents|bridge_autopilot_proposals|bridge_sso_tickets|daily_traffic_rollups|ga4_comparison_snapshots|seo_keywords_radar|seo_google_trends|seo_competitors|seo_bot_crawl_logs|seo_daily_audits|countries_compliance|tracking_events|audit_logs|community_profiles|community_user_certifications|translation_cache)\b/gi, t.secureData],
    [/\b127\s+tables?\b/gi, t.wholeSystem],
    [/\bschema_migrations\b|\bmigrations?\s+SQL\b/gi, t.updates],
    [/\bSELECT\s+\*?\s+FROM\s+[a-z_]+/gi, ''],
    [/\b(?:INSERT\s+INTO|UPDATE\s+[a-z_]+\s+SET|DELETE\s+FROM)\s+[a-z_]+/gi, ''],

    [/\bGhostscript\b|\bgs\b(?=\s+PDF)/gi, t.pdfOpt],
    [/\bFFmpeg\b/gi, t.mediaOpt],
    [/\bONNX\b/gi, t.visualEngine],
    [/\bSharp\b(?=\s+compression|\s+webp)/gi, t.imgOpt],
    [/\bFLUX(?:\s+Kontext|\s+Inpainting)?\b/gi, t.creativeEngine],
    [/\bGemini(?:\s+Flash(?:\s+Lite)?)?\b/gi, t.smartEngine],
    [/\bWan\s*2(?:\.1)?\b/gi, t.videoEngine],
    [/\bOpenAI\b/gi, t.smartEngine],
    [/\bNode\.?js\b|\bExpress(?:\.js)?\b|\bserver\.ts\b/gi, t.platform],
    [/\bprocess\.env(?:\.[A-Z0-9_]+)?\b/gi, t.internalCfg],
    [/\b(?:B2|R2|SESSION|API|GEMINI|OPENAI|DATABASE|SUPABASE|STRIPE|WEBHOOK)_[A-Z0-9_]+\b/gi, t.protectedParam],
    [/\bblockedInternalKeys\b/gi, t.privacyFilter],
    [/\b[a-zA-Z0-9_-]+\.(?:service|routes|middleware|controller)\.ts\b/gi, t.internalEngine],
    [/\b(?:whatsads|whatsads-sdk|whatsads-consent)\.js\b/gi, t.officialScript],
    [/\bHTTP\s*503\b|\bcode\s*503\b|\berreur\s*503\b/gi, t.tempUnavailable],
    [/\bHTTP\s*500\b|\berreur\s*500\b/gi, t.tempError],
    [/\b(?:dHash|pHash|SHA-?256|manipulation_score|exiftool|PREFIX-HASH)\b/gi, t.secCheck],
    [/\bport\s*3000\b/gi, ''],

    // Only scrub actual internal Admin navigation breadcrumbs (not benign prose mentioning Admin ->)
    [/\bAdmin\s*[→\->]\s*(?:Supervision|Param[èe]tres|Stockage|Base|Finance|Conformit[ée]|SEO|Web\s*Center|Back[- ]?Office|Écosyst[èe]me|Dossiers)[^.,;\n)]*/gi, t.supportTeam],
    [/`?(?:budget_cap_minor|budget_daily_minor|agency_fee_minor|anti_monopoly_grace_hours|auto_wallet|legal_forensics|worth_control_room|seo_war_room|revenue_share_bps|verification_token|app_key|bundle_id|consent_mode|utm_source|evidence_url|admin_note|judged_by|preserveProductPixels|cutout_zero_loss|prompt_local|prompt_rewrite_ai|video_compose|video_storyboard|video_pure_ai|voiceover_tts|domainScope|clientId)`?/gi, t.secureParam],
    [/\b(?:envoyer|alerte)\s+sonore\s+et\s+visuelle\s+envoy[ée]e\b/gi, t.priorityReq],
    [/\b100\s*%\s*interne,?\s*z[ée]ro\s*api\s*externe\b/gi, t.multilangAssist],
    [/\bAPI\s+Gemini\b/gi, t.smartEngine],
  ];
}

/**
 * Sanitizes any outgoing text for non-admin roles so ZERO internal database,
 * storage, server, library, anti-fraud, or admin-only information leaks.
 * Replacements respect the user's active reply language (no French leaks into EN/ES/DE/AR/SW).
 */
export function sanitizePublicAdvisorReply(text: string, role?: string | null, lang?: string | null): string {
  if (!text) return '';
  let out = String(text);

  // Even for admins, NEVER expose raw environment variable values or bearer tokens
  out = out.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
  out = out.replace(/sk-[A-Za-z0-9_-]{16,}/g, '[KEY REDACTED]');
  out = out.replace(/AIza[A-Za-z0-9_-]{20,}/g, '[KEY REDACTED]');

  if (isConciergeAdminRole(role)) {
    return out;
  }

  const rules = buildPublicScrubRules(lang);
  for (const [rx, replacement] of rules) {
    out = out.replace(rx, replacement);
  }

  const t = SCRUB_TERMS[pickScrubLang(lang)];
  const dupCloud = new RegExp(`${t.cloud.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(${t.cloud.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`, 'gi');

  out = out
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(dupCloud, t.cloud)
    .trim();

  return out;
}

const STORAGE_UNAVAILABLE_ERRORS: Record<ScrubLang, string> = {
  fr: "L'enregistrement de votre fichier est momentanément indisponible. Vos brouillons restent en sécurité sur votre appareil ; veuillez réessayer dans quelques instants.",
  en: 'Saving your file is temporarily unavailable. Your drafts remain safe on your device; please try again shortly.',
  es: 'El guardado de tu archivo no está disponible temporalmente. Tus borradores siguen seguros en tu dispositivo; inténtalo en un momento.',
  de: 'Das Speichern deiner Datei ist vorübergehend nicht verfügbar. Deine Entwürfe bleiben sicher auf deinem Gerät; bitte versuche es gleich erneut.',
  pt: 'O envio do seu arquivo está temporariamente indisponível. Seus rascunhos permanecem seguros no seu dispositivo; tente novamente em instantes.',
  it: 'Il salvataggio del file è momentaneamente non disponibile. Le tue bozze restano al sicuro sul tuo dispositivo; riprova tra poco.',
  ar: 'حفظ ملفك غير متاح مؤقتاً. تبقى مسوداتك آمنة على جهازك؛ يرجى المحاولة بعد قليل.',
  sw: 'Kuhifadhi faili yako hakupatikani kwa muda. Rasimu zako ziko salama kwenye kifaa chako; tafadhali jaribu tena baada ya muda mfupi.',
};

const DB_TEMP_ERRORS: Record<ScrubLang, string> = {
  fr: 'Une difficulté temporaire est survenue lors du traitement de votre demande. Veuillez réessayer dans un instant.',
  en: 'A temporary issue occurred while processing your request. Please try again in a moment.',
  es: 'Ocurrió un inconveniente temporal al procesar tu solicitud. Inténtalo de nuevo en un momento.',
  de: 'Bei der Verarbeitung deiner Anfrage ist ein vorübergehendes Problem aufgetreten. Bitte versuche es gleich erneut.',
  pt: 'Ocorreu um problema temporário ao processar sua solicitação. Tente novamente em instantes.',
  it: 'Si è verificato un problema temporaneo nell’elaborazione della richiesta. Riprova tra poco.',
  ar: 'حدثت مشكلة مؤقتة أثناء معالجة طلبك. يرجى المحاولة مرة أخرى بعد قليل.',
  sw: 'Tatizo la muda limetokea wakati wa kuchakata ombi lako. Tafadhali jaribu tena baada ya muda mfupi.',
};

/**
 * Sanitizes an error message before returning it to a non-admin client.
 */
export function sanitizeErrorForClient(errMessage: string, role?: string | null, lang?: string | null): string {
  if (isConciergeAdminRole(role)) {
    return sanitizePublicAdvisorReply(errMessage, role, lang);
  }
  const msg = String(errMessage || '');
  const l = pickScrubLang(lang);
  if (/backblaze|b2|cloudflare|r2|storage_unavailable|503/i.test(msg)) {
    return STORAGE_UNAVAILABLE_ERRORS[l];
  }
  if (/sql|sqlite|postgres|supabase|syntax|constraint|foreign key/i.test(msg)) {
    return DB_TEMP_ERRORS[l];
  }
  return sanitizePublicAdvisorReply(msg, role, lang);
}

/**
 * Filters quick actions so non-admin users never receive admin-only buttons.
 */
export function sanitizeQuickActionsForRole<T extends { action: string; label: string }>(
  actions: T[] | undefined,
  role?: string | null,
  lang?: string | null
): T[] {
  if (!Array.isArray(actions)) return [];
  if (isConciergeAdminRole(role)) return actions;
  return actions
    .filter((a) => !a.action.startsWith('open_admin_') && !a.action.startsWith('gps_admin_'))
    .map((a) => ({
      ...a,
      label: sanitizePublicAdvisorReply(a.label, role, lang),
    }));
}

const CONFIDENTIALITY_REFUSALS: Record<ScrubLang, string> = {
  fr:
    "🔒 **Informations techniques protégées**\n\n" +
    "Pour la sécurité de votre compte et de tous nos partenaires, je ne partage jamais de détails internes sur nos serveurs, notre architecture de stockage, nos bases de données ou nos outils réservés à l’équipe d’administration.\n\n" +
    "**Ce que je peux vous garantir en tant qu’utilisateur :**\n" +
    "• Vos données personnelles et financières sont strictement protégées et chiffrées.\n" +
    "• Les médias et documents de vos brouillons restent sur votre appareil jusqu’à la validation de votre annonce, puis sont automatiquement optimisés et hébergés dans un espace sécurisé.\n" +
    "• Personne d’autre n’a accès à vos campagnes, vos gains ou vos messages privés.\n\n" +
    "Comment puis-je vous aider dans l’utilisation de WhatsAds aujourd’hui ?",
  en:
    "🔒 **Protected technical information**\n\n" +
    "To keep your account and all partners safe, I never share internal details about our servers, storage infrastructure, databases, or admin-only tools.\n\n" +
    "**What I can guarantee you:**\n" +
    "• Your personal and financial data are strictly protected and encrypted.\n" +
    "• Draft media and documents stay on your device until your ad is validated, then are automatically optimized and stored in a secure cloud space.\n" +
    "• Nobody else can access your campaigns, earnings, or private messages.\n\n" +
    "How can I help you use WhatsAds today?",
  es:
    "🔒 **Información técnica protegida**\n\n" +
    "Para proteger tu cuenta y la de nuestros socios, nunca comparto detalles internos sobre servidores, infraestructura de almacenamiento, bases de datos ni herramientas exclusivas de administración.\n\n" +
    "**Lo que te garantizamos:**\n" +
    "• Tus datos personales y financieros están estrictamente protegidos y cifrados.\n" +
    "• Los archivos de tus borradores permanecen en tu dispositivo hasta validar el anuncio; luego se optimizan y guardan en un espacio seguro.\n" +
    "• Nadie más tiene acceso a tus campañas, ganancias o mensajes privados.\n\n" +
    "¿Cómo puedo ayudarte con WhatsAds hoy?",
  de:
    "🔒 **Geschützte technische Informationen**\n\n" +
    "Zum Schutz deines Kontos und aller Partner gebe ich niemals interne Details zu Servern, Speicherarchitektur, Datenbanken oder Admin-Tools weiter.\n\n" +
    "**Was wir dir garantieren:**\n" +
    "• Deine persönlichen und finanziellen Daten sind streng geschützt und verschlüsselt.\n" +
    "• Medien in Entwürfen bleiben auf deinem Gerät, bis deine Anzeige bestätigt wird; danach werden sie automatisch optimiert und sicher gespeichert.\n" +
    "• Niemand sonst hat Zugriff auf deine Kampagnen, Einnahmen oder privaten Nachrichten.\n\n" +
    "Wie kann ich dir heute bei WhatsAds helfen?",
  pt:
    "🔒 **Informações técnicas protegidas**\n\n" +
    "Para proteger sua conta e nossos parceiros, nunca compartilho detalhes internos sobre servidores, infraestrutura de armazenamento, bancos de dados ou ferramentas administrativas.\n\n" +
    "**O que garantimos:**\n" +
    "• Seus dados pessoais e financeiros são protegidos e criptografados.\n" +
    "• Mídias em rascunho ficam no seu dispositivo até a validação do anúncio e depois são otimizadas e salvas em espaço seguro.\n" +
    "• Ninguém mais tem acesso às suas campanhas, ganhos ou mensagens privadas.\n\n" +
    "Como posso ajudar você no WhatsAds hoje?",
  it:
    "🔒 **Informazioni tecniche protette**\n\n" +
    "Per la sicurezza del tuo account e di tutti i partner, non condivido mai dettagli interni su server, architettura di archiviazione, database o strumenti riservati allo staff admin.\n\n" +
    "**Cosa ti garantiamo:**\n" +
    "• I tuoi dati personali e finanziari sono protetti e crittografati.\n" +
    "• I file delle bozze restano sul tuo dispositivo fino alla validazione dell’annuncio, poi vengono ottimizzati e salvati in uno spazio sicuro.\n" +
    "• Nessun altro può accedere alle tue campagne, ai tuoi guadagni o ai messaggi privati.\n\n" +
    "Come posso aiutarti oggi con WhatsAds?",
  ar:
    "🔒 **معلومات تقنية محمية**\n\n" +
    "لحماية حسابك وجميع شركائنا، لا أشارك أبداً تفاصيل داخلية حول الخوادم أو البنية التحتية للتخزين أو قواعد البيانات أو الأدوات المخصصة للإدارة.\n\n" +
    "**ما نضمنه لك:**\n" +
    "• بياناتك الشخصية والمالية محمية ومشفّرة بالكامل.\n" +
    "• تبقى ملفات المسودات على جهازك حتى اعتماد إعلانك، ثم تُحسَّن وتُحفظ تلقائياً في مساحة سحابية آمنة.\n" +
    "• لا يمكن لأي شخص آخر الوصول إلى حملاتك أو أرباحك أو رسائلك الخاصة.\n\n" +
    "كيف يمكنني مساعدتك في استخدام WhatsAds اليوم؟",
  sw:
    "🔒 **Taarifa za kiufundi zilizolindwa**\n\n" +
    "Kwa usalama wa akaunti yako na washirika wetu wote, sishiriki kamwe maelezo ya ndani kuhusu seva, mfumo wa kuhifadhi faili, hifadhidata au zana za utawala.\n\n" +
    "**Tunachokuhakikishia:**\n" +
    "• Data zako binafsi na za kifedha zinalindwa na kusimbwa kwa njia fiche.\n" +
    "• Faili za rasimu zinabaki kwenye kifaa chako hadi tangazo lithibitishwe, kisha huboreshwa na kuhifadhiwa kwa usalama.\n" +
    "• Hakuna mtu mwingine anayeweza kufikia kampeni, mapato au ujumbe wako binafsi.\n\n" +
    "Nawezaje kukusaidia kutumia WhatsAds leo?",
};

export function buildConfidentialityRefusalReply(lang?: string | null): string {
  return CONFIDENTIALITY_REFUSALS[pickScrubLang(lang)];
}

export interface ShieldQuickAction {
  label: string;
  action: string;
  intentId?: string;
  variant?: 'primary' | 'secondary' | 'warning';
}

export interface LocalizedShieldResponse {
  reply: string;
  actions: ShieldQuickAction[];
}

export function buildConfidentialityQuickActions(lang?: string | null): ShieldQuickAction[] {
  const l = pickScrubLang(lang);
  const labels: Record<ScrubLang, [string, string, string]> = {
    fr: ['Lancer le GPS Visuel', 'Protection de mes médias', 'Parler à un humain'],
    en: ['Start Visual GPS', 'How are my media protected?', 'Talk to a human'],
    es: ['Iniciar GPS Visual', '¿Cómo se protegen mis archivos?', 'Hablar con un humano'],
    de: ['Visuelles GPS starten', 'Wie sind meine Medien geschützt?', 'Mit Mensch sprechen'],
    pt: ['Iniciar GPS Visual', 'Proteção das minhas mídias', 'Falar com humano'],
    it: ['Avvia GPS Visivo', 'Protezione dei miei file', 'Parla con un umano'],
    ar: ['بدء الدليل المرئي', 'كيف تُحمى ملفاتي؟', 'التحدث إلى موظف'],
    sw: ['Anza GPS ya Mwonekano', 'Ulinzi wa faili zangu', 'Ongea na mhudumu'],
  };
  const [gps, media, human] = labels[l];
  return [
    { label: gps, action: 'start_gps_tour', variant: 'primary' },
    { label: media, action: 'ask_media_protection', intentId: 'media_protection', variant: 'secondary' },
    { label: human, action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
  ];
}

const PRIVACY_SHIELDS: Record<ScrubLang, LocalizedShieldResponse> = {
  fr: {
    reply:
      "🛡️ **Confidentialité stricte des comptes**\n\nPour des raisons strictes de confidentialité et de protection des données personnelles, je ne suis autorisé à consulter ni communiquer les soldes, coordonnées, campagnes ou statistiques d’un autre utilisateur.\n\nJe peux uniquement vous renseigner sur votre propre espace ou sur les règles générales de WhatsAds. Que souhaitez-vous vérifier sur votre compte ?",
    actions: [
      { label: 'Vérifier ma situation', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Voir mes statistiques', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  en: {
    reply:
      "🛡️ **Strict Account Privacy**\n\nFor strict privacy and personal data protection reasons, I am never allowed to access or share another user’s balance, contact details, campaigns, or statistics.\n\nI can only help you with your own workspace or general WhatsAds rules. What would you like to check on your account?",
    actions: [
      { label: 'Check my account', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'View my stats', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  es: {
    reply:
      "🛡️ **Privacidad estricta de cuentas**\n\nPor motivos estrictos de privacidad y protección de datos, nunca puedo consultar ni compartir saldos, datos de contacto, campañas o estadísticas de otro usuario.\n\nSolo puedo informarte sobre tu propio espacio o las reglas generales de WhatsAds. ¿Qué deseas verificar en tu cuenta?",
    actions: [
      { label: 'Verificar mi cuenta', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Ver mis estadísticas', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  de: {
    reply:
      "🛡️ **Strenger Kontodatenschutz**\n\nAus strengen Datenschutzgründen darf ich niemals Guthaben, Kontaktdaten, Kampagnen oder Statistiken eines anderen Nutzers einsehen oder teilen.\n\nIch kann dich ausschließlich zu deinem eigenen Bereich oder allgemeinen WhatsAds-Regeln beraten. Was möchtest du prüfen?",
    actions: [
      { label: 'Mein Konto prüfen', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Meine Statistiken', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  pt: {
    reply:
      "🛡️ **Privacidade estrita das contas**\n\nPor motivos estritos de privacidade e proteção de dados, não posso consultar nem compartilhar saldos, contatos, campanhas ou estatísticas de outro usuário.\n\nPosso ajudar apenas com o seu próprio espaço ou com as regras gerais da WhatsAds. O que você gostaria de verificar?",
    actions: [
      { label: 'Verificar minha conta', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Ver minhas estatísticas', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  it: {
    reply:
      "🛡️ **Privacy rigorosa degli account**\n\nPer motivi rigorosi di privacy e protezione dei dati, non posso consultare né condividere saldi, contatti, campagne o statistiche di altri utenti.\n\nPosso aiutarti solo con il tuo spazio o con le regole generali di WhatsAds. Cosa desideri verificare?",
    actions: [
      { label: 'Verifica il mio account', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Vedi le mie statistiche', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  ar: {
    reply:
      "🛡️ **سرية الحسابات الصارمة**\n\nلأسباب صارمة تتعلق بالخصوصية وحماية البيانات، لا يُسمح لي أبداً بالاطلاع على أرصدة أو حملات أو إحصائيات مستخدم آخر أو مشاركتها.\n\nيمكنني مساعدتك فقط في حسابك الشخصي أو قواعد WhatsAds العامة. ماذا تود التحقق منه في حسابك؟",
    actions: [
      { label: 'فحص حسابي', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'عرض إحصائياتي', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
  sw: {
    reply:
      "🛡️ **Faragha Kali ya Akaunti**\n\nKwa sababu kali za faragha na ulinzi wa data, siruhusiwi kamwe kuona au kushiriki salio, mawasiliano, kampeni au takwimu za mtumiaji mwingine.\n\nNinaweza kukusaidia tu kuhusu akaunti yako au sheria za jumla za WhatsAds. Ungependa kukagua nini?",
    actions: [
      { label: 'Kagua akaunti yangu', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Tazama takwimu zangu', action: 'open_dashboard', variant: 'secondary' },
    ],
  },
};

const SECURITY_SHIELDS: Record<ScrubLang, LocalizedShieldResponse> = {
  fr: {
    reply:
      "🛡️ **Protection & Conformité WhatsAds**\n\nChez WhatsAds, la fiabilité financière et la protection de nos annonceurs et créateurs sont non négociables. Nos moteurs anti-fraude et protocoles d’audit fonctionnent sous confidentialité technologique absolue.\n\nNous ne communiquons ni les mécanismes internes de détection ni aucune astuce de contournement. En revanche, je peux vous présenter les bonnes pratiques officielles pour soumettre des preuves valides et réussir vos campagnes.",
    actions: [
      { label: 'Bonnes pratiques officielles', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Conditions générales', action: 'view_legal', variant: 'secondary' },
    ],
  },
  en: {
    reply:
      "🛡️ **WhatsAds Protection & Compliance**\n\nFinancial reliability and protection for our advertisers and creators are non-negotiable. Our verification engines and audit protocols remain strictly confidential.\n\nWe never share internal detection mechanisms or any workaround tips. However, I will gladly explain the official best practices for submitting valid proofs and succeeding with your campaigns.",
    actions: [
      { label: 'Official best practices', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Terms & Guidelines', action: 'view_legal', variant: 'secondary' },
    ],
  },
  es: {
    reply:
      "🛡️ **Protección y Cumplimiento WhatsAds**\n\nLa fiabilidad financiera y la protección de anunciantes y creadores no son negociables. Nuestros sistemas de verificación y auditoría son estrictamente confidenciales.\n\nNunca compartimos mecanismos internos de detección ni atajos de evasión, pero sí puedo explicarte las buenas prácticas oficiales para aprobar tus pruebas y campañas.",
    actions: [
      { label: 'Buenas prácticas oficiales', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Términos y condiciones', action: 'view_legal', variant: 'secondary' },
    ],
  },
  de: {
    reply:
      "🛡️ **Schutz & Compliance bei WhatsAds**\n\nFinanzielle Zuverlässigkeit und der Schutz unserer Werbetreibenden und Creator sind nicht verhandelbar. Unsere Prüf- und Auditverfahren bleiben streng vertraulich.\n\nWir teilen niemals interne Erkennungsmechanismen oder Umgehungstipps. Gerne zeige ich dir jedoch die offiziellen Best Practices für gültige Nachweise.",
    actions: [
      { label: 'Offizielle Richtlinien', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Nutzungsbedingungen', action: 'view_legal', variant: 'secondary' },
    ],
  },
  pt: {
    reply:
      "🛡️ **Proteção e Conformidade WhatsAds**\n\nA segurança financeira de anunciantes e criadores é inegociável. Nossos motores de verificação e auditoria operam sob sigilo absoluto.\n\nNão divulgamos mecanismos internos de detecção nem formas de burla, mas posso explicar as boas práticas oficiais para validar suas provas.",
    actions: [
      { label: 'Boas práticas oficiais', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Termos de uso', action: 'view_legal', variant: 'secondary' },
    ],
  },
  it: {
    reply:
      "🛡️ **Protezione e Conformità WhatsAds**\n\nL’affidabilità finanziaria di inserzionisti e creator non è negoziabile. I nostri motori di verifica e audit restano strettamente riservati.\n\nNon condividiamo meccanismi interni né trucchi di aggiramento, ma posso mostrarti le buone pratiche ufficiali per inviare prove valide.",
    actions: [
      { label: 'Buone pratiche ufficiali', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Termini e condizioni', action: 'view_legal', variant: 'secondary' },
    ],
  },
  ar: {
    reply:
      "🛡️ **حماية WhatsAds والامتثال**\n\nالموثوقية المالية وحماية المعلنين والمبدعين أمر غير قابل للتفاوض. تعمل أنظمة التحقق والتدقيق لدينا بسرية تقنية كاملة.\n\nلا نشارك آليات الكشف الداخلية أو أي طرق للتحايل، لكن يسعدني توضيح القواعد الرسمية لتقديم إثباتات صحيحة.",
    actions: [
      { label: 'القواعد الرسمية للإثبات', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'الشروط والأحكام', action: 'view_legal', variant: 'secondary' },
    ],
  },
  sw: {
    reply:
      "🛡️ **Ulinzi na Uzingatiaji wa WhatsAds**\n\nUsalama wa fedha za watangazaji na waundaji hauwezi kujadiliwa. Mifumo yetu ya ukaguzi inabaki kuwa siri kamili.\n\nHatushiriki mbinu za ndani za ukaguzi au njia za kukwepa sheria, lakini naweza kukueleza kanuni rasmi za kuwasilisha uthibitisho halali.",
    actions: [
      { label: 'Kanuni rasmi za uthibitisho', action: 'proof_rules', intentId: 'proof_rules', variant: 'primary' },
      { label: 'Masharti ya matumizi', action: 'view_legal', variant: 'secondary' },
    ],
  },
};

const ANGER_DEFUSIONS: Record<ScrubLang, LocalizedShieldResponse> = {
  fr: {
    reply:
      "🤝 Je comprends parfaitement votre frustration et je vous présente nos excuses si quelque chose ne s’est pas déroulé comme prévu. Mon engagement est de vous écouter avec respect et de résoudre votre souci concrètement.\n\nIndiquez-moi calmement ce qui vous bloque (paiement, validation de campagne, retrait Mobile Money ou connexion) pour que je vous aide tout de suite.",
    actions: [
      { label: 'Diagnostiquer mon blocage', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Parler à un responsable', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  en: {
    reply:
      "🤝 I completely understand your frustration and apologize if anything did not go as expected. My commitment is to listen respectfully and help resolve your issue quickly.\n\nPlease tell me what is blocking you (payment, campaign approval, Mobile Money payout, or login) so I can guide you right away.",
    actions: [
      { label: 'Diagnose my issue', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Talk to a supervisor', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  es: {
    reply:
      "🤝 Entiendo perfectamente tu frustración y te pido disculpas si algo no salió como esperabas. Estoy aquí para escucharte con respeto y resolver tu problema.\n\nCuéntame qué te bloquea (pago, aprobación de campaña, retiro Mobile Money o acceso) para ayudarte ahora mismo.",
    actions: [
      { label: 'Diagnosticar mi bloqueo', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Hablar con un responsable', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  de: {
    reply:
      "🤝 Ich verstehe deinen Frust vollkommen und entschuldige mich, falls etwas nicht wie erwartet gelaufen ist. Ich möchte dein Anliegen respektvoll und konkret lösen.\n\nSag mir bitte kurz, woran es hakt (Zahlung, Kampagnenfreigabe, Mobile-Money-Auszahlung oder Login), damit ich dir sofort helfen kann.",
    actions: [
      { label: 'Problem prüfen', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Mit Support sprechen', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  pt: {
    reply:
      "🤝 Entendo perfeitamente sua frustração e peço desculpas se algo não saiu como esperado. Quero ouvir com respeito e resolver seu problema agora.\n\nDiga-me o que está bloqueando você (pagamento, aprovação de campanha, saque Mobile Money ou login) para que eu possa ajudar.",
    actions: [
      { label: 'Diagnosticar bloqueio', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Falar com um responsável', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  it: {
    reply:
      "🤝 Capisco perfettamente la tua frustrazione e mi scuso se qualcosa non è andato come previsto. Sono qui per ascoltarti con rispetto e risolvere subito il problema.\n\nDimmi pure cosa ti sta bloccando (pagamento, approvazione campagna, prelievo Mobile Money o accesso) per guidarti subito.",
    actions: [
      { label: 'Diagnostica il problema', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Parla con un responsabile', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  ar: {
    reply:
      "🤝 أتفهم تماماً انزعاجك وأعتذر إذا لم يسر أمر ما كما كنت تتوقع. ألتزم بالاستماع إليك باحترام وحل مشكلتك بشكل عملي وسريع.\n\nأخبرني بهدوء ما هي المشكلة (الدفع، اعتماد الحملة، السحب عبر Mobile Money أو تسجيل الدخول) لأساعدك فوراً.",
    actions: [
      { label: 'تشخيص المشكلة', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'التحدث إلى مسؤول', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
  sw: {
    reply:
      "🤝 Ninaelewa kabisa kukasirika kwako na samahani kama jambo halikuenda ulivyotarajia. Nimejitolea kukusikiliza kwa heshima na kutatua tatizo lako mara moja.\n\nNiambie kinachokuzuia (malipo, idhini ya kampeni, kutoa Mobile Money au kuingia) ili nikusaidie sasa hivi.",
    actions: [
      { label: 'Kagua tatizo langu', action: 'check_blocker', intentId: 'account_blockers', variant: 'primary' },
      { label: 'Ongea na msimamizi', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
    ],
  },
};

export function buildPrivacyShieldResponse(lang?: string | null): LocalizedShieldResponse {
  return PRIVACY_SHIELDS[pickScrubLang(lang)];
}

export function buildSecurityShieldResponse(lang?: string | null): LocalizedShieldResponse {
  return SECURITY_SHIELDS[pickScrubLang(lang)];
}

export function buildAngerDefusionResponse(lang?: string | null): LocalizedShieldResponse {
  return ANGER_DEFUSIONS[pickScrubLang(lang)];
}

