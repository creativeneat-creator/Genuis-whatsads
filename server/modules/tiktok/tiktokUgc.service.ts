import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CreativeData } from '../../../src/types/whatsads.ts';

export type TikTokUgcFormat = 'face_cam' | 'product_demo' | 'green_screen' | 'street_interview';

const UGC_FORMAT_LABELS: Record<TikTokUgcFormat, string> = {
  face_cam: 'Face caméra (témoignage / présentation directe)',
  product_demo: 'Démo produit en main (unboxing / test réel)',
  green_screen: 'Fond vert / Voix-off sur photos produit',
  street_interview: 'Micro-trottoir / Mise en situation locale',
};

export interface TikTokStoryboardScene {
  time: string;
  label: string;
  instruction: string;
}

export interface TikTokUgcKitData {
  tiktokBriefMode: 'ready_video' | 'creator_ugc';
  tiktokUgcFormat: TikTokUgcFormat;
  tiktokUgcFormatLabel: string;
  tiktokUgcDurationSec: number;
  tiktokUgcLanguage: string;
  tiktokUgcConditions: string;
  tiktokUgcRequirePreApproval: boolean;
  tiktokUgcSourceAssets: Array<{ url: string; label?: string }>;
  tiktokCommentCode: string | null;
  tiktokCommentPinText: string | null;
  tiktokWhatsappBridge: boolean;
  tiktokStoryboard: TikTokStoryboardScene[];
}

