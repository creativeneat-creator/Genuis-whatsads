import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Globe,
  Headphones,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AppLanguage } from '../lib/i18n.ts';
import { buildLegalTokens, interpolateLegalTokens, useSiteConfig } from '../lib/siteConfig.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { OfflineIndicator } from './OfflineIndicator.tsx';

interface ContactPageProps {
  language: AppLanguage;
  isAutoLanguage?: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onBack: () => void;
  onOpenAuth: (mode: 'login' | 'register', role?: 'advertiser' | 'publisher' | 'agency') => void;
  onOpenLegal?: (doc: 'privacy' | 'terms', roleSection?: 'all' | 'publisher' | 'advertiser' | 'agency') => void;
  onOpenAbout?: () => void;
  initialQuestion?: string;
}

export function ContactPage({
  language,
  isAutoLanguage = false,
  onLanguageChange,
  onBack,
  onOpenAuth,
  onOpenLegal,
  onOpenAbout,
  initialQuestion = '',
}: ContactPageProps) {
  const { config, pricing, trust, legalContent } = useSiteConfig();
  const tokens = buildLegalTokens(config, pricing, trust, legalContent);
  const t = (str: string) => interpolateLegalTokens(str, tokens);
  const pageCopies = legalContent?.pageCopies;
  const privacyEmail = config.contactPrivacyEmail || config.contactEmail;
  const legalEmail = config.contactLegalEmail || config.contactEmail;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [topic, setTopic] = useState(initialQuestion ? 'Question FAQ & Assistance' : 'Support Annonceur & Campagnes');
  const [message, setMessage] = useState(
    initialQuestion ? `Bonjour l’équipe ${config.siteName},\n\nMa question : ${initialQuestion}\n\n` : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cleanWhatsappDigits = (config.contactWhatsapp || config.contactPhonePrimary || '').replace(/[^\d]/g, '');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmittedMsg(null);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ submitted?: boolean; queuedOffline?: boolean; message: string }>('/api/v1/public/contact', {
        method: 'POST',
        offlineQueueable: true,
        offlineLabel: 'Message de contact',
        body: { name, email, phone, topic, message },
      });
      setSubmittedMsg(res.message || 'Votre message a bien été transmis à notre équipe d’assistance.');
      setName('');
      setEmail('');
      setPhone('');
      setMessage('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible d’envoyer votre message pour le moment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-hidden flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Retour à l’accueil</span>
              <span className="sm:hidden">Retour</span>
            </button>
            <BrandLogo size="sm" labelClassName="text-sm sm:text-lg" />
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} compact />
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-2.5 sm:px-4 min-h-[38px] sm:min-h-[40px] text-[11px] sm:text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              Ouvrir mon espace
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Hero Banner */}
        <section className="bg-slate-900 text-white rounded-3xl p-6 sm:p-10 relative overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
                <Headphones className="w-3.5 h-3.5" />
                Assistance Officielle {config.siteName} · {config.contactAddress}
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                {t(pageCopies?.contactHeroTitle || 'Une équipe humaine à votre écoute pour chaque campagne, retrait ou partenariat.')}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
                {t(
                  pageCopies?.contactHeroSubtitle ||
                    'Besoin d’aide pour lancer votre première campagne, calibrer votre audience ou configurer un compte Agence ? Contactez directement nos bureaux de {contactAddress} par téléphone, email ({contactEmail}) ou via le formulaire ci-dessous.'
                )}
              </p>
            </div>
            <div className="lg:col-span-4 bg-slate-800/80 border border-slate-700 rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-400 font-bold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Engagements de réponse</span>
              </div>
              <div className="space-y-2 text-slate-200">
                <div className="flex items-center justify-between border-b border-slate-700/70 pb-1.5">
                  <span>Assistance Email</span>
                  <span className="font-mono font-bold text-emerald-300">{config.supportSlaResponseTime}</span>
                </div>
                <div className="flex items-center justify-between border-b border-slate-700/70 pb-1.5">
                  <span>Ligne Directe &amp; WhatsApp</span>
                  <span className="font-mono font-bold text-emerald-300">{config.directLineResponseTime}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Horaires</span>
                  <span className="font-semibold text-white">{config.contactHours}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Main Contact Details + Interactive Form */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column: Direct Channels */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xs">
              <h2 className="border-l-4 border-emerald-600 pl-3 font-display text-lg font-extrabold text-slate-900">
                Coordonnées Directes
              </h2>

              <div className="space-y-3 text-xs">
                {/* Phones */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Phone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="font-bold text-slate-900">Téléphones / Assistance</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono font-bold text-sm text-emerald-800">
                      <a
                        href={`tel:${config.contactPhonePrimary.replace(/\s+/g, '')}`}
                        className="hover:underline"
                      >
                        {config.contactPhonePrimary}
                      </a>
                      {config.contactPhoneSecondary && (
                        <>
                          <span className="text-slate-400">/</span>
                          <a
                            href={`tel:${config.contactPhoneSecondary.replace(/\s+/g, '')}`}
                            className="hover:underline"
                          >
                            {config.contactPhoneSecondary}
                          </a>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {t(pageCopies?.contactPhonesSubtitle || 'Appels directs et support commercial ({contactAddress}) & International')}
                    </p>
                  </div>
                </div>

                {/* Email */}
                <a
                  href={`mailto:${config.contactEmail}`}
                  className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors flex items-start gap-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-slate-900">Email Officiel Assistance</div>
                    <div className="font-mono font-bold text-sm text-slate-900 break-all">{config.contactEmail}</div>
                    <p className="text-[11px] text-slate-500">Support annonceurs, éditeurs, litiges &amp; facturation</p>
                  </div>
                </a>

                {/* Privacy & Legal Email Channels */}
                <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="font-bold text-slate-700 block">DPO &amp; Données personnelles :</span>
                    <a href={`mailto:${privacyEmail}`} className="font-mono font-semibold text-emerald-700 hover:underline break-all">
                      {privacyEmail}
                    </a>
                  </div>
                  <div>
                    <span className="font-bold text-slate-700 block">Conformité &amp; Mandats Agence :</span>
                    <a href={`mailto:${legalEmail}`} className="font-mono font-semibold text-emerald-700 hover:underline break-all">
                      {legalEmail}
                    </a>
                  </div>
                </div>

                {/* Address */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-slate-900">Adresse du Siège Opérationnel</div>
                    <div className="font-bold text-sm text-slate-900">{config.contactAddress}</div>
                    <p className="text-[11px] text-slate-500">{config.siteTagline}</p>
                  </div>
                </div>

                {/* Hours */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-slate-900">Heures d’ouverture</div>
                    <div className="font-semibold text-slate-800">{config.contactHours}</div>
                    <p className="text-[11px] text-slate-500">
                      {t(pageCopies?.contactHoursSubtitle || 'Surveillance anti-fraude et suivi des liens actifs 24h/24, 7j/7')}
                    </p>
                  </div>
                </div>
              </div>

              {cleanWhatsappDigits && (
                <a
                  href={`https://wa.me/${cleanWhatsappDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-xs"
                >
                  <MessageCircle className="w-4 h-4" />
                  Discuter sur WhatsApp Support
                </a>
              )}
            </div>

            {/* Legal Trust Links Card */}
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-2.5 text-xs">
              <div className="font-bold text-slate-900 flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-600" />
                Transparence &amp; Documentation Légale (V1)
              </div>
              <p className="text-slate-600 leading-relaxed">
                Consultez nos engagements sur la protection des données, l’anonymisation des contacts WhatsApp et les conditions par rôle.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenLegal?.('privacy', 'all')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold transition-colors"
                >
                  Politique de confidentialité
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal?.('terms', 'all')}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold transition-colors"
                >
                  Conditions d’utilisation V1
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Contact Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-5 shadow-2xs"
          >
            <div className="space-y-1 border-b border-slate-100 pb-4">
              <h2 className="border-l-4 border-emerald-600 pl-3 font-display text-lg sm:text-xl font-extrabold text-slate-900">
                Envoyer un message à l’équipe {config.siteName}
              </h2>
              <p className="text-xs text-slate-500">
                {t(
                  pageCopies?.contactFormSubtitle ||
                    'Votre demande est enregistrée et transmise en temps réel au service d’assistance ({contactEmail}).'
                )}
              </p>
            </div>

            {submittedMsg && (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Message envoyé avec succès</div>
                  <p className="mt-0.5">{submittedMsg}</p>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Nom complet *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Koffi Mensah"
                  className="w-full h-11 border border-slate-300 rounded-xl px-3.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Adresse email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@entreprise.com"
                  className="w-full h-11 border border-slate-300 rounded-xl px-3.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Téléphone / WhatsApp</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={config.contactPhonePrimary ? `Ex: ${config.contactPhonePrimary}` : '+... (indicatif & numéro)'}
                  className="w-full h-11 border border-slate-300 rounded-xl px-3.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Objet de votre demande</label>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full h-11 border border-slate-300 rounded-xl px-3 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                >
                  <option value="Support Annonceur & Campagnes">Support Annonceur &amp; Campagnes</option>
                  <option value="Assistance Éditeur & Retraits">Assistance Éditeur &amp; Retraits</option>
                  <option value="Partenariat Agence Certifiée">Partenariat Agence Certifiée</option>
                  <option value="Vérification & Sécurité">Vérification &amp; Sécurité</option>
                  <option value="Autre demande">Autre demande</option>
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1.5">Votre message *</label>
              <textarea
                rows={5}
                required
                minLength={10}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Décrivez votre besoin, votre campagne ou votre question en détail..."
                className="w-full border border-slate-300 rounded-2xl p-3.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Transmission en cours...' : 'Envoyer mon message à l’assistance'}
            </button>
          </form>
        </section>

        <div className="md:hidden">
          <ThemeSwitcher variant="drawer" />
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-6 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <BrandLogo size="xs" labelClassName="text-sm" />
            <span>·</span>
            <span className="text-emerald-700 font-medium">{config.siteTagline}</span>
            <span>·</span>
            <span>{config.contactAddress}</span>
          </div>
          <div className="w-full sm:w-auto flex flex-wrap items-center justify-center sm:justify-end gap-4">
            {onOpenAbout && (
              <button
                type="button"
                onClick={onOpenAbout}
                className="hover:text-emerald-700 font-semibold underline underline-offset-4 text-center sm:text-left"
              >
                À propos
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenLegal?.('privacy', 'all')}
              className="hover:text-emerald-700 underline underline-offset-4 text-center sm:text-left"
            >
              Politique de confidentialité
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal?.('terms', 'all')}
              className="hover:text-emerald-700 underline underline-offset-4 text-center sm:text-left"
            >
              Conditions d’utilisation V1
            </button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-row flex-nowrap items-center justify-between gap-2 text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400">
          <span className="whitespace-nowrap truncate">
            {config.copyrightText
              ? t(config.copyrightText)
              : `Copyright ${tokens.year} ${config.siteName} / ${tokens.companyLegalName}.`}
          </span>
          <span className="whitespace-nowrap shrink-0 font-medium text-slate-600 dark:text-slate-300">
            Développé par <strong className="font-bold text-emerald-700 dark:text-emerald-400">{tokens.developerCreditName}</strong>.
          </span>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
