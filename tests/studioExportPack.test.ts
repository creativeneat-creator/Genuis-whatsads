import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import {
  buildExportPackPlan,
  formatVariantCaptionCues,
  MAX_EXPORT_PACK_ITEMS,
  STUDIO_AB_VARIANT_PRESETS,
} from '../src/lib/studioExportPack.ts';
import {
  isLocalCanvasExportSupported,
  pickSupportedLocalMimeType,
} from '../src/lib/studioLocalCanvasExport.ts';
import {
  renderMultiClipStoryboardVideo,
  saveUploadedStoryboardImageBuffer,
} from '../server/modules/ai-studio/studioStoryboardRenderer.service.ts';

function hasFfmpeg(): boolean {
  try {
    execFileSync(process.env.FFMPEG_PATH?.trim() || 'ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function run() {
  const baseCues = [
    { id: 'c1', startSec: 0, endSec: 2, text: 'Découvrez notre offre' },
    { id: 'c2', startSec: 2, endSec: 4, text: 'Livraison express disponible' },
  ];

  // 1. Multi-format pack deduplication, filtering, and max-3 cap
  const formatPlan = buildExportPackPlan({
    mode: 'formats',
    primaryAspectRatio: '9:16',
    formats: ['9:16', '1:1', '1:1', 'invalid', '16:9', '9:16'],
    baseColorFilter: 'vivid_punch',
    baseCaptionStyle: 'karaoke_bold',
    baseCues,
  });
  assert.equal(formatPlan.length, 3);
  assert.deepEqual(
    formatPlan.map((j) => j.aspectRatio),
    ['9:16', '1:1', '16:9']
  );
  assert.ok(formatPlan.length <= MAX_EXPORT_PACK_ITEMS);

  // Fallback when empty/invalid formats passed
  const fallbackPlan = buildExportPackPlan({
    mode: 'formats',
    primaryAspectRatio: '1:1',
    formats: ['bad'],
    baseCaptionStyle: 'clean_pill',
    baseCues,
  });
  assert.equal(fallbackPlan.length, 1);
  assert.equal(fallbackPlan[0].aspectRatio, '1:1');

  // 2. A/B variants rewrite hook caption cleanly and vary grade/style
  const abPlan = buildExportPackPlan({
    mode: 'ab_variants',
    primaryAspectRatio: '9:16',
    variantIds: ['hook_direct', 'hook_price', 'hook_urgency'],
    baseColorFilter: 'none',
    baseCaptionStyle: 'karaoke_bold',
    baseCues,
    priceTag: '15 000 F',
    headline: 'Sac cuir artisanal',
  });
  assert.equal(abPlan.length, 3);
  assert.equal(abPlan[0].captionCues[0].text, 'Découvrez notre offre');
  assert.equal(abPlan[1].captionCues[0].text, 'Bon plan : 15 000 F');
  assert.equal(abPlan[2].captionCues[0].text, 'Dernières pièces · Sac cuir artisanal');
  assert.equal(abPlan[1].captionCues[1].text, 'Livraison express disponible');
  assert.notEqual(abPlan[1].colorFilter, abPlan[2].colorFilter);

  const customVariant = formatVariantCaptionCues({
    baseCues,
    preset: STUDIO_AB_VARIANT_PRESETS[1],
    priceTag: '9 900 F',
  });
  assert.equal(customVariant[0].startSec, 0);
  assert.equal(customVariant[0].endSec, 2);
  assert.equal(customVariant[0].text, 'Bon plan : 9 900 F');

  // 3. Browser capability checks fail gracefully in Node SSR
  assert.equal(isLocalCanvasExportSupported(), false);
  assert.equal(pickSupportedLocalMimeType(), null);

  // 4. End-to-end sequential 9:16 + 1:1 FFmpeg render if available
  if (hasFfmpeg()) {
    const imgBuf = await sharp({
      create: { width: 320, height: 320, channels: 3, background: { r: 16, g: 185, b: 129 } },
    })
      .png()
      .toBuffer();
    const saved = await saveUploadedStoryboardImageBuffer({
      userId: 'pack-user',
      rawBuffer: imgBuf,
      mimeType: 'image/png',
    });

    const out916 = await renderMultiClipStoryboardVideo({
      userId: 'pack-user',
      clips: [{ clipId: saved.clipId, kind: 'image', durationSec: 1.5 }],
      aspectRatio: '9:16',
      colorFilter: 'vivid_punch',
      captionsEnabled: true,
      captionStyle: 'karaoke_bold',
      captionPosition: 'bottom_safe',
      captionCues: [{ id: 'p1', startSec: 0, endSec: 1.5, text: 'Bon plan : 15 000 F' }],
    });
    const out11 = await renderMultiClipStoryboardVideo({
      userId: 'pack-user',
      clips: [{ clipId: saved.clipId, kind: 'image', durationSec: 1.5 }],
      aspectRatio: '1:1',
      colorFilter: 'luxury_gold',
      captionsEnabled: true,
      captionStyle: 'clean_pill',
      captionPosition: 'center',
      captionCues: [{ id: 'p2', startSec: 0, endSec: 1.5, text: 'Dernières pièces' }],
    });

    assert.equal(out916.width, 576);
    assert.equal(out916.height, 1024);
    assert.equal(out11.width, 720);
    assert.equal(out11.height, 720);
    assert.ok(out916.buffer.byteLength > 3_000 && out11.buffer.byteLength > 3_000);
    console.log(
      `PASS studioExportPack (9:16=${out916.buffer.byteLength}B, 1:1=${out11.buffer.byteLength}B)`
    );
  } else {
    console.log('PASS studioExportPack (FFmpeg binary absent, skipped video render step)');
  }
}

run().catch((err) => {
  console.error('FAIL studioExportPack:', err);
  process.exit(1);
});