export function generateTikTokCommentCode(publisherName: string | null | undefined, reservationId: string): string {
  const cleanedPrefix = String(publisherName || 'WA')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4);
  const prefix = cleanedPrefix.length >= 2 ? cleanedPrefix : 'WA';
  const digest = createHash('sha256')
    .update(`${reservationId}:${publisherName || ''}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  return `${prefix}-${digest}`;
}

export function normalizeSafeMediaOrWebUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/api/v1/campaigns/media/asset/') ||
    trimmed.startsWith('/api/v1/media/public/')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function buildTikTokUgcKitPayload(params: {
  creative: CreativeData;
  campaignTitle: string;
  trackingShortUrl: string;
  commentCode: string | null;
}): TikTokUgcKitData {
  const { creative, campaignTitle, trackingShortUrl, commentCode } = params;
  const briefMode = creative.tiktokBriefMode === 'creator_ugc' ? 'creator_ugc' : 'ready_video';
  const formatKey: TikTokUgcFormat =
    creative.tiktokUgcFormat && creative.tiktokUgcFormat in UGC_FORMAT_LABELS
      ? creative.tiktokUgcFormat
      : 'face_cam';
  const durationSec = Math.max(10, Math.min(180, Math.round(Number(creative.tiktokUgcDurationSec || 20))));
  const languageLabel = String(creative.tiktokUgcLanguage || creative.language || 'Français').trim() || 'Français';
  const conditions = String(creative.tiktokUgcConditions || '').trim();
  const requirePreApproval = Boolean(creative.tiktokUgcRequirePreApproval);
  const whatsappBridge = creative.tiktokWhatsappBridge !== false;

  const sourceAssets: Array<{ url: string; label?: string }> = [];
  if (Array.isArray(creative.tiktokUgcSourceAssets)) {
    for (const item of creative.tiktokUgcSourceAssets.slice(0, 6)) {
      const safeUrl = normalizeSafeMediaOrWebUrl(item?.url);
      if (safeUrl) {
        sourceAssets.push({
          url: safeUrl,
          label: item?.label ? String(item.label).slice(0, 80) : undefined,
        });
      }
    }
  }
  const mainMediaSafe = normalizeSafeMediaOrWebUrl(creative.mediaUrl);
  if (mainMediaSafe && !sourceAssets.some((a) => a.url === mainMediaSafe)) {
    sourceAssets.unshift({
      url: mainMediaSafe,
      label: briefMode === 'creator_ugc' ? 'Visuel / Ressource principale' : 'Média principal',
    });
  }

  const hookEnd = Math.min(4, Math.max(3, Math.round(durationSec * 0.15)));
  const ctaStart = Math.max(hookEnd + 4, durationSec - 5);

  const hookText = creative.headline
    ? `Dites dès l’ouverture : « ${creative.headline} » (regard caméra, rythme dynamique).`
    : `Ouvrez sur un plan fort concernant « ${campaignTitle} » pour capter l’attention en moins de 3 secondes.`;

  const proofBodyParts: string[] = [];
  if (creative.bodyText) proofBodyParts.push(creative.bodyText.trim());
  if (conditions) proofBodyParts.push(`Consignes annonceur : ${conditions}`);
  if (briefMode === 'creator_ugc' && sourceAssets.length > 0) {
    proofBodyParts.push(`Affichez ou utilisez les ${sourceAssets.length} ressource(s) fournie(s) (ex. Fond vert / produit).`);
  }
  const proofText =
    proofBodyParts.join(' · ') ||
    `Présentez clairement l’offre « ${campaignTitle} » en ${languageLabel} (${UGC_FORMAT_LABELS[formatKey]}).`;

  const ctaBase = creative.ctaText ? `« ${creative.ctaText} »` : '« Découvrir l’offre »';
  const codePhrase = commentCode ? ` et mentionnez à l’oral + en commentaire épinglé le code ${commentCode}` : '';
  const ctaInstruction = `Invitez les spectateurs à cliquer sur le lien en bio (${trackingShortUrl}) ou scanner votre Sticker QR (${ctaBase})${codePhrase}.`;

  const tiktokStoryboard: TikTokStoryboardScene[] = [
    {
      time: `0–${hookEnd}s`,
      label: 'Accroche',
      instruction: hookText,
    },
    {
      time: `${hookEnd}–${ctaStart}s`,
      label: 'Preuve & Message',
      instruction: proofText,
    },
    {
      time: `${ctaStart}–${durationSec}s`,
      label: 'Appel à l’action',
      instruction: ctaInstruction,
    },
  ];

  const tiktokCommentPinText = commentCode
    ? `📌 Offre officielle ${creative.brandName || campaignTitle} : cliquez sur le lien dans ma bio 👆 ou indiquez le code ${commentCode} sur WhatsApp / en DM !`
    : null;

  return {
    tiktokBriefMode: briefMode,
    tiktokUgcFormat: formatKey,
    tiktokUgcFormatLabel: UGC_FORMAT_LABELS[formatKey],
    tiktokUgcDurationSec: durationSec,
    tiktokUgcLanguage: languageLabel,
    tiktokUgcConditions: conditions,
    tiktokUgcRequirePreApproval: requirePreApproval,
    tiktokUgcSourceAssets: sourceAssets,
    tiktokCommentCode: commentCode,
    tiktokCommentPinText,
    tiktokWhatsappBridge: whatsappBridge,
    tiktokStoryboard,
  };
}

export function applyTikTokWhatsAppBridge(
  rawDestinationUrl: string,
  params: {
    channelType?: string | null;
    campaignTitle?: string | null;
    publisherName?: string | null;
    commentCode?: string | null;
    creativeJson?: string | null;
  }
): string {
  if (params.channelType !== 'tiktok') return rawDestinationUrl;
  let parsed: URL;
  try {
    parsed = new URL(rawDestinationUrl);
  } catch {
    return rawDestinationUrl;
  }
  const host = parsed.hostname.toLowerCase();
  const isWhatsappUrl =
    host === 'wa.me' ||
    host === 'www.wa.me' ||
    host === 'api.whatsapp.com' ||
    host === 'whatsapp.com' ||
    host === 'web.whatsapp.com';
  if (!isWhatsappUrl) return rawDestinationUrl;

  let bridgeEnabled = true;
  if (params.creativeJson) {
    try {
      const creative = JSON.parse(params.creativeJson) as CreativeData;
      if (creative.tiktokWhatsappBridge === false) {
        bridgeEnabled = false;
      }
    } catch {
      // keep default enabled
    }
  }
  if (!bridgeEnabled) return rawDestinationUrl;

  if (!parsed.searchParams.has('text')) {
    const creatorLabel = params.publisherName ? ` de ${params.publisherName}` : '';
    const codePart = params.commentCode ? ` (Code ${params.commentCode})` : '';
    const campPart = params.campaignTitle ? ` concernant « ${params.campaignTitle} »` : '';
    parsed.searchParams.set(
      'text',
      `Bonjour, je viens de la vidéo TikTok${creatorLabel}${codePart}${campPart}.`
    );
  }
  return parsed.toString();
}

export function autoApproveExpiredTikTokDrafts(
  db: DatabaseSync,
  filter: { campaignId?: string; publisherId?: string }
): number {
  const now = new Date().toISOString();
  if (filter.campaignId) {
    const res = db
      .prepare(`
        UPDATE reservations
        SET ugc_draft_status = 'approved',
            ugc_draft_reviewed_at = COALESCE(ugc_draft_reviewed_at, ?),
            updated_at = ?
        WHERE campaign_id = ?
          AND ugc_draft_status = 'submitted'
          AND ugc_draft_auto_approve_at IS NOT NULL
          AND ugc_draft_auto_approve_at <= ?
      `)
      .run(now, now, filter.campaignId, now);
    return Number(res.changes || 0);
  }
  if (filter.publisherId) {
    const res = db
      .prepare(`
        UPDATE reservations
        SET ugc_draft_status = 'approved',
            ugc_draft_reviewed_at = COALESCE(ugc_draft_reviewed_at, ?),
            updated_at = ?
        WHERE publisher_id = ?
          AND ugc_draft_status = 'submitted'
          AND ugc_draft_auto_approve_at IS NOT NULL
          AND ugc_draft_auto_approve_at <= ?
      `)
      .run(now, now, filter.publisherId, now);
    return Number(res.changes || 0);
  }
  return 0;
}
