import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import { removeBackground as imglyRemoveBackground } from '@imgly/background-removal-node';
import QRCode from 'qrcode';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { detectImageFormat } from '../worth/pngForensics.ts';
import { getAiStudioAdminConfig, type AiStudioMode } from './studioConfigAndBilling.service.ts';
import type { AudioTrackSynthesisRecipe, ExtendedStudioAudioMood } from './studioAudioCatalog.service.ts';
import type { StudioMotionPreset, StudioTransitionStyle } from './studioTemplates.service.ts';
import {
  renderEditorialCatalogSvgToPng,
  renderEditorialSceneSvgToPng,
  resolveBackdropTheme,
} from './studioBackdropRenderer.service.ts';

const execFileAsync = promisify(execFile);

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type StudioAspectRatio = '9:16' | '1:1' | '16:9';
export type StudioVertical = 'mode' | 'restaurant' | 'beaute' | 'tech' | 'promo' | 'general';
export type StudioBackdropStyle =
  | 'studio_light'
  | 'marble_luxury'
  | 'sunset_warm'
  | 'emerald_brand'
  | 'neon_tech'
  | 'craft_table'
  | 'kitchen_food'
  | 'nature_fresh';
export type StudioAudioMood = ExtendedStudioAudioMood;

export interface CatalogItemInput {
  imageBase64: string;
  title: string;
  priceLabel?: string;
}

export interface StudioGenerateInput {
  userId: string;
  mode: Exclude<AiStudioMode, 'audio' | 'video_compose' | 'video_pure_ai' | 'prompt_rewrite_ai'>;
  prompt: string;
  brandName?: string;
  headline?: string;
  priceTag?: string;
  ctaLabel?: string;
  badgeText?: string;
  destinationUrl?: string;
  vertical?: StudioVertical;
  aspectRatio?: StudioAspectRatio;
  backdropStyle?: StudioBackdropStyle;
  primaryColor?: string;
  accentColor?: string;
  motionPreset?: StudioMotionPreset;
  templateId?: string;
  removeBackground?: boolean;
  preserveProductPixels?: boolean;
  hideTextOverlay?: boolean;
  productImageBase64?: string;
  catalogItems?: CatalogItemInput[];
  language?: string;
  channelScope?: string;
}

export interface GeneratedStudioMediaOutput {
  cleanBuffer: Buffer;
  previewBuffer: Buffer;
  thumbnailBase64: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  providerUsed: string;
  artDirection: {
    headline: string;
    subtitle: string;
    ctaLabel: string;
    palettePrimary: string;
    paletteSecondary: string;
    accentHex: string;
    badgeText?: string;
  };
  title: string;
}

export interface PromptRewriteResult {
  optimizedPrompt: string;
  headline: string;
  ctaLabel: string;
  badgeText: string;
  recommendedMood: ExtendedStudioAudioMood;
  recommendedMotion: StudioMotionPreset;
  recommendedTransition: StudioTransitionStyle;
  providerUsed: string;
  engineUsed: 'internal' | 'ai';
}

function getDimensionsForAspect(ratio: StudioAspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '1:1':
      return { width: 960, height: 960 };
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
    default:
      return { width: 720, height: 1280 };
  }
}

function escapeDrawText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/'/g, '’');
}

function sanitizeHexColor(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
  return fallback;
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.slice(0, maxCharsPerLine);
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function decodeBase64ImageBuffer(rawData: string): Buffer {
  const clean = rawData.includes(',') ? rawData.split(',')[1] : rawData;
  const buf = Buffer.from(clean, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > 15 * 1024 * 1024) {
    throw new Error('Image produit invalide ou supérieure à 15 Mo.');
  }
  const fmt = detectImageFormat(buf);
  if (fmt === 'unknown' || fmt === 'mp4') {
    throw new Error('Format d’image non reconnu. Importez un fichier PNG, JPG ou WebP.');
  }
  return buf;
}

function getVerticalPalette(
  vertical: StudioVertical,
  backdrop: StudioBackdropStyle,
  customAccent?: string,
  customPrimary?: string
): {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  accent: string;
  textPrimary: string;
  textMuted: string;
  cardBg: string;
  podiumColor: string;
} {
  const theme = resolveBackdropTheme(backdrop, vertical, customAccent, customPrimary);
  return {
    bgTop: theme.bgTop,
    bgMid: theme.bgMid,
    bgBottom: theme.bgBottom,
    accent: theme.accent,
    textPrimary: theme.textPrimary,
    textMuted: theme.textMuted,
    cardBg: theme.cardFill,
    podiumColor: theme.podiumTop,
  };
}

async function resolveArtDirection(input: StudioGenerateInput): Promise<{
  headline: string;
  subtitle: string;
  ctaLabel: string;
  providerUsed: string;
}> {
  // Never leak raw technical prompts or "WhatsAds Studio" branding onto the advertiser's final poster
  const explicitHeadline = input.headline?.trim() ? input.headline.trim().slice(0, 48) : '';
  const explicitCta = input.ctaLabel?.trim() ? input.ctaLabel.trim().slice(0, 26) : '';

  if (input.hideTextOverlay) {
    return {
      headline: '',
      subtitle: '',
      ctaLabel: '',
      providerUsed: 'whatsads_clean_visual',
    };
  }

  const cfg = getAiStudioAdminConfig();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!cfg.allowGeminiCopyEnrichment || !apiKey || apiKey === 'MY_GEMINI_API_KEY' || !input.prompt?.trim()) {
    return {
      headline: explicitHeadline,
      subtitle: '',
      ctaLabel: explicitCta,
      providerUsed: 'whatsads_local_studio',
    };
  }

  try {
    const cacheKey = createHash('sha256')
      .update(JSON.stringify({ p: input.prompt, b: input.brandName, v: input.vertical, l: input.language || 'fr' }))
      .digest('hex');

    const db = getDb();
    const cached = db
      .prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ?')
      .get(`studio_ad_${cacheKey}`) as { response_json: string } | undefined;

    if (cached?.response_json) {
      const parsed = JSON.parse(cached.response_json) as { headline?: string; subtitle?: string; ctaLabel?: string };
      return {
        headline: explicitHeadline || parsed.headline || '',
        subtitle: '',
        ctaLabel: explicitCta || parsed.ctaLabel || '',
        providerUsed: 'whatsads_hybrid_gemini_cached',
      };
    }

    const ai = createGeminiClient(apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Directeur artistique publicitaire multi-canaux (WhatsApp, TikTok, Instagram, Facebook, YouTube).
Langue : ${input.language || 'fr'}. Secteur : ${input.vertical || 'general'}. Canal : ${input.channelScope || 'whatsapp_status'}. Marque : ${input.brandName || 'Boutique'}.
Brief utilisateur : "${input.prompt.trim().slice(0, 400)}"
Retourne un titre publicitaire court ultra vendeur (max 36 car., sans mot technique comme Packshot ou Studio) et un CTA court (max 24 car.) sans promesses mensongères.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            ctaLabel: { type: Type.STRING },
          },
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as { headline?: string; subtitle?: string; ctaLabel?: string };
    const normalized = {
      headline: String(parsed.headline || explicitHeadline || '').slice(0, 44),
      subtitle: '',
      ctaLabel: String(parsed.ctaLabel || explicitCta || '').slice(0, 26),
    };

    db.prepare(`
      INSERT OR REPLACE INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
      VALUES (?, ?, 'studio_art_direction', ?, 180, ?)
    `).run(`studio_ad_${cacheKey}`, input.userId, JSON.stringify(normalized), new Date().toISOString());

    return {
      headline: explicitHeadline || normalized.headline,
      subtitle: '',
      ctaLabel: explicitCta || normalized.ctaLabel,
      providerUsed: 'whatsads_hybrid_gemini',
    };
  } catch {
    return {
      headline: explicitHeadline,
      subtitle: '',
      ctaLabel: explicitCta,
      providerUsed: 'whatsads_local_studio',
    };
  }
}

