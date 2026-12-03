import { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { disableBrowserWebPush, enableBrowserWebPush, getWebPushStatus } from '../lib/webPush.ts';

export interface AppNotificationItem {
  id: string;
  title: string;
  body: string;
  channel?: string;
  link_view?: string | null;
  read_at: string | null;
  created_at: string;
}

interface NotificationPreferences {
  in_app: number;
  email: number;
  sms: number;
  web_push: number;
  marketing: number;
}

interface NotificationCenterProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: AppNotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRefresh: () => void;
  onNavigate?: (item: AppNotificationItem) => void;
  userRole: string;
}

export function NotificationCenter({
  isOpen,
  onClose,
  notifications = [],
  onMarkRead,
  onMarkAllRead,
  onRefresh,
  onNavigate,
  userRole = 'user',
}: NotificationCenterProps) {
  const [activeTab, setActiveTab] = useState<'all' | 'unread' | 'prefs'>('all');
  const [localNotifications, setLocalNotifications] = useState<AppNotificationItem[]>(notifications || []);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    in_app: 1,
    email: 1,
    sms: 0,
    web_push: 1,
    marketing: 0,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsFeedback, setPrefsFeedback] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<{
    supported: boolean;
    permission: NotificationPermission | 'unsupported';
    subscribed: boolean;
    activeSubscriptionsCount: number;
  } | null>(null);
  const [togglingPush, setTogglingPush] = useState(false);

  // Sync prop changes
  useEffect(() => {
    if (Array.isArray(notifications) && notifications.length > 0) {
      setLocalNotifications(notifications);
    }
  }, [notifications]);

  const refreshPushStatus = () => {
    try {
      getWebPushStatus()
        .then((s) =>
          setPushStatus({
            supported: s.supported,
            permission: s.permission,
            subscribed: s.subscribed,
            activeSubscriptionsCount: s.activeSubscriptionsCount,
          })
        )
        .catch(() => {});
    } catch {}
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setPrefsFeedback(null);
    refreshPushStatus();
    onRefresh?.();
    apiRequest<{ preferences?: NotificationPreferences; notifications?: AppNotificationItem[] }>('/api/v1/notifications')
      .then((res) => {
        if (res?.preferences) {
          setPrefs({
            in_app: Number(res.preferences.in_app ?? 1),
            email: Number(res.preferences.email ?? 1),
            sms: Number(res.preferences.sms ?? 0),
            web_push: Number(res.preferences.web_push ?? 1),
            marketing: Number(res.preferences.marketing ?? 0),
          });
        }
        if (Array.isArray(res?.notifications)) {
          setLocalNotifications(res.notifications);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const currentList = localNotifications.length > 0 ? localNotifications : (Array.isArray(notifications) ? notifications : []);
  const unreadCount = currentList.filter((n) => Boolean(n && !n.read_at)).length;
  const displayed =
    activeTab === 'unread' ? currentList.filter((n) => Boolean(n && !n.read_at)) : currentList;

  const togglePref = async (key: keyof NotificationPreferences) => {
    const nextPrefs: NotificationPreferences = {
      ...prefs,
      [key]: prefs[key] ? 0 : 1,
    };
    setPrefs(nextPrefs);
    setSavingPrefs(true);
    setPrefsFeedback(null);
    try {
      await apiRequest('/api/v1/notifications/preferences', {
        method: 'PUT',
        body: {
          inApp: Boolean(nextPrefs.in_app),
          email: Boolean(nextPrefs.email),
          sms: Boolean(nextPrefs.sms),
          webPush: Boolean(nextPrefs.web_push),
          marketing: Boolean(nextPrefs.marketing),
        },
      });
      setPrefsFeedback('Préférences enregistrées.');
    } catch {
      setPrefs(prefs);
      setPrefsFeedback('Erreur lors de la sauvegarde.');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/50 backdrop-blur-sm flex items-end md:items-start md:justify-end md:pt-16 md:pr-6"
      role="dialog"
      aria-modal="true"
      aria-label="Centre de notifications"
      data-testid="notification-center-drawer"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:w-[420px] max-h-[86vh] md:max-h-[calc(100vh-5.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl md:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5 md:hidden shrink-0" />

        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  Notifications
                </h3>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-mono font-bold tabular-nums">
                    {unreadCount}
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-slate-100 dark:bg-slate-800 text-slate-500 font-bold">
                  {userRole}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Alertes temps réel synchronisées
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
              aria-label="Actualiser"
              title="Actualiser"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
              aria-label="Fermer"
              title="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navigation + Mark all read */}
        <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                activeTab === 'all'
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              Toutes ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unread')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                activeTab === 'unread'
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              Non lues ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('prefs')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1 transition-colors ${
                activeTab === 'prefs'
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              Canaux
            </button>
          </div>

          {activeTab !== 'prefs' && unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Tout lire
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {activeTab === 'prefs' ? (
            <div className="space-y-3 p-1">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Choisissez vos canaux de réception pour les alertes importantes, validations et paiements.
              </div>
              {[
                {
                  key: 'in_app' as const,
                  label: 'Notifications In-App temps réel',
                  desc: 'Alertes instantanées dans votre barre d’en-tête WhatsAds.',
                },
                {
                  key: 'email' as const,
                  label: 'Alertes par E-mail',
                  desc: 'Récapitulatifs de facturation, modération et retraits.',
                },
                {
                  key: 'web_push' as const,
                  label: 'Notifications Push navigateur',
                  desc: 'Signalement immédiat des nouvelles opportunités et litiges.',
                },
                {
                  key: 'sms' as const,
                  label: 'Alertes SMS prioritaires',
                  desc: 'Alertes critiques de sécurité et paiements validés.',
                },
                {
                  key: 'marketing' as const,
                  label: 'Astuces & Nouveautés produit',
                  desc: 'Conseils de performance et évolutions de la plateforme.',
                },
              ].map((item) => {
                const enabled = Boolean(prefs[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={savingPrefs}
                    onClick={() => void togglePref(item.key)}
                    className={`w-full text-left p-3 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                      enabled
                        ? 'border-emerald-200 dark:border-emerald-700/60 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
                    </div>
                    <span
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        enabled ? 'bg-emerald-600 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                );
              })}
              {/* Browser VAPID Web Push Activation Card */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        Push Navigateur Chiffré (VAPID)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {!pushStatus?.supported
                          ? 'Non supporté dans ce navigateur.'
                          : pushStatus.subscribed
                          ? `Actif sur cet appareil (${pushStatus.activeSubscriptionsCount} appareil(s) lié(s))`
                          : pushStatus.permission === 'denied'
                          ? 'Permission bloquée dans les réglages navigateur.'
                          : 'Recevez vos alertes même lorsque l’onglet est fermé.'}
                      </div>
                    </div>
                  </div>
                </div>
                {pushStatus?.supported && (
                  <div className="flex items-center gap-2">
                    {pushStatus.subscribed ? (
                      <button
                        type="button"
                        disabled={togglingPush}
                        onClick={async () => {
                          setTogglingPush(true);
                          setPrefsFeedback(null);
                          try {
                            await disableBrowserWebPush();
                            setPrefsFeedback('Notifications Push désactivées sur cet appareil.');
                            refreshPushStatus();
                          } catch (e: unknown) {
                            setPrefsFeedback(e instanceof Error ? e.message : 'Erreur désactivation Push.');
                          } finally {
                            setTogglingPush(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 text-[11px] font-bold"
                      >
                        {togglingPush ? 'Traitement...' : 'Désactiver sur cet appareil'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={togglingPush || pushStatus.permission === 'denied'}
                        onClick={async () => {
                          setTogglingPush(true);
                          setPrefsFeedback(null);
                          try {
                            await enableBrowserWebPush();
                            setPrefsFeedback('Push navigateur activé avec succès.');
                            refreshPushStatus();
                          } catch (e: unknown) {
                            setPrefsFeedback(e instanceof Error ? e.message : 'Activation Push impossible.');
                          } finally {
                            setTogglingPush(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold"
                      >
                        {togglingPush ? 'Activation...' : 'Activer les alertes Push'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {prefsFeedback && (
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 px-1">
                  {prefsFeedback}
                </div>
              )}
            </div>
          ) : displayed.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Bell className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {activeTab === 'unread'
                  ? 'Toutes vos notifications ont été lues.'
                  : 'Aucune notification pour le moment.'}
              </p>
            </div>
          ) : (
            displayed.map((n) => {
              const isUnread = !n.read_at;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (isUnread) onMarkRead(n.id);
                    if (onNavigate) {
                      onNavigate(n);
                      onClose();
                    }
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-colors flex items-start gap-3 ${
                    isUnread
                      ? 'border-emerald-200 dark:border-emerald-700/60 bg-emerald-50/55 dark:bg-emerald-950/35 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                      isUnread ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                        {n.title}
                      </span>
                      {onNavigate && (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {n.body}
                    </p>
                    <div className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-1.5">
                      {formatDateTime(n.created_at)}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
