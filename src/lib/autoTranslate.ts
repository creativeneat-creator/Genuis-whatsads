import { getLanguageMeta, type AppLanguage } from './i18n.ts';

type CoreLang = 'en' | 'es' | 'pt' | 'ar' | 'de';
type TranslationRow = Record<CoreLang, string>;

// Zero-API built-in multilingual phrase dictionary for instant rendering of core UI labels
const PHRASE_DICT: Record<string, TranslationRow> = {
  'Mes Campagnes': { en: 'My Campaigns', es: 'Mis Campañas', pt: 'Minhas Campanhas', ar: 'حملاتي', de: 'Meine Kampagnen' },
  'Espace Éditeur': { en: 'Publisher Studio', es: 'Espacio Editor', pt: 'Espaço Editor', ar: 'استوديو الناشر', de: 'Publisher-Bereich' },
  'Créer une campagne': { en: 'Create Campaign', es: 'Crear Campaña', pt: 'Criar Campanha', ar: 'إنشاء حملة', de: 'Kampagne erstellen' },
  'Agency Center': { en: 'Agency Center', es: 'Centro de Agencia', pt: 'Centro de Agência', ar: 'مركز الوكالة', de: 'Agentur-Zentrum' },
  'Catalogue Éditeurs': { en: 'Publisher Catalog', es: 'Catálogo de Editores', pt: 'Catálogo de Editores', ar: 'دليل الناشرين', de: 'Publisher-Katalog' },
  'Marketplace Éditeurs': { en: 'Publisher Marketplace', es: 'Mercado de Editores', pt: 'Mercado de Editores', ar: 'سوق الناشرين', de: 'Publisher-Marktplatz' },
  'Portefeuille & Historique': { en: 'Wallet & History', es: 'Cartera e Historial', pt: 'Carteira e Histórico', ar: 'المحفظة والسجل', de: 'Wallet & Verlauf' },
  'Portefeuille & Ledger': { en: 'Wallet & Accounting', es: 'Cartera y Contabilidad', pt: 'Carteira e Contabilidade', ar: 'المحفظة والحسابات', de: 'Wallet & Buchhaltung' },
  'Back-Office Admin': { en: 'Admin Back-Office', es: 'Panel Admin', pt: 'Painel Admin', ar: 'لوحة الإدارة', de: 'Admin-Backoffice' },
  'Sécurité & Vérification': { en: 'Security & Verification', es: 'Seguridad y Verificación', pt: 'Segurança e Verificação', ar: 'الأمان والتحقق', de: 'Sicherheit & Prüfung' },
  'Sécurité, OTP & MFA': { en: 'Security, OTP & MFA', es: 'Seguridad, OTP y MFA', pt: 'Segurança, OTP e MFA', ar: 'الأمان والتحقق', de: 'Sicherheit, OTP & MFA' },
  'Déconnexion': { en: 'Sign Out', es: 'Cerrar sesión', pt: 'Terminar sessão', ar: 'تسجيل الخروج', de: 'Abmelden' },
  'Notifications en temps réel': { en: 'Real-time Notifications', es: 'Notificaciones en tiempo real', pt: 'Notificações em tempo real', ar: 'إشعارات فورية', de: 'Echtzeit-Benachrichtigungen' },
  'Aucune notification.': { en: 'No notifications.', es: 'Sin notificaciones.', pt: 'Sem notificações.', ar: 'لا توجد إشعارات.', de: 'Keine Benachrichtigungen.' },
  'Pilotage': { en: 'Overview', es: 'Control', pt: 'Gestão', ar: 'التحكم', de: 'Steuerung' },
  'Croissance & Réseau': { en: 'Growth & Network', es: 'Crecimiento y Red', pt: 'Crescimento e Rede', ar: 'النمو والشبكة', de: 'Wachstum & Netzwerk' },
  'Finances & Sécurité': { en: 'Finance & Security', es: 'Finanzas y Seguridad', pt: 'Finanças e Segurança', ar: 'المالية والأمان', de: 'Finanzen & Sicherheit' },
  'Budget total engagé': { en: 'Total Committed Budget', es: 'Presupuesto total', pt: 'Orçamento total', ar: 'إجمالي الميزانية', de: 'Gesamtbudget' },
  'Dépenses réelles': { en: 'Actual Spend', es: 'Gasto real', pt: 'Gasto real', ar: 'الإنفاق الفعلي', de: 'Tatsächliche Ausgaben' },
  'Clics & Leads validés': { en: 'Verified Clicks & Leads', es: 'Clics y Leads validados', pt: 'Cliques e Leads validados', ar: 'النقرات والعملاء المعتمدون', de: 'Bestätigte Klicks & Leads' },
  'Ventes & Anti-Fraude': { en: 'Sales & Protection', es: 'Ventas y Protección', pt: 'Vendas e Proteção', ar: 'المبيعات والحماية', de: 'Verkäufe & Schutz' },
  'Aucune campagne créée pour le moment': {
    en: 'No campaigns created yet',
    es: 'Aún no hay campañas creadas',
    pt: 'Ainda não existem campanhas criadas',
    ar: 'لم يتم إنشاء أي حملات بعد',
    de: 'Noch keine Kampagnen erstellt',
  },
  'Mettre en pause': { en: 'Pause', es: 'Pausar', pt: 'Pausar', ar: 'إيقاف مؤقت', de: 'Pausieren' },
  'Réactiver': { en: 'Resume', es: 'Reactivar', pt: 'Reativar', ar: 'إعادة تفعيل', de: 'Fortsetzen' },
  'Clics validés': { en: 'Verified Clicks', es: 'Clics validados', pt: 'Cliques validados', ar: 'النقرات المعتمدة', de: 'Bestätigte Klicks' },
  'Leads confirmés': { en: 'Confirmed Leads', es: 'Leads confirmados', pt: 'Leads confirmados', ar: 'العملاء المؤكدون', de: 'Bestätigte Leads' },
  'Conversions': { en: 'Conversions', es: 'Conversiones', pt: 'Conversões', ar: 'التحويلات', de: 'Konversionen' },
  'Bloqués anti-fraude': { en: 'Blocked Fraud', es: 'Bloqueos antifraude', pt: 'Bloqueios antifraude', ar: 'محاولات محجوبة', de: 'Blockierte Zugriffe' },
  'Boucle Forecast → Réalité': {
    en: 'Forecast vs. Actual Performance',
    es: 'Previsión vs. Resultados Reales',
    pt: 'Previsão vs. Resultados Reais',
    ar: 'التوقعات مقابل الأداء الفعلي',
    de: 'Prognose vs. Ist-Ergebnis',
  },
  'Prévision Centrale': { en: 'Baseline Forecast', es: 'Previsión central', pt: 'Previsão central', ar: 'التوقع الأساسي', de: 'Basisprognose' },
  'Réel observé': { en: 'Observed Actuals', es: 'Resultados reales', pt: 'Resultados reais', ar: 'النتائج الفعلية', de: 'Beobachtete Ist-Werte' },
  'Dépense réelle': { en: 'Actual Spend', es: 'Gasto real', pt: 'Gasto real', ar: 'الإنفاق الفعلي', de: 'Tatsächliche Ausgaben' },
  'Copier le lien': { en: 'Copy Link', es: 'Copiar enlace', pt: 'Copiar ligação', ar: 'نسخ الرابط', de: 'Link kopieren' },
  'Télécharger QR': { en: 'Download QR', es: 'Descargar QR', pt: 'Descarregar QR', ar: 'تنزيل رمز QR', de: 'QR herunterladen' },
  'Clients actifs': { en: 'Active Clients', es: 'Clientes activos', pt: 'Clientes ativos', ar: 'العملاء النشطون', de: 'Aktive Kunden' },
  'Campagnes gérées': { en: 'Managed Campaigns', es: 'Campañas gestionadas', pt: 'Campanhas geridas', ar: 'الحملات المُدارة', de: 'Verwaltete Kampagnen' },
  'Budget sous gestion': { en: 'Budget Under Management', es: 'Presupuesto gestionado', pt: 'Orçamento sob gestão', ar: 'الميزانية المُدارة', de: 'Verwaltetes Budget' },
  'Dépense cumulée': { en: 'Cumulative Spend', es: 'Gasto acumulado', pt: 'Gasto acumulado', ar: 'إجمالي الإنفاق', de: 'Kumulierte Ausgaben' },
  'Équipe & Autorisations': { en: 'Team & Permissions', es: 'Equipo y Permisos', pt: 'Equipa e Permissões', ar: 'الفريق والصلاحيات', de: 'Team & Berechtigungen' },
  'Ajouter': { en: 'Add', es: 'Añadir', pt: 'Adicionar', ar: 'إضافة', de: 'Hinzufügen' },
  'Portefeuille Campagnes Clients': {
    en: 'Client Campaigns Portfolio',
    es: 'Cartera de Campañas de Clientes',
    pt: 'Portfólio de Campanhas de Clientes',
    ar: 'محفظة حملات العملاء',
    de: 'Kundenkampagnen-Portfolio',
  },
  'Portefeuille par Client': {
    en: 'Portfolio Breakdown by Client',
    es: 'Desglose por Cliente',
    pt: 'Resumo por Cliente',
    ar: 'التوزيع حسب العميل',
    de: 'Aufteilung nach Kunde',
  },
  'Vue BI & Comptes': { en: 'BI Overview & Accounts', es: 'BI y Cuentas', pt: 'BI e Contas', ar: 'التحليلات والحسابات', de: 'BI-Übersicht & Konten' },
  'Ledger, Retraits & Litiges': { en: 'Accounting, Payouts & Disputes', es: 'Contabilidad, Retiros y Disputas', pt: 'Contabilidade, Levantamentos e Litígios', ar: 'الحسابات والسحوبات والنزاعات', de: 'Buchhaltung, Auszahlungen & Streitfälle' },
  'Modération & Brand Safety': { en: 'Moderation & Brand Safety', es: 'Moderación y Seguridad', pt: 'Moderação e Segurança', ar: 'المراجعة وحماية العلامة', de: 'Moderation & Brand Safety' },
  'Fraude & Journaux Audit': { en: 'Fraud & Audit Logs', es: 'Fraude y Auditoría', pt: 'Fraude e Auditoria', ar: 'الأمان وسجلات التدقيق', de: 'Betrugsschutz & Audit' },
  'Base & Synchro': { en: 'Database & Sync', es: 'Base y Sincronización', pt: 'Base e Sincronização', ar: 'قاعدة البيانات والمزامنة', de: 'Datenbank & Sync' },
  'Synchroniser toutes les données': { en: 'Sync All Data', es: 'Sincronizar todos los datos', pt: 'Sincronizar todos os dados', ar: 'مزامنة جميع البيانات', de: 'Alle Daten synchronisieren' },
  'Schéma SQL Supabase': { en: 'Supabase SQL Schema', es: 'Esquema SQL Supabase', pt: 'Esquema SQL Supabase', ar: 'مخطط SQL لـ Supabase', de: 'Supabase SQL-Schema' },
  'Utilisateurs inscrits': { en: 'Registered Users', es: 'Usuarios registrados', pt: 'Utilizadores registados', ar: 'المستخدمون المسجلون', de: 'Registrierte Nutzer' },
  'Campagnes totales': { en: 'Total Campaigns', es: 'Campañas totales', pt: 'Total de campanhas', ar: 'إجمالي الحملات', de: 'Kampagnen gesamt' },
  'Retraits en attente': { en: 'Pending Payouts', es: 'Retiros pendientes', pt: 'Levantamentos pendentes', ar: 'سحوبات قيد المراجعة', de: 'Offene Auszahlungen' },
  'Litiges ouverts': { en: 'Open Disputes', es: 'Disputas abiertas', pt: 'Litígios em aberto', ar: 'نزاعات مفتوحة', de: 'Offene Streitfälle' },
  'Approuver': { en: 'Approve', es: 'Aprobar', pt: 'Aprovar', ar: 'موافقة', de: 'Genehmigen' },
  'Rejeter': { en: 'Reject', es: 'Rechazar', pt: 'Rejeitar', ar: 'رفض', de: 'Ablehnen' },
  'Valider KYC': { en: 'Verify KYC', es: 'Validar KYC', pt: 'Validar KYC', ar: 'اعتماد التحقق', de: 'KYC bestätigen' },
  'Libérer Éditeur': { en: 'Release to Publisher', es: 'Liberar al Editor', pt: 'Libertar ao Editor', ar: 'تحرير للناشر', de: 'An Publisher freigeben' },
  'Rembourser Annonceur': { en: 'Refund Advertiser', es: 'Reembolsar Anunciante', pt: 'Reembolsar Anunciante', ar: 'إرجاع للمعلن', de: 'Werbetreibendem erstatten' },
  'Modération Campagnes': { en: 'Campaign Moderation', es: 'Moderación de Campañas', pt: 'Moderação de Campanhas', ar: 'مراجعة الحملات', de: 'Kampagnen-Moderation' },
  'Aucune demande de retrait en cours.': { en: 'No payout requests pending.', es: 'No hay retiros pendientes.', pt: 'Sem pedidos de levantamento.', ar: 'لا توجد طلبات سحب حالياً.', de: 'Keine offenen Auszahlungsanträge.' },
  'Aucun litige ouvert.': { en: 'No open disputes.', es: 'Sin disputas abiertas.', pt: 'Sem litígios em aberto.', ar: 'لا توجد نزاعات مفتوحة.', de: 'Keine offenen Streitfälle.' },
  'Marketplace des Éditeurs': { en: 'Publisher Marketplace', es: 'Mercado de Editores', pt: 'Mercado de Editores', ar: 'سوق الناشرين', de: 'Publisher-Marktplatz' },
  'Aucun éditeur inscrit pour le moment.': { en: 'No publishers registered yet.', es: 'Aún no hay editores registrados.', pt: 'Ainda não há editores registados.', ar: 'لا يوجد ناشرون مسجلون حالياً.', de: 'Noch keine Publisher registriert.' },
  'Sécurité du compte & Vérification': {
    en: 'Account Security & Verification',
    es: 'Seguridad de la cuenta y Verificación',
    pt: 'Segurança da conta e Verificação',
    ar: 'أمان الحساب والتحقق',
    de: 'Kontosicherheit & Prüfung',
  },
  'Télécharger mes données': { en: 'Download My Data', es: 'Descargar mis datos', pt: 'Descarregar os meus dados', ar: 'تنزيل بياناتي', de: 'Meine Daten herunterladen' },
  'Exporter mes données (JSON)': { en: 'Export My Data (JSON)', es: 'Exportar mis datos (JSON)', pt: 'Exportar os meus dados (JSON)', ar: 'تصدير بياناتي (JSON)', de: 'Meine Daten exportieren (JSON)' },
  'Score de Confiance & Réputation': { en: 'Trust Score & Reputation', es: 'Índice de Confianza y Reputación', pt: 'Índice de Confiança e Reputação', ar: 'مؤشر الثقة والسمعة', de: 'Vertrauenswert & Reputation' },
  'Mes Canaux de Diffusion': { en: 'My Publishing Channels', es: 'Mis Canales de Difusión', pt: 'Meus Canais de Divulgação', ar: 'قنوات النشر الخاصة بي', de: 'Meine Verbreitungskanäle' },
  'Ajouter canal': { en: 'Add Channel', es: 'Añadir canal', pt: 'Adicionar canal', ar: 'إضافة قناة', de: 'Kanal hinzufügen' },
  'Enregistrer mon profil': { en: 'Save Profile', es: 'Guardar perfil', pt: 'Guardar perfil', ar: 'حفظ الملف', de: 'Profil speichern' },
  'Propositions de Campagnes & Publication Assistée': {
    en: 'Campaign Offers & Assisted Sharing',
    es: 'Ofertas de Campañas y Publicación Asistida',
    pt: 'Propostas de Campanhas e Partilha Assistida',
    ar: 'عروض الحملات والنشر المساعد',
    de: 'Kampagnenangebote & Begleitetes Teilen',
  },
  'Accepter & Préparer le partage': { en: 'Accept & Prepare Share', es: 'Aceptar y preparar', pt: 'Aceitar e preparar', ar: 'قبول وتجهيز المشاركة', de: 'Annehmen & vorbereiten' },
  'Refuser': { en: 'Decline', es: 'Rechazar', pt: 'Recusar', ar: 'رفض', de: 'Ablehnen' },
  'Ouvrir le partage natif WhatsApp': { en: 'Open Native WhatsApp Share', es: 'Abrir en WhatsApp', pt: 'Abrir partilha WhatsApp', ar: 'فتح المشاركة في واتساب', de: 'WhatsApp-Teilen öffnen' },
  'Confirmer la publication effectuée': { en: 'Confirm Publication Done', es: 'Confirmar publicación', pt: 'Confirmar publicação', ar: 'تأكيد إتمام النشر', de: 'Veröffentlichung bestätigen' },
  'Accueil': { en: 'Home', es: 'Inicio', pt: 'Início', ar: 'الرئيسية', de: 'Start' },
  'Campagnes': { en: 'Campaigns', es: 'Campañas', pt: 'Campanhas', ar: 'الحملات', de: 'Kampagnen' },
  'Canaux': { en: 'Channels', es: 'Canales', pt: 'Canais', ar: 'القنوات', de: 'Kanäle' },
  'Gains': { en: 'Earnings', es: 'Ganancias', pt: 'Ganhos', ar: 'الأرباح', de: 'Einnahmen' },
  'Profil': { en: 'Profile', es: 'Perfil', pt: 'Perfil', ar: 'الملف الشخصي', de: 'Profil' },
  'Retirer mes gains': { en: 'Withdraw Earnings', es: 'Retirar ganancias', pt: 'Levantar ganhos', ar: 'سحب الأرباح', de: 'Guthaben auszahlen' },
  'Ajouter un canal': { en: 'Add Channel', es: 'Añadir canal', pt: 'Adicionar canal', ar: 'إضافة قناة', de: 'Kanal hinzufügen' },
  'Ajouter un canal de diffusion': { en: 'Add Publishing Channel', es: 'Añadir canal de difusión', pt: 'Adicionar canal de divulgação', ar: 'إضافة قناة نشر', de: 'Verbreitungskanal hinzufügen' },
  'Partager sur WhatsApp': { en: 'Share on WhatsApp', es: 'Compartir en WhatsApp', pt: 'Partilhar no WhatsApp', ar: 'مشاركة على واتساب', de: 'Auf WhatsApp teilen' },
  'Confirmer la diffusion effectuée': { en: 'Confirm Publication Done', es: 'Confirmar difusión', pt: 'Confirmar divulgação', ar: 'تأكيد إتمام النشر', de: 'Veröffentlichung bestätigen' },
  "Accepter l'offre": { en: 'Accept Offer', es: 'Aceptar oferta', pt: 'Aceitar oferta', ar: 'قبول العرض', de: 'Angebot annehmen' },
  'Supprimer les comptes test': { en: 'Delete Test Accounts', es: 'Eliminar cuentas de prueba', pt: 'Eliminar contas de teste', ar: 'حذف حسابات الاختبار', de: 'Testkonten löschen' },
  'Solde disponible à retirer': { en: 'Available Balance', es: 'Saldo disponible', pt: 'Saldo disponível', ar: 'الرصيد المتاح للسحب', de: 'Verfügbares Guthaben' },
  'Score de Confiance': { en: 'Trust Score', es: 'Índice de Confianza', pt: 'Índice de Confiança', ar: 'مؤشر الثقة', de: 'Vertrauenswert' },
  'Score Confiance': { en: 'Trust Score', es: 'Confianza', pt: 'Confiança', ar: 'مؤشر الثقة', de: 'Vertrauen' },
  'Historique des opérations': { en: 'Transaction History', es: 'Historial de operaciones', pt: 'Histórico de operações', ar: 'سجل العمليات', de: 'Transaktionsverlauf' },
  'WhatsAds Éditeur': { en: 'WhatsAds Publisher', es: 'WhatsAds Editor', pt: 'WhatsAds Editor', ar: 'WhatsAds للناشرين', de: 'WhatsAds Publisher' },
  'Mes Canaux': { en: 'My Channels', es: 'Mis Canales', pt: 'Meus Canais', ar: 'قنواتي', de: 'Meine Kanäle' },
  'Mes Gains': { en: 'My Earnings', es: 'Mis Ganancias', pt: 'Meus Ganhos', ar: 'أرباحي', de: 'Meine Einnahmen' },
  'Mon Profil': { en: 'My Profile', es: 'Mi Perfil', pt: 'Meu Perfil', ar: 'ملفي', de: 'Mein Profil' },
};

