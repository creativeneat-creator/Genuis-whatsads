import './testEnvSetup.ts';
import assert from 'node:assert/strict';
import {
  applyBlueprintQuickTweak,
  buildVideoBlueprintFromPrompt,
  sanitizeVideoBlueprint,
  VIDEO_BLUEPRINT_RECIPES,
} from '../src/lib/studioVideoBlueprint.ts';

function runTests() {
  // 1. All 6 viral recipes sanitize cleanly with valid bounds
  assert.equal(VIDEO_BLUEPRINT_RECIPES.length, 6);
  for (const rec of VIDEO_BLUEPRINT_RECIPES) {
    const res = buildVideoBlueprintFromPrompt({ recipeId: rec.id, sourceDurationSec: 25 });
    assert.equal(res.blueprint.version, '1.0');
    assert.equal(res.blueprint.recipeId, rec.id);
    assert.ok(res.blueprint.timeline.segments.length >= 1);
    assert.ok(res.blueprint.timeline.segments.length <= 16);
    for (const seg of res.blueprint.timeline.segments) {
      assert.ok(seg.startSec >= 0 && seg.endSec <= 25 && seg.endSec > seg.startSec);
    }
  }

  // 2. Natural-language French intent parsing
  const luxury = buildVideoBlueprintFromPrompt({
    prompt: 'Vidéo luxe parfum doré 12s très dynamique format carré',
    sourceDurationSec: 30,
    brandName: 'Maison Kofi',
    headline: 'Parfum Oud Royal',
  });
  assert.equal(luxury.blueprint.recipeId, 'luxury_beauty');
  assert.equal(luxury.blueprint.format.aspectRatio, '1:1');
  assert.equal(luxury.blueprint.format.targetDurationSec, 12);
  assert.equal(luxury.blueprint.visual.colorFilter, 'luxury_gold');
  assert.equal(luxury.blueprint.copy.brandName, 'Maison Kofi');

  const whatsapp = buildVideoBlueprintFromPrompt({
    prompt: 'Montage promo flash statut WhatsApp style afro prix visible',
    sourceDurationSec: 18,
  });
  assert.equal(whatsapp.blueprint.format.targetChannel, 'whatsapp_status');
  assert.equal(whatsapp.blueprint.format.aspectRatio, '9:16');
  assert.equal(whatsapp.blueprint.audio.drumGroove, 'afro');
  assert.equal(whatsapp.blueprint.visual.motion.motionText, 'price_punch');

  // 3. Strict sanitizer blocks malicious / out-of-range fields
  const sanitized = sanitizeVideoBlueprint(
    {
      version: '1.0',
      format: { aspectRatio: 'hacked', targetDurationSec: 9999, targetChannel: 'evil' },
      timeline: {
        speed: 99,
        segments: [
          { sourceIndex: 0, startSec: -5, endSec: 500, role: 'unknown', speed: 50 },
        ],
      },
      visual: {
        colorFilter: 'drop_table',
        motion: { motionIn: 'xss', atmosphere: 'bad', motionOut: 'bad', cameraSpeed: 99 },
      },
      audio: { musicVolume: 10, originalVolume: -3, drumGroove: 'metal_invalid' },
    },
    { sourceDurationSec: 20, fallbackRecipeId: 'viral_promo_flash' }
  );
  assert.equal(sanitized.format.aspectRatio, '9:16');
  assert.equal(sanitized.format.targetDurationSec, 60);
  assert.equal(sanitized.timeline.speed, 2);
  assert.equal(sanitized.timeline.segments[0].startSec, 0);
  assert.equal(sanitized.timeline.segments[0].endSec, 20);
  assert.equal(sanitized.visual.colorFilter, 'vivid_punch');
  assert.equal(sanitized.visual.motion.motionIn, 'zoom_punch');
  assert.equal(sanitized.audio.musicVolume, 1);
  assert.equal(sanitized.audio.originalVolume, 0);
  assert.equal(sanitized.audio.drumGroove, 'afro');

  // 4. Quick tweaks update Blueprint cleanly and deterministically
  const base = whatsapp.blueprint;
  const faster = applyBlueprintQuickTweak(base, 'faster', 18);
  assert.ok(faster.timeline.speed >= base.timeline.speed);
  const trimmed = applyBlueprintQuickTweak(base, 'trim_12s', 18);
  assert.equal(trimmed.format.targetDurationSec, 12);
  const swapped = applyBlueprintQuickTweak(
    { ...base, copy: { ...base.copy, headline: 'Hook A' }, abVariantHint: { altHookHeadline: 'Hook B', altMotionIn: 'elastic_snap' } },
    'swap_ab_hook',
    18
  );
  assert.equal(swapped.copy.headline, 'Hook B');
  assert.equal(swapped.visual.motion.motionIn, 'elastic_snap');

  console.log('✅ studioVideoBlueprint.test.ts: all assertions passed');
}

runTests();
