/**
 * Web Audio & Haptic Feedback for Mobile Pickleball Referee
 * Zero external audio files needed — works 100% offline!
 */

let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx && typeof window !== 'undefined') {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function vibrate(pattern = 25) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch (_) {}
  }
}

function playTone(freq, duration = 0.12, type = 'sine', volume = 0.16, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const SoundFX = {
  enabled: true,

  point() {
    vibrate(28);
    if (!this.enabled) return;
    playTone(660, 0.09, 'triangle', 0.18, 0);
    playTone(990, 0.13, 'triangle', 0.16, 0.07);
  },

  fault() {
    vibrate([22, 35, 22]);
    if (!this.enabled) return;
    playTone(340, 0.12, 'sawtooth', 0.1, 0);
    playTone(250, 0.16, 'sawtooth', 0.1, 0.09);
  },

  sideout() {
    vibrate([40, 40, 40]);
    if (!this.enabled) return;
    playTone(520, 0.11, 'sine', 0.16, 0);
    playTone(390, 0.18, 'sine', 0.16, 0.1);
  },

  switchEnds() {
    vibrate([60, 50, 120]);
    if (!this.enabled) return;
    playTone(587, 0.12, 'triangle', 0.18, 0);
    playTone(784, 0.12, 'triangle', 0.18, 0.12);
    playTone(1046, 0.25, 'triangle', 0.2, 0.24);
  },

  whistle() {
    vibrate([80, 60, 160]);
    if (!this.enabled) return;
    playTone(2650, 0.28, 'sine', 0.14, 0);
    playTone(2780, 0.22, 'sine', 0.12, 0.06);
  },

  undo() {
    vibrate(15);
    if (!this.enabled) return;
    playTone(440, 0.07, 'sine', 0.1, 0);
  },

  coinSpin() {
    vibrate([20, 40, 20, 40, 35]);
    if (!this.enabled) return;
    playTone(1320, 0.06, 'sine', 0.12, 0);
    playTone(1760, 0.06, 'sine', 0.12, 0.09);
    playTone(2093, 0.07, 'sine', 0.12, 0.18);
    playTone(1568, 0.08, 'sine', 0.13, 0.28);
  },

  coinLand() {
    vibrate([45, 30, 75]);
    if (!this.enabled) return;
    playTone(1046, 0.1, 'triangle', 0.18, 0);
    playTone(1568, 0.18, 'triangle', 0.18, 0.08);
  },
};
