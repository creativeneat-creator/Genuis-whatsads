import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Heart,
  MessageCircle,
  Monitor,
  Music2,
  Play,
  Share2,
  ShieldAlert,
  Smartphone,
  ThumbsUp,
} from 'lucide-react';
import type { ChannelType, CreativeData } from '../types/whatsads.ts';
import { isSafeHttpUrl, isSafeMediaSrc } from '../lib/formatters.ts';
import {
  StudioProtectedAudio,
  StudioProtectedImage,
  StudioProtectedVideo,
} from './ai-studio/StudioProtectedMedia.tsx';

interface LiveAdPreviewProps {
  creative: CreativeData;
  channelType: ChannelType;
}

export function LiveAdPreview({ creative, channelType }: LiveAdPreviewProps) {
  const [deviceView, setDeviceView] = useState<'mobile' | 'desktop'>('mobile');
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setNaturalDims(null);
  }, [creative.mediaUrl]);

  const hasValidMedia = Boolean(creative.mediaUrl && isSafeMediaSrc(creative.mediaUrl));
  const isVideoMedia =
    creative.mediaType === 'video' ||
    /\.(mp4|webm|mov)(\?|$)/i.test(creative.mediaUrl || '') ||
    /^data:video\//i.test(creative.mediaUrl || '');
  const isAudioMedia =
    creative.mediaType === 'audio' ||
    /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(creative.mediaUrl || '') ||
    /^data:audio\//i.test(creative.mediaUrl || '');

  const hasStudioAsset = Boolean(
    creative.studioAssetIds?.length || /^\/api\/v1\/campaigns\/media\/asset\//i.test(creative.mediaUrl || '')
  );

  const effectiveMediaWidth =
    Number(creative.mediaWidth || 0) > 0 ? Number(creative.mediaWidth) : naturalDims?.w || 0;
  const effectiveMediaHeight =
    Number(creative.mediaHeight || 0) > 0 ? Number(creative.mediaHeight) : naturalDims?.h || 0;

  const mediaRatio = (() => {
    if (effectiveMediaWidth > 0 && effectiveMediaHeight > 0) {
      return Math.max(0.45, Math.min(2.4, effectiveMediaWidth / effectiveMediaHeight));
    }
    return creative.format === 'story_status' ? 9 / 16 : 16 / 10;
  })();

  const isPortraitMedia = mediaRatio < 0.85;
  const exactAspectRatioCss =
    effectiveMediaWidth > 0 && effectiveMediaHeight > 0
      ? `${effectiveMediaWidth} / ${effectiveMediaHeight}`
      : creative.format === 'story_status'
      ? '9 / 16'
      : '16 / 10';

  // Real-time quality & compliance checks
  const blockingErrors: string[] = [];
  const recommendations: string[] = [];

  if (!creative.headline.trim()) {
    blockingErrors.push('Titre principal manquant.');
  } else if (creative.headline.length > 70) {
    recommendations.push('Titre un peu long : risque d’être coupé sur petit écran.');
  }

  if (!creative.bodyText.trim()) {
    blockingErrors.push('Texte publicitaire requis.');
  } else if (creative.bodyText.length > 280) {
    recommendations.push('Texte un peu long : un message court attire plus d’attention.');
  }

  if (!creative.ctaText.trim()) {
    blockingErrors.push('Texte du bouton d’action manquant.');
  }

  if (!isSafeHttpUrl(creative.destinationUrl)) {
    blockingErrors.push('Lien de destination invalide (doit commencer par https:// ou http://).');
  }

  if (creative.mediaType !== 'none' && !creative.mediaUrl.trim()) {
    recommendations.push('Aucune image ou vidéo ajoutée : ajoutez un visuel pour obtenir plus de clics.');
  }

  if (creative.mediaWidth && creative.mediaHeight) {
    if (creative.mediaWidth < 480 || creative.mediaHeight < 480) {
      recommendations.push('Image de petite taille : risque de flou sur téléphone moderne.');
    }
    if (creative.format === 'story_status' && creative.mediaWidth > creative.mediaHeight) {
      recommendations.push('Format Statut / Story : une image verticale remplit mieux l’écran.');
    }
  }

  const CHANNEL_LABELS: Record<ChannelType, string> = {
    whatsapp_status: 'Statut WhatsApp',
    whatsapp_channel: 'Chaîne WhatsApp',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    facebook: 'Facebook',
    instagram: 'Instagram',
    telegram: 'Telegram',
    web_partner: 'Sites partenaires',
  };

  const FORMAT_LABELS: Record<string, string> = {
    story_status: 'Statut / Story',
    image: 'Image',
    text_image: 'Texte + Image',
    video: 'Vidéo',
    audio: 'Audio',
    banner: 'Bannière',
    social_post: 'Publication',
    qr_code: 'QR Code',
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Aperçu en direct de votre annonce</h3>
          <p className="text-xs text-slate-500">Mis à jour automatiquement · {CHANNEL_LABELS[channelType] || channelType}</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setDeviceView('mobile')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              deviceView === 'mobile' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Mobile
          </button>
          <button
            type="button"
            onClick={() => setDeviceView('desktop')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              deviceView === 'desktop' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            Ordinateur
          </button>
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex justify-center">
        {channelType === 'tiktok' ? (
          <div className="w-[300px] bg-slate-950 rounded-[26px] border-4 border-slate-800 overflow-hidden shadow-xl text-white relative">
            {/* Top TikTok Stage (9:16) */}
            <div className="relative aspect-[9/16] bg-slate-950">
              {hasValidMedia ? (
                isVideoMedia ? (
                  <StudioProtectedVideo
                    src={creative.mediaUrl}
                    controls
                    playsInline
                    preload="metadata"
                    controlsList="nodownload"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    className={`w-full h-full ${hasStudioAsset ? 'object-contain bg-slate-950' : 'object-cover'}`}
                  />
                ) : isAudioMedia ? (
                  <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/80 flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center">
                      <Music2 className="w-6 h-6 text-cyan-300" />
                    </div>
                    <span className="text-xs font-bold text-white">
                      {creative.audioTitle || 'Piste audio publicitaire'}
                    </span>
                    <StudioProtectedAudio
                      src={creative.mediaUrl}
                      controls
                      controlsList="nodownload"
                      onContextMenu={(e) => e.preventDefault()}
                      className="w-full max-w-[200px] h-8"
                    />
                  </div>
                ) : (
                  <StudioProtectedImage
                    src={creative.mediaUrl}
                    alt={creative.headline || 'Aperçu TikTok'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onContextMenu={(e) => e.preventDefault()}
                    className={`w-full h-full select-none ${hasStudioAsset ? 'object-contain bg-slate-950' : 'object-cover'}`}
                  />
                )
              ) : creative.tiktokBriefMode === 'creator_ugc' &&
                creative.tiktokUgcSourceAssets &&
                creative.tiktokUgcSourceAssets[0]?.url &&
                isSafeMediaSrc(creative.tiktokUgcSourceAssets[0].url) ? (
                <div className="relative w-full h-full">
                  <StudioProtectedImage
                    src={creative.tiktokUgcSourceAssets[0].url}
                    alt={creative.headline || 'Photo Brief UGC TikTok'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-80"
                  />
                  <div className="pointer-events-none absolute inset-x-3 top-11 flex justify-center">
                    <span className="px-2.5 py-1 rounded-full bg-black/75 border border-cyan-400/40 text-[10px] font-bold text-cyan-200">
                      Brief UGC ({creative.tiktokUgcDurationSec || 20}s) · Tournage créateur
                    </span>
                  </div>
                </div>
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-rose-950/50 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
                    <Music2 className="w-5 h-5 text-cyan-300" />
                  </div>
                  <span className="text-xs font-bold text-white">
                    {creative.tiktokBriefMode === 'creator_ugc'
                      ? `Brief Créateur UGC (${creative.tiktokUgcDurationSec || 20}s)`
                      : 'Aperçu TikTok 9:16'}
                  </span>
                  <span className="text-[11px] text-slate-300">
                    {creative.tiktokBriefMode === 'creator_ugc'
                      ? 'Le créateur tournera sa vidéo 9:16 à partir de vos consignes et photos d’appui.'
                      : 'Ajoutez une vidéo verticale ou un visuel 9:16 pour simuler le rendu TikTok en direct.'}
                  </span>
                </div>
              )}

              {/* Top Feed Bar */}
              <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between text-[11px] font-bold">
                <span className="px-2 py-0.5 rounded bg-black/50 text-slate-200">Pour toi</span>
                <span className="px-2 py-0.5 rounded bg-black/50 text-cyan-300 font-mono">Sponsorisé</span>
              </div>

              {/* Right Side TikTok Action Rail */}
              <div className={`pointer-events-none absolute right-2.5 flex flex-col items-center gap-3 text-white ${hasStudioAsset ? 'bottom-6' : 'bottom-24'}`}>
                <div className="w-9 h-9 rounded-full border-2 border-white bg-slate-800 flex items-center justify-center text-xs font-bold">
                  {(creative.brandName || 'W').slice(0, 1).toUpperCase()}
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Heart className="w-5 h-5 fill-rose-500 text-rose-500" />
                  <span className="text-[10px] font-mono">1.4K</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <MessageCircle className="w-5 h-5" />
                  <span className="text-[10px] font-mono">84</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Bookmark className="w-5 h-5" />
                  <span className="text-[10px] font-mono">210</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Share2 className="w-5 h-5" />
                  <span className="text-[10px] font-mono">Partager</span>
                </div>
              </div>

              {/* Bottom Overlay Caption for uploaded non-Studio videos/photos only (keep Studio bottom CTA/QR completely unobstructed) */}
              {!hasStudioAsset && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/75 to-transparent p-3.5 pr-14 space-y-2">
                  <div className="text-xs font-extrabold text-white truncate">
                    @{((creative.brandName || 'votre_marque').toLowerCase().replace(/[^a-z0-9]+/g, '_'))}
                  </div>
                  <p className="text-xs font-semibold text-white leading-snug line-clamp-2">
                    {creative.headline || 'Titre accrocheur de votre offre TikTok'}
                  </p>
                  <p className="text-[11px] text-slate-200 leading-snug line-clamp-2">
                    {creative.bodyText || 'Description courte + appel à cliquer sur le lien en bio ou scanner le QR code.'}
                  </p>
                  <div className="flex items-center gap-1.5 text-[10px] text-cyan-300 font-medium truncate">
                    <Music2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {creative.audioTitle ? `${creative.audioTitle} · Lien direct en bio` : 'Son original · Lien direct en bio'}
                    </span>
                  </div>
                  <div className="pt-1">
                    <span className="inline-flex items-center justify-center w-full py-1.5 px-3 rounded-lg bg-gradient-to-r from-cyan-400 via-white to-rose-500 text-slate-950 text-xs font-extrabold shadow">
                      {creative.ctaText || 'Découvrir (Lien en bio)'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Clean Caption + Audio Bar below 9:16 stage when displaying a Studio asset so baked CTA/QR are 100% legible */}
            {hasStudioAsset && (
              <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-cyan-300 truncate">
                    @{((creative.brandName || 'votre_marque').toLowerCase().replace(/[^a-z0-9]+/g, '_'))}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-slate-950 shrink-0">
                    {creative.ctaText || 'Lien en bio'}
                  </span>
                </div>
                <p className="text-xs font-semibold text-white leading-snug line-clamp-1">
                  {creative.headline || 'Titre de votre offre TikTok'}
                </p>
                {creative.bodyText && (
                  <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">{creative.bodyText}</p>
                )}
              </div>
            )}

            {creative.audioUrl && isSafeMediaSrc(creative.audioUrl) && !isVideoMedia && !isAudioMedia && (
              <div className="px-3 py-2 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Music2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="text-[10px] font-semibold text-cyan-100 truncate">
                    {creative.audioTitle || 'Musique Studio Créa'}
                  </span>
                </div>
                <StudioProtectedAudio
                  src={creative.audioUrl}
                  controls
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  className="h-7 max-w-[140px] shrink-0"
                />
              </div>
            )}
          </div>
        ) : channelType === 'youtube' ? (
          <div
            className={`bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden text-white shadow-xl transition-all ${
              deviceView === 'mobile' ? 'w-[320px]' : 'w-full max-w-[480px]'
            }`}
          >
            <div className="relative aspect-video bg-slate-950">
              {hasValidMedia ? (
                isVideoMedia ? (
                  <StudioProtectedVideo
                    src={creative.mediaUrl}
                    controls
                    playsInline
                    preload="metadata"
                    controlsList="nodownload"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    className={`w-full h-full ${hasStudioAsset ? 'object-contain bg-slate-950' : 'object-cover'}`}
                  />
                ) : isAudioMedia ? (
                  <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-red-950/70 flex flex-col items-center justify-center p-4 text-center space-y-2.5">
                    <div className="w-11 h-11 rounded-2xl bg-red-600/30 border border-red-500/40 flex items-center justify-center">
                      <Music2 className="w-5 h-5 text-red-400" />
                    </div>
                    <span className="text-xs font-bold text-white">
                      {creative.audioTitle || 'Piste audio publicitaire'}
                    </span>
                    <StudioProtectedAudio
                      src={creative.mediaUrl}
                      controls
                      controlsList="nodownload"
                      onContextMenu={(e) => e.preventDefault()}
                      className="w-full max-w-[220px] h-8"
                    />
                  </div>
                ) : (
                  <StudioProtectedImage
                    src={creative.mediaUrl}
                    alt={creative.headline || 'Aperçu YouTube'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onContextMenu={(e) => e.preventDefault()}
                    className={`w-full h-full select-none ${hasStudioAsset ? 'object-contain bg-slate-950' : 'object-cover'}`}
                  />
                )
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-rose-950/60 to-slate-950 flex flex-col items-center justify-center p-4 text-center space-y-2">
                  <div className="w-14 h-10 rounded-xl bg-red-600 flex items-center justify-center shadow-lg">
                    <Play className="w-5 h-5 text-white fill-white" />
                  </div>
                  <span className="text-xs font-bold text-white">YouTube Power-Boost 16:9</span>
                  <span className="text-[11px] text-slate-300 max-w-xs">
                    {creative.youtubeVideoUrl
                      ? creative.youtubeVideoUrl
                      : 'Lecture vidéo YouTube vérifiée ≥ 30s + Verrou Anti-Désabonnement 30j'}
                  </span>
                </div>
              )}
              <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                  YouTube P3
                </span>
                <span className="px-2 py-0.5 rounded bg-black/70 text-emerald-300 text-[10px] font-mono">
                  ≥ 30s Proof-of-Watch
                </span>
              </div>
              <div className="pointer-events-none absolute bottom-0 inset-x-0 h-1 bg-slate-800">
                <div className="h-full w-2/5 bg-red-600" />
              </div>
            </div>

            {creative.audioUrl && isSafeMediaSrc(creative.audioUrl) && !isVideoMedia && !isAudioMedia && (
              <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Music2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-semibold text-emerald-200 truncate">
                    {creative.audioTitle || 'Musique Studio Créa associée'}
                  </span>
                </div>
                <StudioProtectedAudio
                  src={creative.audioUrl}
                  controls
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  className="h-7 max-w-[165px] shrink-0"
                />
              </div>
            )}

            <div className="p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[10px] font-mono font-bold text-rose-300 bg-rose-950/80 border border-rose-500/30 px-2 py-0.5 rounded">
                  {creative.youtubePackLabel || 'Pack YouTube Power-Boost'}
                </span>
              </div>
              <h4 className="text-sm font-bold text-white leading-snug line-clamp-2">
                {creative.headline || 'Titre de votre vidéo / chaîne YouTube sponsorisée'}
              </h4>
              {((creative.youtubeTargetViews ?? 0) > 0 ||
                (creative.youtubeTargetSubscribers ?? 0) > 0 ||
                (creative.youtubeTargetLikes ?? 0) > 0 ||
                (creative.youtubeTargetComments ?? 0) > 0) && (
                <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                  {(creative.youtubeTargetViews ?? 0) > 0 && (
                    <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1 text-slate-200">
                      Objectif : <strong className="text-white">{Number(creative.youtubeTargetViews).toLocaleString('fr-FR')}</strong> vues ≥30s
                    </div>
                  )}
                  {(creative.youtubeTargetSubscribers ?? 0) > 0 && (
                    <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1 text-slate-200">
                      Objectif : <strong className="text-white">{Number(creative.youtubeTargetSubscribers).toLocaleString('fr-FR')}</strong> abonnés 30j
                    </div>
                  )}
                  {(creative.youtubeTargetLikes ?? 0) > 0 && (
                    <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1 text-slate-200">
                      Objectif : <strong className="text-white">{Number(creative.youtubeTargetLikes).toLocaleString('fr-FR')}</strong> likes
                    </div>
                  )}
                  {(creative.youtubeTargetComments ?? 0) > 0 && (
                    <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1 text-slate-200">
                      Objectif : <strong className="text-white">{Number(creative.youtubeTargetComments).toLocaleString('fr-FR')}</strong> commentaires
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center text-xs font-extrabold shrink-0">
                    {(creative.brandName || 'Y').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{creative.brandName || 'Votre Chaîne'}</p>
                    <p className="text-[10px] text-slate-400">Annonce · Verrou 30j actif</p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-white text-slate-950 text-[11px] font-extrabold shrink-0">
                  S’abonner
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300 pt-1 border-t border-slate-800">
                <span className="inline-flex items-center gap-1">
                  <ThumbsUp className="w-3.5 h-3.5 text-rose-400" /> Like &amp; Vue ≥ 30s
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">
                  {creative.ctaText || 'Voir sur YouTube'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`bg-white border border-slate-200 rounded-xl overflow-hidden transition-all ${
              deviceView === 'mobile' ? 'w-[300px]' : 'w-full max-w-[480px]'
            }`}
          >
            {/* Simulated Publisher Header */}
            <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                {creative.logoUrl && isSafeMediaSrc(creative.logoUrl) ? (
                  <img
                    src={creative.logoUrl}
                    alt={creative.brandName || 'Logo'}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                    {(creative.brandName || 'W').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{creative.brandName || 'Votre Marque'}</p>
                  <p className="text-[11px] text-slate-500">Sponsorisé · {creative.language.toUpperCase()}</p>
                </div>
              </div>
              <span className="text-[11px] text-slate-400 font-medium">{FORMAT_LABELS[creative.format] || creative.format}</span>
            </div>

            {/* Media Area */}
            {hasValidMedia ? (
              isAudioMedia ? (
                <div className="aspect-[16/9] bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950 flex flex-col items-center justify-center p-5 gap-3 text-white">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                    <Music2 className="w-5 h-5 text-emerald-300" />
                  </div>
                  <span className="text-xs font-semibold text-emerald-200">
                    {creative.audioTitle || 'Piste audio publicitaire'}
                  </span>
                  <StudioProtectedAudio
                    src={creative.mediaUrl}
                    controls
                    controlsList="nodownload"
                    onContextMenu={(e) => e.preventDefault()}
                    className="w-full max-w-[240px] h-9"
                  />
                </div>
              ) : (
                <div
                  className={
                    deviceView === 'desktop' && isPortraitMedia
                      ? 'bg-slate-100/80 py-3 px-4 flex justify-center'
                      : 'w-full'
                  }
                >
                  <div
                    className={`relative select-none overflow-hidden ${
                      deviceView === 'desktop' && isPortraitMedia
                        ? 'w-[280px] rounded-xl shadow-md border border-slate-200/80 bg-slate-900'
                        : 'w-full bg-slate-100'
                    }`}
                    style={{ aspectRatio: exactAspectRatioCss }}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    {isVideoMedia ? (
                      <StudioProtectedVideo
                        src={creative.mediaUrl}
                        controls
                        playsInline
                        preload="metadata"
                        controlsList="nodownload"
                        disablePictureInPicture
                        onContextMenu={(e) => e.preventDefault()}
                        onLoadedMetadata={(e) => {
                          const vw = e.currentTarget.videoWidth;
                          const vh = e.currentTarget.videoHeight;
                          if (vw > 0 && vh > 0) {
                            setNaturalDims((prev) => (prev?.w === vw && prev?.h === vh ? prev : { w: vw, h: vh }));
                          }
                        }}
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <StudioProtectedImage
                        src={creative.mediaUrl}
                        alt={creative.headline || 'Aperçu créatif'}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onContextMenu={(e) => e.preventDefault()}
                        onLoad={(e) => {
                          const iw = e.currentTarget.naturalWidth;
                          const ih = e.currentTarget.naturalHeight;
                          if (iw > 0 && ih > 0) {
                            setNaturalDims((prev) => (prev?.w === iw && prev?.h === ih ? prev : { w: iw, h: ih }));
                          }
                        }}
                        className="w-full h-full object-contain block select-none"
                      />
                    )}
                    {/* Safe zone guide overlay for manually uploaded raw visuals only */}
                    {!hasStudioAsset && (
                      <div className="pointer-events-none absolute inset-3 border border-dashed border-white/35 rounded" />
                    )}
                  </div>
                </div>
              )
            ) : (
              <div className="aspect-[16/9] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 flex flex-col items-center justify-center p-4 text-center">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-200">Votre image ou vidéo apparaîtra ici</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Ajoutez une image ou une vidéo pour voir l’aperçu en direct
                </span>
              </div>
            )}

            {creative.audioUrl && isSafeMediaSrc(creative.audioUrl) && !isVideoMedia && !isAudioMedia && (
              <div className="px-3.5 py-2 bg-emerald-50/90 border-b border-emerald-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Music2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="text-[11px] font-semibold text-emerald-950 truncate">
                    {creative.audioTitle || 'Musique Studio Créa associée'}
                  </span>
                </div>
                <StudioProtectedAudio
                  src={creative.audioUrl}
                  controls
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  className="h-7 max-w-[165px] shrink-0"
                />
              </div>
            )}

            {/* Ad Copy & CTA */}
            <div className="p-3.5 space-y-2">
              <h4 className="text-sm font-semibold text-slate-900 leading-snug">
                {creative.headline || 'Titre de votre annonce'}
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {creative.bodyText || 'Le corps de votre message publicitaire apparaîtra ici en temps réel.'}
              </p>
              {creative.description && (
                <p className="text-[11px] text-slate-500">{creative.description}</p>
              )}
              <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-400 truncate">
                  {creative.destinationUrl || 'https://votre-site.com'}
                </span>
                <span className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0">
                  {creative.ctaText || 'Découvrir'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Validation Status */}
      <div className="space-y-2 text-xs">
        {hasStudioAsset && creative.studioTextBaked && (
          <div className="flex items-start gap-2 text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600" />
            <span>
              Visuel Studio Créa prêt : le titre, le prix, le bouton et le QR sont déjà intégrés dans l’image ou la vidéo. Les champs du formulaire servent de métadonnées et texte d’accompagnement.
            </span>
          </div>
        )}
        {blockingErrors.length === 0 ? (
          <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Votre annonce est prête à être publiée.</span>
          </div>
        ) : (
          <div className="space-y-1 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-rose-800">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Éléments à corriger ({blockingErrors.length})</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {blockingErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {recommendations.length > 0 && (
          <div className="space-y-1 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-amber-900">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Recommandations qualité ({recommendations.length})</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          </div>
        )}

        {channelType === 'whatsapp_status' && (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Simulation informative : le rendu interne exact d’un statut WhatsApp dépend du terminal du destinataire. WhatsAds ne dispose d’aucun accès aux vues personnelles WhatsApp.
          </p>
        )}
        {channelType === 'tiktok' && (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Conseil TikTok : les descriptions vidéo ne rendent pas les liens cliquables. L’éditeur reçoit votre lien court à placer en bio et le QR code à afficher en fin de vidéo pour mesurer chaque visite.
          </p>
        )}
        {channelType === 'youtube' && (
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Règle YouTube Power-Boost : le CPV s’applique uniquement aux vues sur la vidéo YouTube (≥ 30s de lecture), jamais aux vues Statut WhatsApp. Tout abonnement rémunéré est verrouillé 30 jours avec récupération des gains en cas de désabonnement.
          </p>
        )}
      </div>
    </div>
  );
}