async function prepareProductCutoutFile(params: {
  sourceBuffer: Buffer;
  workDir: string;
  fileStem: string;
  removeBackground: boolean;
  enhanceLighting: boolean;
  maxWidth: number;
  maxHeight: number;
}): Promise<string> {
  const rawPath = path.join(params.workDir, `${params.fileStem}_raw`);
  const pngPath = path.join(params.workDir, `${params.fileStem}.png`);
  const cutoutPath = path.join(params.workDir, `${params.fileStem}_cutout.png`);
  const finalPath = path.join(params.workDir, `${params.fileStem}_ready.png`);

  fs.writeFileSync(rawPath, params.sourceBuffer);

  // Convert input to standardized PNG with max dimension for crisp performance while preserving exact packaging/logos
  const baseArgs = [rawPath, '-auto-orient', '-resize', `${params.maxWidth}x${params.maxHeight}>`];
  if (params.enhanceLighting) {
    baseArgs.push('-modulate', '103,112,100', '-sigmoidal-contrast', '2.2x50%', '-unsharp', '0x0.9+0.6+0.02');
  }
  baseArgs.push('-strip', pngPath);
  await execFileAsync('convert', baseArgs, { timeout: 20_000 });

  let activePath = pngPath;

  if (params.removeBackground) {
    try {
      // Detect image dimensions & whether source already has transparent background
      const { stdout: ident } = await execFileAsync(
        'identify',
        ['-format', '%w %h %[fx:mean.a]', pngPath],
        { timeout: 10_000 }
      );
      const [wStr, hStr, meanAlphaStr] = ident.trim().split(/\s+/);
      const w = Math.max(1, Number(wStr || 400));
      const h = Math.max(1, Number(hStr || 400));
      const meanAlpha = Number(meanAlphaStr ?? 1);

      if (meanAlpha < 0.94) {
        // Already transparent (e.g., PNG cutout or client brush removal) -> keep intact!
        await execFileAsync('convert', [pngPath, '-trim', '+repage', finalPath], { timeout: 15_000 });
        return finalPath;
      }

      // 1. High-Precision AI Segmentation (removes complex backgrounds like grass, street, kitchen, etc.)
      try {
        const blob = await imglyRemoveBackground(pngPath);
        const aiBuf = Buffer.from(await blob.arrayBuffer());
        if (aiBuf.byteLength > 1024) {
          fs.writeFileSync(cutoutPath, aiBuf);
          await execFileAsync('convert', [cutoutPath, '-trim', '+repage', finalPath], { timeout: 15_000 });
          const { stdout: aiCheck } = await execFileAsync(
            'identify',
            ['-format', '%[fx:mean.a]', finalPath],
            { timeout: 8_000 }
          );
          const aiAlpha = Number(aiCheck.trim() || 0);
          if (aiAlpha >= 0.05 && aiAlpha <= 0.98) {
            return finalPath;
          }
        }
      } catch {
        // Fallback to floodfill if AI model unavailable or error
      }

      // 2. Corner floodfill fallback for flat studio backgrounds
      await execFileAsync(
        'convert',
        [
          pngPath,
          '-alpha',
          'set',
          '-fuzz',
          '14%',
          '-fill',
          'none',
          '-draw',
          'matte 0,0 floodfill',
          '-draw',
          `matte ${w - 1},0 floodfill`,
          '-draw',
          `matte 0,${h - 1} floodfill`,
          '-draw',
          `matte ${w - 1},${h - 1} floodfill`,
          '-channel',
          'A',
          '-blur',
          '0x0.6',
          '+channel',
          cutoutPath,
        ],
        { timeout: 20_000 }
      );

      // Verify floodfill didn't erase the product itself
      const { stdout: postIdent } = await execFileAsync(
        'identify',
        ['-format', '%[fx:mean.a]', cutoutPath],
        { timeout: 10_000 }
      );
      const remainingAlpha = Number(postIdent.trim() || 0);
      if (remainingAlpha >= 0.12 && remainingAlpha <= 0.98) {
        await execFileAsync('convert', [cutoutPath, '-trim', '+repage', finalPath], { timeout: 15_000 });
        return finalPath;
      }
    } catch {
      // Fallback cleanly to rounded intact card if image has complex busy edges
    }
  }

  // Fallback or enhance mode: fit cleanly with crisp subtle rounded corners if opaque
  await execFileAsync(
    'convert',
    [
      activePath,
      '-resize',
      `${params.maxWidth}x${params.maxHeight}>`,
      finalPath,
    ],
    { timeout: 15_000 }
  );
  return finalPath;
}

async function generateQrPngFile(url: string | undefined, outPath: string, size: number, fg: string, bg: string): Promise<boolean> {
  const safeTarget =
    url && /^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://whatsads.com';
  try {
    await QRCode.toFile(outPath, safeTarget, {
      width: size,
      margin: 1,
      color: { dark: fg, light: bg },
      errorCorrectionLevel: 'M',
    });
    return fs.existsSync(outPath);
  } catch {
    return false;
  }
}

