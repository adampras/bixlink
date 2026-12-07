/** Tactile feedback: tiny synthesized clicks plus a short vibration where the phone supports it.
    Presentation only — it never confirms, authorizes or changes a transaction. */
let ctx: AudioContext | null = null;
let enabled = true;

/** Follows the owner's existing touch-effects switch. */
export const setTactileEnabled = (on: boolean) => { enabled = on; };

const allowed = () => enabled && typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function audio(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

function blip(from: number, to: number, seconds: number, gain: number, type: OscillatorType, delay = 0) {
  const a = audio(); if (!a) return;
  try {
    const t = a.currentTime + delay; const osc = a.createOscillator(); const g = a.createGain();
    osc.type = type; osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + seconds);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(g).connect(a.destination); osc.start(t); osc.stop(t + seconds + 0.02);
  } catch { /* sound is optional */ }
}
const buzz = (pattern: number | number[]) => { try { navigator.vibrate?.(pattern); } catch { /* optional */ } };

export const tactile = {
  /** One key of the PIN: a soft mechanical click. */
  tick() { if (!allowed()) return; blip(2100, 900, 0.035, 0.05, 'square'); buzz(6); },
  /** A switch moving into place. */
  toggle() { if (!allowed()) return; blip(1300, 520, 0.05, 0.05, 'triangle'); buzz(8); },
  /** PIN accepted: two bolts sliding open. */
  unlock() { if (!allowed()) return; blip(700, 380, 0.07, 0.06, 'triangle'); blip(980, 520, 0.09, 0.06, 'triangle', 0.09); buzz([8, 40, 12]); },
  /** Recorded success: a low gold chime. */
  success() { if (!allowed()) return; blip(523, 523, 0.5, 0.06, 'sine'); blip(784, 784, 0.6, 0.05, 'sine', 0.11); buzz([10, 50, 18]); },
  /** Refused or failed. */
  error() { if (!allowed()) return; blip(190, 110, 0.2, 0.07, 'triangle'); buzz([30, 40, 30]); },
};
