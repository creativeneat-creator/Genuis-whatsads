import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, Sparkles, X } from 'lucide-react';
import { copilotTelemetry, reportFrictionBeacon } from '../lib/copilotTelemetry.ts';
import { getAdvisorStrings } from '../lib/advisorI18n.ts';
import { isRtlLang } from '../lib/liveLangDetect.ts';
import { getLocalizedGpsTour } from '../lib/visualGpsI18n.ts';

export interface GpsStep {
  id: string;
  title: string;
  instruction: string;
  /** Primary selector matching `data-guide-target="..."` */
  target: string;
  /** Optional fallback CSS selectors if primary isn't mounted yet */
  fallbackSelectors?: string[];
  /** Optional navigation action dispatched via `onNavigateAction` before highlighting */
  navigateAction?: string;
  /** Optional label shown in the chip */
  badge?: string;
}

export interface GpsTourDefinition {
  id: string;
  title: string;
  description: string;
  roles: Array<'all' | 'visitor' | 'advertiser' | 'publisher' | 'agency' | 'admin'>;
  steps: GpsStep[];
}

export const GPS_TOURS: Record<string, GpsTourDefinition> = {
  visitor_tour: {
    id: 'visitor_tour',
    title: 'Découverte WhatsAds',
    description: 'Parcours rapide pour lancer votre première campagne ou monétiser votre audience.',
    roles: ['visitor', 'all'],
    steps: [
      {
        id: 'vis_start',
        title: 'Choisir votre profil',
        instruction: 'Cliquez sur Commencer ou Connexion pour choisir votre espace (Annonceur, Éditeur ou Agence).',
        target: 'public-cta-auth',
        fallbackSelectors: ['button[type="button"]:not([aria-label*="Conseiller"])'],
      },
      {
        id: 'vis_advisor',
        title: 'Votre Concierge 360°',
        instruction: 'À tout moment, ouvrez cet onglet latéral pour poser une question ou lancer un GPS Visuel.',
        target: 'advisor-floating-tab',
      },
    ],
  },
  workspace_overview: {
    id: 'workspace_overview',
    title: 'Tour guidé de votre espace',
    description: 'Repérez vos sections principales en 4 étapes.',
    roles: ['advertiser', 'publisher', 'agency', 'all'],
    steps: [
      {
        id: 'ov_builder',
        title: 'Créer une campagne',
        instruction: 'Cliquez ici pour lancer une campagne sur WhatsApp, TikTok, YouTube, Meta, Telegram ou Web.',
        target: 'nav-builder',
        fallbackSelectors: ['[data-guide-target="tab-campaigns"]', '[data-guide-target="nav-agency"]'],
      },
      {
        id: 'ov_web',
        title: 'Publicité Web & Sites',
        instruction: 'Pilotez vos campagnes Web ou monétisez vos sites partenaires depuis cet onglet.',
        target: 'tab-web_ads',
        fallbackSelectors: ['[data-guide-target="tab-web_monetization"]', '[data-guide-target="nav-traffic_map"]'],
      },
      {
        id: 'ov_local',
        title: 'Vitrines & Express Checkout',
        instruction: 'Gérez vos boutiques locales, vos fiches Express Checkout et vos commandes clients.',
        target: 'nav-local_commerce',
        fallbackSelectors: ['[data-guide-target="tab-local_commerce"]', '[data-guide-target="tab-channels"]'],
      },
      {
        id: 'ov_wallet',
        title: 'Portefeuille & Retraits',
        instruction: 'Suivez votre solde protégé, vos transactions et vos demandes de retrait Mobile Money.',
        target: 'nav-wallet',
        fallbackSelectors: ['[data-guide-target="tab-wallet"]'],
      },
    ],
  },
  campaign_builder: {
    id: 'campaign_builder',
    title: 'Lancer une campagne',
    description: 'Suivez chaque étape clé pour publier sans erreur.',
    roles: ['advertiser', 'agency', 'admin'],
    steps: [
      {
        id: 'cb_open',
        title: 'Ouvrir le créateur',
        instruction: 'Cliquez ici pour accéder au créateur de campagne.',
        target: 'nav-builder',
        navigateAction: 'open_builder',
      },
      {
        id: 'cb_studio',
        title: 'Besoin d’un visuel pro ?',
        instruction: 'Utilisez Studio Créa pour générer, retoucher ou animer vos créations avant de lancer.',
        target: 'nav-ai_studio',
      },
      {
        id: 'cb_wallet',
        title: 'Vérifier votre solde',
        instruction: 'Assurez-vous que votre portefeuille couvre le budget choisi (minimum 1 000 vues).',
        target: 'nav-wallet',
      },
    ],
  },
  web_ads_tour: {
    id: 'web_ads_tour',
    title: 'GPS Web Ads & Monétisation',
    description: 'Découvrez la diffusion et la monétisation sur les sites web.',
    roles: ['advertiser', 'publisher', 'agency', 'all'],
    steps: [
      {
        id: 'wa_tab',
        title: 'Ouvrir l’espace Web',
        instruction: 'Cliquez sur cet onglet pour gérer vos campagnes Web ou vos sites monétisés.',
        target: 'tab-web_ads',
        fallbackSelectors: ['[data-guide-target="tab-web_monetization"]', '[data-guide-target="admin-web_center"]'],
        navigateAction: 'open_web_ads',
      },
      {
        id: 'wa_map',
        title: 'Carte des visites',
        instruction: 'Analysez d’où viennent vos visites et l’impact de vos campagnes par pays.',
        target: 'nav-traffic_map',
        fallbackSelectors: ['[data-guide-target="tab-traffic_map"]'],
      },
    ],
  },
  local_express_tour: {
    id: 'local_express_tour',
    title: 'Vitrines & Express Checkout',
    description: 'Créez votre vitrine, vos produits instantanés et vos paliers promotionnels.',
    roles: ['advertiser', 'agency', 'publisher'],
    steps: [
      {
        id: 'lc_tab',
        title: 'Ouvrir Vitrines & Local',
        instruction: 'Accédez à vos vitrines locales et à l’éditeur Express Checkout.',
        target: 'nav-local_commerce',
        fallbackSelectors: ['[data-guide-target="tab-local_commerce"]', '[data-guide-target="tab-channels"]'],
        navigateAction: 'open_local_commerce',
      },
      {
        id: 'lc_links',
        title: 'Partager avec Smart Links',
        instruction: 'Créez des liens courts intelligents pour suivre vos clics et ventes depuis chaque réseau.',
        target: 'tab-smart_links',
        fallbackSelectors: ['[data-guide-target="nav-marketplace"]'],
      },
    ],
  },
  smart_links_tour: {
    id: 'smart_links_tour',
    title: 'Smart Links & Suivi',
    description: 'Suivez chaque clic et redirigez vos visiteurs vers le bon produit ou WhatsApp.',
    roles: ['advertiser', 'agency'],
    steps: [
      {
        id: 'sl_tab',
        title: 'Ouvrir Smart Links',
        instruction: 'Créez, copiez et mesurez vos liens de suivi intelligents.',
        target: 'tab-smart_links',
        fallbackSelectors: ['[data-guide-target="nav-overview"]'],
        navigateAction: 'open_smart_links',
      },
    ],
  },
  ai_studio_tour: {
    id: 'ai_studio_tour',
    title: 'GPS Studio Créa',
    description: 'Retouche, mannequinat, catalogues QR, vidéo et audio en quelques clics.',
    roles: ['advertiser', 'agency', 'admin'],
    steps: [
      {
        id: 'ai_open',
        title: 'Ouvrir Studio Créa',
        instruction: 'Accédez à votre atelier créatif tout-en-un.',
        target: 'nav-ai_studio',
        navigateAction: 'open_ai_studio',
      },
      {
        id: 'ai_tips',
        title: 'Astuces & modèles',
        instruction: 'Consultez les modèles prêts à l’emploi pour optimiser vos visuels.',
        target: 'nav-tips',
        fallbackSelectors: ['[data-guide-target="tab-tips"]'],
      },
    ],
  },
  wallet_tour: {
    id: 'wallet_tour',
    title: 'Portefeuille & Sécurité financière',
    description: 'Rechargez, suivez vos gains et sécurisez vos retraits.',
    roles: ['advertiser', 'publisher', 'agency'],
    steps: [
      {
        id: 'wl_open',
        title: 'Ouvrir votre portefeuille',
        instruction: 'Consultez votre solde disponible, réservé et l’historique complet.',
        target: 'nav-wallet',
        fallbackSelectors: ['[data-guide-target="tab-wallet"]'],
        navigateAction: 'open_wallet',
      },
      {
        id: 'wl_sec',
        title: 'Renforcer la sécurité',
        instruction: 'Activez votre code PIN, votre validation email/téléphone et la double protection.',
        target: 'nav-security',
        fallbackSelectors: ['[data-guide-target="tab-profile"]'],
      },
    ],
  },
  publisher_channels_tour: {
    id: 'publisher_channels_tour',
    title: 'Connecter vos canaux Éditeur',
    description: 'Reliez WhatsApp, TikTok, YouTube, vos sites web et l’affiliation locale.',
    roles: ['publisher'],
    steps: [
      {
        id: 'pc_ch',
        title: 'Mes Canaux & Affiliation',
        instruction: 'Ajoutez et vérifiez vos canaux sociaux ainsi que vos offres locales.',
        target: 'tab-channels',
        navigateAction: 'open_channels',
      },
      {
        id: 'pc_web',
        title: 'Monétiser un site web',
        instruction: 'Si vous avez un site web, placez des annonces automatiques ici.',
        target: 'tab-web_monetization',
      },
      {
        id: 'pc_camp',
        title: 'Accepter vos missions',
        instruction: 'Choisissez les campagnes compatibles avec votre audience et envoyez vos preuves.',
        target: 'tab-campaigns',
      },
    ],
  },
  publisher_missions_tour: {
    id: 'publisher_missions_tour',
    title: 'Réussir vos missions Éditeur',
    description: 'Maximisez vos vues, vos XP et vos retraits.',
    roles: ['publisher'],
    steps: [
      {
        id: 'pm_camp',
        title: 'Vos missions actives',
        instruction: 'Consultez les campagnes disponibles et suivez vos délais de preuve.',
        target: 'tab-campaigns',
        navigateAction: 'open_dashboard',
      },
      {
        id: 'pm_comm',
        title: 'Communauté & XP',
        instruction: 'Débloquez vos paliers, badges et bonus grâce à vos défis.',
        target: 'tab-community',
      },
      {
        id: 'pm_wal',
        title: 'Retirer vos gains',
        instruction: 'Demandez votre retrait Mobile Money dès que le seuil de votre palier est atteint.',
        target: 'tab-wallet',
      },
    ],
  },
  agency_tour: {
    id: 'agency_tour',
    title: 'GPS Agency Center',
    description: 'Clients, plafonds, spectateurs, factures et vitrines locales.',
    roles: ['agency'],
    steps: [
      {
        id: 'ag_clients',
        title: 'Vos clients & plafonds',
        instruction: 'Ajoutez vos marques et définissez le plafond de budget pour chacune.',
        target: 'tab-clients',
        fallbackSelectors: ['[data-guide-target="nav-agency_clients"]'],
        navigateAction: 'open_agency_clients',
      },
      {
        id: 'ag_spec',
        title: 'Rapports Spectateurs',
        instruction: 'Partagez un lien certifié en lecture seule avec vos clients.',
        target: 'tab-spectators',
        navigateAction: 'open_agency_spectators',
      },
      {
        id: 'ag_inv',
        title: 'Facturation Agence',
        instruction: 'Suivez et générez vos factures clients.',
        target: 'tab-invoices',
        navigateAction: 'open_agency_invoices',
      },
    ],
  },
  admin_overview: {
    id: 'admin_overview',
    title: 'GPS Back-Office Admin',
    description: 'Accès rapide aux centres névralgiques de supervision.',
    roles: ['admin'],
    steps: [
      {
        id: 'adm_adv',
        title: 'Supervision Conseiller',
        instruction: 'Prenez le relais humain, importez des PDF/audios et suivez les frictions.',
        target: 'admin-advisor_supervision',
        navigateAction: 'open_admin_advisor',
      },
      {
        id: 'adm_web',
        title: 'Sites Web & Trafic',
        instruction: 'Contrôlez les sites éditeurs, placements et contestations de score.',
        target: 'admin-web_center',
        navigateAction: 'open_admin_web_center',
      },
      {
        id: 'adm_eco',
        title: 'Écosystème V2 & Local',
        instruction: 'Supervisez Smart Links, SDK Apps, Vitrines et Express Checkout.',
        target: 'admin-ecosystem_v2',
        navigateAction: 'open_admin_ecosystem',
      },
      {
        id: 'adm_db',
        title: 'Base & Stockage Backblaze B2',
        instruction: 'Vérifiez la santé de la base et du stockage sécurisé Backblaze B2.',
        target: 'admin-database',
        navigateAction: 'open_admin_database',
      },
    ],
  },
  admin_advisor: {
    id: 'admin_advisor',
    title: 'Supervision Concierge 360°',
    description: 'Relais humain, base de connaissances et radar des frictions.',
    roles: ['admin'],
    steps: [
      {
        id: 'aa_main',
        title: 'Ouvrir Supervision',
        instruction: 'Gérez les conversations en attente et alimentez le cerveau documentaire.',
        target: 'admin-advisor_supervision',
        navigateAction: 'open_admin_advisor',
      },
    ],
  },
  admin_web: {
    id: 'admin_web',
    title: 'Centre Sites Web',
    description: 'Modération web, contestations et politiques de revenus.',
    roles: ['admin'],
    steps: [
      {
        id: 'aw_main',
        title: 'Ouvrir Web Center',
        instruction: 'Supervisez les sites connectés et les contestations de score.',
        target: 'admin-web_center',
        navigateAction: 'open_admin_web_center',
      },
    ],
  },
  admin_seo: {
    id: 'admin_seo',
    title: 'SEO War Room',
    description: 'Audits quotidiens, tendances Google et alertes SEO.',
    roles: ['admin'],
    steps: [
      {
        id: 'as_main',
        title: 'Ouvrir SEO War Room',
        instruction: 'Suivez les audits quotidiens, mots-clés radar et comparatifs GA4.',
        target: 'admin-seo_war_room',
        navigateAction: 'open_admin_seo',
      },
    ],
  },
  admin_compliance: {
    id: 'admin_compliance',
    title: 'Conformité & Dossiers Juridiques',
    description: 'Sanctions, preuves et incidents.',
    roles: ['admin'],
    steps: [
      {
        id: 'ac_comp',
        title: 'Conformité & Sanctions',
        instruction: 'Traitez les alertes et sanctions en cours.',
        target: 'admin-compliance',
        navigateAction: 'open_admin_sanctions',
      },
      {
        id: 'ac_for',
        title: 'Dossiers Juridiques',
        instruction: 'Examinez les dossiers et preuves archivées.',
        target: 'admin-legal_forensics',
        navigateAction: 'open_admin_forensics',
      },
    ],
  },
  admin_finance: {
    id: 'admin_finance',
    title: 'Finance & Retraits',
    description: 'Grand livre et validation des paiements.',
    roles: ['admin'],
    steps: [
      {
        id: 'af_pay',
        title: 'Demandes de paiement',
        instruction: 'Approuvez ou refusez les demandes de retrait en attente.',
        target: 'admin-payout_requests',
        navigateAction: 'open_admin_payouts',
      },
      {
        id: 'af_fin',
        title: 'Gestion Financière',
        instruction: 'Vérifiez le grand livre et les flux de trésorerie.',
        target: 'admin-finance',
        navigateAction: 'open_admin_finance',
      },
    ],
  },
};