const TERM_REPLACEMENTS: Record<CoreLang, Array<[RegExp, string]>> = {
  en: [
    [/Vos campagnes/g, 'Your campaigns'],
    [/Comptes & Vérification KYC/g, 'Accounts & KYC Verification'],
    [/campagne\(s\) client/g, 'client campaign(s)'],
    [/collaborateur\(s\)/g, 'team member(s)'],
    [/clics/g, 'clicks'],
    [/ventes/g, 'sales'],
    [/Utilisateurs/g, 'Users'],
    [/Utilisateur/g, 'User'],
    [/Campagne/g, 'Campaign'],
    [/Statut/g, 'Status'],
    [/Budget/g, 'Budget'],
    [/Pays/g, 'Country'],
    [/Action/g, 'Action'],
  ],
  es: [
    [/Vos campagnes/g, 'Tus campañas'],
    [/Comptes & Vérification KYC/g, 'Cuentas y Verificación KYC'],
    [/campagne\(s\) client/g, 'campaña(s) de cliente'],
    [/collaborateur\(s\)/g, 'colaborador(es)'],
    [/clics/g, 'clics'],
    [/ventes/g, 'ventas'],
    [/Utilisateurs/g, 'usuarios'],
    [/Utilisateur/g, 'Usuario'],
    [/Campagne/g, 'Campaña'],
    [/Statut/g, 'Estado'],
    [/Pays/g, 'País'],
  ],
  pt: [
    [/Vos campagnes/g, 'Suas campanhas'],
    [/Comptes & Vérification KYC/g, 'Contas e Verificação KYC'],
    [/campagne\(s\) client/g, 'campanha(s) de cliente'],
    [/collaborateur\(s\)/g, 'colaborador(es)'],
    [/clics/g, 'cliques'],
    [/ventes/g, 'vendas'],
    [/Utilisateurs/g, 'utilizadores'],
    [/Utilisateur/g, 'Utilizador'],
    [/Campagne/g, 'Campanha'],
    [/Statut/g, 'Estado'],
    [/Budget/g, 'Orçamento'],
    [/Pays/g, 'País'],
  ],
  ar: [
    [/Vos campagnes/g, 'حملاتك'],
    [/Comptes & Vérification KYC/g, 'الحسابات والتحقق'],
    [/campagne\(s\) client/g, 'حملات عملاء'],
    [/collaborateur\(s\)/g, 'أعضاء الفريق'],
    [/clics/g, 'نقرات'],
    [/ventes/g, 'مبيعات'],
    [/Utilisateurs/g, 'مستخدمين'],
    [/Utilisateur/g, 'المستخدم'],
    [/Campagne/g, 'الحملة'],
    [/Statut/g, 'الحالة'],
    [/Budget/g, 'الميزانية'],
    [/Pays/g, 'الدولة'],
  ],
  de: [
    [/Vos campagnes/g, 'Ihre Kampagnen'],
    [/Comptes & Vérification KYC/g, 'Konten & KYC-Prüfung'],
    [/campagne\(s\) client/g, 'Kundenkampagne(n)'],
    [/collaborateur\(s\)/g, 'Teammitglied(er)'],
    [/clics/g, 'Klicks'],
    [/ventes/g, 'Verkäufe'],
    [/Utilisateurs/g, 'Nutzer'],
    [/Utilisateur/g, 'Nutzer'],
    [/Campagne/g, 'Kampagne'],
    [/Statut/g, 'Status'],
    [/Pays/g, 'Land'],
  ],
};

