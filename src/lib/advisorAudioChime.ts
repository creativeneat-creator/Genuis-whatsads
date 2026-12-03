// Synthesized Web Audio API Chime for Admin & Advisor Real-Time Alerts
// Strictly Zero External MP3 dependencies: Works offline and in iframe environments

let audioCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playHumanHandoffChime(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Harmonic warm double-bell chime: E6 (1318.5 Hz) followed by A6 (1760 Hz)
    const tones = [
      { freq: 1046.5, start: now, duration: 0.28 }, // C6
      { freq: 1318.5, start: now + 0.12, duration: 0.35 }, // E6
      { freq: 1760.0, start: now + 0.26, duration: 0.55 }, // A6
    ];

    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, t.start);

      // Smooth attack and natural exponential decay
      gain.gain.setValueAtTime(0.001, t.start);
      gain.gain.linearRampToValueAtTime(0.25, t.start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t.start + t.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t.start);
      osc.stop(t.start + t.duration);
    }
  } catch {
    // Graceful fallback if user hasn't interacted with audio yet
  }
}

export function playMessageSentChime(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now); // A5
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.08); // D6

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.15);
  } catch {}
}