function findVisibleTarget(step: GpsStep): HTMLElement | null {
  const candidates = [
    `[data-guide-target="${step.target}"]`,
    ...(step.fallbackSelectors || []),
  ];
  for (const sel of candidates) {
    try {
      const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0) {
          return el;
        }
      }
      if (nodes[0]) return nodes[0];
    } catch {}
  }
  return null;
}

interface VisualGpsOverlayProps {
  tourId: string | null;
  onClose: () => void;
  onNavigateAction?: (action: string) => void;
  userRole?: string;
  language?: string;
}

function isRoleAllowedForTour(tour: GpsTourDefinition, userRole?: string): boolean {
  const r = String(userRole || 'visitor').toLowerCase().trim();
  const isAdmin =
    r.includes('admin') ||
    ['moderator', 'support', 'analyst', 'compliance_officer', 'financier', 'superviseur'].includes(r);
  if (isAdmin) return true;
  if (tour.roles.includes('all')) return true;
  if (r === 'advertiser' && tour.roles.includes('advertiser')) return true;
  if (r === 'publisher' && tour.roles.includes('publisher')) return true;
  if (r === 'agency' && tour.roles.includes('agency')) return true;
  if (r === 'visitor' && tour.roles.includes('visitor')) return true;
  return false;
}

export function VisualGpsOverlay({ tourId, onClose, onNavigateAction, userRole = 'visitor', language = 'fr' }: VisualGpsOverlayProps) {
  const rawTour = tourId ? GPS_TOURS[tourId] || null : null;
  const tour = rawTour && isRoleAllowedForTour(rawTour, userRole) ? rawTour : null;
  const strings = getAdvisorStrings(language);
  const rtl = isRtlLang(language);

  const [stepIndex, setStepIndex] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setStepIndex(0);
    setConfirmed(false);
    if (rawTour && !tour) {
      onClose();
      return;
    }
    if (tour && !tour.steps[0]?.navigateAction) {
      setConfirmed(true);
    }
    if (tour) {
      reportFrictionBeacon({
        eventType: 'gps_start',
        screen: copilotTelemetry.getSnapshot().activeTab || copilotTelemetry.getSnapshot().view,
        detail: tour.id,
      });
    }
  }, [tourId, rawTour, tour, onClose]);

  const currentStep = tour ? tour.steps[stepIndex] || null : null;
  const localizedTour = tour
    ? getLocalizedGpsTour(tour.id, language, {
        title: tour.title,
        description: tour.description,
        steps: tour.steps,
      })
    : null;
  const localizedStep =
    currentStep && localizedTour
      ? localizedTour.stepCopy(currentStep.id, currentStep.title, currentStep.instruction)
      : null;

  const locateTarget = useCallback(() => {
    if (!currentStep || !confirmed) {
      setTargetEl(null);
      setRect(null);
      return;
    }
    const el = findVisibleTarget(currentStep);
    setTargetEl(el);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 20 || r.bottom > window.innerHeight - 20) {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {}
      }
      setRect(el.getBoundingClientRect());
    } else {
      setRect(null);
    }
  }, [currentStep, confirmed]);

  useEffect(() => {
    if (!currentStep || !confirmed) return;
    if (currentStep.navigateAction && onNavigateAction) {
      onNavigateAction(currentStep.navigateAction);
    }
    const t1 = window.setTimeout(locateTarget, 100);
    const t2 = window.setTimeout(locateTarget, 360);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [currentStep, confirmed, locateTarget, onNavigateAction]);

  // Event-driven RAF positioning (replaces heavy 600ms setInterval polling)
  useLayoutEffect(() => {
    if (!currentStep || !confirmed) return;
    const scheduleUpdate = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        locateTarget();
      });
    };
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, true);
    const observer = new MutationObserver(scheduleUpdate);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    return () => {
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
      observer.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [currentStep, confirmed, locateTarget]);

  // Auto-advance when the user clicks the highlighted target element
  useEffect(() => {
    if (!targetEl || !tour) return;
    const onTargetClick = () => {
      window.setTimeout(() => {
        if (stepIndex + 1 < tour.steps.length) {
          setStepIndex((i) => i + 1);
        } else {
          reportFrictionBeacon({
            eventType: 'gps_complete',
            screen: copilotTelemetry.getSnapshot().activeTab || copilotTelemetry.getSnapshot().view,
            detail: tour.id,
          });
          onClose();
        }
      }, 260);
    };
    targetEl.addEventListener('click', onTargetClick);
    return () => targetEl.removeEventListener('click', onTargetClick);
  }, [targetEl, tour, stepIndex, onClose]);

  if (!tour || !currentStep) return null;

  if (!confirmed) {
    return (
      <div
        dir={rtl ? 'rtl' : 'ltr'}
        className="fixed bottom-20 right-4 z-[10050] max-w-[320px] rounded-2xl bg-slate-900/95 text-white border border-emerald-500/50 shadow-2xl p-4 backdrop-blur-md"
      >
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0">
              <Compass className="w-4 h-4" />
            </span>
            <h4 className="text-xs font-bold text-white">{strings.gpsConfirmTitle}</h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            title={strings.gpsCloseTitle}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="text-[11px] text-slate-200 leading-relaxed mb-3">
          {strings.gpsConfirmBody(localizedTour?.title || tour.title, tour.steps.length)}
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200"
          >
            {strings.gpsConfirmCancel}
          </button>
          <button
            type="button"
            onClick={() => setConfirmed(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white"
          >
            <Sparkles className="w-3 h-3" />
            {strings.gpsConfirmStart}
          </button>
        </div>
      </div>
    );
  }

  const isLast = stepIndex >= tour.steps.length - 1;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  // Smart non-intrusive card placement relative to highlighted element
  const cardWidth = Math.min(310, vw - 24);
  const cardHeightEst = 160;
  let cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, vw / 2 - cardWidth / 2));
  let cardTop = Math.max(16, vh - cardHeightEst - 24);

  let arrowFrom: { x: number; y: number } | null = null;
  let arrowTo: { x: number; y: number } | null = null;

  if (rect && rect.width > 0 && rect.height > 0) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    if (rect.bottom + cardHeightEst + 44 < vh) {
      cardTop = rect.bottom + 34;
      cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, cx - cardWidth / 2));
      arrowFrom = { x: cardLeft + cardWidth / 2, y: cardTop };
      arrowTo = { x: cx, y: rect.bottom + 4 };
    } else if (rect.top - cardHeightEst - 44 > 0) {
      cardTop = rect.top - cardHeightEst - 34;
      cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, cx - cardWidth / 2));
      arrowFrom = { x: cardLeft + cardWidth / 2, y: cardTop + cardHeightEst };
      arrowTo = { x: cx, y: rect.top - 4 };
    } else if (rect.right + cardWidth + 48 < vw) {
      cardLeft = rect.right + 36;
      cardTop = Math.max(16, Math.min(vh - cardHeightEst - 16, cy - cardHeightEst / 2));
      arrowFrom = { x: cardLeft, y: cardTop + cardHeightEst / 2 };
      arrowTo = { x: rect.right + 6, y: cy };
    } else {
      cardLeft = Math.max(12, rect.left - cardWidth - 36);
      cardTop = Math.max(16, Math.min(vh - cardHeightEst - 16, cy - cardHeightEst / 2));
      arrowFrom = { x: cardLeft + cardWidth, y: cardTop + cardHeightEst / 2 };
      arrowTo = { x: Math.max(16, rect.left - 6), y: cy };
    }
  }

  return (
    <div
      className="fixed inset-0 z-[10050] pointer-events-none"
      aria-live="polite"
      dir={rtl ? 'rtl' : 'ltr'}
      data-no-translate="false"
    >
      {/* Subtle Spotlight Ring (NEVER blocks clicks on target) */}
      {rect && rect.width > 0 && rect.height > 0 && (
        <div
          className="fixed rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_4px_rgba(16,185,129,0.22),0_0_24px_rgba(16,185,129,0.45)] transition-all duration-300 pointer-events-none animate-pulse"
          style={{
            left: Math.max(2, rect.left - 5),
            top: Math.max(2, rect.top - 5),
            width: rect.width + 10,
            height: rect.height + 10,
          }}
        />
      )}

      {/* Animated Curved Contextual SVG Arrow */}
      {arrowFrom && arrowTo && (
        <svg className="fixed inset-0 w-full h-full pointer-events-none">
          <defs>
            <marker
              id="whatsads-gps-arrowhead"
              markerWidth="10"
              markerHeight="8"
              refX="8"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="#10b981" />
            </marker>
          </defs>
          <path
            d={`M ${arrowFrom.x} ${arrowFrom.y} Q ${(arrowFrom.x + arrowTo.x) / 2} ${
              (arrowFrom.y + arrowTo.y) / 2 - (Math.abs(arrowFrom.x - arrowTo.x) > 40 ? 18 : 0)
            } ${arrowTo.x} ${arrowTo.y}`}
            fill="none"
            stroke="#10b981"
            strokeWidth="3"
            strokeDasharray="6 5"
            strokeLinecap="round"
            markerEnd="url(#whatsads-gps-arrowhead)"
          />
          <circle cx={arrowTo.x} cy={arrowTo.y} r="4" fill="#34d399" />
        </svg>
      )}

      {/* Compact Non-Intrusive GPS Step Card (clickable) */}
      <div
        className="fixed pointer-events-auto rounded-2xl bg-slate-900/95 text-white border border-emerald-500/50 shadow-2xl p-3.5 backdrop-blur-md transition-all duration-300"
        style={{ left: cardLeft, top: cardTop, width: cardWidth }}
      >
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-300 shrink-0">
              <Compass className="w-3.5 h-3.5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 leading-none">
                {strings.gpsBadge} · {stepIndex + 1}/{tour.steps.length}
              </p>
              <h4 className="text-xs font-bold text-white leading-tight mt-0.5">{localizedStep?.title || currentStep.title}</h4>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title={strings.gpsCloseTitle}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-[11px] text-slate-200 leading-relaxed mb-3">{localizedStep?.instruction || currentStep.instruction}</p>

        {!rect && (
          <p className="text-[10px] text-amber-300 mb-2.5 flex items-center gap-1">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>{strings.gpsOpenHint}</span>
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            disabled={stepIndex === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-3 h-3" />
            {strings.gpsPrev}
          </button>

          <button
            type="button"
            onClick={() => {
              if (isLast) {
                reportFrictionBeacon({
                  eventType: 'gps_complete',
                  screen: copilotTelemetry.getSnapshot().activeTab || copilotTelemetry.getSnapshot().view,
                  detail: tour.id,
                });
                onClose();
              } else {
                setStepIndex((i) => i + 1);
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white transition-colors"
          >
            {isLast ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                {strings.gpsFinish}
              </>
            ) : (
              <>
                {strings.gpsNext}
                <ArrowRight className="w-3 h-3" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