const CORE_LANGS = new Set<string>(['en', 'es', 'pt', 'ar', 'de']);
const STORAGE_CACHE_PREFIX = 'whatsads_tr_cache_v1_';

const memoryCaches = new Map<string, Map<string, string>>();
const pendingServerBatches = new Map<
  string,
  {
    strings: Set<string>;
    callbacks: Map<string, Array<(translated: string) => void>>;
    timer: number | null;
  }
>();

function getLangMemoryCache(lang: string): Map<string, string> {
  let cache = memoryCaches.get(lang);
  if (!cache) {
    cache = new Map<string, string>();
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`${STORAGE_CACHE_PREFIX}${lang}`);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, string>;
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string') cache.set(k, v);
          }
        }
      } catch {}
    }
    memoryCaches.set(lang, cache);
  }
  return cache;
}

function saveLangMemoryCache(lang: string, cache: Map<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(cache.entries());
    const sliced = entries.length > 1500 ? entries.slice(-1500) : entries;
    const obj: Record<string, string> = {};
    for (const [k, v] of sliced) obj[k] = v;
    window.localStorage.setItem(`${STORAGE_CACHE_PREFIX}${lang}`, JSON.stringify(obj));
  } catch {}
}

function isPureNumbersOrSymbols(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (trimmed.length <= 1) return true;
  return /^[\d\s.,:%+\-–—/·•€$£¥₩₹@#()[\]{}?!*|~_=<>]+$/.test(trimmed);
}

function isNonTranslatableBrandOrCode(text: string): boolean {
  const t = text.trim();
  if (/^(https?:\/\/|mailto:|tel:|\/t\/|\/c\/|#ESC-)/i.test(t)) return true;
  if (/^(WhatsAds|TikTok|YouTube|WhatsApp|Telegram|Instagram|Facebook|FCFA|XOF|XAF|USD|EUR|GBP|CNY|JPY|NGN|GHS|KES|MAD|MTN|Moov|Wave|Orange)$/i.test(t)) {
    return true;
  }
  return false;
}

function lookupSyncTranslation(frenchText: string, lang: AppLanguage): { text: string; hit: boolean } {
  if (lang === 'fr') return { text: frenchText, hit: true };
  const trimmed = frenchText.trim();
  if (isPureNumbersOrSymbols(trimmed) || isNonTranslatableBrandOrCode(trimmed)) {
    return { text: frenchText, hit: true };
  }

  const cache = getLangMemoryCache(lang);
  const cached = cache.get(trimmed);
  if (cached) {
    const match = frenchText.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return {
      text: match ? `${match[1]}${cached}${match[3]}` : cached,
      hit: true,
    };
  }

  if (CORE_LANGS.has(lang)) {
    const cLang = lang as CoreLang;
    const exact = PHRASE_DICT[trimmed];
    if (exact?.[cLang]) {
      const match = frenchText.match(/^(\s*)([\s\S]*?)(\s*)$/);
      return {
        text: match ? `${match[1]}${exact[cLang]}${match[3]}` : exact[cLang],
        hit: true,
      };
    }

    let output = frenchText;
    let changed = false;
    for (const [pattern, replacement] of TERM_REPLACEMENTS[cLang]) {
      const next = output.replace(pattern, replacement);
      if (next !== output) {
        output = next;
        changed = true;
      }
    }
    if (changed) {
      return { text: output, hit: true };
    }
  }

  return { text: frenchText, hit: false };
}

function scheduleServerTranslation(
  originalRaw: string,
  lang: AppLanguage,
  onTranslated: (translated: string) => void
): void {
  const trimmed = originalRaw.trim();
  if (!trimmed || lang === 'fr' || isPureNumbersOrSymbols(trimmed) || isNonTranslatableBrandOrCode(trimmed)) {
    return;
  }
  // Skip excessively long blobs (> 900 chars) in DOM walker or break safely
  if (trimmed.length > 1400) return;

  const cache = getLangMemoryCache(lang);
  const cached = cache.get(trimmed);
  if (cached) {
    const match = originalRaw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    onTranslated(match ? `${match[1]}${cached}${match[3]}` : cached);
    return;
  }

  let bucket = pendingServerBatches.get(lang);
  if (!bucket) {
    bucket = {
      strings: new Set<string>(),
      callbacks: new Map<string, Array<(t: string) => void>>(),
      timer: null,
    };
    pendingServerBatches.set(lang, bucket);
  }

  bucket.strings.add(trimmed);
  const list = bucket.callbacks.get(trimmed) || [];
  list.push((translatedTrimmed: string) => {
    const match = originalRaw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    onTranslated(match ? `${match[1]}${translatedTrimmed}${match[3]}` : translatedTrimmed);
  });
  bucket.callbacks.set(trimmed, list);

  if (bucket.timer !== null) {
    window.clearTimeout(bucket.timer);
  }

  const flushBatch = async () => {
    const current = pendingServerBatches.get(lang);
    if (!current) return;
    current.timer = null;

    const allStrings = Array.from(current.strings);
    const callbacksSnapshot = new Map(current.callbacks);
    current.strings.clear();
    current.callbacks.clear();

    // Process in slices of 35 strings
    for (let i = 0; i < allStrings.length; i += 35) {
      const slice = allStrings.slice(i, i + 35);
      try {
        const res = await fetch('/api/v1/public/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            texts: slice,
            targetLang: lang,
            sourceLang: 'fr',
          }),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { translations?: string[]; translatedCount?: number };
        const translations = Array.isArray(data?.translations) ? data.translations : [];
        const langCache = getLangMemoryCache(lang);
        let cacheDirty = false;

        // Optional 0€ offline browser Chromium Translator fallback if server was rate-limited
        let onDeviceTranslator: { translate: (s: string) => Promise<string> } | null = null;
        const winAny = window as unknown as {
          Translator?: {
            create: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<{
              translate: (s: string) => Promise<string>;
            }>;
          };
        };

        for (let idx = 0; idx < slice.length; idx++) {
          const src = slice[idx];
          let tr = typeof translations[idx] === 'string' ? translations[idx] : src;
          if (tr === src && winAny?.Translator?.create) {
            try {
              if (!onDeviceTranslator) {
                onDeviceTranslator = await winAny.Translator.create({
                  sourceLanguage: 'fr',
                  targetLanguage: lang.split('-')[0],
                });
              }
              const localTr = await onDeviceTranslator.translate(src);
              if (localTr && localTr.trim() && localTr.trim() !== src) {
                tr = localTr.trim();
              }
            } catch {
              // ignore unsupported on-device language pairs
            }
          }
          if (tr && tr !== src) {
            langCache.set(src, tr);
            cacheDirty = true;
            const cbs = callbacksSnapshot.get(src) || [];
            for (const cb of cbs) cb(tr);
          }
        }
        if (cacheDirty) {
          saveLangMemoryCache(lang, langCache);
        }
      } catch {
        // Silent fallback: keep French/source text if offline
      }
    }
  };

  bucket.timer = window.setTimeout(() => {
    void flushBatch();
  }, 60);
}

const originalTextMap = new WeakMap<Text, string>();
const lastWrittenMap = new WeakMap<Text, string>();
const originalAttrMap = new WeakMap<HTMLElement, Record<string, string>>();
const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'] as const;

function shouldSkipElement(el: HTMLElement | null): boolean {
  if (!el) return true;
  if (['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT'].includes(el.tagName)) return true;
  if (el.closest('[data-no-translate="true"]')) return true;
  if (
    el.classList.contains('font-mono') ||
    el.classList.contains('tabular-nums') ||
    el.hasAttribute('data-live-clock') ||
    el.hasAttribute('data-countdown')
  ) {
    return true;
  }
  return false;
}

function applyToTextNode(node: Text, lang: AppLanguage): void {
  const parent = node.parentElement;
  if (shouldSkipElement(parent)) return;

  const current = node.nodeValue ?? '';
  const lastWritten = lastWrittenMap.get(node);

  // If React updated this node's text since our last write, refresh original source
  if (lastWritten === undefined || current !== lastWritten) {
    originalTextMap.set(node, current);
  }

  const original = originalTextMap.get(node) ?? current;
  if (lang === 'fr') {
    if (current !== original) {
      lastWrittenMap.set(node, original);
      node.nodeValue = original;
    } else {
      lastWrittenMap.set(node, current);
    }
    return;
  }

  const sync = lookupSyncTranslation(original, lang);
  if (sync.hit) {
    if (current !== sync.text) {
      lastWrittenMap.set(node, sync.text);
      node.nodeValue = sync.text;
    } else {
      lastWrittenMap.set(node, current);
    }
    return;
  }

  // Schedule free async server translation (cached permanently in SQLite + localStorage)
  scheduleServerTranslation(original, lang, (translatedText) => {
    // Only apply if node is still in document and its original hasn't been discarded
    if (!node.isConnected) return;
    if ((originalTextMap.get(node) ?? '') !== original) return;
    if (node.nodeValue !== translatedText) {
      lastWrittenMap.set(node, translatedText);
      node.nodeValue = translatedText;
    }
  });
}

function applyToElementAttributes(el: HTMLElement, lang: AppLanguage): void {
  if (shouldSkipElement(el)) return;
  let stored = originalAttrMap.get(el);
  if (!stored) {
    stored = {};
    originalAttrMap.set(el, stored);
  }

  for (const attr of TRANSLATABLE_ATTRS) {
    const val = el.getAttribute(attr);
    if (!val) continue;
    if (!(attr in stored)) {
      stored[attr] = val;
    }
    const orig = stored[attr];
    if (lang === 'fr') {
      if (val !== orig) el.setAttribute(attr, orig);
      continue;
    }

    const sync = lookupSyncTranslation(orig, lang);
    if (sync.hit) {
      if (val !== sync.text) el.setAttribute(attr, sync.text);
    } else {
      scheduleServerTranslation(orig, lang, (translated) => {
        if (el.isConnected && translated && el.getAttribute(attr) !== translated) {
          el.setAttribute(attr, translated);
        }
      });
    }
  }
}

export function applyLanguageToDocument(lang: AppLanguage): () => void {
  if (typeof document === 'undefined') return () => {};

  const meta = getLanguageMeta(lang);
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;

  const walk = (root: Node) => {
    if (root.nodeType === Node.ELEMENT_NODE) {
      applyToElementAttributes(root as HTMLElement, meta.code);
      const els = (root as HTMLElement).querySelectorAll('input[placeholder], [title], [aria-label]');
      els.forEach((el) => applyToElementAttributes(el as HTMLElement, meta.code));
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      applyToTextNode(node as Text, meta.code);
      node = walker.nextNode();
    }
  };

  walk(document.body);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
        const textNode = m.target as Text;
        if (textNode.nodeValue !== lastWrittenMap.get(textNode)) {
          applyToTextNode(textNode, meta.code);
        }
      } else if (m.type === 'childList') {
        m.addedNodes.forEach((added) => {
          if (added.nodeType === Node.TEXT_NODE) {
            applyToTextNode(added as Text, meta.code);
          } else if (added.nodeType === Node.ELEMENT_NODE) {
            walk(added);
          }
        });
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  return () => observer.disconnect();
}
