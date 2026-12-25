import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import sharp from 'sharp';
import {
  buildAutoCaptionsFromScript,
  normalizeCaptionPosition,
  normalizeCaptionStyle,
  sanitizeCaptionCues,
  splitCueIntoKaraokeSlices,
} from '../src/lib/studioCaptions.ts';
import {
  renderCaptionOverlayPng,
  renderMultiClipStoryboardVideo,
  resolveSafeStoryboardImagePath,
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
  // 1. Caption normalization & generation
  assert.equal(normalizeCaptionStyle('karaoke_bold'), 'karaoke_bold');
  assert.equal(normalizeCaptionStyle('invalid_style'), 'karaoke_bold');
  assert.equal(normalizeCaptionPosition('top_safe'), 'top_safe');
  assert.equal(normalizeCaptionPosition('unknown'), 'bottom_safe');

  const offerCues = buildAutoCaptionsFromScript({
    badgeText: 'PROMO FLASH',
    headline: 'Sneakers cuir premium',
    priceTag: '25 000 F',
    ctaLabel: 'Commander sur WhatsApp',
    totalDurationSec: 12,
  });
  assert.ok(offerCues.length >= 3, 'Should build multiple cues from offer copy');
  assert.equal(offerCues[0].startSec, 0);
  assert.ok(offerCues[offerCues.length - 1].endSec <= 12);

  // 2. Sanitization clamps duration and rejects malformed entries
  const sanitized = sanitizeCaptionCues(
    [
      { startSec: -5, endSec: 4, text: '  Livraison   rapide\nà Dakar  ' },
      null,
      { startSec: 2, endSec: 99, text: 'Qualité garantie' },
      { startSec: 30, endSec: 40, text: 'Hors durée' },
    ],
    10
  );
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].text, 'Livraison rapide à Dakar');
  assert.equal(sanitized[0].startSec, 0);
  assert.equal(sanitized[1].startSec, 4);
  assert.equal(sanitized[1].endSec, 10);

  // 3. Karaoke slicing capped to 4 slices
  const slices = splitCueIntoKaraokeSlices({
    id: 'c1',
    startSec: 0,
    endSec: 4,
    text: 'Un deux trois quatre cinq six sept huit neuf dix',
  });
  assert.ok(slices.length >= 2 && slices.length <= 4, 'Slices must be capped to 4');
  assert.equal(slices[0].startSec, 0);
  assert.equal(slices[slices.length - 1].endSec, 4);

  // 4. XML escaping safety inside SVG caption PNG rendering
  const pngBuf = renderCaptionOverlayPng({
    width: 576,
    height: 1024,
    words: ['<script>alert(1)</script>', '&', '"Promo"', "d'été"],
    activeWordStart: 0,
    activeWordEnd: 1,
    style: 'karaoke_bold',
    position: 'bottom_safe',
    accentColor: '#10b981',
  });
  assert.ok(pngBuf.byteLength > 500, 'Rendered caption PNG should be non-empty');
  assert.equal(pngBuf[0], 0x89);
  assert.equal(pngBuf[1], 0x50);

  // 5. Image upload magic-byte rejection + PNG normalization + ownership check
  await assert.rejects(
    () =>
      saveUploadedStoryboardImageBuffer({
        userId: 'user-a',
        rawBuffer: Buffer.from('not-a-real-image-payload-just-text-padding-to-exceed-64-bytes-length-check-123456'),
        mimeType: 'image/png',
      }),
    /Format image non reconnu/
  );

  const syntheticPng1 = await sharp({
    create: { width: 320, height: 320, channels: 3, background: { r: 16, g: 185, b: 129 } },
  })
    .png()
    .toBuffer();
  const syntheticPng2 = await sharp({
    create: { width: 320, height: 320, channels: 3, background: { r: 79, g: 70, b: 229 } },
  })
    .png()
    .toBuffer();

  const saved1 = await saveUploadedStoryboardImageBuffer({
    userId: 'user-a',
    rawBuffer: syntheticPng1,
    mimeType: 'image/png',
  });
  const saved2 = await saveUploadedStoryboardImageBuffer({
    userId: 'user-a',
    rawBuffer: syntheticPng2,
    mimeType: 'image/png',
  });

  // Ownership check & path traversal rejection
  assert.throws(() => resolveSafeStoryboardImagePath(saved1.clipId, 'user-b'), /Accès refusé/);
  assert.throws(() => resolveSafeStoryboardImagePath('../etc/passwd', 'user-a'), /invalide/);

  const resolved1 = resolveSafeStoryboardImagePath(saved1.clipId, 'user-a');
  assert.ok(fs.existsSync(resolved1.imagePath));

  // 6. Real end-to-end 2-image + karaoke captions MP4 render (when FFmpeg is available)
  if (hasFfmpeg()) {
    const rendered = await renderMultiClipStoryboardVideo({
      userId: 'user-a',
      clips: [
        { clipId: saved1.clipId, kind: 'image', durationSec: 2 },
        { clipId: saved2.clipId, kind: 'image', durationSec: 2 },
      ],
      aspectRatio: '9:16',
      colorFilter: 'vivid_punch',
      accentColor: '#facc15',
      captionsEnabled: true,
      captionStyle: 'karaoke_bold',
      captionPosition: 'bottom_safe',
      captionCues: [
        { id: 'q1', startSec: 0, endSec: 2, text: 'Nouvelle collection arrivée' },
        { id: 'q2', startSec: 2, endSec: 4, text: 'Commandez vite sur WhatsApp' },
      ],
    });
    assert.ok(rendered.buffer.byteLength > 5_000, 'Rendered MP4 should be non-trivial');
    assert.equal(rendered.clipCount, 2);
    assert.equal(rendered.captionCount, 2);
    assert.equal(rendered.width, 576);
    assert.equal(rendered.height, 1024);
    assert.ok(rendered.thumbnailBase64.length > 100);
    console.log(
      `PASS studioStoryboard (with FFmpeg render: ${rendered.buffer.byteLength} bytes, ${rendered.durationSec}s)`
    );
  } else {
    console.log('PASS studioStoryboard (FFmpeg binary absent, skipped video render step)');
  }
}

run().catch((err) => {
  console.error('FAIL studioStoryboard:', err);
  process.exit(1);
});
