// Universal Shared 0ms Multilingual Micro-Atlas for WhatsAds Concierge 360°
// Runs identically in Browser (Edge 0ms / Offline mode) AND Express Server (Fast RAM path)
// Handles top universal intents across 8 core languages (FR, EN, ES, DE, PT, IT, AR, SW)
// with ZERO external API calls and ZERO Supabase egress.

import { normalizeUnifiedLang } from './langDetect.ts';

export type AtlasLang = 'fr' | 'en' | 'es' | 'de' | 'pt' | 'it' | 'ar' | 'sw';

export interface AtlasQuickAction {
  label: string;
  action: string;
  intentId?: string;
  variant?: 'primary' | 'secondary' | 'warning';
}

export interface AtlasHit {
  intentId: string;
  reply: string;
  suggestedQuickActions: AtlasQuickAction[];
  contextualBadges: string[];
  gpsTourId?: string | null;
  escalatedToHuman?: boolean;
}

const SUPPORTED_ATLAS_LANGS = new Set<AtlasLang>(['fr', 'en', 'es', 'de', 'pt', 'it', 'ar', 'sw']);

function pickAtlasLang(lang?: string | null): AtlasLang | null {
  const base = normalizeUnifiedLang(lang).split('-')[0] as AtlasLang;
  return SUPPORTED_ATLAS_LANGS.has(base) ? base : null;
}