export async function generateWatermarkedPreviewPng(cleanPngBuffer: Buffer): Promise<Buffer> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-wm-'));
  try {
    const cleanPath = path.join(workDir, 'clean.png');
    const previewPath = path.join(workDir, 'preview.png');
    fs.writeFileSync(cleanPath, cleanPngBuffer);

    const { stdout: ident } = await execFileAsync('identify', ['-format', '%w %h', cleanPath], { timeout: 10_000 });
    const [rawW, rawH] = ident.trim().split(/\s+/).map(Number);
    const scaleFactor = Math.min(1, 640 / Math.max(rawW || 640, rawH || 640));
    const pw = Math.max(240, Math.round((rawW || 640) * scaleFactor));
    const ph = Math.max(240, Math.round((rawH || 640) * scaleFactor));

    const args: string[] = [
      cleanPath,
      '-resize',
      `${pw}x${ph}!`,
      '-font',
      'DejaVu-Sans-Bold',
      '-pointsize',
      '18',
      '-fill',
      'rgba(255,255,255,0.44)',
      '-stroke',
      'rgba(15,23,42,0.55)',
      '-strokewidth',
      '1',
      '-gravity',
      'Center',
    ];

    for (const offsetY of [-200, -100, 0, 100, 200]) {
      args.push('-annotate', `-25x-25+0+${offsetY}`, 'WHATSADS STUDIO · APERCU PROTEGE');
    }

    args.push(
      '-gravity',
      'NorthWest',
      '-stroke',
      'none',
      '-fill',
      'rgba(15,23,42,0.84)',
      '-draw',
      `rectangle 0,${ph - 42} ${pw},${ph}`,
      '-gravity',
      'South',
      '-pointsize',
      '13',
      '-fill',
      '#34d399',
      '-annotate',
      '+0+13',
      'APERCU PROTEGE · VALIDEZ POUR DEBLOQUER SANS FILIGRANE',
      '-strip',
      previewPath
    );

    await execFileAsync('convert', args, { timeout: 20_000 });
    return fs.readFileSync(previewPath);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function generateThumbnailPreviewJpegBase64(imageBuffer: Buffer): Promise<string> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-thumb-'));
  try {
    const inPath = path.join(workDir, 'in.png');
    const outPath = path.join(workDir, 'thumb.jpg');
    fs.writeFileSync(inPath, imageBuffer);
    await execFileAsync(
      'convert',
      [inPath, '-resize', '280x280>', '-quality', '68', '-strip', outPath],
      { timeout: 10_000 }
    );
    return fs.readFileSync(outPath).toString('base64');
  } catch {
    return '';
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export function analyzeCampaignObjectiveForMotion(params: {
  prompt?: string;
  vertical?: string;
  channelScope?: string;
  objective?: string;
  mode?: string;
}): {
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  recommendedMood: ExtendedStudioAudioMood;
  badgeText: string;
} {
  const hay = `${params.prompt || ''} ${params.objective || ''} ${params.vertical || ''} ${params.mode || ''}`.toLowerCase();

  if (/avant|après|apres|résultat|resultat|compar|transformation/.test(hay)) {
    return {
      motionPreset: 'before_after_split',
      transitionStyle: 'wipe_slide',
      recommendedMood: 'soft_corporate',
      badgeText: 'AVANT / APRÈS',
    };
  }
  if (/promo|flash|solde|réduc|reduc|-\d+%|black friday|liquidation|urgence/.test(hay)) {
    return {
      motionPreset: 'promo_pulse',
      transitionStyle: 'flash_cut',
      recommendedMood: 'promo_flash',
      badgeText: 'PROMO FLASH',
    };
  }
  if (/luxe|parfum|beauté|beaute|cosmétique|bijou|or|premium|oranger|soin/.test(hay) || params.vertical === 'beaute') {
    return {
      motionPreset: 'luxury_drift',
      transitionStyle: 'smooth_fade',
      recommendedMood: 'luxury_minimal',
      badgeText: 'ÉDITION PREMIUM',
    };
  }
  if (/catalogue|collection|gamme|plusieurs|modèles|modeles/.test(hay) || params.mode === 'catalog') {
    return {
      motionPreset: 'slide_reveal',
      transitionStyle: 'wipe_slide',
      recommendedMood: 'afrobeats_upbeat',
      badgeText: 'CATALOGUE PRO',
    };
  }
  if (/tech|téléphone|smartphone|gadget|pc|électronique|electronique/.test(hay) || params.vertical === 'tech') {
    return {
      motionPreset: 'parallax_float',
      transitionStyle: 'zoom_burst',
      recommendedMood: 'electro_shop',
      badgeText: 'HIGH-TECH',
    };
  }
  if (/food|restaurant|repas|pizza|burger|grill|cuisine|menu/.test(hay) || params.vertical === 'restaurant') {
    return {
      motionPreset: 'ken_burns_zoom',
      transitionStyle: 'zoom_burst',
      recommendedMood: 'street_energetic',
      badgeText: 'COMMANDE RAPIDE',
    };
  }
  return {
    motionPreset: 'parallax_float',
    transitionStyle: 'smooth_fade',
    recommendedMood: 'afrobeats_upbeat',
    badgeText: 'NOUVEAUTÉ',
  };
}

function buildInternalOptimizedPrompt(params: {
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  badgeText: string;
}): { optimizedPrompt: string; headline: string; ctaLabel: string } {
  const cleanRaw = String(params.rawPrompt || '').trim();
  const verticalMap: Record<StudioVertical, string> = {
    mode: 'mise en scène éditoriale tendance, textures soyeuses et éclairage studio haute couture',
    restaurant: 'lumière appétissante chaleureuse, reflets gourmands et table soignée',
    beaute: 'reflets marbre doux, lumière cosmétique satinée et atmosphère épurée luxe',
    tech: 'rim-light néon studio, lignes futuristes nettes et contraste high-tech précis',
    promo: 'contraste commercial vibrant, mise en avant immédiate de l’offre et énergie flash',
    general: 'éclairage studio commercial équilibré, décor moderne premium et netteté produit irréprochable',
  };
  const channelFraming = params.channelScope?.includes('tiktok') || params.channelScope?.includes('instagram')
    ? 'cadrage vertical dynamique 9:16 conçu pour capter l’attention en moins de 2 secondes sur Réels & TikTok'
    : params.channelScope?.includes('youtube') || params.channelScope?.includes('facebook')
    ? 'composition publicitaire structurée haute lisibilité sur fil d’actualité et bannières sociales'
    : 'cadrage mobile plein écran optimisé pour Statut WhatsApp avec zones sûres dégagées';

  const brandPart = params.brandName ? `pour la marque ${params.brandName}` : '';
  const pricePart = params.priceTag
    ? `avec étiquette tarifaire bien lisible (${params.priceTag})`
    : 'avec espace propre dédié au tarif et à l’appel à l’action';
  const modeHint =
    params.mode === 'mannequin'
      ? 'Mannequin naturel valorisant l’article sans déformer les détails du produit réel.'
      : params.mode === 'product'
      ? 'Conservation stricte des pixels et proportions du produit réel importé.'
      : 'Composition publicitaire complète prête à convertir.';

  const subject = cleanRaw || `Mise en valeur commerciale ${params.brandName || 'produit vedette'}`;
  const optimizedPrompt = `${subject} ${brandPart}. ${modeHint} Ambiance : ${verticalMap[params.vertical || 'general']}, ${channelFraming}, ${pricePart}.`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 520);

  const headline = (params.brandName ? `${params.brandName} · ` : '') + (cleanRaw.slice(0, 26) || params.badgeText);
  const ctaLabel = params.channelScope?.includes('whatsapp')
    ? 'Commander sur WhatsApp'
    : params.channelScope?.includes('tiktok') || params.channelScope?.includes('instagram')
    ? 'Voir l’offre maintenant'
    : 'Profiter de l’offre';

  return { optimizedPrompt, headline: headline.slice(0, 44), ctaLabel };
}

export async function rewriteStudioPromptWithAi(params: {
  userId: string;
  rawPrompt: string;
  brandName?: string;
  vertical?: StudioVertical;
  channelScope?: string;
  priceTag?: string;
  mode?: string;
  language?: string;
  engine?: 'internal' | 'ai';
}): Promise<PromptRewriteResult> {
  const analysis = analyzeCampaignObjectiveForMotion({
    prompt: params.rawPrompt,
    vertical: params.vertical,
    channelScope: params.channelScope,
    mode: params.mode,
  });

  const cleanRaw = String(params.rawPrompt || '').trim();
  const internalCopy = buildInternalOptimizedPrompt({
    rawPrompt: cleanRaw,
    brandName: params.brandName,
    vertical: params.vertical,
    channelScope: params.channelScope,
    priceTag: params.priceTag,
    mode: params.mode,
    badgeText: analysis.badgeText,
  });

  const internalResult: PromptRewriteResult = {
    optimizedPrompt: internalCopy.optimizedPrompt,
    headline: internalCopy.headline,
    ctaLabel: internalCopy.ctaLabel,
    badgeText: analysis.badgeText,
    recommendedMood: analysis.recommendedMood,
    recommendedMotion: analysis.motionPreset,
    recommendedTransition: analysis.transitionStyle,
    providerUsed: 'whatsads_local_optimizer',
    engineUsed: 'internal',
  };

  if (params.engine !== 'ai') {
    return internalResult;
  }

  const cfg = getAiStudioAdminConfig();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!cfg.allowGeminiCopyEnrichment || !apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Le moteur IA avancé (Gemini) n’est pas configuré côté serveur. Aucun crédit prélevé : utilisez l’Optimiseur Interne Gratuit.'
    );
  }

  try {
    const ai = createGeminiClient(apiKey);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Tu es un directeur artistique et expert prompt engineering publicitaire (WhatsApp, TikTok, Instagram, Facebook, YouTube).
Optimise ce brief pour obtenir un visuel ou une vidéo commerciale haute conversion tout en gardant le produit réel intact si fourni.
Marque: ${params.brandName || 'Boutique'}. Secteur: ${params.vertical || 'general'}. Canal: ${params.channelScope || 'whatsapp_status'}. Prix: ${params.priceTag || 'Non précisé'}. Mode: ${params.mode || 'prompt'}. Langue: ${params.language || 'fr'}.
Brief brut: "${cleanRaw.slice(0, 420)}"

Retourne JSON avec:
- optimizedPrompt: prompt visuel riche, précis sur la lumière, l'angle, le décor et l'ambiance (max 420 caractères)
- headline: accroche courte ultra vendeuse (max 40 caractères)
- ctaLabel: appel à l'action court adapté au canal (max 24 caractères)
- badgeText: petit badge promo 2-3 mots en majuscules`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            optimizedPrompt: { type: Type.STRING },
            headline: { type: Type.STRING },
            ctaLabel: { type: Type.STRING },
            badgeText: { type: Type.STRING },
          },
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      optimizedPrompt?: string;
      headline?: string;
      ctaLabel?: string;
      badgeText?: string;
    };
    if (!parsed.optimizedPrompt) {
      throw new Error('Réponse IA vide.');
    }
    return {
      optimizedPrompt: String(parsed.optimizedPrompt).slice(0, 520),
      headline: String(parsed.headline || internalResult.headline).slice(0, 44),
      ctaLabel: String(parsed.ctaLabel || internalResult.ctaLabel).slice(0, 26),
      badgeText: String(parsed.badgeText || internalResult.badgeText).slice(0, 24).toUpperCase(),
      recommendedMood: analysis.recommendedMood,
      recommendedMotion: analysis.motionPreset,
      recommendedTransition: analysis.transitionStyle,
      providerUsed: 'gemini_flash_prompt_coach',
      engineUsed: 'ai',
    };
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('crédit')
        ? err.message
        : 'Le service de réécriture IA est momentanément indisponible. Aucun crédit n’a été prélevé ; vous pouvez utiliser l’Optimiseur Interne Gratuit.'
    );
  }
}

async function tryGenerateFluxBackdropBuffer(params: {
  prompt: string;
  width: number;
  height: number;
}): Promise<Buffer | null> {
  const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim();
  if (!fluxKey) return null;
  const endpoint = process.env.FLUX_API_ENDPOINT?.trim() || 'https://fal.run/fal-ai/flux/schnell';
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${fluxKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: `${params.prompt}, commercial product photography background, studio lighting, ultra clean composition, no overlaid text, no watermark`,
        image_size: { width: Math.min(1024, params.width), height: Math.min(1024, params.height) },
        num_inference_steps: 4,
        num_images: 1,
      }),
      signal: AbortSignal.timeout(22_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { images?: Array<{ url?: string }> };
    const imageUrl = data?.images?.[0]?.url;
    if (!imageUrl) return null;
    const imgResp = await fetch(imageUrl, { signal: AbortSignal.timeout(15_000) });
    if (!imgResp.ok) return null;
    return Buffer.from(await imgResp.arrayBuffer());
  } catch {
    return null;
  }
}

async function tryGenerateGeminiImageBuffer(params: {
  prompt: string;
  aspectRatio: StudioAspectRatio;
  productImageBase64?: string;
  mode: string;
  preserveProductPixels: boolean;
}): Promise<Buffer | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;

  try {
    const ai = createGeminiClient(apiKey);
    const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [];

    if (params.productImageBase64) {
      const cleanB64 = params.productImageBase64.includes(',')
        ? params.productImageBase64.split(',')[1]
        : params.productImageBase64;
      const mimeMatch = params.productImageBase64.match(/^data:([^;]+);base64,/i);
      const mimeType = mimeMatch?.[1] || 'image/png';
      parts.push({ inlineData: { data: cleanB64, mimeType } });

      const fidelityClause = params.preserveProductPixels
        ? 'STRICT FIDELITY: Keep the exact shape, brand logo, text, colors, and packaging of the attached product 100% unaltered. Only place it harmoniously into the requested scene/lighting or mannequin lookbook.'
        : 'Integrate the attached product cleanly into a commercial scene.';
      parts.push({
        text: `${fidelityClause}\nMode: ${params.mode}.\nScene instruction: ${params.prompt}\nDo not add any text banners or watermarks onto the image.`,
      });
    } else {
      parts.push({
        text: `Commercial product photography scene (${params.mode}): ${params.prompt}. High-end lighting, clean composition, no text or watermarks.`,
      });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio: params.aspectRatio,
        },
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if ((part as { thought?: boolean }).thought) continue;
      if (part.inlineData?.data) {
        return Buffer.from(part.inlineData.data, 'base64');
      }
    }
    return null;
  } catch {
    return null;
  }
}

const BACKDROP_AI_DIRECTIVES: Record<StudioBackdropStyle, string> = {
  studio_light: 'pure white bright cyclorama photography studio, soft diffused softbox lighting, minimal porcelain podium, high-key luxury clean aesthetic',
  marble_luxury: 'dark obsidian and gold veined Calacatta marble luxury showroom, warm golden rim lighting, chamfered stone plinth',
  neon_tech: 'futuristic dark midnight cyber studio, subtle cyan and violet rim lighting, reflective sleek tech pedestal',
  sunset_warm: 'warm golden hour terracotta and amber Mediterranean archway backdrop, soft sunbeam shadows, travertine stone podium',
  craft_table: 'authentic warm oak wood table surface, natural sunlit artisan atelier background, soft organic depth of field',
  emerald_brand: 'deep rich emerald velvet luxury boutique showcase, soft studio spotlight and subtle warm gold highlights',
  kitchen_food: 'gourmet chef kitchen, warm rustic butcher block wood or slate serving surface, appetizing warm copper and amber bokeh background lights, culinary atmosphere',
  nature_fresh: 'natural fresh organic botanical garden setting, warm dappled morning sunlight, smooth riverstone plinth, fresh greenery backdrop',
};

export async function generateStudioVisualAsset(input: StudioGenerateInput): Promise<GeneratedStudioMediaOutput> {
  const cfg = getAiStudioAdminConfig();
  const ratio: StudioAspectRatio =
    input.aspectRatio === '1:1' || input.aspectRatio === '16:9' ? input.aspectRatio : '9:16';
  const { width, height } = getDimensionsForAspect(ratio);
  const vertical: StudioVertical = input.vertical || 'general';
  let backdrop: StudioBackdropStyle = input.backdropStyle || 'emerald_brand';
  if ((!input.backdropStyle || input.backdropStyle === 'emerald_brand') && vertical === 'restaurant') {
    backdrop = 'kitchen_food';
  }
  const palette = getVerticalPalette(vertical, backdrop, input.accentColor, input.primaryColor);
  const direction = await resolveArtDirection(input);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-studio-'));
  try {
    const cleanOutputPath = path.join(workDir, 'final_clean.png');

    // Hybrid AI visual routing (FLUX.2 Klein for economical scenes, Gemini Flash Image for real-product/mannequin scenes)
    let aiBackdropBuffer: Buffer | null = null;
    let aiStagedFullImageBuffer: Buffer | null = null;
    let routingProviderLabel = direction.providerUsed;

    const hasRealProductPhoto = Boolean(input.productImageBase64);
    const routingMode = cfg.providerRoutingMode || 'hybrid_flux_gemini';
    const backdropDirective = BACKDROP_AI_DIRECTIVES[backdrop] || BACKDROP_AI_DIRECTIVES.emerald_brand;
    const enrichedScenePrompt = `${input.prompt}. Setting: ${backdropDirective}`;

    if (input.mode !== 'catalog' && routingMode !== 'local_zero_cost') {
      if (hasRealProductPhoto && (input.mode === 'mannequin' || input.mode === 'studio_shot' || input.mode === 'bg_replace' || routingMode === 'gemini_first')) {
        aiStagedFullImageBuffer = await tryGenerateGeminiImageBuffer({
          prompt: enrichedScenePrompt,
          aspectRatio: ratio,
          productImageBase64: input.productImageBase64,
          mode: input.mode,
          preserveProductPixels: input.preserveProductPixels !== false,
        });
        if (aiStagedFullImageBuffer) {
          routingProviderLabel = 'gemini_3.1_flash_image';
        }
      }

      if (!aiStagedFullImageBuffer && routingMode !== 'gemini_first') {
        aiBackdropBuffer = await tryGenerateFluxBackdropBuffer({
          prompt: enrichedScenePrompt,
          width,
          height,
        });
        if (aiBackdropBuffer) {
          routingProviderLabel = 'flux_2_klein_hybrid';
        }
      }

      if (!aiStagedFullImageBuffer && !aiBackdropBuffer && input.mode === 'prompt') {
        aiBackdropBuffer = await tryGenerateGeminiImageBuffer({
          prompt: enrichedScenePrompt,
          aspectRatio: ratio,
          mode: input.mode,
          preserveProductPixels: true,
        });
        if (aiBackdropBuffer) {
          routingProviderLabel = 'gemini_3.1_flash_image';
        }
      }
    }

    const safeTop = ratio === '9:16' ? Math.round(height * 0.08) : Math.round(height * 0.07);
    const safeBottom = ratio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.92);
    const safeHeight = safeBottom - safeTop;
    const cx = Math.round(width / 2);

    const headlineLines = input.hideTextOverlay
      ? []
      : wrapTextLines(direction.headline, ratio === '16:9' ? 28 : 20, 2);
    const subtitleLines: string[] = [];
    const brandClean = input.brandName?.trim() ? input.brandName.trim() : '';

    if (input.mode === 'catalog') {
      const items = Array.isArray(input.catalogItems) ? input.catalogItems.slice(0, 6) : [];
      if (items.length < 2) {
        throw new Error('Le mode Catalogue nécessite au moins 2 photos de produits réels (jusqu’à 6).');
      }

      const qrSize = ratio === '9:16' ? 76 : 64;
      const qrPngPath = path.join(workDir, 'qr.png');
      const hasQr =
        !input.hideTextOverlay && Boolean(input.destinationUrl?.trim())
          ? await generateQrPngFile(input.destinationUrl, qrPngPath, qrSize, '#0f172a', '#ffffff')
          : false;

      const catalogSvg = renderEditorialCatalogSvgToPng({
        width,
        height,
        aspectRatio: ratio,
        backdrop,
        vertical,
        customAccent: input.accentColor,
        customPrimary: input.primaryColor,
        brandName: brandClean,
        headline: direction.headline || (brandClean ? '' : 'Sélection Produits'),
        ctaLabel: direction.ctaLabel,
        hasQr,
        qrSize,
        items: items.map((it) => ({ title: it.title, priceLabel: it.priceLabel })),
        hideTextOverlay: input.hideTextOverlay,
      });

      const basePngPath = path.join(workDir, 'catalog_base.png');
      fs.writeFileSync(basePngPath, catalogSvg.pngBuffer);

      const compositeArgs: string[] = [basePngPath];
      if (hasQr) {
        compositeArgs.push(
          qrPngPath,
          '-geometry',
          `+${catalogSvg.qrRect.x}+${catalogSvg.qrRect.y}`,
          '-composite'
        );
      }

      for (let i = 0; i < items.length; i++) {
        const imgBuf = decodeBase64ImageBuffer(items[i].imageBase64);
        const rect = catalogSvg.cellRects[i];
        const itemImgPath = await prepareProductCutoutFile({
          sourceBuffer: imgBuf,
          workDir,
          fileStem: `cat_${i}`,
          removeBackground: Boolean(input.removeBackground),
          enhanceLighting: true,
          maxWidth: Math.max(100, rect.w),
          maxHeight: Math.max(100, rect.h),
        });

        const { stdout: dimOut } = await execFileAsync('identify', ['-format', '%w %h', itemImgPath], { timeout: 8_000 });
        const [iw, ih] = dimOut.trim().split(/\s+/).map(Number);
        const offsetX = rect.x + Math.max(0, Math.round((rect.w - (iw || rect.w)) / 2));
        const offsetY = rect.y + Math.max(0, Math.round((rect.h - (ih || rect.h)) / 2));
        compositeArgs.push(itemImgPath, '-geometry', `+${offsetX}+${offsetY}`, '-composite');
      }
      compositeArgs.push('-strip', cleanOutputPath);
      await execFileAsync('convert', compositeArgs, { timeout: 30_000 });
    } else {
      // Single visual or Real Product Staging (prompt / enhance / bg_replace / studio_shot / mannequin)
      const hasProductPhoto = Boolean(input.productImageBase64);
      let preparedProductPath: string | null = null;
      let prodW = 0;
      let prodH = 0;

      const isLandscape = ratio === '16:9';
      const stageBoxW = isLandscape ? Math.round(width * 0.44) : Math.round(width * 0.70);
      const stageBoxH = ratio === '9:16' ? Math.round(safeHeight * 0.56) : Math.round(safeHeight * 0.62);

      if (hasProductPhoto && input.productImageBase64) {
        const prodBuf = decodeBase64ImageBuffer(input.productImageBase64);
        const shouldRemoveBg =
          input.mode === 'enhance'
            ? false
            : input.mode === 'bg_replace' ||
              input.mode === 'studio_shot' ||
              input.mode === 'mannequin' ||
              Boolean(input.removeBackground);

        preparedProductPath = await prepareProductCutoutFile({
          sourceBuffer: prodBuf,
          workDir,
          fileStem: 'product',
          removeBackground: shouldRemoveBg,
          enhanceLighting: true,
          maxWidth: stageBoxW,
          maxHeight: stageBoxH,
        });

        const { stdout: dimOut } = await execFileAsync('identify', ['-format', '%w %h', preparedProductPath], {
          timeout: 8_000,
        });
        const parts = dimOut.trim().split(/\s+/).map(Number);
        prodW = parts[0] || stageBoxW;
        prodH = parts[1] || stageBoxH;
      }

      const prodCenterX = isLandscape ? Math.round(width * 0.72) : cx;
      const prodCenterY = isLandscape
        ? Math.round(height * 0.50)
        : Math.round(safeTop + safeHeight * 0.56);

      const baseScenePath = path.join(workDir, 'base_scene.png');
      const hasAiBackground = Boolean(aiStagedFullImageBuffer || aiBackdropBuffer);

      if (aiStagedFullImageBuffer || aiBackdropBuffer) {
        const bgSource = aiStagedFullImageBuffer || aiBackdropBuffer!;
        const rawBgPath = path.join(workDir, 'ai_bg_raw');
        fs.writeFileSync(rawBgPath, bgSource);
        await execFileAsync(
          'convert',
          [
            rawBgPath,
            '-auto-orient',
            '-resize',
            `${width}x${height}^`,
            '-gravity',
            'center',
            '-extent',
            `${width}x${height}`,
            baseScenePath,
          ],
          { timeout: 20_000 }
        );
      } else {
        const backdropPng = renderEditorialSceneSvgToPng({
          width,
          height,
          aspectRatio: ratio,
          backdrop,
          vertical,
          customAccent: input.accentColor,
          customPrimary: input.primaryColor,
          brandName: brandClean,
          headlineLines: [],
          subtitleLines: [],
          priceTag: input.priceTag,
          ctaLabel: '',
          hasProductPhoto,
          hideTextOverlay: true,
          showCenterEmblemWhenNoPhoto: !hasProductPhoto,
          skipBaseBackground: false,
        });
        fs.writeFileSync(baseScenePath, backdropPng);
      }

      const stagedWithProductPath = path.join(workDir, 'staged_product.png');
      if (preparedProductPath && !aiStagedFullImageBuffer) {
        const compX = Math.max(12, Math.round(prodCenterX - prodW / 2));
        const compY = Math.max(safeTop + 72, Math.round(prodCenterY - prodH / 2));
        const shadowedProductPath = path.join(workDir, 'product_shadowed.png');
        await execFileAsync(
          'convert',
          [
            preparedProductPath,
            '(',
            '+clone',
            '-background',
            'black',
            '-shadow',
            '48x14+0+16',
            ')',
            '+swap',
            '-background',
            'none',
            '-layers',
            'merge',
            '+repage',
            shadowedProductPath,
          ],
          { timeout: 20_000 }
        );

        await execFileAsync(
          'convert',
          [
            baseScenePath,
            shadowedProductPath,
            '-geometry',
            `+${compX}+${compY}`,
            '-composite',
            stagedWithProductPath,
          ],
          { timeout: 25_000 }
        );
      } else {
        fs.copyFileSync(baseScenePath, stagedWithProductPath);
      }

      if (input.hideTextOverlay) {
        fs.copyFileSync(stagedWithProductPath, cleanOutputPath);
      } else {
        const overlayPng = renderEditorialSceneSvgToPng({
          width,
          height,
          aspectRatio: ratio,
          backdrop,
          vertical,
          customAccent: input.accentColor,
          customPrimary: input.primaryColor,
          brandName: brandClean,
          headlineLines,
          subtitleLines,
          priceTag: input.priceTag,
          ctaLabel: direction.ctaLabel,
          hasProductPhoto,
          hideTextOverlay: false,
          showCenterEmblemWhenNoPhoto: false,
          skipBaseBackground: true,
          applyScrims: hasAiBackground,
        });
        const overlayPngPath = path.join(workDir, 'overlay_typo.png');
        fs.writeFileSync(overlayPngPath, overlayPng);

        await execFileAsync(
          'convert',
          [stagedWithProductPath, overlayPngPath, '-composite', '-strip', cleanOutputPath],
          { timeout: 20_000 }
        );
      }
    }

    const cleanBuffer = fs.readFileSync(cleanOutputPath);
    const previewBuffer = await generateWatermarkedPreviewPng(cleanBuffer);
    const thumbnailBase64 = await generateThumbnailPreviewJpegBase64(cleanBuffer);

    const safeAssetTitle =
      direction.headline ||
      brandClean ||
      (input.mode === 'catalog' ? 'Catalogue Boutique' : 'Visuel Publicitaire');

    return {
      cleanBuffer,
      previewBuffer,
      thumbnailBase64,
      mimeType: 'image/png',
      width,
      height,
      providerUsed: routingProviderLabel,
      artDirection: {
        headline: direction.headline,
        subtitle: direction.subtitle,
        ctaLabel: direction.ctaLabel,
        palettePrimary: palette.bgTop,
        paletteSecondary: palette.bgMid,
        accentHex: palette.accent,
        badgeText: input.badgeText,
      },
      title: safeAssetTitle.slice(0, 60),
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function synthesizeStudioAudioBuffer(params: {
  mood: StudioAudioMood;
  durationSec: number;
  bpm?: number;
  recipe?: AudioTrackSynthesisRecipe;
}): Promise<{ buffer: Buffer; mimeType: 'audio/mpeg'; bpm: number; durationSec: number }> {
  const duration = Math.max(8, Math.min(30, Math.round(params.durationSec || 15)));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-audio-'));
  try {
    const outPath = path.join(workDir, 'track.mp3');

    let expr = '';
    let bpm = params.bpm || 116;

    if (params.recipe) {
      const r = params.recipe;
      const beatSec = 60 / Math.max(70, Math.min(165, bpm));
      const f1 = r.rootFreq;
      const f2 = f1 * (r.scaleIntervals[1] || 1.25);
      const f3 = f1 * (r.scaleIntervals[2] || 1.5);
      const f4 = f1 * (r.scaleIntervals[3] || 2.0);
      const pulsePeriod = (beatSec / Math.max(1, r.pulseDivider)).toFixed(4);
      const offbeatPeriod = (beatSec * 1.5).toFixed(4);
      const bright = Math.max(0.05, Math.min(0.22, r.brightness * 0.22)).toFixed(3);
      const harm = Math.max(0.08, Math.min(0.22, r.harmonicMix * 0.35)).toFixed(3);

      expr =
        `0.23*sin(2*PI*${f1.toFixed(2)}*t)*exp(-3.1*mod(t,${pulsePeriod}))` +
        ` + ${harm}*sin(2*PI*${f2.toFixed(2)}*t)*exp(-3.6*mod(t+${(beatSec * 0.35).toFixed(3)},${pulsePeriod}))` +
        ` + 0.12*sin(2*PI*${f3.toFixed(2)}*t)*exp(-2.4*mod(t,${offbeatPeriod}))` +
        ` + ${bright}*sin(2*PI*${(f4 * 2).toFixed(2)}*t)*(0.5+0.5*sin(2*PI*${(1 / beatSec).toFixed(2)}*t))`;
    } else {
      switch (params.mood) {
        case 'promo_flash':
          bpm = params.bpm || 128;
          expr =
            '0.22*sin(2*PI*130.81*t)*exp(-3*mod(t,0.46875)) + 0.14*sin(2*PI*261.63*t)*sin(2*PI*4.26*t) + 0.12*sin(2*PI*392.00*t)*(0.5+0.5*sin(2*PI*2.13*t))';
          break;
        case 'luxury_minimal':
          bpm = params.bpm || 94;
          expr =
            '0.20*sin(2*PI*110*t) + 0.14*sin(2*PI*220*t)*sin(2*PI*0.78*t) + 0.12*sin(2*PI*329.63*t)*exp(-1.5*mod(t,1.276)) + 0.08*sin(2*PI*440*t)';
          break;
        case 'street_energetic':
          bpm = params.bpm || 122;
          expr =
            '0.25*sin(2*PI*98*t)*exp(-4*mod(t,0.4918)) + 0.14*sin(2*PI*293.66*t)*exp(-3*mod(t,0.2459)) + 0.10*sin(2*PI*440*t)*sin(2*PI*2.03*t)';
          break;
        case 'electro_shop':
          bpm = params.bpm || 120;
          expr =
            '0.24*sin(2*PI*110*t)*exp(-3.5*mod(t,0.5)) + 0.13*sin(2*PI*330*t)*(0.5+0.5*sin(2*PI*4*t)) + 0.10*sin(2*PI*493.88*t)*exp(-2*mod(t,1.0))';
          break;
        case 'soft_corporate':
          bpm = params.bpm || 104;
          expr =
            '0.18*sin(2*PI*146.83*t) + 0.14*sin(2*PI*220*t)*sin(2*PI*0.86*t) + 0.11*sin(2*PI*293.66*t)*(0.5+0.5*cos(2*PI*0.43*t))';
          break;
        case 'acoustic_warm':
          bpm = params.bpm || 96;
          expr =
            '0.20*sin(2*PI*146.83*t)*exp(-1.8*mod(t,0.625)) + 0.14*sin(2*PI*220*t)*exp(-2.2*mod(t+0.2,0.625)) + 0.10*sin(2*PI*293.66*t)*(0.6+0.4*sin(2*PI*0.8*t))';
          break;
        case 'trap_urban':
          bpm = params.bpm || 134;
          expr =
            '0.26*sin(2*PI*73.42*t)*exp(-4.5*mod(t,0.4477)) + 0.13*sin(2*PI*220*t)*exp(-6*mod(t,0.2238)) + 0.09*sin(2*PI*392*t)*(0.5+0.5*sin(2*PI*3.0*t))';
          break;
        case 'afrobeats_upbeat':
        default:
          bpm = params.bpm || 116;
          expr =
            '0.24*sin(2*PI*116.54*t)*exp(-3.2*mod(t,0.5172)) + 0.15*sin(2*PI*233.08*t)*exp(-4.0*mod(t+0.19,0.5172)) + 0.12*sin(2*PI*349.23*t)*exp(-2.8*mod(t,0.7758)) + 0.08*sin(2*PI*466.16*t)*(0.5+0.5*sin(2*PI*1.93*t))';
          break;
      }
    }

    const escapedExpr = expr.replace(/,/g, '\\,');
    const fadeOutStart = Math.max(1, duration - 1.2);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `aevalsrc=${escapedExpr}:s=44100:d=${duration}`,
        '-af',
        `afade=t=in:st=0:d=0.45,afade=t=out:st=${fadeOutStart}:d=1.2,alimiter=limit=0.9`,
        '-c:a',
        'libmp3lame',
        '-b:a',
        '96k',
        '-ac',
        '1',
        outPath,
      ],
      { timeout: 25_000 }
    );

    const buffer = fs.readFileSync(outPath);
    return {
      buffer,
      mimeType: 'audio/mpeg',
      bpm,
      durationSec: duration,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function ensureSeededOfficialAudioTracks(): Promise<void> {
  const db = getDb();
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM ai_studio_audio_tracks WHERE is_official = 1 AND active = 1')
    .get() as { cnt: number };

  if (Number(countRow.cnt || 0) >= 6) return;

  const presets: Array<{ id: string; title: string; mood: StudioAudioMood; bpm: number; durationSec: number }> = [
    { id: 'wa_track_afrobeats', title: 'Afrobeats Soleil & Groove Boutique', mood: 'afrobeats_upbeat', bpm: 116, durationSec: 15 },
    { id: 'wa_track_promo', title: 'Promo Flash Dynamique (Statut 15s)', mood: 'promo_flash', bpm: 128, durationSec: 15 },
    { id: 'wa_track_luxury', title: 'Luxe & Beauté Lounge Ambiant', mood: 'luxury_minimal', bpm: 94, durationSec: 15 },
    { id: 'wa_track_street', title: 'Urbain Énergique Mode & Food', mood: 'street_energetic', bpm: 122, durationSec: 15 },
    { id: 'wa_track_electro', title: 'Tech & E-Commerce Pulse', mood: 'electro_shop', bpm: 120, durationSec: 15 },
    { id: 'wa_track_corp', title: 'Douceur Corporate & Confiance', mood: 'soft_corporate', bpm: 104, durationSec: 15 },
  ];

  const now = new Date().toISOString();
  let inserted = 0;

  for (const preset of presets) {
    const exists = db.prepare('SELECT id FROM ai_studio_audio_tracks WHERE id = ?').get(preset.id);
    if (exists) continue;
    try {
      const synth = await synthesizeStudioAudioBuffer({
        mood: preset.mood,
        durationSec: preset.durationSec,
        bpm: preset.bpm,
      });
      db.prepare(`
        INSERT INTO ai_studio_audio_tracks (
          id, title, mood, bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'system', 1, ?)
      `).run(
        preset.id,
        preset.title,
        preset.mood,
        synth.bpm,
        synth.durationSec,
        synth.mimeType,
        `/api/v1/ai-studio/audio/${preset.id}/stream`,
        synth.buffer.toString('base64'),
        now
      );
      inserted += 1;
    } catch {
      // ignore if ffmpeg unavailable
    }
  }

  if (inserted > 0) {
    schedulePostgresTablesSync(['ai_studio_audio_tracks'], 300);
  }
}

export async function compose25DCommercialVideo(params: {
  imageBuffer: Buffer;
  audioBuffer: Buffer;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
  motionPreset?: StudioMotionPreset;
  transitionStyle?: StudioTransitionStyle;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
  accentColor?: string;
  productCutoutBase64?: string;
}): Promise<{
  buffer: Buffer;
  thumbnailBase64: string;
  mimeType: 'video/mp4';
  width: number;
  height: number;
  durationSec: number;
}> {
  const { width, height } = getDimensionsForAspect(params.aspectRatio);
  const duration = Math.max(6, Math.min(20, Math.round(params.durationSec || 12)));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsads-vid25d-'));
  try {
    const imgRaw = path.join(workDir, 'img_in');
    const imgPrepared = path.join(workDir, 'img_ready.png');
    const overlayPng = path.join(workDir, 'overlay.png');
    const audPath = path.join(workDir, 'audio.mp3');
    const outPath = path.join(workDir, 'status.mp4');
    const thumbPath = path.join(workDir, 'thumb.jpg');

    fs.writeFileSync(imgRaw, params.imageBuffer);
    fs.writeFileSync(audPath, params.audioBuffer);

    const evenW = width & ~1;
    const evenH = height & ~1;
    await execFileAsync(
      'convert',
      [
        imgRaw,
        '-auto-orient',
        '-resize',
        `${evenW}x${evenH}^`,
        '-gravity',
        'center',
        '-extent',
        `${evenW}x${evenH}`,
        imgPrepared,
      ],
      { timeout: 20_000 }
    );

    const accent = sanitizeHexColor(params.accentColor, '#10b981');
    const badge = params.badgeText?.trim() ? escapeDrawText(params.badgeText.trim().slice(0, 26).toUpperCase()) : '';
    const price = params.priceTag?.trim() ? escapeDrawText(params.priceTag.trim().slice(0, 18)) : '';
    const cta = params.ctaLabel?.trim() ? escapeDrawText(params.ctaLabel.trim().slice(0, 28)) : '';
    const hasOverlayElements = Boolean(badge || price || cta || params.productCutoutBase64);

    if (hasOverlayElements) {
      const ovArgs: string[] = ['-size', `${evenW}x${evenH}`, 'xc:none', '-gravity', 'NorthWest'];
      if (badge) {
        const bw = Math.min(evenW - 80, Math.max(180, badge.length * 13 + 36));
        ovArgs.push(
          '-fill',
          accent,
          '-draw',
          `roundrectangle 32,36 ${32 + bw},76 12,12`,
          '-font',
          'DejaVu-Sans-Bold',
          '-pointsize',
          '15',
          '-fill',
          '#ffffff',
          '-annotate',
          '+48+48',
          badge
        );
      }
      if (price) {
        const px = Math.max(32, evenW - 210);
        ovArgs.push(
          '-fill',
          'rgba(15,23,42,0.88)',
          '-stroke',
          accent,
          '-strokewidth',
          '2',
          '-draw',
          `roundrectangle ${px},36 ${evenW - 32},78 12,12`,
          '-stroke',
          'none',
          '-font',
          'DejaVu-Sans-Bold',
          '-pointsize',
          '17',
          '-fill',
          '#ffffff',
          '-annotate',
          `+${px + 18}+47`,
          price
        );
      }
      if (cta) {
        const cy = evenH - 104;
        const cw = Math.min(440, evenW - 80);
        const cx0 = Math.round((evenW - cw) / 2);
        ovArgs.push(
          '-fill',
          'rgba(15,23,42,0.82)',
          '-stroke',
          accent,
          '-strokewidth',
          '2',
          '-draw',
          `roundrectangle ${cx0},${cy} ${cx0 + cw},${cy + 50} 14,14`,
          '-stroke',
          'none',
          '-gravity',
          'South',
          '-font',
          'DejaVu-Sans-Bold',
          '-pointsize',
          '16',
          '-fill',
          '#ffffff',
          '-annotate',
          `+0+${evenH - (cy + 34)}`,
          cta
        );
      }

      const baseOvPath = path.join(workDir, 'overlay_base.png');
      ovArgs.push(baseOvPath);
      await execFileAsync('convert', ovArgs, { timeout: 15_000 });

      if (params.productCutoutBase64) {
        const prodBuf = decodeBase64ImageBuffer(params.productCutoutBase64);
        const cutoutPath = await prepareProductCutoutFile({
          sourceBuffer: prodBuf,
          workDir,
          fileStem: 'vid_prod',
          removeBackground: true,
          enhanceLighting: true,
          maxWidth: Math.round(evenW * 0.68),
          maxHeight: Math.round(evenH * 0.50),
        });
        await execFileAsync(
          'convert',
          [baseOvPath, cutoutPath, '-gravity', 'Center', '-composite', overlayPng],
          { timeout: 20_000 }
        );
      } else {
        fs.copyFileSync(baseOvPath, overlayPng);
      }
    }

    const totalFrames = duration * 24;
    const motion = params.motionPreset || 'ken_burns_zoom';
    let zoompanExpr = `zoompan=z='min(zoom+0.0009,1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
    if (motion === 'luxury_drift') {
      zoompanExpr = `zoompan=z='1.08':x='(iw-iw/zoom)*(0.15+0.7*on/${totalFrames})':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
    } else if (motion === 'promo_pulse') {
      zoompanExpr = `zoompan=z='1.02+0.05*abs(sin(2*PI*on/42))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
    } else if (motion === 'parallax_float') {
      zoompanExpr = `zoompan=z='1.07':x='iw/2-(iw/zoom/2)+18*sin(2*PI*on/96)':y='ih/2-(ih/zoom/2)+12*cos(2*PI*on/96)':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
    } else if (motion === 'slide_reveal' || motion === 'before_after_split') {
      zoompanExpr = `zoompan=z='1.10-0.08*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-on/${totalFrames})':d=${totalFrames}:s=${evenW}x${evenH}:fps=24`;
    }

    const fadeOutStart = Math.max(1, duration - 0.6);
    const fadeFilter = `,fade=t=in:st=0:d=0.45,fade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.6`;

    const ffmpegArgs: string[] = [
      '-y',
      '-loop',
      '1',
      '-framerate',
      '24',
      '-i',
      imgPrepared,
    ];
    if (hasOverlayElements) {
      ffmpegArgs.push('-loop', '1', '-framerate', '24', '-i', overlayPng);
    }
    ffmpegArgs.push('-i', audPath);

    const audioInputIdx = hasOverlayElements ? 2 : 1;
    const filterComplex = hasOverlayElements
      ? `[0:v]scale=${evenW * 2}:${evenH * 2},${zoompanExpr}${fadeFilter}[bg];[1:v]format=rgba[fg];[bg][fg]overlay=0:'6*sin(t*1.8)':shortest=1,format=yuv420p[v]`
      : `[0:v]scale=${evenW * 2}:${evenH * 2},${zoompanExpr}${fadeFilter},format=yuv420p[v]`;

    ffmpegArgs.push(
      '-filter_complex',
      filterComplex,
      '-map',
      '[v]',
      '-map',
      `${audioInputIdx}:a`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '27',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-t',
      String(duration),
      '-shortest',
      '-movflags',
      '+faststart',
      outPath
    );

    await execFileAsync('ffmpeg', ffmpegArgs, { timeout: 55_000 });

    // Generate compact <10KB JPEG poster frame for eternal preview after 30-day server purge
    let thumbnailBase64 = '';
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-ss', '1.0', '-i', outPath, '-vframes', '1', '-vf', 'scale=280:-1', '-q:v', '6', thumbPath],
        { timeout: 10_000 }
      );
      if (fs.existsSync(thumbPath)) {
        thumbnailBase64 = fs.readFileSync(thumbPath).toString('base64');
      }
    } catch {
      thumbnailBase64 = await generateThumbnailPreviewJpegBase64(fs.readFileSync(imgPrepared));
    }

    return {
      buffer: fs.readFileSync(outPath),
      thumbnailBase64,
      mimeType: 'video/mp4',
      width: evenW,
      height: evenH,
      durationSec: duration,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function composeStatusVideoFromImageAndAudio(params: {
  imageBuffer: Buffer;
  audioBuffer: Buffer;
  aspectRatio: StudioAspectRatio;
  durationSec?: number;
}): Promise<{ buffer: Buffer; thumbnailBase64: string; mimeType: 'video/mp4'; width: number; height: number; durationSec: number }> {
  return compose25DCommercialVideo(params);
}

