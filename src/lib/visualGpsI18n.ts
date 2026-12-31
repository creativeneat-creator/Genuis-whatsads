// Zero-network, 0ms Localized Visual GPS Tour Pack (8 core languages: FR, EN, ES, DE, PT, IT, AR, SW)
// Guarantees every Visual GPS tour title, description, and step instruction matches the active chat/site language.

export type GpsLang = 'fr' | 'en' | 'es' | 'de' | 'pt' | 'it' | 'ar' | 'sw';

export interface LocalizedGpsStepCopy {
  title: string;
  instruction: string;
}

export interface LocalizedGpsTourCopy {
  title: string;
  description: string;
  steps: Record<string, LocalizedGpsStepCopy>;
}

const GPS_TRANSLATIONS: Record<Exclude<GpsLang, 'fr'>, Record<string, LocalizedGpsTourCopy>> = {
  en: {
    visitor_tour: {
      title: 'Discover WhatsAds',
      description: 'Quick tour to launch your first campaign or monetize your audience.',
      steps: {
        vis_start: { title: 'Choose your profile', instruction: 'Click Start or Sign in to choose your workspace (Advertiser, Publisher, or Agency).' },
        vis_advisor: { title: 'Your 360° Concierge', instruction: 'Open this side tab anytime to ask a question or start a Visual GPS tour.' },
      },
    },
    workspace_overview: {
      title: 'Guided workspace tour',
      description: 'Spot your main sections in 4 steps.',
      steps: {
        ov_builder: { title: 'Create a campaign', instruction: 'Click here to launch a campaign on WhatsApp, TikTok, YouTube, Meta, Telegram, or Web.' },
        ov_web: { title: 'Web Ads & Sites', instruction: 'Manage your Web campaigns or monetize partner websites from this tab.' },
        ov_local: { title: 'Storefronts & Express Checkout', instruction: 'Manage local shops, Express Checkout pages, and customer orders.' },
        ov_wallet: { title: 'Wallet & Payouts', instruction: 'Track your protected balance, transactions, and Mobile Money payout requests.' },
      },
    },
    campaign_builder: {
      title: 'Launch a campaign',
      description: 'Follow each key step to publish error-free.',
      steps: {
        cb_open: { title: 'Open the builder', instruction: 'Click here to open the campaign builder.' },
        cb_studio: { title: 'Need a pro visual?', instruction: 'Use Creative Studio to generate, retouch, or animate your assets before launching.' },
        cb_wallet: { title: 'Check your balance', instruction: 'Make sure your wallet covers your chosen budget (minimum 1,000 views).' },
      },
    },
    web_ads_tour: {
      title: 'Web Ads & Monetization GPS',
      description: 'Explore ad delivery and website monetization.',
      steps: {
        wa_tab: { title: 'Open Web workspace', instruction: 'Click this tab to manage Web campaigns or monetized websites.' },
        wa_map: { title: 'Traffic map', instruction: 'Analyze where your visits come from and campaign reach by country.' },
      },
    },
    local_express_tour: {
      title: 'Storefronts & Express Checkout',
      description: 'Create your storefront, instant products, and promo tiers.',
      steps: {
        lc_tab: { title: 'Open Storefronts & Local', instruction: 'Access your local storefronts and the Express Checkout editor.' },
        lc_links: { title: 'Share with Smart Links', instruction: 'Create smart short links to track clicks and sales from every network.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links & Tracking',
      description: 'Track every click and route visitors to the right product or WhatsApp.',
      steps: {
        sl_tab: { title: 'Open Smart Links', instruction: 'Create, copy, and measure your smart tracking links.' },
      },
    },
    ai_studio_tour: {
      title: 'Creative Studio GPS',
      description: 'Retouching, modeling, QR catalogs, video, and audio in a few clicks.',
      steps: {
        ai_open: { title: 'Open Creative Studio', instruction: 'Access your all-in-one creative workshop.' },
        ai_tips: { title: 'Tips & templates', instruction: 'Browse ready-made templates to optimize your visuals.' },
      },
    },
    wallet_tour: {
      title: 'Wallet & Financial Security',
      description: 'Top up, track earnings, and secure your withdrawals.',
      steps: {
        wl_open: { title: 'Open your wallet', instruction: 'Check available balance, reserved funds, and full history.' },
        wl_sec: { title: 'Strengthen security', instruction: 'Enable your PIN code, email/phone verification, and two-step protection.' },
      },
    },
    publisher_channels_tour: {
      title: 'Connect Publisher channels',
      description: 'Link WhatsApp, TikTok, YouTube, websites, and local affiliation.',
      steps: {
        pc_ch: { title: 'My Channels & Affiliation', instruction: 'Add and verify your social channels and local affiliate offers.' },
        pc_web: { title: 'Monetize a website', instruction: 'If you own a website, place automatic ads here.' },
        pc_camp: { title: 'Accept missions', instruction: 'Pick campaigns matching your audience and submit proof.' },
      },
    },
    publisher_missions_tour: {
      title: 'Succeed on Publisher missions',
      description: 'Maximize views, XP, and withdrawals.',
      steps: {
        pm_camp: { title: 'Active missions', instruction: 'Check available campaigns and track proof deadlines.' },
        pm_comm: { title: 'Community & XP', instruction: 'Unlock tiers, badges, and bonuses through challenges.' },
        pm_wal: { title: 'Withdraw earnings', instruction: 'Request Mobile Money payout as soon as you reach your tier threshold.' },
      },
    },
    agency_tour: {
      title: 'Agency Center GPS',
      description: 'Clients, caps, spectators, invoices, and local storefronts.',
      steps: {
        ag_clients: { title: 'Clients & caps', instruction: 'Add brands and set a budget cap for each one.' },
        ag_spec: { title: 'Spectator reports', instruction: 'Share a certified read-only report link with clients.' },
        ag_inv: { title: 'Agency billing', instruction: 'Track and generate client invoices.' },
      },
    },
    admin_overview: {
      title: 'Admin Back-Office GPS',
      description: 'Quick access to supervision centers.',
      steps: {
        adm_adv: { title: 'Advisor Supervision', instruction: 'Take over live chats, upload PDF/audio, and track friction.' },
        adm_web: { title: 'Websites & Traffic', instruction: 'Review publisher websites, placements, and score appeals.' },
        adm_eco: { title: 'Ecosystem V2 & Local', instruction: 'Supervise Smart Links, SDK Apps, Storefronts, and Express Checkout.' },
        adm_db: { title: 'Database & Storage', instruction: 'Monitor database and secure cloud storage health.' },
      },
    },
    admin_advisor: {
      title: 'Concierge 360° Supervision',
      description: 'Human handoff, knowledge base, and friction radar.',
      steps: { aa_main: { title: 'Open Supervision', instruction: 'Manage pending chats and update the knowledge base.' } },
    },
    admin_web: {
      title: 'Websites Center',
      description: 'Web moderation, appeals, and revenue policies.',
      steps: { aw_main: { title: 'Open Web Center', instruction: 'Supervise connected sites and score appeals.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Daily audits, Google trends, and SEO alerts.',
      steps: { as_main: { title: 'Open SEO War Room', instruction: 'Track daily audits, keyword radar, and GA4 snapshots.' } },
    },
    admin_compliance: {
      title: 'Compliance & Legal Files',
      description: 'Sanctions, evidence, and incidents.',
      steps: {
        ac_comp: { title: 'Compliance & Sanctions', instruction: 'Handle active alerts and sanctions.' },
        ac_for: { title: 'Legal Files', instruction: 'Review cases and archived evidence.' },
      },
    },
    admin_finance: {
      title: 'Finance & Payouts',
      description: 'Ledger and payout validation.',
      steps: {
        af_pay: { title: 'Payout requests', instruction: 'Approve or reject pending withdrawal requests.' },
        af_fin: { title: 'Financial Management', instruction: 'Inspect ledger balances and cash flows.' },
      },
    },
  },
  es: {
    visitor_tour: {
      title: 'Descubre WhatsAds',
      description: 'Recorrido rápido para lanzar tu primera campaña o monetizar tu audiencia.',
      steps: {
        vis_start: { title: 'Elige tu perfil', instruction: 'Pulsa Empezar o Iniciar sesión para elegir tu espacio (Anunciante, Editor o Agencia).' },
        vis_advisor: { title: 'Tu Conserje 360°', instruction: 'Abre esta pestaña en cualquier momento para preguntar o lanzar el GPS Visual.' },
      },
    },
    workspace_overview: {
      title: 'Tour guiado de tu espacio',
      description: 'Ubica tus secciones principales en 4 pasos.',
      steps: {
        ov_builder: { title: 'Crear una campaña', instruction: 'Haz clic aquí para lanzar campañas en WhatsApp, TikTok, YouTube, Meta, Telegram o Web.' },
        ov_web: { title: 'Publicidad Web y Sitios', instruction: 'Gestiona campañas Web o monetiza sitios asociados desde aquí.' },
        ov_local: { title: 'Tiendas y Express Checkout', instruction: 'Gestiona tiendas locales, páginas Express Checkout y pedidos.' },
        ov_wallet: { title: 'Billetera y Retiros', instruction: 'Consulta tu saldo protegido, movimientos y retiros Mobile Money.' },
      },
    },
    campaign_builder: {
      title: 'Lanzar una campaña',
      description: 'Sigue cada paso clave para publicar sin errores.',
      steps: {
        cb_open: { title: 'Abrir el creador', instruction: 'Haz clic aquí para abrir el creador de campañas.' },
        cb_studio: { title: '¿Necesitas un diseño pro?', instruction: 'Usa Studio Créa para generar, retocar o animar tus visuales antes de publicar.' },
        cb_wallet: { title: 'Verifica tu saldo', instruction: 'Asegúrate de cubrir el presupuesto elegido (mínimo 1.000 vistas).' },
      },
    },
    web_ads_tour: {
      title: 'GPS Web Ads y Monetización',
      description: 'Descubre la difusión y monetización en sitios web.',
      steps: {
        wa_tab: { title: 'Abrir espacio Web', instruction: 'Haz clic para gestionar campañas Web o sitios monetizados.' },
        wa_map: { title: 'Mapa de visitas', instruction: 'Analiza el origen de tus visitas y el alcance por país.' },
      },
    },
    local_express_tour: {
      title: 'Tiendas y Express Checkout',
      description: 'Crea tu tienda, productos instantáneos y niveles promocionales.',
      steps: {
        lc_tab: { title: 'Abrir Tiendas y Local', instruction: 'Accede a tus tiendas locales y al editor Express Checkout.' },
        lc_links: { title: 'Compartir con Smart Links', instruction: 'Crea enlaces cortos inteligentes para medir clics y ventas.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links y Seguimiento',
      description: 'Mide cada clic y redirige al producto correcto o WhatsApp.',
      steps: { sl_tab: { title: 'Abrir Smart Links', instruction: 'Crea, copia y mide tus enlaces inteligentes.' } },
    },
    ai_studio_tour: {
      title: 'GPS Studio Créa',
      description: 'Retoque, catálogos QR, video y audio en pocos clics.',
      steps: {
        ai_open: { title: 'Abrir Studio Créa', instruction: 'Accede a tu taller creativo todo en uno.' },
        ai_tips: { title: 'Consejos y plantillas', instruction: 'Explora plantillas listas para optimizar tus diseños.' },
      },
    },
    wallet_tour: {
      title: 'Billetera y Seguridad',
      description: 'Recarga, sigue tus ganancias y protege tus retiros.',
      steps: {
        wl_open: { title: 'Abrir billetera', instruction: 'Consulta saldo disponible, reservado e historial completo.' },
        wl_sec: { title: 'Reforzar seguridad', instruction: 'Activa tu PIN, verificación de correo/teléfono y doble protección.' },
      },
    },
    publisher_channels_tour: {
      title: 'Conectar canales de Editor',
      description: 'Vincula WhatsApp, TikTok, YouTube, sitios web y afiliación local.',
      steps: {
        pc_ch: { title: 'Mis Canales y Afiliación', instruction: 'Añade y verifica tus canales sociales y ofertas locales.' },
        pc_web: { title: 'Monetizar un sitio web', instruction: 'Coloca anuncios automáticos si tienes un sitio web.' },
        pc_camp: { title: 'Aceptar misiones', instruction: 'Elige campañas compatibles con tu audiencia y envía pruebas.' },
      },
    },
    publisher_missions_tour: {
      title: 'Éxito en misiones de Editor',
      description: 'Maximiza vistas, XP y retiros.',
      steps: {
        pm_camp: { title: 'Misiones activas', instruction: 'Revisa campañas disponibles y plazos de prueba.' },
        pm_comm: { title: 'Comunidad y XP', instruction: 'Desbloquea niveles, insignias y bonos con desafíos.' },
        pm_wal: { title: 'Retirar ganancias', instruction: 'Solicita retiro Mobile Money al alcanzar tu umbral.' },
      },
    },
    agency_tour: {
      title: 'GPS Centro Agencia',
      description: 'Clientes, topes, espectadores, facturas y tiendas locales.',
      steps: {
        ag_clients: { title: 'Clientes y topes', instruction: 'Añade marcas y define un límite de presupuesto para cada una.' },
        ag_spec: { title: 'Informes Espectador', instruction: 'Comparte un enlace certificado de solo lectura.' },
        ag_inv: { title: 'Facturación Agencia', instruction: 'Controla y genera las facturas de clientes.' },
      },
    },
    admin_overview: {
      title: 'GPS Back-Office Admin',
      description: 'Acceso rápido a los centros de supervisión.',
      steps: {
        adm_adv: { title: 'Supervisión Consejero', instruction: 'Toma el relevo humano y sigue las fricciones.' },
        adm_web: { title: 'Sitios Web y Tráfico', instruction: 'Controla sitios editores, espacios y apelaciones.' },
        adm_eco: { title: 'Ecosistema V2 y Local', instruction: 'Supervisa Smart Links, SDK Apps, Tiendas y Express Checkout.' },
        adm_db: { title: 'Base y Almacenamiento', instruction: 'Verifica la salud de la base y el almacenamiento seguro.' },
      },
    },
    admin_advisor: {
      title: 'Supervisión Conserje 360°',
      description: 'Relevo humano, base de conocimiento y radar de fricciones.',
      steps: { aa_main: { title: 'Abrir Supervisión', instruction: 'Gestiona chats pendientes y actualiza la base de conocimiento.' } },
    },
    admin_web: {
      title: 'Centro Sitios Web',
      description: 'Moderación web, apelaciones y políticas de ingresos.',
      steps: { aw_main: { title: 'Abrir Web Center', instruction: 'Supervisa sitios conectados y apelaciones.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Auditorías diarias, tendencias Google y alertas SEO.',
      steps: { as_main: { title: 'Abrir SEO War Room', instruction: 'Sigue auditorías diarias, palabras clave y GA4.' } },
    },
    admin_compliance: {
      title: 'Cumplimiento y Expedientes',
      description: 'Sanciones, pruebas e incidentes.',
      steps: {
        ac_comp: { title: 'Cumplimiento y Sanciones', instruction: 'Gestiona alertas y sanciones activas.' },
        ac_for: { title: 'Expedientes Legales', instruction: 'Revisa casos y pruebas archivadas.' },
      },
    },
    admin_finance: {
      title: 'Finanzas y Retiros',
      description: 'Libro mayor y validación de pagos.',
      steps: {
        af_pay: { title: 'Solicitudes de pago', instruction: 'Aprueba o rechaza solicitudes pendientes.' },
        af_fin: { title: 'Gestión Financiera', instruction: 'Revisa saldos y flujos de caja.' },
      },
    },
  },
  de: {
    visitor_tour: {
      title: 'WhatsAds entdecken',
      description: 'Kurze Tour für deine erste Kampagne oder Monetarisierung.',
      steps: {
        vis_start: { title: 'Profil wählen', instruction: 'Klicke auf Starten oder Anmelden (Werbetreibender, Publisher oder Agentur).' },
        vis_advisor: { title: 'Dein 360°-Concierge', instruction: 'Öffne diesen Reiter jederzeit für Fragen oder das visuelle GPS.' },
      },
    },
    workspace_overview: {
      title: 'Geführte Tour',
      description: 'Die wichtigsten Bereiche in 4 Schritten.',
      steps: {
        ov_builder: { title: 'Kampagne erstellen', instruction: 'Starte Kampagnen auf WhatsApp, TikTok, YouTube, Meta, Telegram oder Web.' },
        ov_web: { title: 'Web Ads & Websites', instruction: 'Verwalte Web-Kampagnen oder monetarisiere Partnerseiten.' },
        ov_local: { title: 'Shops & Express Checkout', instruction: 'Verwalte lokale Shops, Express Checkout und Bestellungen.' },
        ov_wallet: { title: 'Wallet & Auszahlungen', instruction: 'Prüfe Guthaben, Buchungen und Mobile-Money-Auszahlungen.' },
      },
    },
    campaign_builder: {
      title: 'Kampagne starten',
      description: 'Jeder Schritt für eine fehlerfreie Veröffentlichung.',
      steps: {
        cb_open: { title: 'Builder öffnen', instruction: 'Klicke hier für den Kampagnen-Builder.' },
        cb_studio: { title: 'Profi-Visual nötig?', instruction: 'Nutze Studio Créa zum Erstellen, Bearbeiten oder Animieren.' },
        cb_wallet: { title: 'Guthaben prüfen', instruction: 'Stelle sicher, dass dein Budget gedeckt ist (ab 1.000 Aufrufen).' },
      },
    },
    web_ads_tour: {
      title: 'GPS Web Ads & Monetarisierung',
      description: 'Werbung und Monetarisierung auf Websites.',
      steps: {
        wa_tab: { title: 'Web-Bereich öffnen', instruction: 'Verwalte Web-Kampagnen oder monetarisierte Websites.' },
        wa_map: { title: 'Besucherkarte', instruction: 'Analysiere Herkunft und Reichweite nach Land.' },
      },
    },
    local_express_tour: {
      title: 'Shops & Express Checkout',
      description: 'Erstelle deinen Shop, Sofortprodukte und Rabattstufen.',
      steps: {
        lc_tab: { title: 'Shops & Lokal öffnen', instruction: 'Zugriff auf lokale Shops und Express Checkout.' },
        lc_links: { title: 'Mit Smart Links teilen', instruction: 'Erstelle kurze Tracking-Links für Klicks und Verkäufe.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links & Tracking',
      description: 'Verfolge jeden Klick und leite Besucher gezielt weiter.',
      steps: { sl_tab: { title: 'Smart Links öffnen', instruction: 'Erstelle, kopiere und messe deine Links.' } },
    },
    ai_studio_tour: {
      title: 'GPS Studio Créa',
      description: 'Retusche, QR-Kataloge, Video und Audio mit wenigen Klicks.',
      steps: {
        ai_open: { title: 'Studio Créa öffnen', instruction: 'Öffne dein All-in-One-Kreativstudio.' },
        ai_tips: { title: 'Tipps & Vorlagen', instruction: 'Nutze fertige Vorlagen für bessere Ergebnisse.' },
      },
    },
    wallet_tour: {
      title: 'Wallet & Sicherheit',
      description: 'Aufladen, Einnahmen verfolgen und Auszahlungen schützen.',
      steps: {
        wl_open: { title: 'Wallet öffnen', instruction: 'Verfügbares Guthaben, Reservierungen und Verlauf.' },
        wl_sec: { title: 'Sicherheit stärken', instruction: 'Aktiviere PIN, E-Mail/Telefon-Bestätigung und 2FA.' },
      },
    },
    publisher_channels_tour: {
      title: 'Publisher-Kanäle verbinden',
      description: 'Verknüpfe WhatsApp, TikTok, YouTube, Websites und Affiliate.',
      steps: {
        pc_ch: { title: 'Meine Kanäle', instruction: 'Füge soziale Kanäle und lokale Angebote hinzu.' },
        pc_web: { title: 'Website monetarisieren', instruction: 'Schalte hier automatische Anzeigen auf deiner Website.' },
        pc_camp: { title: 'Missionen annehmen', instruction: 'Wähle passende Kampagnen und reiche Nachweise ein.' },
      },
    },
    publisher_missions_tour: {
      title: 'Erfolgreiche Missionen',
      description: 'Maximiere Aufrufe, XP und Auszahlungen.',
      steps: {
        pm_camp: { title: 'Aktive Missionen', instruction: 'Prüfe verfügbare Kampagnen und Fristen.' },
        pm_comm: { title: 'Community & XP', instruction: 'Schalte Stufen, Abzeichen und Boni frei.' },
        pm_wal: { title: 'Guthaben auszahlen', instruction: 'Fordere Mobile Money an, sobald die Schwelle erreicht ist.' },
      },
    },
    agency_tour: {
      title: 'GPS Agency Center',
      description: 'Kunden, Limits, Zuschauerberichte, Rechnungen und Shops.',
      steps: {
        ag_clients: { title: 'Kunden & Limits', instruction: 'Marken hinzufügen und Budgetlimits festlegen.' },
        ag_spec: { title: 'Zuschauerberichte', instruction: 'Zertifizierten schreibgeschützten Link teilen.' },
        ag_inv: { title: 'Agentur-Abrechnung', instruction: 'Kundenrechnungen verwalten und erstellen.' },
      },
    },
    admin_overview: {
      title: 'GPS Admin-Backoffice',
      description: 'Schnellzugriff auf alle Kontrollzentren.',
      steps: {
        adm_adv: { title: 'Berater-Supervision', instruction: 'Chats übernehmen und Reibungspunkte verfolgen.' },
        adm_web: { title: 'Websites & Traffic', instruction: 'Websites, Platzierungen und Einsprüche prüfen.' },
        adm_eco: { title: 'Ökosystem V2 & Lokal', instruction: 'Smart Links, SDK Apps, Shops und Express Checkout.' },
        adm_db: { title: 'Datenbank & Speicher', instruction: 'System- und Cloud-Speicherstatus prüfen.' },
      },
    },
    admin_advisor: {
      title: 'Concierge 360°-Supervision',
      description: 'Menschliche Übernahme, Wissensbasis und Radar.',
      steps: { aa_main: { title: 'Supervision öffnen', instruction: 'Offene Chats bearbeiten und Wissensbasis pflegen.' } },
    },
    admin_web: {
      title: 'Website-Zentrum',
      description: 'Moderation, Einsprüche und Umsatzregeln.',
      steps: { aw_main: { title: 'Web Center öffnen', instruction: 'Verbundene Seiten und Einsprüche prüfen.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Tägliche Audits, Trends und SEO-Warnungen.',
      steps: { as_main: { title: 'SEO War Room öffnen', instruction: 'Audits, Keywords und GA4 verfolgen.' } },
    },
    admin_compliance: {
      title: 'Compliance & Rechtliches',
      description: 'Sanktionen, Beweise und Vorfälle.',
      steps: {
        ac_comp: { title: 'Compliance & Sanktionen', instruction: 'Aktive Warnungen und Sanktionen bearbeiten.' },
        ac_for: { title: 'Rechtsakten', instruction: 'Fälle und archivierte Beweise prüfen.' },
      },
    },
    admin_finance: {
      title: 'Finanzen & Auszahlungen',
      description: 'Hauptbuch und Zahlungsfreigaben.',
      steps: {
        af_pay: { title: 'Auszahlungsanträge', instruction: 'Offene Anträge genehmigen oder ablehnen.' },
        af_fin: { title: 'Finanzverwaltung', instruction: 'Kontostände und Geldflüsse prüfen.' },
      },
    },
  },
  pt: {
    visitor_tour: {
      title: 'Descubra a WhatsAds',
      description: 'Tour rápido para lançar sua campanha ou monetizar sua audiência.',
      steps: {
        vis_start: { title: 'Escolha seu perfil', instruction: 'Clique em Começar ou Entrar para escolher Anunciante, Editor ou Agência.' },
        vis_advisor: { title: 'Seu Concierge 360°', instruction: 'Abra esta aba a qualquer momento para tirar dúvidas ou iniciar o GPS Visual.' },
      },
    },
    workspace_overview: {
      title: 'Tour guiado do espaço',
      description: 'Conheça suas seções principais em 4 passos.',
      steps: {
        ov_builder: { title: 'Criar campanha', instruction: 'Lance campanhas no WhatsApp, TikTok, YouTube, Meta, Telegram ou Web.' },
        ov_web: { title: 'Web Ads e Sites', instruction: 'Gerencie campanhas Web ou monetize sites parceiros.' },
        ov_local: { title: 'Vitrines e Express Checkout', instruction: 'Gerencie lojas locais, páginas rápidas e pedidos.' },
        ov_wallet: { title: 'Carteira e Saques', instruction: 'Acompanhe seu saldo protegido e saques Mobile Money.' },
      },
    },
    campaign_builder: {
      title: 'Lançar campanha',
      description: 'Siga cada etapa para publicar sem erros.',
      steps: {
        cb_open: { title: 'Abrir criador', instruction: 'Clique aqui para acessar o criador de campanhas.' },
        cb_studio: { title: 'Precisa de arte pro?', instruction: 'Use o Studio Créa para gerar, retocar ou animar criativos.' },
        cb_wallet: { title: 'Verifique seu saldo', instruction: 'Confirme que o saldo cobre o orçamento (mín. 1.000 views).' },
      },
    },
    web_ads_tour: {
      title: 'GPS Web Ads e Monetização',
      description: 'Divulgação e monetização em sites.',
      steps: {
        wa_tab: { title: 'Abrir espaço Web', instruction: 'Gerencie campanhas Web ou sites monetizados.' },
        wa_map: { title: 'Mapa de visitas', instruction: 'Veja a origem das visitas e o alcance por país.' },
      },
    },
    local_express_tour: {
      title: 'Vitrines e Express Checkout',
      description: 'Crie sua vitrine, produtos rápidos e faixas promocionais.',
      steps: {
        lc_tab: { title: 'Abrir Vitrines e Local', instruction: 'Acesse suas vitrines e o editor Express Checkout.' },
        lc_links: { title: 'Compartilhar com Smart Links', instruction: 'Crie links curtos para medir cliques e vendas.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links e Rastreamento',
      description: 'Acompanhe cada clique e direcione ao produto certo ou WhatsApp.',
      steps: { sl_tab: { title: 'Abrir Smart Links', instruction: 'Crie, copie e meça seus links inteligentes.' } },
    },
    ai_studio_tour: {
      title: 'GPS Studio Créa',
      description: 'Retoque, catálogos QR, vídeo e áudio em poucos cliques.',
      steps: {
        ai_open: { title: 'Abrir Studio Créa', instruction: 'Acesse seu estúdio criativo completo.' },
        ai_tips: { title: 'Dicas e modelos', instruction: 'Explore modelos prontos para otimizar suas artes.' },
      },
    },
    wallet_tour: {
      title: 'Carteira e Segurança',
      description: 'Recarregue, acompanhe ganhos e proteja seus saques.',
      steps: {
        wl_open: { title: 'Abrir carteira', instruction: 'Veja saldo disponível, reservado e histórico.' },
        wl_sec: { title: 'Reforçar segurança', instruction: 'Ative PIN, validação de e-mail/telefone e proteção em duas etapas.' },
      },
    },
    publisher_channels_tour: {
      title: 'Conectar canais de Editor',
      description: 'Vincule WhatsApp, TikTok, YouTube, sites e afiliação local.',
      steps: {
        pc_ch: { title: 'Meus Canais e Afiliação', instruction: 'Adicione e verifique seus canais sociais e ofertas.' },
        pc_web: { title: 'Monetizar um site', instruction: 'Ative anúncios automáticos no seu site.' },
        pc_camp: { title: 'Aceitar missões', instruction: 'Escolha campanhas compatíveis e envie suas provas.' },
      },
    },
    publisher_missions_tour: {
      title: 'Sucesso nas missões',
      description: 'Maximize visualizações, XP e saques.',
      steps: {
        pm_camp: { title: 'Missões ativas', instruction: 'Confira campanhas disponíveis e prazos.' },
        pm_comm: { title: 'Comunidade e XP', instruction: 'Desbloqueie níveis, selos e bônus.' },
        pm_wal: { title: 'Sacar ganhos', instruction: 'Solicite saque Mobile Money ao atingir o limite.' },
      },
    },
    agency_tour: {
      title: 'GPS Agency Center',
      description: 'Clientes, tetos, relatórios, faturas e vitrines.',
      steps: {
        ag_clients: { title: 'Clientes e tetos', instruction: 'Adicione marcas e defina limites de orçamento.' },
        ag_spec: { title: 'Relatórios Espectador', instruction: 'Compartilhe links certificados somente leitura.' },
        ag_inv: { title: 'Faturamento', instruction: 'Acompanhe e gere faturas de clientes.' },
      },
    },
    admin_overview: {
      title: 'GPS Back-Office Admin',
      description: 'Acesso rápido aos centros de supervisão.',
      steps: {
        adm_adv: { title: 'Supervisão', instruction: 'Assuma chats ao vivo e acompanhe fricções.' },
        adm_web: { title: 'Sites e Tráfego', instruction: 'Controle sites, espaços e contestações.' },
        adm_eco: { title: 'Ecossistema V2', instruction: 'Supervisione Smart Links, SDK e Express Checkout.' },
        adm_db: { title: 'Banco e Armazenamento', instruction: 'Verifique a saúde do sistema e nuvem segura.' },
      },
    },
    admin_advisor: {
      title: 'Supervisão Concierge 360°',
      description: 'Atendimento humano, base de conhecimento e radar.',
      steps: { aa_main: { title: 'Abrir Supervisão', instruction: 'Gerencie conversas e atualize a base.' } },
    },
    admin_web: {
      title: 'Centro Sites Web',
      description: 'Moderação, contestações e regras de receita.',
      steps: { aw_main: { title: 'Abrir Web Center', instruction: 'Supervisione sites conectados e apelações.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Auditorias diárias, tendências e alertas SEO.',
      steps: { as_main: { title: 'Abrir SEO War Room', instruction: 'Acompanhe auditorias, palavras-chave e GA4.' } },
    },
    admin_compliance: {
      title: 'Conformidade e Jurídico',
      description: 'Sanções, provas e incidentes.',
      steps: {
        ac_comp: { title: 'Conformidade', instruction: 'Trate alertas e sanções ativas.' },
        ac_for: { title: 'Dossiês Jurídicos', instruction: 'Analise casos e provas arquivadas.' },
      },
    },
    admin_finance: {
      title: 'Finanças e Saques',
      description: 'Razão contábil e validação de pagamentos.',
      steps: {
        af_pay: { title: 'Pedidos de saque', instruction: 'Aprove ou recuse solicitações pendentes.' },
        af_fin: { title: 'Gestão Financeira', instruction: 'Verifique saldos e fluxos de caixa.' },
      },
    },
  },
  it: {
    visitor_tour: {
      title: 'Scopri WhatsAds',
      description: 'Tour rapido per lanciare la prima campagna o monetizzare il pubblico.',
      steps: {
        vis_start: { title: 'Scegli il profilo', instruction: 'Clicca Inizia o Accedi per scegliere Inserzionista, Editore o Agenzia.' },
        vis_advisor: { title: 'Il tuo Concierge 360°', instruction: 'Apri questa scheda in qualsiasi momento per chiedere aiuto o avviare il GPS.' },
      },
    },
    workspace_overview: {
      title: 'Tour guidato',
      description: 'Individua le sezioni principali in 4 passaggi.',
      steps: {
        ov_builder: { title: 'Crea campagna', instruction: 'Lancia campagne su WhatsApp, TikTok, YouTube, Meta, Telegram o Web.' },
        ov_web: { title: 'Web Ads e Siti', instruction: 'Gestisci campagne Web o monetizza siti partner.' },
        ov_local: { title: 'Vetrine ed Express Checkout', instruction: 'Gestisci negozi locali, schede rapide e ordini.' },
        ov_wallet: { title: 'Portafoglio e Prelievi', instruction: 'Monitora saldo protetto e prelievi Mobile Money.' },
      },
    },
    campaign_builder: {
      title: 'Lancia una campagna',
      description: 'Segui ogni passaggio chiave senza errori.',
      steps: {
        cb_open: { title: 'Apri il creatore', instruction: 'Clicca qui per aprire il creatore di campagne.' },
        cb_studio: { title: 'Serve una grafica pro?', instruction: 'Usa Studio Créa per creare, ritoccare o animare.' },
        cb_wallet: { title: 'Controlla il saldo', instruction: 'Verifica che copra il budget scelto (min. 1.000 view).' },
      },
    },
    web_ads_tour: {
      title: 'GPS Web Ads e Monetizzazione',
      description: 'Diffusione e monetizzazione su siti web.',
      steps: {
        wa_tab: { title: 'Apri area Web', instruction: 'Gestisci campagne Web o siti monetizzati.' },
        wa_map: { title: 'Mappa visite', instruction: 'Analizza provenienza e copertura per Paese.' },
      },
    },
    local_express_tour: {
      title: 'Vetrine ed Express Checkout',
      description: 'Crea vetrine, prodotti rapidi e soglie promo.',
      steps: {
        lc_tab: { title: 'Apri Vetrine e Local', instruction: 'Accedi a negozi locali ed Express Checkout.' },
        lc_links: { title: 'Condividi con Smart Links', instruction: 'Crea link brevi intelligenti per clic e vendite.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links e Monitoraggio',
      description: 'Segui ogni clic e indirizza i visitatori.',
      steps: { sl_tab: { title: 'Apri Smart Links', instruction: 'Crea, copia e misura i tuoi link.' } },
    },
    ai_studio_tour: {
      title: 'GPS Studio Créa',
      description: 'Ritocco, cataloghi QR, video e audio in pochi clic.',
      steps: {
        ai_open: { title: 'Apri Studio Créa', instruction: 'Accedi al laboratorio creativo completo.' },
        ai_tips: { title: 'Consigli e modelli', instruction: 'Usa modelli pronti per migliorare le grafiche.' },
      },
    },
    wallet_tour: {
      title: 'Portafoglio e Sicurezza',
      description: 'Ricarica, monitora i guadagni e proteggi i prelievi.',
      steps: {
        wl_open: { title: 'Apri portafoglio', instruction: 'Saldo disponibile, riservato e storico.' },
        wl_sec: { title: 'Rafforza sicurezza', instruction: 'Attiva PIN, verifica email/telefono e 2FA.' },
      },
    },
    publisher_channels_tour: {
      title: 'Collega i canali Editore',
      description: 'Collega WhatsApp, TikTok, YouTube, siti web e affiliazione.',
      steps: {
        pc_ch: { title: 'I miei Canali', instruction: 'Aggiungi e verifica canali social e offerte locali.' },
        pc_web: { title: 'Monetizza un sito', instruction: 'Inserisci annunci automatici sul tuo sito.' },
        pc_camp: { title: 'Accetta missioni', instruction: 'Scegli campagne adatte e invia le prove.' },
      },
    },
    publisher_missions_tour: {
      title: 'Successo missioni',
      description: 'Massimizza view, XP e prelievi.',
      steps: {
        pm_camp: { title: 'Missioni attive', instruction: 'Controlla campagne disponibili e scadenze.' },
        pm_comm: { title: 'Community e XP', instruction: 'Sblocca livelli, badge e bonus.' },
        pm_wal: { title: 'Preleva guadagni', instruction: 'Richiedi Mobile Money raggiunta la soglia.' },
      },
    },
    agency_tour: {
      title: 'GPS Agency Center',
      description: 'Clienti, limiti, report, fatture e vetrine.',
      steps: {
        ag_clients: { title: 'Clienti e limiti', instruction: 'Aggiungi brand e imposta limiti di budget.' },
        ag_spec: { title: 'Report Spettatore', instruction: 'Condividi un link certificato in sola lettura.' },
        ag_inv: { title: 'Fatturazione', instruction: 'Gestisci e genera fatture clienti.' },
      },
    },
    admin_overview: {
      title: 'GPS Back-Office Admin',
      description: 'Accesso rapido ai centri di supervisione.',
      steps: {
        adm_adv: { title: 'Supervisione', instruction: 'Subentra in chat e monitora le frizioni.' },
        adm_web: { title: 'Siti Web e Traffico', instruction: 'Controlla siti, spazi e contestazioni.' },
        adm_eco: { title: 'Ecosistema V2', instruction: 'Supervisiona Smart Links, SDK ed Express Checkout.' },
        adm_db: { title: 'Database e Archiviazione', instruction: 'Verifica stato database e cloud sicuro.' },
      },
    },
    admin_advisor: {
      title: 'Supervisione Concierge 360°',
      description: 'Supporto umano, knowledge base e radar.',
      steps: { aa_main: { title: 'Apri Supervisione', instruction: 'Gestisci chat in attesa e base di conoscenza.' } },
    },
    admin_web: {
      title: 'Centro Siti Web',
      description: 'Moderazione, ricorsi e politiche ricavi.',
      steps: { aw_main: { title: 'Apri Web Center', instruction: 'Supervisiona siti collegati e ricorsi.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Audit giornalieri, trend e avvisi SEO.',
      steps: { as_main: { title: 'Apri SEO War Room', instruction: 'Segui audit, parole chiave e GA4.' } },
    },
    admin_compliance: {
      title: 'Conformità e Legale',
      description: 'Sanzioni, prove e incidenti.',
      steps: {
        ac_comp: { title: 'Conformità', instruction: 'Gestisci avvisi e sanzioni.' },
        ac_for: { title: 'Fascicoli Legali', instruction: 'Esamina casi e prove archiviate.' },
      },
    },
    admin_finance: {
      title: 'Finanza e Prelievi',
      description: 'Registro contabile e convalida pagamenti.',
      steps: {
        af_pay: { title: 'Richieste di pagamento', instruction: 'Approva o rifiuta richieste in attesa.' },
        af_fin: { title: 'Gestione Finanziaria', instruction: 'Controlla saldi e flussi.' },
      },
    },
  },
  ar: {
    visitor_tour: {
      title: 'اكتشف WhatsAds',
      description: 'جولة سريعة لإطلاق أول حملة أو تحقيق الدخل من جمهورك.',
      steps: {
        vis_start: { title: 'اختر ملفك', instruction: 'اضغط ابدأ أو تسجيل الدخول لاختيار المعلن أو الناشر أو الوكالة.' },
        vis_advisor: { title: 'مساعدك الشامل 360°', instruction: 'افتح هذا التبويب في أي وقت للسؤال أو تشغيل الدليل المرئي.' },
      },
    },
    workspace_overview: {
      title: 'جولة موجهة في حسابك',
      description: 'تعرّف على الأقسام الرئيسية في 4 خطوات.',
      steps: {
        ov_builder: { title: 'إنشاء حملة', instruction: 'أطلق حملات على واتساب وتيك توك ويوتيوب وميتا وتيليغرام والويب.' },
        ov_web: { title: 'إعلانات الويب والمواقع', instruction: 'أدر حملات الويب أو حقق الدخل من المواقع الشريكة.' },
        ov_local: { title: 'المتاجر والطلب السريع', instruction: 'أدر المتاجر المحلية وصفحات Express Checkout والطلبات.' },
        ov_wallet: { title: 'المحفظة والسحوبات', instruction: 'تابع رصيدك المحمي وطلبات السحب عبر Mobile Money.' },
      },
    },
    campaign_builder: {
      title: 'إطلاق حملة',
      description: 'اتبع كل خطوة أساسية للنشر بدون أخطاء.',
      steps: {
        cb_open: { title: 'فتح منشئ الحملات', instruction: 'اضغط هنا لفتح منشئ الحملات.' },
        cb_studio: { title: 'تحتاج تصميماً احترافياً؟', instruction: 'استخدم Studio Créa لإنشاء أو تعديل أو تحريك تصاميمك.' },
        cb_wallet: { title: 'تحقق من رصيدك', instruction: 'تأكد من أن المحفظة تغطي الميزانية المختارة (1000 مشاهدة كحد أدنى).' },
      },
    },
    web_ads_tour: {
      title: 'دليل إعلانات الويب',
      description: 'استكشف النشر وتحقيق الدخل على المواقع.',
      steps: {
        wa_tab: { title: 'فتح قسم الويب', instruction: 'أدر حملات الويب أو المواقع المربحة.' },
        wa_map: { title: 'خريطة الزيارات', instruction: 'حلّل مصدر الزيارات والانتشار حسب الدولة.' },
      },
    },
    local_express_tour: {
      title: 'المتاجر والطلب السريع',
      description: 'أنشئ متجرك ومنتجاتك الفورية وعروضك الترويجية.',
      steps: {
        lc_tab: { title: 'فتح المتاجر المحلية', instruction: 'افتح المتاجر ومحرر Express Checkout.' },
        lc_links: { title: 'المشاركة عبر Smart Links', instruction: 'أنشئ روابط ذكية لتتبع النقرات والمبيعات.' },
      },
    },
    smart_links_tour: {
      title: 'الروابط الذكية والتتبع',
      description: 'تتبع كل نقرة ووجّه الزوار للمنتج المناسب أو واتساب.',
      steps: { sl_tab: { title: 'فتح Smart Links', instruction: 'أنشئ وانسخ وقس أداء روابطك الذكية.' } },
    },
    ai_studio_tour: {
      title: 'دليل Studio Créa',
      description: 'تعديل الصور وكتالوجات QR والفيديو والصوت بنقرات قليلة.',
      steps: {
        ai_open: { title: 'فتح Studio Créa', instruction: 'افتح ورشة التصميم المتكاملة.' },
        ai_tips: { title: 'نصائح وقوالب', instruction: 'تصفح القوالب الجاهزة لتحسين تصاميمك.' },
      },
    },
    wallet_tour: {
      title: 'المحفظة والأمان المالي',
      description: 'اشحن الرصيد وتابع أرباحك وأمّن عمليات السحب.',
      steps: {
        wl_open: { title: 'فتح المحفظة', instruction: 'اطّلع على الرصيد المتاح والمحجوز والسجل الكامل.' },
        wl_sec: { title: 'تعزيز الأمان', instruction: 'فعّل رمز PIN وتأكيد البريد والهاتف والحماية الثنائية.' },
      },
    },
    publisher_channels_tour: {
      title: 'ربط قنوات الناشر',
      description: 'اربط واتساب وتيك توك ويوتيوب والمواقع والتسويق بالعمولة.',
      steps: {
        pc_ch: { title: 'قنواتي والعمولة', instruction: 'أضف ووثّق قنواتك الاجتماعية والعروض المحلية.' },
        pc_web: { title: 'ربح من موقع ويب', instruction: 'ضع إعلانات تلقائية هنا إذا كان لديك موقع.' },
        pc_camp: { title: 'قبول المهام', instruction: 'اختر الحملات المناسبة لجمهورك وأرسل الإثباتات.' },
      },
    },
    publisher_missions_tour: {
      title: 'نجاح مهام الناشر',
      description: 'ضاعف المشاهدات ونقاط XP والسحوبات.',
      steps: {
        pm_camp: { title: 'المهام النشطة', instruction: 'راجع الحملات المتاحة ومواعيد الإثبات.' },
        pm_comm: { title: 'المجتمع و XP', instruction: 'افتح المستويات والشارات والمكافآت.' },
        pm_wal: { title: 'سحب الأرباح', instruction: 'اطلب السحب عبر Mobile Money عند بلوغ الحد الأدنى.' },
      },
    },
    agency_tour: {
      title: 'دليل مركز الوكالة',
      description: 'العملاء والحدود وتقارير المشاهدة والفواتير.',
      steps: {
        ag_clients: { title: 'العملاء والحدود', instruction: 'أضف العلامات التجارية وحدد سقف الميزانية لكل منها.' },
        ag_spec: { title: 'تقارير المشاهدين', instruction: 'شارك رابطاً موثقاً للقراءة فقط مع عملائك.' },
        ag_inv: { title: 'فوترة الوكالة', instruction: 'تابع وأنشئ فواتير العملاء.' },
      },
    },
    admin_overview: {
      title: 'دليل لوحة الإدارة',
      description: 'وصول سريع إلى مراكز الإشراف.',
      steps: {
        adm_adv: { title: 'إشراف المستشار', instruction: 'استلم المحادثات المباشرة وتابع نقاط الاحتكاك.' },
        adm_web: { title: 'المواقع والزيارات', instruction: 'راقب مواقع الناشرين والمساحات والاعتراضات.' },
        adm_eco: { title: 'المنظومة V2 والمحلي', instruction: 'أشرف على Smart Links وتطبيقات SDK والمتاجر.' },
        adm_db: { title: 'النظام والتخزين', instruction: 'تحقق من صحة النظام والتخزين السحابي الآمن.' },
      },
    },
    admin_advisor: {
      title: 'إشراف Concierge 360°',
      description: 'الدعم البشري وقاعدة المعرفة ورادار الاحتكاك.',
      steps: { aa_main: { title: 'فتح الإشراف', instruction: 'أدر المحادثات المعلقة وحدّث قاعدة المعرفة.' } },
    },
    admin_web: {
      title: 'مركز المواقع',
      description: 'مراجعة المواقع والاعتراضات وسياسات الأرباح.',
      steps: { aw_main: { title: 'فتح Web Center', instruction: 'أشرف على المواقع المتصلة والاعتراضات.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'تدقيق يومي واتجاهات Google وتنبيهات SEO.',
      steps: { as_main: { title: 'فتح SEO War Room', instruction: 'تابع التدقيق اليومي والكلمات المفتاحية و GA4.' } },
    },
    admin_compliance: {
      title: 'الامتثال والملفات القانونية',
      description: 'العقوبات والأدلة والحوادث.',
      steps: {
        ac_comp: { title: 'الامتثال والعقوبات', instruction: 'عالج التنبيهات والعقوبات الحالية.' },
        ac_for: { title: 'الملفات القانونية', instruction: 'راجع القضايا والأدلة المؤرشفة.' },
      },
    },
    admin_finance: {
      title: 'المالية والسحوبات',
      description: 'دفتر الأستاذ واعتماد المدفوعات.',
      steps: {
        af_pay: { title: 'طلبات الدفع', instruction: 'وافق على طلبات السحب المعلقة أو ارفضها.' },
        af_fin: { title: 'الإدارة المالية', instruction: 'تحقق من الأرصدة والتدفقات النقدية.' },
      },
    },
  },
  sw: {
    visitor_tour: {
      title: 'Gundua WhatsAds',
      description: 'Ziara fupi ya kuzindua kampeni yako ya kwanza au kupata mapato.',
      steps: {
        vis_start: { title: 'Chagua wasifu wako', instruction: 'Bofya Anza au Ingia kuchagua Mtangazaji, Mchapishaji, au Wakala.' },
        vis_advisor: { title: 'Msaidizi wako 360°', instruction: 'Fungua kichupo hiki muda wowote kuuliza swali au kuanzisha Mwongozo.' },
      },
    },
    workspace_overview: {
      title: 'Ziara ya mwongozo',
      description: 'Tambua sehemu kuu kwa hatua 4.',
      steps: {
        ov_builder: { title: 'Unda kampeni', instruction: 'Zindua kampeni kwenye WhatsApp, TikTok, YouTube, Meta, Telegram au Web.' },
        ov_web: { title: 'Matangazo ya Wavuti', instruction: 'Simamia kampeni za Web au pata mapato kupitia tovuti.' },
        ov_local: { title: 'Maduka na Express Checkout', instruction: 'Simamia maduka ya ndani na maagizo ya wateja.' },
        ov_wallet: { title: 'Mkoba na Kutoa Pesa', instruction: 'Fuatilia salio lako na maombi ya Mobile Money.' },
      },
    },
    campaign_builder: {
      title: 'Zindua kampeni',
      description: 'Fuata kila hatua muhimu bila makosa.',
      steps: {
        cb_open: { title: 'Fungua kiunda kampeni', instruction: 'Bofya hapa kufungua kiunda kampeni.' },
        cb_studio: { title: 'Unahitaji muundo bora?', instruction: 'Tumia Studio Créa kutengeneza au kuhariri picha na video.' },
        cb_wallet: { title: 'Kagua salio lako', instruction: 'Hakikisha mkoba unatosha bajeti (angalau mitazamo 1,000).' },
      },
    },
    web_ads_tour: {
      title: 'Mwongozo wa Web Ads',
      description: 'Usambazaji na mapato kwenye tovuti.',
      steps: {
        wa_tab: { title: 'Fungua eneo la Web', instruction: 'Simamia kampeni za Web au tovuti zilizounganishwa.' },
        wa_map: { title: 'Ramani ya ziara', instruction: 'Changanua chanzo cha wageni kwa kila nchi.' },
      },
    },
    local_express_tour: {
      title: 'Maduka na Express Checkout',
      description: 'Unda duka lako, bidhaa za haraka na ofa.',
      steps: {
        lc_tab: { title: 'Fungua Maduka', instruction: 'Fikia maduka yako na kihariri cha Express Checkout.' },
        lc_links: { title: 'Shiriki kwa Smart Links', instruction: 'Unda viungo vifupi kufuatilia mibofyo na mauzo.' },
      },
    },
    smart_links_tour: {
      title: 'Smart Links na Ufuatiliaji',
      description: 'Fuatilia kila mbofyo na elekeza wageni.',
      steps: { sl_tab: { title: 'Fungua Smart Links', instruction: 'Unda, nakili na pima viungo vyako.' } },
    },
    ai_studio_tour: {
      title: 'Mwongozo wa Studio Créa',
      description: 'Uhariri, katalogi za QR, video na sauti kwa mibofyo michache.',
      steps: {
        ai_open: { title: 'Fungua Studio Créa', instruction: 'Fikia karakana yako ya ubunifu.' },
        ai_tips: { title: 'Vidokezo na violezo', instruction: 'Tumia violezo tayari kuboresha miundo yako.' },
      },
    },
    wallet_tour: {
      title: 'Mkoba na Usalama',
      description: 'Weka pesa, fuatilia mapato na linda utoaji.',
      steps: {
        wl_open: { title: 'Fungua mkoba', instruction: 'Angalia salio linalopatikana na historia kamili.' },
        wl_sec: { title: 'Imarisha usalama', instruction: 'Washa PIN, uthibitisho wa barua pepe/simu na ulinzi wa hatua mbili.' },
      },
    },
    publisher_channels_tour: {
      title: 'Unganisha njia za Mchapishaji',
      description: 'Unganisha WhatsApp, TikTok, YouTube, tovuti na ushirika.',
      steps: {
        pc_ch: { title: 'Njia zangu', instruction: 'Ongeza na thibitisha njia zako za kijamii.' },
        pc_web: { title: 'Pata mapato ya tovuti', instruction: 'Weka matangazo ya kiotomatiki kwenye tovuti yako.' },
        pc_camp: { title: 'Kubali kazi', instruction: 'Chagua kampeni zinazofaa hadhira yako na tuma uthibitisho.' },
      },
    },
    publisher_missions_tour: {
      title: 'Fanikiwa kwenye kazi',
      description: 'Ongeza mitazamo, XP na utoaji pesa.',
      steps: {
        pm_camp: { title: 'Kazi zinazoendelea', instruction: 'Angalia kampeni na muda wa uthibitisho.' },
        pm_comm: { title: 'Jumuiya na XP', instruction: 'Fungua viwango, beji na bonasi.' },
        pm_wal: { title: 'Toa mapato', instruction: 'Omba malipo ya Mobile Money ukifikia kiwango.' },
      },
    },
    agency_tour: {
      title: 'Mwongozo wa Wakala',
      description: 'Wateja, vikomo, ripoti, ankara na maduka.',
      steps: {
        ag_clients: { title: 'Wateja na vikomo', instruction: 'Ongeza chapa na weka kikomo cha bajeti.' },
        ag_spec: { title: 'Ripoti za Watazamaji', instruction: 'Shiriki kiungo cha kusoma pekee.' },
        ag_inv: { title: 'Ankara za Wakala', instruction: 'Fuatilia na toa ankara za wateja.' },
      },
    },
    admin_overview: {
      title: 'Mwongozo wa Admin',
      description: 'Ufikiaji wa haraka wa vituo vya usimamizi.',
      steps: {
        adm_adv: { title: 'Usimamizi wa Mshauri', instruction: 'Chukua mazungumzo ya moja kwa moja.' },
        adm_web: { title: 'Tovuti na Trafiki', instruction: 'Kagua tovuti na rufaa.' },
        adm_eco: { title: 'Mfumo V2 na Ndani', instruction: 'Simamia Smart Links, SDK na Maduka.' },
        adm_db: { title: 'Mfumo na Hifadhi', instruction: 'Kagua afya ya mfumo na hifadhi salama.' },
      },
    },
    admin_advisor: {
      title: 'Usimamizi Concierge 360°',
      description: 'Msaada wa binadamu na msingi wa maarifa.',
      steps: { aa_main: { title: 'Fungua Usimamizi', instruction: 'Simamia mazungumzo yanayosubiri.' } },
    },
    admin_web: {
      title: 'Kituo cha Tovuti',
      description: 'Ukaguzi wa tovuti na sera za mapato.',
      steps: { aw_main: { title: 'Fungua Web Center', instruction: 'Simamia tovuti zilizounganishwa.' } },
    },
    admin_seo: {
      title: 'SEO War Room',
      description: 'Ukaguzi wa kila siku na arifa za SEO.',
      steps: { as_main: { title: 'Fungua SEO War Room', instruction: 'Fuatilia ukaguzi na GA4.' } },
    },
    admin_compliance: {
      title: 'Utiifu na Kisheria',
      description: 'Adhabu, ushahidi na matukio.',
      steps: {
        ac_comp: { title: 'Utiifu na Adhabu', instruction: 'Shughulikia arifa na adhabu.' },
        ac_for: { title: 'Faili za Kisheria', instruction: 'Kagua kesi na ushahidi.' },
      },
    },
    admin_finance: {
      title: 'Fedha na Malipo',
      description: 'Leja na uthibitisho wa malipo.',
      steps: {
        af_pay: { title: 'Maombi ya malipo', instruction: 'Idhinisha au kataa maombi.' },
        af_fin: { title: 'Usimamizi wa Fedha', instruction: 'Kagua salio na mtiririko wa fedha.' },
      },
    },
  },
};

export function getLocalizedGpsTour(
  tourId: string,
  language: string,
  fallback: {
    title: string;
    description: string;
    steps: Array<{ id: string; title: string; instruction: string }>;
  }
): {
  title: string;
  description: string;
  stepCopy: (stepId: string, fbTitle: string, fbInstruction: string) => LocalizedGpsStepCopy;
} {
  const base = String(language || 'fr').toLowerCase().split('-')[0] as GpsLang;
  if (base === 'fr' || !(base in GPS_TRANSLATIONS)) {
    return {
      title: fallback.title,
      description: fallback.description,
      stepCopy: (_id, fbTitle, fbInstruction) => ({ title: fbTitle, instruction: fbInstruction }),
    };
  }
  const pack = GPS_TRANSLATIONS[base]?.[tourId];
  if (!pack) {
    return {
      title: fallback.title,
      description: fallback.description,
      stepCopy: (_id, fbTitle, fbInstruction) => ({ title: fbTitle, instruction: fbInstruction }),
    };
  }
  return {
    title: pack.title || fallback.title,
    description: pack.description || fallback.description,
    stepCopy: (stepId, fbTitle, fbInstruction) => pack.steps[stepId] || { title: fbTitle, instruction: fbInstruction },
  };
}