// Intent matchers tested against the RAW user message across multiple languages (0 network!)
const INTENT_MATCHERS: Array<{ id: string; re: RegExp }> = [
  {
    id: 'greeting',
    re: /^(?:bonjour|bonsoir|salut|coucou|bjr|slt|hello|hi|hey|good\s+(?:morning|afternoon|evening)|hola|buenos\s+d[ií]as|buenas(?:\s+tardes|\s+noches)?|hallo|guten\s+(?:tag|morgen|abend)|ol[aá]|bom\s+dia|boa\s+tarde|ciao|buongiorno|buonasera|habari|jambo|مرحبا|السلام\s+عليكم|أهلا)(?:\s+(?:there|team|everyone|whatsads|[cç]a\s+va|comment\s+(?:allez[- ]vous|vas[- ]tu)|how\s+are\s+you|qu[eé]\s+tal|wie\s+geht'?s|tudo\s+bem|come\s+stai|habari\s+gani))?[!.,?\s]*$/i,
  },
  {
    id: 'pricing_min_views',
    re: /^(?=.*(?:tarif|prix|co[uû]t|combien|price|pricing|cost|how\s+much|rates?|precio|precios|costo|cu[aá]nto|preis|preise|kosten|wieviel|pre[cç]o|custa|prezzo|prezzi|costa|السعر|الأسعار|كم|bei|gharama))(?=.{0,90}$)(?!.*(?:studio|cr[eé]a|flux|video|vid[eé]o|audio|cr[eé]dit|credit|abonnement|subscription|tiktok|youtube|telegram|web\s*ads|agence|agency|cpv|cpm|cpc|cpl|cpa|cpd|affiliat|express\s*checkout|smart\s*links?)).*$/i,
  },
  {
    id: 'payout_momo',
    re: /^(?=.*(?:retrait|retirer|seuil|mobile\s*money|momo|withdraw|withdrawal|payout|cash\s*out|retiro|retirar|auszahlung|auszahlen|saque|sacar|levantamento|prelievo|prelevare|السحب|سحب|kutoa|malipo))(?=.{0,100}$)(?!.*(?:bloqu[eé]|refus|rejet|erreur|error|fail|pending|retard|delay|mon\s+(?:retrait|seuil|solde)|my\s+(?:payout|threshold|balance)|mi\s+(?:saldo|retiro)|mein\s+(?:guthaben|limit)|meu\s+(?:saldo|saque)|il\s+mio\s+saldo)).*$/i,
  },
  {
    id: 'visual_gps',
    re: /^(?=.*(?:gps(?:\s+visuel|\s+visual)?|fl[eè]che|guider?\s+(?:moi|pas\s+[aà]\s+pas)|visite\s+guid[eé]e|step[- ]by[- ]step\s+guide|visual\s+guide|arrow\s+guide|gu[ií]a\s+visual|visuelles?\s+gps|guia\s+visual|guida\s+visiva|دليل\s+مرئي|mwongozo))[^{}]{0,100}$/i,
  },
  {
    id: 'human_handoff',
    re: /\b(?:parler\s+[aà]\s+un\s+(?:humain|conseiller|agent|responsable)|support\s+humain|talk\s+to\s+(?:a\s+)?(?:human|agent|advisor|person|support)|speak\s+with\s+(?:a\s+)?human|hablar\s+con\s+(?:un\s+)?humano|mit\s+(?:einem\s+)?menschen\s+sprechen|falar\s+com\s+(?:um\s+)?humano|parlare\s+con\s+(?:un\s+)?umano|التحدث\s+(?:إلى|مع)\s+(?:موظف|بشري|مستشار)|mwanadamu)\b/i,
  },
  {
    id: 'studio_crea_overview',
    re: /^(?=.*(?:studio\s*cr[eé]a|creative\s*studio|cr[eé]er\s+des?\s+visuels?|retouche\s+photo|est[uú]dio\s+criativo|استوديو\s+الإبداع))(?=.{0,90}$)(?!.*(?:admin|config|tarif|cr[eé]dit|credit|quota|wan|storyboard|prix|price)).*$/i,
  },
  {
    id: 'media_protection',
    re: /^(?=.*(?:m[eé]dia|fichier|image|vid[eé]o|pdf|brouillon|draft|media|file|archivo|datei|arquivo))(?=.*(?:stock|prot[eé]g|s[eé]cur|compress|valid|stored|safe|secure|guard|gesichert|seguro|sicuro|آمن)).{0,120}$/i,
  },
  {
    id: 'anti_monopoly',
    re: /^(?=.*(?:anti[- ]?monopol|monopole|cl[oô]ture\s+auto|auto[- ]?clos|monopoly|monopolio|احتكار))[^{}]{0,110}$/i,
  },
  {
    id: 'tiktok_vs_youtube',
    re: /^(?=.*(?:tiktok|tik\s*tok|youtube|power[- ]?boost|r[eé]mun[eé]ration\s+(?:tiktok|youtube)))(?=.{0,105}$)(?!.*(?:mon|ma|mes|my|mi|mein|meu|il\s+mio|pourquoi|why|erreur|error|bloqu|reject|rejet|refus|paiement|payment|oauth|token|lien|link)).*$/i,
  },
  {
    id: 'web_ads_overview',
    re: /^(?=.*(?:web\s*ads|mon[eé]tiser\s+(?:mon|un)\s+site|emplacements?\s+web|publicit[eé]\s+web|site\s+partenaire|website\s+monetization|ad\s+placements?))(?=.{0,110}$)(?!.*(?:mon\s+score|my\s+score|contester|dispute|erreur|error|bloqu|paiement|payment)).*$/i,
  },
  {
    id: 'local_express_checkout',
    re: /^(?=.*(?:express\s*checkout|vitrine\s+locale?|boutique\s+locale?|local\s+(?:shop|store|commerce)|commerce\s+local|tienda\s+local|lokaler?\s+shop|loja\s+local|negozio\s+locale|متجر\s+محلي|duka\s+la\s+ndani))(?=.{0,110}$)(?!.*(?:ma\s+commande|my\s+order|mon\s+colis|erreur|error|bloqu|rembours|refund)).*$/i,
  },
  {
    id: 'smart_links_overview',
    re: /^(?=.*(?:smart\s*links?|liens?\s+intelligents?|routed?\s+links?|enlaces?\s+inteligentes?|الروابط\s+الذكية|viungo\s+vya\s+akili))(?=.{0,105}$)(?!.*(?:mon\s+lien|my\s+link|cass[eé]|broken|erreur|error|stats?|clics?)).*$/i,
  },
  {
    id: 'proof_rules',
    re: /^(?=.*(?:r[eè]gles?\s+de\s+preuves?|preuves?\s+(?:valides?|officielles?)|watermark|filigrane|bonnes\s+pratiques|proof\s+rules?|valid\s+proof|official\s+best\s+practices|reglas?\s+de\s+pruebas?|nachweisregeln|regras?\s+de\s+provas?|regole\s+prove|قواعد\s+الإثبات|kanuni\s+za\s+uthibitisho))(?=.{0,115}$)(?!.*(?:ma\s+preuve|my\s+proof|rejet[eé]|rejected|contester|appel|appeal)).*$/i,
  },
  {
    id: 'account_blockers',
    re: /^(?=.*(?:blocage\s+compte|compte\s+bloqu[eé]|d[eé]bloquer|kyc|v[eé]rifier\s+(?:mon\s+compte|ma\s+situation)|diagnostiquer\s+(?:mon\s+)?blocage|account\s+block|unblock\s+account|verify\s+my\s+account|diagnose\s+(?:my\s+)?issue|cuenta\s+bloqueada|konto\s+gesperrt|conta\s+bloqueada|account\s+bloccato|حساب\s+محظور|akaunti\s+imezuiwa))(?=.{0,110}$).*$/i,
  },
];

interface LocalizedIntentContent {
  reply: string;
  actions: AtlasQuickAction[];
  badge: string;
  gpsTourId?: string;
  escalated?: boolean;
}

const ATLAS: Record<string, Record<AtlasLang, LocalizedIntentContent>> = {
  greeting: {
    fr: {
      reply: '👋 Bonjour ! Je suis votre Concierge 360° WhatsAds. Écrivez dans la langue de votre choix : je vous réponds instantanément dans la même langue.\n\nComment puis-je vous aider ?',
      badge: 'Instantané',
      actions: [
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Tarifs (1 000 vues min)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Retraits Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Parler à un humain', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    en: {
      reply: '👋 Hello! I am your WhatsAds Concierge 360°. Write in any language and I will reply instantly in the exact same language.\n\nHow can I help you today?',
      badge: 'Instant',
      actions: [
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Pricing (1,000 views min)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Mobile Money Payouts', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Talk to a human', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    es: {
      reply: '👋 ¡Hola! Soy tu Concierge 360° de WhatsAds. Escribe en cualquier idioma y te responderé al instante en ese mismo idioma.\n\n¿En qué puedo ayudarte hoy?',
      badge: 'Instantáneo',
      actions: [
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Tarifas (mín. 1.000 vistas)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Retiros Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Hablar con un humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    de: {
      reply: '👋 Hallo! Ich bin dein WhatsAds Concierge 360°. Schreib in jeder Sprache — ich antworte dir sofort in derselben Sprache.\n\nWie kann ich dir heute helfen?',
      badge: 'Sofort',
      actions: [
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Preise (ab 1.000 Aufrufen)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Mobile Money Auszahlung', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Mit Mensch sprechen', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '👋 Olá! Sou seu Concierge 360° da WhatsAds. Escreva em qualquer idioma e responderei instantaneamente no mesmo idioma.\n\nComo posso ajudar hoje?',
      badge: 'Instantâneo',
      actions: [
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Preços (mín. 1.000 views)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Saques Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Falar com humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    it: {
      reply: '👋 Ciao! Sono il tuo Concierge 360° di WhatsAds. Scrivi in qualsiasi lingua e ti risponderò subito nella stessa lingua.\n\nCome posso aiutarti oggi?',
      badge: 'Istantaneo',
      actions: [
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Tariffe (min. 1.000 view)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Prelievi Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Parla con un umano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '👋 مرحباً! أنا كونسيرج WhatsAds 360°. اكتب بأي لغة وسأرد عليك فوراً بنفس اللغة.\n\nكيف يمكنني مساعدتك اليوم؟',
      badge: 'فوري',
      actions: [
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'primary' },
        { label: 'الأسعار (1000 مشاهدة كحد أدنى)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'السحب عبر Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'التحدث إلى موظف', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '👋 Habari! Mimi ni Concierge 360° wa WhatsAds. Andika kwa lugha yoyote nami nitakujibu papo hapo kwa lugha hiyo hiyo.\n\nNikusaidieje leo?',
      badge: 'Haraka',
      actions: [
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'primary' },
        { label: 'Bei (mitazamo 1,000+)', action: 'view_pricing', intentId: 'pricing_min_views', variant: 'secondary' },
        { label: 'Kutoa Mobile Money', action: 'view_payout', intentId: 'payout_momo', variant: 'secondary' },
        { label: 'Ongea na mhudumu', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
  },
  pricing_min_views: {
    fr: {
      reply: '💰 **Tarifs officiels WhatsAds**\n\n• **Volume minimum** : 1 000 vues garanties par campagne.\n• **Facturation transparente** : 8 modèles disponibles (CPV, CPM, CPC, CPL, CPA, CPD, forfait et hybride) affichés avant validation.\n• **Protection sous séquestre** : votre budget reste protégé et n’est débloqué qu’au fil des preuves vérifiées.\n• **Astuce** : ouvrez le créateur de campagne pour obtenir le devis exact selon votre pays et votre canal.',
      badge: 'Tarifs officiels',
      actions: [
        { label: 'Créer une campagne', action: 'open_builder', variant: 'primary' },
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    en: {
      reply: '💰 **Official WhatsAds Pricing**\n\n• **Minimum volume**: 1,000 guaranteed views per campaign.\n• **Transparent billing**: 8 models supported (CPV, CPM, CPC, CPL, CPA, CPD, flat fee, and hybrid), shown upfront before launch.\n• **Escrow protection**: your budget stays protected and is released only as verified proofs are approved.\n• **Tip**: open the campaign builder to see the exact live quote for your country and channel.',
      badge: 'Official pricing',
      actions: [
        { label: 'Create a campaign', action: 'open_builder', variant: 'primary' },
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    es: {
      reply: '💰 **Tarifas oficiales de WhatsAds**\n\n• **Volumen mínimo**: 1.000 vistas garantizadas por campaña.\n• **Facturación transparente**: 8 modelos (CPV, CPM, CPC, CPL, CPA, CPD, tarifa fija e híbrida) visibles antes de validar.\n• **Protección en custodia**: tu presupuesto se libera solo cuando se aprueban pruebas verificadas.\n• **Consejo**: abre el creador de campañas para ver el precio exacto según tu país y canal.',
      badge: 'Tarifas oficiales',
      actions: [
        { label: 'Crear campaña', action: 'open_builder', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    de: {
      reply: '💰 **Offizielle WhatsAds-Preise**\n\n• **Mindestvolumen**: 1.000 garantierte Aufrufe pro Kampagne.\n• **Transparente Abrechnung**: 8 Modelle (CPV, CPM, CPC, CPL, CPA, CPD, Pauschale & Hybrid), vor dem Start sichtbar.\n• **Treuhandschutz**: Dein Budget bleibt geschützt und wird erst bei geprüften Nachweisen freigegeben.\n• **Tipp**: Öffne den Kampagnen-Builder für den genauen Live-Preis nach Land und Kanal.',
      badge: 'Offizielle Preise',
      actions: [
        { label: 'Kampagne erstellen', action: 'open_builder', variant: 'primary' },
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '💰 **Preços oficiais da WhatsAds**\n\n• **Volume mínimo**: 1.000 visualizações garantidas por campanha.\n• **Cobrança transparente**: 8 modelos (CPV, CPM, CPC, CPL, CPA, CPD, fixo e híbrido), mostrados antes da confirmação.\n• **Proteção em custódia**: seu orçamento só é liberado mediante provas verificadas.\n• **Dica**: abra o criador de campanhas para ver o orçamento exato para seu país e canal.',
      badge: 'Preços oficiais',
      actions: [
        { label: 'Criar campanha', action: 'open_builder', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    it: {
      reply: '💰 **Tariffe ufficiali WhatsAds**\n\n• **Volume minimo**: 1.000 visualizzazioni garantite per campagna.\n• **Fatturazione trasparente**: 8 modelli (CPV, CPM, CPC, CPL, CPA, CPD, fisso e ibrido) mostrati prima del lancio.\n• **Protezione in deposito**: il budget viene sbloccato solo con prove verificate.\n• **Consiglio**: apri il creatore di campagne per il preventivo esatto.',
      badge: 'Tariffe ufficiali',
      actions: [
        { label: 'Crea campagna', action: 'open_builder', variant: 'primary' },
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '💰 **أسعار WhatsAds الرسمية**\n\n• **الحد الأدنى**: 1,000 مشاهدة مضمونة لكل حملة.\n• **فوترة شفافة**: 8 نماذج متاحة (CPV، CPM، CPC، CPL، CPA، CPD، ثابت وهجين) تُعرض قبل التأكيد.\n• **حماية مالية**: يبقى رصيدك محمياً ولا يُصرف إلا بعد اعتماد الإثباتات.\n• **نصيحة**: افتح منشئ الحملات لمشاهدة التكلفة الدقيقة لبلدك وقناتك.',
      badge: 'الأسعار الرسمية',
      actions: [
        { label: 'إنشاء حملة', action: 'open_builder', variant: 'primary' },
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '💰 **Bei Rasmi za WhatsAds**\n\n• **Kiwango cha chini**: mitazamo 1,000 ya uhakika kwa kila kampeni.\n• **Malipo wazi**: mifumo 8 ya malipo (CPV, CPM, CPC, CPL, CPA, CPD, bei ya kudumu na mseto).\n• **Ulinzi wa fedha**: bajeti yako inalindwa hadi uthibitisho utakapoidhinishwa.\n• **Dokezo**: fungua kiunda kampeni kuona bei kamili kwa nchi yako.',
      badge: 'Bei rasmi',
      actions: [
        { label: 'Unda kampeni', action: 'open_builder', variant: 'primary' },
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
  },
  payout_momo: {
    fr: {
      reply: '💸 **Retraits Mobile Money**\n\n• **Comment retirer** : ouvrez votre **Portefeuille**, saisissez le montant disponible et votre numéro Mobile Money vérifié.\n• **Seuils officiels** : consultez le seuil exact appliqué à votre palier éditeur directement dans votre Portefeuille.\n• **Sécurité** : vérification d’identité / code OTP requis avant le transfert pour protéger vos gains.\n• Besoin d’aide sur un retrait en cours ? Dites-moi « mon retrait » ou demandez un conseiller humain.',
      badge: 'Retraits sécurisés',
      actions: [
        { label: 'Ouvrir Portefeuille', action: 'open_wallet', variant: 'primary' },
        { label: 'Parler à un humain', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    en: {
      reply: '💸 **Mobile Money Withdrawals**\n\n• **How to withdraw**: open your **Wallet**, enter your available balance and verified Mobile Money number.\n• **Minimum threshold**: the exact threshold for your publisher tier is displayed directly inside your Wallet.\n• **Security**: identity / OTP verification protects every transfer.\n• Need help with an ongoing withdrawal? Reply with “my payout” or ask for a human advisor.',
      badge: 'Secure payouts',
      actions: [
        { label: 'Open Wallet', action: 'open_wallet', variant: 'primary' },
        { label: 'Talk to a human', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    es: {
      reply: '💸 **Retiros Mobile Money**\n\n• **Cómo retirar**: abre tu **Cartera**, introduce el importe disponible y tu número Mobile Money verificado.\n• **Umbral mínimo**: consulta el mínimo exacto de tu nivel directamente en tu Cartera.\n• **Seguridad**: cada transferencia está protegida por verificación OTP.\n• ¿Dudas sobre un retiro en curso? Escribe «mi retiro» o solicita un asesor humano.',
      badge: 'Retiros seguros',
      actions: [
        { label: 'Abrir Cartera', action: 'open_wallet', variant: 'primary' },
        { label: 'Hablar con un humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    de: {
      reply: '💸 **Mobile Money Auszahlungen**\n\n• **So funktioniert’s**: Öffne dein **Wallet**, gib deinen verfügbaren Betrag und deine verifizierte Mobile-Money-Nummer ein.\n• **Mindestbetrag**: Den genauen Schwellenwert für deine Stufe siehst du direkt im Wallet.\n• **Sicherheit**: Jede Auszahlung ist durch OTP-Bestätigung geschützt.\n• Frage zu einer laufenden Auszahlung? Schreib „meine Auszahlung“ oder fordere einen Berater an.',
      badge: 'Sichere Auszahlung',
      actions: [
        { label: 'Wallet öffnen', action: 'open_wallet', variant: 'primary' },
        { label: 'Mit Mensch sprechen', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '💸 **Saques Mobile Money**\n\n• **Como sacar**: abra sua **Carteira**, informe o saldo disponível e seu número Mobile Money verificado.\n• **Valor mínimo**: o limite exato do seu nível aparece diretamente na sua Carteira.\n• **Segurança**: cada transferência é protegida por verificação OTP.\n• Precisa de ajuda com um saque? Escreva “meu saque” ou peça um consultor humano.',
      badge: 'Saques seguros',
      actions: [
        { label: 'Abrir Carteira', action: 'open_wallet', variant: 'primary' },
        { label: 'Falar com humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    it: {
      reply: '💸 **Prelievi Mobile Money**\n\n• **Come prelevare**: apri il **Portafoglio**, inserisci l’importo disponibile e il tuo numero verificato.\n• **Soglia minima**: trovi il minimo esatto del tuo livello direttamente nel Portafoglio.\n• **Sicurezza**: ogni prelievo è protetto da verifica OTP.\n• Serve aiuto su un prelievo in corso? Scrivi “il mio prelievo” o chiedi un operatore.',
      badge: 'Prelievi sicuri',
      actions: [
        { label: 'Apri Portafoglio', action: 'open_wallet', variant: 'primary' },
        { label: 'Parla con un umano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '💸 **السحب عبر Mobile Money**\n\n• **طريقة السحب**: افتح **المحفظة** وأدخل المبلغ المتاح ورقمك الموثق.\n• **الحد الأدنى**: يظهر الحد الدقيق الخاص بمستواك مباشرة داخل المحفظة.\n• **الأمان**: كل عملية سحب محمية برمز تحقق OTP.\n• هل لديك مشكلة في سحب حالي؟ اطلب التحدث إلى موظف دعم.',
      badge: 'سحب آمن',
      actions: [
        { label: 'فتح المحفظة', action: 'open_wallet', variant: 'primary' },
        { label: 'التحدث إلى موظف', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '💸 **Kutoa Fedha kupitia Mobile Money**\n\n• **Jinsi ya kutoa**: fungua **Mkoba (Wallet)**, weka kiasi kinachopatikana na namba yako iliyothibitishwa.\n• **Kiwango cha chini**: kinaonyeshwa moja kwa moja ndani ya Mkoba wako.\n• **Usalama**: kila muamala unalindwa na uthibitisho wa OTP.\n• Unahitaji msaada? Omba kuongea na mhudumu.',
      badge: 'Malipo salama',
      actions: [
        { label: 'Fungua Mkoba', action: 'open_wallet', variant: 'primary' },
        { label: 'Ongea na mhudumu', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
  },
  visual_gps: {
    fr: {
      reply: '🧭 **GPS Visuel activé !**\nSuivez les flèches lumineuses à l’écran : je vous demande toujours votre confirmation avant d’ouvrir une nouvelle page.',
      badge: 'GPS Visuel',
      gpsTourId: 'auto',
      actions: [{ label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'primary' }],
    },
    en: {
      reply: '🧭 **Visual GPS ready!**\nFollow the highlighted arrows on screen. I always ask for confirmation before opening another page.',
      badge: 'Visual GPS',
      gpsTourId: 'auto',
      actions: [{ label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'primary' }],
    },
    es: {
      reply: '🧭 **¡GPS Visual listo!**\nSigue las flechas en pantalla. Siempre te pediré confirmación antes de abrir otra sección.',
      badge: 'GPS Visual',
      gpsTourId: 'auto',
      actions: [{ label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'primary' }],
    },
    de: {
      reply: '🧭 **Visuelles GPS bereit!**\nFolge den Pfeilen auf dem Bildschirm. Vor dem Öffnen einer anderen Seite frage ich dich immer um Bestätigung.',
      badge: 'Visuelles GPS',
      gpsTourId: 'auto',
      actions: [{ label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'primary' }],
    },
    pt: {
      reply: '🧭 **GPS Visual pronto!**\nSiga as setas na tela. Sempre peço confirmação antes de abrir outra página.',
      badge: 'GPS Visual',
      gpsTourId: 'auto',
      actions: [{ label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'primary' }],
    },
    it: {
      reply: '🧭 **GPS Visivo pronto!**\nSegui le frecce sullo schermo. Chiedo sempre conferma prima di cambiare pagina.',
      badge: 'GPS Visivo',
      gpsTourId: 'auto',
      actions: [{ label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'primary' }],
    },
    ar: {
      reply: '🧭 **الدليل المرئي جاهز!**\nاتبع الأسهم على الشاشة. أطلب منك دائماً التأكيد قبل فتح أي صفحة أخرى.',
      badge: 'GPS مرئي',
      gpsTourId: 'auto',
      actions: [{ label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'primary' }],
    },
    sw: {
      reply: '🧭 **GPS ya Mwonekano iko tayari!**\nFuata mishale kwenye skrini. Daima nitaomba ruhusa kabla ya kufungua ukurasa mwingine.',
      badge: 'GPS ya Mwonekano',
      gpsTourId: 'auto',
      actions: [{ label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'primary' }],
    },
  },
  studio_crea_overview: {
    fr: {
      reply: '🎨 **Studio Créa**\n\nCréez et améliorez vos publicités directement dans WhatsAds :\n• **Visuels & Retouche** : mode rapide local et rendu créatif avancé.\n• **Vidéo & Audio** : animations 2.5D, storyboard et voix off.\n• **Catalogues & QR** : prêts à partager sur WhatsApp, TikTok et Instagram.\n• **Téléchargement 1×** protégé selon vos crédits.',
      badge: 'Studio Créa',
      actions: [{ label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' }],
    },
    en: {
      reply: '🎨 **Creative Studio**\n\nCreate and polish ad creatives directly inside WhatsAds:\n• **Visuals & Retouch**: instant local tools and advanced creative rendering.\n• **Video & Audio**: 2.5D animations, storyboard, and voiceovers.\n• **Catalogs & QR**: ready to share on WhatsApp, TikTok, and Instagram.\n• **1× protected downloads** managed via your credits.',
      badge: 'Creative Studio',
      actions: [{ label: 'Open Creative Studio', action: 'open_ai_studio', variant: 'primary' }],
    },
    es: {
      reply: '🎨 **Studio Créa**\n\nCrea y mejora tus anuncios directamente en WhatsAds:\n• **Imágenes y Retoque**: edición local rápida y generación avanzada.\n• **Vídeo y Audio**: animaciones 2.5D, guiones gráficos y locución.\n• **Catálogos y QR**: listos para compartir en WhatsApp, TikTok e Instagram.',
      badge: 'Studio Créa',
      actions: [{ label: 'Abrir Studio Créa', action: 'open_ai_studio', variant: 'primary' }],
    },
    de: {
      reply: '🎨 **Studio Créa**\n\nErstelle und veredle Werbemittel direkt in WhatsAds:\n• **Bilder & Retusche**: schnelle lokale Tools & erweitertes Rendering.\n• **Video & Audio**: 2.5D-Animationen, Storyboard & Voiceover.\n• **Kataloge & QR**: sofort teilbar auf WhatsApp, TikTok und Instagram.',
      badge: 'Studio Créa',
      actions: [{ label: 'Studio Créa öffnen', action: 'open_ai_studio', variant: 'primary' }],
    },
    pt: {
      reply: '🎨 **Studio Créa**\n\nCrie e aprimore seus anúncios dentro da WhatsAds:\n• **Imagens e Retoque**: edição local rápida e renderização avançada.\n• **Vídeo e Áudio**: animações 2.5D, storyboard e locução.\n• **Catálogos e QR**: prontos para WhatsApp, TikTok e Instagram.',
      badge: 'Studio Créa',
      actions: [{ label: 'Abrir Studio Créa', action: 'open_ai_studio', variant: 'primary' }],
    },
    it: {
      reply: '🎨 **Studio Créa**\n\nCrea e migliora i tuoi annunci dentro WhatsAds:\n• **Immagini e Ritocco**: editing locale rapido e rendering avanzato.\n• **Video e Audio**: animazioni 2.5D, storyboard e voce fuori campo.\n• **Cataloghi e QR**: pronti per WhatsApp, TikTok e Instagram.',
      badge: 'Studio Créa',
      actions: [{ label: 'Apri Studio Créa', action: 'open_ai_studio', variant: 'primary' }],
    },
    ar: {
      reply: '🎨 **استوديو الإبداع**\n\nأنشئ إعلاناتك وحسّنها مباشرة داخل WhatsAds:\n• **صور وتحسين**: أدوات محلية سريعة وتصميم متقدم.\n• **فيديو وصوت**: تحريك 2.5D وقصص مصورة وتعليق صوتي.\n• **كتالوجات وQR**: جاهزة للمشاركة على واتساب وتيك توك وإنستغرام.',
      badge: 'استوديو الإبداع',
      actions: [{ label: 'فتح استوديو الإبداع', action: 'open_ai_studio', variant: 'primary' }],
    },
    sw: {
      reply: '🎨 **Studio Créa**\n\nUnda na uboreshe matangazo yako moja kwa moja ndani ya WhatsAds:\n• **Picha na Marekebisho**: zana za haraka na muundo wa hali ya juu.\n• **Video na Sauti**: uhuishaji wa 2.5D na sauti.\n• **Katalogi na QR**: tayari kwa WhatsApp, TikTok na Instagram.',
      badge: 'Studio Créa',
      actions: [{ label: 'Fungua Studio Créa', action: 'open_ai_studio', variant: 'primary' }],
    },
  },
  media_protection: {
    fr: {
      reply: '🛡️ **Protection de vos médias et documents**\n\n• **Avant validation de l’annonce** : vos fichiers restent en sécurité dans votre navigateur (aucun envoi prématuré).\n• **Après validation** : chaque média ou PDF est automatiquement compressé puis enregistré dans notre espace cloud sécurisé.\n• **Confidentialité** : vos fichiers privés ne sont jamais stockés localement sur le serveur.',
      badge: 'Sécurité médias',
      actions: [{ label: 'Créer une campagne', action: 'open_builder', variant: 'primary' }],
    },
    en: {
      reply: '🛡️ **How your media & documents are protected**\n\n• **Before ad approval**: your draft files stay securely inside your browser — nothing is uploaded prematurely.\n• **After approval**: every image, video, audio, or PDF is automatically compressed and stored in our secure cloud space.\n• **Privacy**: no user media or PDFs are kept on local server disks.',
      badge: 'Media security',
      actions: [{ label: 'Create a campaign', action: 'open_builder', variant: 'primary' }],
    },
    es: {
      reply: '🛡️ **Protección de tus archivos y documentos**\n\n• **Antes de validar el anuncio**: tus archivos permanecen seguros en tu navegador.\n• **Después de validar**: cada imagen, vídeo, audio o PDF se comprime automáticamente y se guarda en la nube segura.\n• **Privacidad**: ningún archivo se conserva en disco local.',
      badge: 'Seguridad',
      actions: [{ label: 'Crear campaña', action: 'open_builder', variant: 'primary' }],
    },
    de: {
      reply: '🛡️ **Schutz deiner Medien & Dokumente**\n\n• **Vor der Freigabe**: Deine Entwurfsdateien bleiben sicher in deinem Browser.\n• **Nach der Freigabe**: Jedes Bild, Video, Audio oder PDF wird automatisch komprimiert und sicher in der Cloud gespeichert.\n• **Datenschutz**: Keine lokalen Dateien auf dem Server.',
      badge: 'Sicherheit',
      actions: [{ label: 'Kampagne erstellen', action: 'open_builder', variant: 'primary' }],
    },
    pt: {
      reply: '🛡️ **Proteção dos seus arquivos**\n\n• **Antes de validar o anúncio**: seus arquivos ficam seguros no navegador.\n• **Após validar**: cada mídia ou PDF é comprimido automaticamente e salvo na nuvem segura.\n• **Privacidade**: nenhum arquivo fica armazenado localmente.',
      badge: 'Segurança',
      actions: [{ label: 'Criar campanha', action: 'open_builder', variant: 'primary' }],
    },
    it: {
      reply: '🛡️ **Protezione dei tuoi file**\n\n• **Prima della convalida**: i file restano al sicuro nel tuo browser.\n• **Dopo la convalida**: ogni media o PDF viene compresso automaticamente e salvato nel cloud sicuro.\n• **Privacy**: nessun file resta su disco locale.',
      badge: 'Sicurezza',
      actions: [{ label: 'Crea campagna', action: 'open_builder', variant: 'primary' }],
    },
    ar: {
      reply: '🛡️ **حماية ملفاتك ومستنداتك**\n\n• **قبل اعتماد الإعلان**: تبقى ملفاتك آمنة داخل متصفحك فقط.\n• **بعد الاعتماد**: يتم ضغط كل صورة أو فيديو أو صوت أو PDF تلقائياً وحفظه في سحابة آمنة.\n• **الخصوصية**: لا يتم حفظ أي ملف محلياً على الخادم.',
      badge: 'أمان الملفات',
      actions: [{ label: 'إنشاء حملة', action: 'open_builder', variant: 'primary' }],
    },
    sw: {
      reply: '🛡️ **Ulinzi wa faili zako**\n\n• **Kabla ya kuidhinisha tangazo**: faili zako zinabaki salama kwenye kivinjari chako.\n• **Baada ya kuidhinisha**: kila picha, video, sauti au PDF inabanwa kiotomatiki na kuhifadhiwa kwenye wingu salama.\n• **Faragha**: hakuna faili zinazohifadhiwa kwenye seva ya ndani.',
      badge: 'Usalama',
      actions: [{ label: 'Unda kampeni', action: 'open_builder', variant: 'primary' }],
    },
  },
  anti_monopoly: {
    fr: {
      reply: '⚖️ **Politique Anti-Monopole & Clôture automatique**\n\n• Une campagne ouverte ne peut pas bloquer indéfiniment la visibilité des autres annonceurs.\n• Les slots sont rééquilibrés équitablement entre éditeurs et les campagnes arrivées à objectif ou échéance sont clôturées automatiquement.\n• Les soldes non consommés retournent en sécurité dans le portefeuille annonceur.',
      badge: 'Équité',
      actions: [{ label: 'Ouvrir mes campagnes', action: 'open_dashboard', variant: 'primary' }],
    },
    en: {
      reply: '⚖️ **Anti-Monopoly & Auto-Close Policy**\n\n• No single campaign can lock visibility indefinitely.\n• Slots are distributed fairly across publishers, and campaigns reaching their target or deadline close automatically.\n• Any unused budget is safely returned to the advertiser wallet.',
      badge: 'Fairness',
      actions: [{ label: 'Open dashboard', action: 'open_dashboard', variant: 'primary' }],
    },
    es: {
      reply: '⚖️ **Política Antimonopolio y Cierre Automático**\n\n• Ninguna campaña puede bloquear la visibilidad indefinidamente.\n• Las campañas que alcanzan su objetivo o plazo se cierran automáticamente y el saldo no usado vuelve a tu cartera.',
      badge: 'Equidad',
      actions: [{ label: 'Abrir panel', action: 'open_dashboard', variant: 'primary' }],
    },
    de: {
      reply: '⚖️ **Anti-Monopol- & Auto-Abschluss-Regel**\n\n• Keine Kampagne darf die Sichtbarkeit dauerhaft blockieren.\n• Erreichte oder abgelaufene Kampagnen schließen automatisch, ungenutztes Guthaben geht zurück ins Wallet.',
      badge: 'Fairness',
      actions: [{ label: 'Dashboard öffnen', action: 'open_dashboard', variant: 'primary' }],
    },
    pt: {
      reply: '⚖️ **Política Antimonopólio e Fechamento Automático**\n\n• Nenhuma campanha pode bloquear a visibilidade indefinidamente.\n• Campanhas concluídas fecham automaticamente e o saldo não usado retorna à carteira.',
      badge: 'Equidade',
      actions: [{ label: 'Abrir painel', action: 'open_dashboard', variant: 'primary' }],
    },
    it: {
      reply: '⚖️ **Politica Antimonopolio e Chiusura Automatica**\n\n• Nessuna campagna può bloccare la visibilità a tempo indeterminato.\n• Il saldo non utilizzato torna automaticamente nel portafoglio inserzionista.',
      badge: 'Equità',
      actions: [{ label: 'Apri dashboard', action: 'open_dashboard', variant: 'primary' }],
    },
    ar: {
      reply: '⚖️ **سياسة منع الاحتكار والإغلاق التلقائي**\n\n• لا يمكن لأي حملة احتكار الظهور إلى ما لا نهاية.\n• تُغلق الحملات المكتملة تلقائياً ويُعاد الرصيد غير المستخدم إلى محفظة المعلن.',
      badge: 'عدالة',
      actions: [{ label: 'فتح لوحة التحكم', action: 'open_dashboard', variant: 'primary' }],
    },
    sw: {
      reply: '⚖️ **Sera ya Kuzuia Ukiritimba**\n\n• Hakuna kampeni inayoweza kuzuia matangazo mengine bila kikomo.\n• Salio ambalo halijatumika hurejeshwa kwenye mkoba wako kiotomatiki.',
      badge: 'Haki',
      actions: [{ label: 'Fungua dashibodi', action: 'open_dashboard', variant: 'primary' }],
    },
  },
  human_handoff: {
    fr: {
      reply: '🙋 **Demande transmise à notre équipe !**\n\nUn conseiller humain WhatsAds a été alerté et va prendre le relais ici très rapidement. Décrivez votre besoin ou joignez une capture d’écran pour accélérer la prise en charge.',
      badge: 'Relais humain',
      escalated: true,
      actions: [],
    },
    en: {
      reply: '🙋 **Request sent to our team!**\n\nA human WhatsAds advisor has been notified and will join this chat shortly. Feel free to share details or attach a screenshot to speed things up.',
      badge: 'Human handoff',
      escalated: true,
      actions: [],
    },
    es: {
      reply: '🙋 **¡Solicitud enviada a nuestro equipo!**\n\nUn asesor humano de WhatsAds ha sido notificado y se unirá a este chat en breve. Puedes añadir detalles o una captura de pantalla.',
      badge: 'Asesor humano',
      escalated: true,
      actions: [],
    },
    de: {
      reply: '🙋 **Anfrage an unser Team übermittelt!**\n\nEin menschlicher WhatsAds-Berater wurde benachrichtigt und übernimmt diesen Chat gleich. Du kannst gerne Details oder einen Screenshot senden.',
      badge: 'Berater angefordert',
      escalated: true,
      actions: [],
    },
    pt: {
      reply: '🙋 **Solicitação enviada à nossa equipe!**\n\nUm consultor humano da WhatsAds foi avisado e entrará neste chat em breve. Envie detalhes ou uma captura para agilizar.',
      badge: 'Suporte humano',
      escalated: true,
      actions: [],
    },
    it: {
      reply: '🙋 **Richiesta inviata al nostro team!**\n\nUn consulente umano di WhatsAds è stato avvisato e risponderà a breve. Puoi aggiungere dettagli o uno screenshot.',
      badge: 'Supporto umano',
      escalated: true,
      actions: [],
    },
    ar: {
      reply: '🙋 **تم إرسال طلبك إلى فريقنا!**\n\nتم تنبيه موظف دعم بشري في WhatsAds وسينضم إلى هذه المحادثة قريباً. يمكنك إرفاق لقطة شاشة لتسريع الحل.',
      badge: 'دعم بشري',
      escalated: true,
      actions: [],
    },
    sw: {
      reply: '🙋 **Ombi lako limetumwa kwa timu yetu!**\n\nMhudumu wa WhatsAds amearifiwa na atajiunga na gumzo hili hivi karibuni. Unaweza kuambatanisha picha ya skrini ili kuharakisha msaada.',
      badge: 'Mhudumu',
      escalated: true,
      actions: [],
    },
  },
  tiktok_vs_youtube: {
    fr: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok** : format court viral, idéal pour la notoriété rapide et les campagnes dès 1 000 vues.\n• **YouTube Power-Boost** : audience longue durée, trafic qualifié et conversion élevée.\n• **Suivi unifié** : vos preuves et performances de chaque canal remontent en temps réel dans votre tableau de bord.',
      badge: 'TikTok & YouTube',
      actions: [
        { label: 'Créer une campagne', action: 'open_builder', variant: 'primary' },
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    en: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok**: fast viral short-form reach, ideal for awareness starting from 1,000 views.\n• **YouTube Power-Boost**: high-intent long-form audience and stronger conversions.\n• **Unified tracking**: verified proofs and analytics from both channels sync to your dashboard.',
      badge: 'TikTok & YouTube',
      actions: [
        { label: 'Create a campaign', action: 'open_builder', variant: 'primary' },
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    es: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok**: alcance viral rápido en formato corto desde 1.000 vistas.\n• **YouTube Power-Boost**: audiencia de alta intención y mayor conversión.\n• **Seguimiento unificado**: pruebas y métricas sincronizadas en tu panel.',
      badge: 'TikTok y YouTube',
      actions: [
        { label: 'Crear campaña', action: 'open_builder', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    de: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok**: schnelle virale Kurzvideo-Reichweite ab 1.000 Aufrufen.\n• **YouTube Power-Boost**: qualifizierte Zielgruppe und starke Conversions.\n• **Einheitliches Tracking**: Nachweise und Kennzahlen beider Kanäle direkt im Dashboard.',
      badge: 'TikTok & YouTube',
      actions: [
        { label: 'Kampagne erstellen', action: 'open_builder', variant: 'primary' },
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok**: alcance viral rápido em vídeos curtos a partir de 1.000 views.\n• **YouTube Power-Boost**: audiência qualificada e alta conversão.\n• **Acompanhamento unificado**: provas e métricas sincronizadas no painel.',
      badge: 'TikTok e YouTube',
      actions: [
        { label: 'Criar campanha', action: 'open_builder', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    it: {
      reply: '🎬 **TikTok vs YouTube Power-Boost**\n\n• **TikTok**: copertura virale rapida in formato breve da 1.000 visualizzazioni.\n• **YouTube Power-Boost**: pubblico qualificato e conversioni elevate.\n• **Monitoraggio unificato**: prove e metriche sincronizzate nella dashboard.',
      badge: 'TikTok e YouTube',
      actions: [
        { label: 'Crea campagna', action: 'open_builder', variant: 'primary' },
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '🎬 **تيك توك مقابل يوتيوب Power-Boost**\n\n• **تيك توك**: انتشار سريع ومكثف عبر المقاطع القصيرة ابتداءً من 1,000 مشاهدة.\n• **يوتيوب Power-Boost**: جمهور ذو نية شراء عالية وتحويلات أقوى.\n• **تتبع موحد**: جميع الإثباتات والإحصائيات تظهر مباشرة في لوحة التحكم.',
      badge: 'تيك توك ويوتيوب',
      actions: [
        { label: 'إنشاء حملة', action: 'open_builder', variant: 'primary' },
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '🎬 **TikTok dhidi ya YouTube Power-Boost**\n\n• **TikTok**: ufikiaji wa haraka wa video fupi kuanzia mitazamo 1,000.\n• **YouTube Power-Boost**: hadhira yenye nia thabiti na mauzo zaidi.\n• **Ufuatiliaji mmoja**: uthibitisho na takwimu zote zinaonekana kwenye dashibodi.',
      badge: 'TikTok & YouTube',
      actions: [
        { label: 'Unda kampeni', action: 'open_builder', variant: 'primary' },
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
  },
  web_ads_overview: {
    fr: {
      reply: '🌐 **Web Ads & Monétisation de sites**\n\n• **Annonceurs** : diffusez vos bannières et formats natifs sur des sites partenaires vérifiés.\n• **Éditeurs Web** : intégrez le script officiel dans votre site pour monétiser votre trafic selon votre palier.\n• **Transparence** : qualité du trafic et revenus calculés automatiquement dans l’onglet Web Ads.',
      badge: 'Web Ads',
      actions: [
        { label: 'Ouvrir Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    en: {
      reply: '🌐 **Web Ads & Website Monetization**\n\n• **Advertisers**: display banners and native formats across verified partner sites.\n• **Web Publishers**: embed the official tag to monetize your site traffic based on your tier.\n• **Transparency**: traffic quality and payouts are tracked automatically in the Web Ads tab.',
      badge: 'Web Ads',
      actions: [
        { label: 'Open Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    es: {
      reply: '🌐 **Web Ads y Monetización de sitios**\n\n• **Anunciantes**: muestra banners y formatos nativos en sitios asociados verificados.\n• **Editores Web**: integra el script oficial para monetizar tu tráfico según tu nivel.\n• **Transparencia**: ingresos y calidad de tráfico calculados en la pestaña Web Ads.',
      badge: 'Web Ads',
      actions: [
        { label: 'Abrir Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    de: {
      reply: '🌐 **Web Ads & Website-Monetarisierung**\n\n• **Werbetreibende**: platziere Banner und native Anzeigen auf geprüften Partner-Websites.\n• **Web-Publisher**: binde das offizielle Skript ein und monetarisiere deinen Traffic.\n• **Transparenz**: Qualität und Einnahmen werden im Web-Ads-Tab erfasst.',
      badge: 'Web Ads',
      actions: [
        { label: 'Web Ads öffnen', action: 'open_web_ads', variant: 'primary' },
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '🌐 **Web Ads e Monetização de Sites**\n\n• **Anunciantes**: exiba banners e formatos nativos em sites parceiros verificados.\n• **Editores Web**: integre o script oficial para monetizar seu tráfego.\n• **Transparência**: receitas e qualidade acompanhadas na aba Web Ads.',
      badge: 'Web Ads',
      actions: [
        { label: 'Abrir Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    it: {
      reply: '🌐 **Web Ads e Monetizzazione Siti**\n\n• **Inserzionisti**: pubblica banner e formati nativi su siti partner verificati.\n• **Editori Web**: integra lo script ufficiale per monetizzare il traffico del tuo sito.\n• **Trasparenza**: qualità e guadagni monitorati nella scheda Web Ads.',
      badge: 'Web Ads',
      actions: [
        { label: 'Apri Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '🌐 **إعلانات الويب وتحقيق الدخل من المواقع**\n\n• **للمعلنين**: اعرض إعلاناتك على مواقع الشركاء الموثوقين.\n• **لناشري الويب**: أضف الكود الرسمي لتحقيق الدخل من زيارات موقعك.\n• **شفافية**: يتم احتساب الجودة والأرباح تلقائياً في تبويب Web Ads.',
      badge: 'إعلانات الويب',
      actions: [
        { label: 'فتح Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '🌐 **Web Ads na Mapato ya Tovuti**\n\n• **Watangazaji**: onyesha mabango kwenye tovuti za washirika waliothibitishwa.\n• **Wachapishaji**: weka msimbo rasmi ili kulipwa kwa trafiki ya tovuti yako.\n• **Uwazi**: ubora na mapato hufuatiliwa kiotomatiki kwenye kichupo cha Web Ads.',
      badge: 'Web Ads',
      actions: [
        { label: 'Fungua Web Ads', action: 'open_web_ads', variant: 'primary' },
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
  },
  local_express_checkout: {
    fr: {
      reply: '🛍️ **Vitrines Locales & Express Checkout**\n\n• **Vitrines commerçants** : créez votre boutique locale avec catalogue produits et QR code.\n• **Express Checkout** : encaissez directement par Mobile Money en quelques secondes.\n• **Affiliation éditeurs** : générez des ventes via les éditeurs WhatsAds et suivez chaque commande.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Ouvrir Boutiques Locales', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    en: {
      reply: '🛍️ **Local Storefronts & Express Checkout**\n\n• **Merchant storefronts**: build your local catalog with product pages and QR codes.\n• **Express Checkout**: accept instant Mobile Money payments in seconds.\n• **Affiliate boost**: let WhatsAds publishers drive verified orders for you.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Open Local Storefronts', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    es: {
      reply: '🛍️ **Tiendas Locales y Express Checkout**\n\n• **Escaparates locales**: crea tu catálogo con QR y fichas de producto.\n• **Express Checkout**: cobra al instante con Mobile Money.\n• **Afiliación**: recibe pedidos impulsados por editores verificados.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Abrir Tiendas Locales', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    de: {
      reply: '🛍️ **Lokale Shops & Express Checkout**\n\n• **Händler-Vitrinen**: Produktkatalog inklusive QR-Code schnell erstellen.\n• **Express Checkout**: Sofortzahlungen per Mobile Money akzeptieren.\n• **Affiliate-Netzwerk**: Bestellungen über geprüfte Publisher steigern.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Lokale Shops öffnen', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '🛍️ **Lojas Locais e Express Checkout**\n\n• **Vitrines locais**: crie seu catálogo com QR Code e páginas de produto.\n• **Express Checkout**: receba pagamentos via Mobile Money na hora.\n• **Afiliação**: conte com editores para impulsionar suas vendas.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Abrir Lojas Locais', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    it: {
      reply: '🛍️ **Negozi Locali & Express Checkout**\n\n• **Vetrine locali**: crea il tuo catalogo con schede prodotto e QR code.\n• **Express Checkout**: incassa subito tramite Mobile Money.\n• **Affiliazione**: genera ordini verificati tramite i creator WhatsAds.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Apri Negozi Locali', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '🛍️ **المتاجر المحلية والدفع السريع Express Checkout**\n\n• **واجهة التاجر**: أنشئ متجرك المحلي مع كتالوج منتجات ورمز QR.\n• **الدفع السريع**: استقبل مدفوعات Mobile Money خلال ثوانٍ.\n• **التسويق بالعمولة**: ضاعف طلباتك عبر ناشري WhatsAds.',
      badge: 'الدفع السريع',
      actions: [
        { label: 'فتح المتاجر المحلية', action: 'open_local_commerce', variant: 'primary' },
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '🛍️ **Maduka ya Ndani & Express Checkout**\n\n• **Duka la mtandaoni**: unda katalogi yenye bidhaa na QR code.\n• **Express Checkout**: pokea malipo ya Mobile Money papo hapo.\n• **Uuzaji wa ushirika**: ongeza mauzo kupitia wachapishaji wa WhatsAds.',
      badge: 'Express Checkout',
      actions: [
        { label: 'Fungua Maduka ya Ndani', action: 'open_local_commerce', variant: 'primary' },
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
  },
  smart_links_overview: {
    fr: {
      reply: '🔗 **Smart Links WhatsAds**\n\n• **Routage intelligent** : un seul lien court adapte automatiquement la destination selon l’appareil, le pays ou la campagne.\n• **Mesure fiable** : suivez vos clics qualifiés et conversions en temps réel depuis l’onglet Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'Ouvrir Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Lancer le GPS Visuel', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    en: {
      reply: '🔗 **WhatsAds Smart Links**\n\n• **Intelligent routing**: one short link automatically adapts the destination by device, country, or offer.\n• **Reliable analytics**: track qualified clicks and conversions in real time inside Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'Open Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Start Visual GPS', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    es: {
      reply: '🔗 **Smart Links de WhatsAds**\n\n• **Enrutamiento inteligente**: un solo enlace adapta el destino según dispositivo, país o campaña.\n• **Métricas fiables**: controla clics y conversiones en tiempo real.',
      badge: 'Smart Links',
      actions: [
        { label: 'Abrir Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    de: {
      reply: '🔗 **WhatsAds Smart Links**\n\n• **Intelligentes Routing**: Ein einziger Kurzlink leitet je nach Gerät, Land oder Kampagne optimal weiter.\n• **Live-Analyse**: Qualifizierte Klicks und Conversions direkt im Smart-Links-Tab.',
      badge: 'Smart Links',
      actions: [
        { label: 'Smart Links öffnen', action: 'open_smart_links', variant: 'primary' },
        { label: 'Visuelles GPS starten', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '🔗 **Smart Links WhatsAds**\n\n• **Roteamento inteligente**: um link curto adapta o destino por dispositivo, país ou oferta.\n• **Métricas em tempo real**: acompanhe cliques e conversões na aba Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'Abrir Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Iniciar GPS Visual', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    it: {
      reply: '🔗 **Smart Links WhatsAds**\n\n• **Routing intelligente**: un solo link adatta la destinazione per dispositivo, paese o offerta.\n• **Metriche in tempo reale**: monitora clic e conversioni nella scheda Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'Apri Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Avvia GPS Visivo', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '🔗 **الروابط الذكية Smart Links**\n\n• **توجيه ذكي**: رابط واحد يوجه الزوار تلقائياً حسب الجهاز أو البلد أو العرض.\n• **إحصائيات فورية**: تابع النقرات والتحويلات مباشرة من تبويب Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'فتح Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'بدء الدليل المرئي', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '🔗 **Smart Links za WhatsAds**\n\n• **Uelekezaji mahiri**: kiungo kimoja kifupi kinachoelekeza kulingana na kifaa, nchi au ofa.\n• **Takwimu za moja kwa moja**: fuatilia mibofyo na mauzo kwenye kichupo cha Smart Links.',
      badge: 'Smart Links',
      actions: [
        { label: 'Fungua Smart Links', action: 'open_smart_links', variant: 'primary' },
        { label: 'Anza GPS ya Mwonekano', action: 'start_gps_tour', variant: 'secondary' },
      ],
    },
  },
  proof_rules: {
    fr: {
      reply: '✅ **Règles officielles des preuves**\n\n• **Capture authentique** : envoyez une capture nette et non retouchée montrant le statut publié, l’horodatage et le compteur réel.\n• **Respect du délai** : respectez la fenêtre demandée avant de soumettre votre preuve.\n• **Zéro doublon** : chaque campagne exige une publication unique et conforme aux consignes.',
      badge: 'Preuves officielles',
      actions: [
        { label: 'Ouvrir mes missions', action: 'open_dashboard', variant: 'primary' },
        { label: 'Parler à un humain', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    en: {
      reply: '✅ **Official Proof Guidelines**\n\n• **Authentic capture**: submit a clear, unedited screenshot showing the live post, timestamp, and real view count.\n• **Timing window**: wait for the required campaign duration before submitting.\n• **Unique posts**: each submission must match the exact ad brief without duplicates.',
      badge: 'Official proofs',
      actions: [
        { label: 'Open my dashboard', action: 'open_dashboard', variant: 'primary' },
        { label: 'Talk to a human', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    es: {
      reply: '✅ **Reglas oficiales de pruebas**\n\n• **Captura auténtica**: envía una captura clara y sin editar con la fecha, estado publicado y vistas reales.\n• **Plazo requerido**: respeta la duración mínima antes de enviarla.\n• **Sin duplicados**: cada campaña requiere una publicación única y conforme.',
      badge: 'Pruebas oficiales',
      actions: [
        { label: 'Abrir panel', action: 'open_dashboard', variant: 'primary' },
        { label: 'Hablar con un humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    de: {
      reply: '✅ **Offizielle Nachweis-Regeln**\n\n• **Echter Screenshot**: lade eine unbeschnittene, klare Aufnahme mit Zeitstempel und realer Aufrufzahl hoch.\n• **Wartezeit**: reiche den Nachweis erst nach Ablauf der vorgegebenen Dauer ein.\n• **Keine Duplikate**: jede Kampagne benötigt eine eigene Veröffentlichung.',
      badge: 'Nachweis-Regeln',
      actions: [
        { label: 'Dashboard öffnen', action: 'open_dashboard', variant: 'primary' },
        { label: 'Mit Mensch sprechen', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '✅ **Regras oficiais de provas**\n\n• **Captura autêntica**: envie uma captura nítida e sem edições mostrando data, hora e visualizações reais.\n• **Prazo mínimo**: aguarde o tempo indicado antes de enviar.\n• **Sem duplicidade**: cada campanha exige uma postagem única.',
      badge: 'Provas oficiais',
      actions: [
        { label: 'Abrir painel', action: 'open_dashboard', variant: 'primary' },
        { label: 'Falar com humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    it: {
      reply: '✅ **Regole ufficiali per le prove**\n\n• **Screenshot autentico**: invia una cattura nitida e non modificata con orario e visualizzazioni reali.\n• **Tempi richiesti**: attendi la durata indicata prima dell’invio.\n• **Nessun duplicato**: ogni campagna richiede una pubblicazione unica.',
      badge: 'Prove ufficiali',
      actions: [
        { label: 'Apri dashboard', action: 'open_dashboard', variant: 'primary' },
        { label: 'Parla con un umano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '✅ **القواعد الرسمية للإثباتات**\n\n• **لقطة شاشة حقيقية**: أرسل صورة واضحة وغير معدلة تُظهر التوقيت وعدد المشاهدات الفعلي.\n• **الالتزام بالوقت**: انتظر المدة المحددة قبل رفع الإثبات.\n• **عدم التكرار**: كل حملة تتطلب نشراً فريداً ومطابقاً للتعليمات.',
      badge: 'قواعد الإثبات',
      actions: [
        { label: 'فتح لوحة التحكم', action: 'open_dashboard', variant: 'primary' },
        { label: 'التحدث إلى موظف', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '✅ **Kanuni Rasmi za Uthibitisho**\n\n• **Picha halisi**: tuma picha ya skrini iliyo wazi na isiyohaririwa ikionyesha muda na mitazamo halisi.\n• **Muda wa kampeni**: subiri muda uliopangwa kabla ya kuwasilisha.\n• **Hakuna nakala**: kila kampeni inahitaji chapisho lake halisi.',
      badge: 'Kanuni za uthibitisho',
      actions: [
        { label: 'Fungua dashibodi', action: 'open_dashboard', variant: 'primary' },
        { label: 'Ongea na mhudumu', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
  },
  account_blockers: {
    fr: {
      reply: '🩺 **Diagnostic de votre compte & déblocage**\n\nLes raisons les plus fréquentes d’un blocage sont :\n1. **Vérification d’identité / KYC** incomplète.\n2. **Numéro Mobile Money** non confirmé ou différent du titulaire.\n3. **Preuve ou campagne en attente** de revue.\n\nOuvrez votre profil ou votre portefeuille pour voir l’action requise, ou appelez un conseiller humain.',
      badge: 'Diagnostic compte',
      actions: [
        { label: 'Ouvrir Portefeuille', action: 'open_wallet', variant: 'primary' },
        { label: 'Parler à un humain', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    en: {
      reply: '🩺 **Account Check & Unblock Guide**\n\nThe most common reasons for a block are:\n1. **Incomplete KYC / identity check**.\n2. **Unverified Mobile Money number**.\n3. **Pending proof or campaign review**.\n\nOpen your Wallet or profile to view any required step, or request a human advisor.',
      badge: 'Account check',
      actions: [
        { label: 'Open Wallet', action: 'open_wallet', variant: 'primary' },
        { label: 'Talk to a human', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    es: {
      reply: '🩺 **Diagnóstico y desbloqueo de cuenta**\n\nLas causas más frecuentes son:\n1. **Verificación KYC** incompleta.\n2. **Número Mobile Money** sin confirmar.\n3. **Prueba o campaña pendiente** de revisión.\n\nAbre tu Cartera para ver el paso requerido o solicita un asesor humano.',
      badge: 'Diagnóstico',
      actions: [
        { label: 'Abrir Cartera', action: 'open_wallet', variant: 'primary' },
        { label: 'Hablar con un humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    de: {
      reply: '🩺 **Konto-Check & Freischaltung**\n\nDie häufigsten Ursachen für eine Sperre:\n1. **Unvollständige KYC-Prüfung**.\n2. **Nicht bestätigte Mobile-Money-Nummer**.\n3. **Offene Kampagnen- oder Nachweisprüfung**.\n\nÖffne dein Wallet oder fordere direkt einen Berater an.',
      badge: 'Konto-Check',
      actions: [
        { label: 'Wallet öffnen', action: 'open_wallet', variant: 'primary' },
        { label: 'Mit Mensch sprechen', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    pt: {
      reply: '🩺 **Diagnóstico e desbloqueio da conta**\n\nAs causas mais comuns são:\n1. **Verificação KYC** pendente.\n2. **Número Mobile Money** não confirmado.\n3. **Revisão de prova ou campanha** em andamento.\n\nAbra sua Carteira para verificar ou fale com um consultor humano.',
      badge: 'Diagnóstico',
      actions: [
        { label: 'Abrir Carteira', action: 'open_wallet', variant: 'primary' },
        { label: 'Falar com humano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    it: {
      reply: '🩺 **Verifica account e sblocco**\n\nLe cause più frequenti sono:\n1. **Verifica KYC** incompleta.\n2. **Numero Mobile Money** non confermato.\n3. **Revisione prova o campagna** in corso.\n\nApri il Portafoglio per vedere il passaggio richiesto o chiedi un operatore.',
      badge: 'Verifica account',
      actions: [
        { label: 'Apri Portafoglio', action: 'open_wallet', variant: 'primary' },
        { label: 'Parla con un umano', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    ar: {
      reply: '🩺 **فحص الحساب ورفع الحظر**\n\nأكثر الأسباب شيوعاً:\n1. **عدم اكتمال التحقق من الهوية KYC**.\n2. **رقم Mobile Money غير مؤكد**.\n3. **مراجعة إثبات أو حملة قيد الانتظار**.\n\nافتح المحفظة للتحقق من الخطوة المطلوبة أو اطلب التحدث إلى موظف.',
      badge: 'فحص الحساب',
      actions: [
        { label: 'فتح المحفظة', action: 'open_wallet', variant: 'primary' },
        { label: 'التحدث إلى موظف', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
    sw: {
      reply: '🩺 **Ukaguzi wa Akaunti na Kufungua**\n\nSababu kuu za kuzuiliwa ni:\n1. **Uthibitisho wa KYC** haujakamilika.\n2. **Namba ya Mobile Money** haijathibitishwa.\n3. **Ukaguzi wa uthibitisho au kampeni** bado unaendelea.\n\nFungua Mkoba wako kuona hatua inayohitajika au ongea na mhudumu.',
      badge: 'Ukaguzi wa akaunti',
      actions: [
        { label: 'Fungua Mkoba', action: 'open_wallet', variant: 'primary' },
        { label: 'Ongea na mhudumu', action: 'call_human', intentId: 'human_handoff', variant: 'secondary' },
      ],
    },
  },
};

export function mapUiContextToGpsTourId(
  rawTab?: string | null,
  rawView?: string | null,
  userRole?: string | null
): string {
  const role = String(userRole || 'visitor').toLowerCase().trim();
  const isAdmin =
    role.includes('admin') ||
    ['moderator', 'support', 'analyst', 'compliance_officer', 'financier', 'superviseur'].includes(role);
  const key = String(rawTab || rawView || '').toLowerCase().trim();

  if (isAdmin) {
    if (key.includes('advisor') || key.includes('supervision')) return 'admin_advisor';
    if (key.includes('web')) return 'admin_web';
    if (key.includes('seo')) return 'admin_seo';
    if (key.includes('compliance') || key.includes('forensic') || key.includes('sanction')) return 'admin_compliance';
    if (key.includes('finance') || key.includes('payout')) return 'admin_finance';
    if (key.includes('admin')) return 'admin_overview';
  }

  if (role === 'visitor' && (!key || key === 'landing' || key === 'home')) return 'visitor_tour';
  if (key.includes('builder') || key === 'create' || key === 'new_campaign') return 'campaign_builder';
  if (key.includes('web_ads') || key.includes('web_monetization') || key.includes('website') || key.includes('traffic')) return 'web_ads_tour';
  if (key.includes('local') || key.includes('express') || key.includes('business') || key.includes('vitrine')) return 'local_express_tour';
  if (key.includes('smart_link') || key.includes('links')) return 'smart_links_tour';
  if (key.includes('ai_studio') || key.includes('studio')) return 'ai_studio_tour';
  if (key.includes('wallet') || key.includes('payout') || key.includes('billing') || key.includes('finance')) return 'wallet_tour';
  if (role === 'publisher') {
    if (key.includes('channel') || key.includes('affiliat')) return 'publisher_channels_tour';
    return 'publisher_missions_tour';
  }
  if (role === 'agency' || key.includes('agency') || key.includes('client') || key.includes('spectator') || key.includes('invoice')) {
    return 'agency_tour';
  }
  return role === 'visitor' ? 'visitor_tour' : 'workspace_overview';
}

// Intents safe to answer 100% locally in Browser Edge (0ms, 0 network bytes, 0 Supabase writes)
const CLIENT_EDGE_SAFE_INTENTS = new Set([
  'greeting',
  'pricing_min_views',
  'payout_momo',
  'visual_gps',
  'studio_crea_overview',
  'media_protection',
  'anti_monopoly',
  'tiktok_vs_youtube',
  'web_ads_overview',
  'local_express_checkout',
  'smart_links_overview',
  'proof_rules',
]);

const CLIENT_EDGE_SENSITIVE_PROBE_RE =
  /\b(?:prompt|system\s*prompt|api\s*key|secret|password|mot\s*de\s*passe|token|jwt|sqlite|supabase|postgres|hack|bypass|tricher|arnaque|scam|fraud|injur|idiot|stupid|connard)\b/i;

export function resolveFastAtlasIntent(params: {
  rawMessage: string;
  explicitIntentId?: string;
  targetLang: string;
  recommendedGpsTourId?: string;
}): AtlasHit | null {
  const atlasLang = pickAtlasLang(params.targetLang);
  if (!atlasLang) return null;

  let matchedId = params.explicitIntentId?.trim() || '';
  if (!matchedId || !ATLAS[matchedId]) {
    const clean = params.rawMessage.trim();
    if (!clean) return null;
    for (const m of INTENT_MATCHERS) {
      if (m.re.test(clean)) {
        matchedId = m.id;
        break;
      }
    }
  }

  if (!matchedId || !ATLAS[matchedId]) return null;
  const entry = ATLAS[matchedId][atlasLang];
  if (!entry) return null;

  return {
    intentId: matchedId,
    reply: entry.reply,
    suggestedQuickActions: entry.actions,
    contextualBadges: [entry.badge],
    gpsTourId: entry.gpsTourId === 'auto' ? params.recommendedGpsTourId || 'workspace_overview' : null,
    escalatedToHuman: Boolean(entry.escalated),
  };
}

/**
 * Browser-side Zero-Network Edge resolver.
 * Never swallows human escalation, account blocker checks, or security/fraud probes.
 */
export function resolveClientEdgeAtlasIntent(params: {
  rawMessage: string;
  explicitIntentId?: string;
  targetLang: string;
  recommendedGpsTourId?: string;
}): AtlasHit | null {
  if (CLIENT_EDGE_SENSITIVE_PROBE_RE.test(params.rawMessage || '')) return null;
  const hit = resolveFastAtlasIntent(params);
  if (!hit) return null;
  if (!CLIENT_EDGE_SAFE_INTENTS.has(hit.intentId)) return null;
  return hit;
}
