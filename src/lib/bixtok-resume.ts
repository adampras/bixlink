/** What the LIVE viewer does next for a picture that should be moving. */
export type ResumeStep = 'none' | 'play' | 'rebind' | 'refresh';

/**
 * Phones pause a LIVE video and may drop its connection while another app is open.
 * Paused → play again. Still frozen after 4 s → attach the picture again.
 * Still frozen after 8 s → ask the server for the picture again, then only every 30 s
 * (a host whose own camera is paused must not make viewers reconnect in a loop).
 */
export function liveResumeStep(s: { paused: boolean; moved: boolean; stalledMs: number; tried: number }): ResumeStep {
  if (s.paused) return 'play';
  if (s.moved) return 'none';
  if (s.tried === 0) return s.stalledMs >= 4000 ? 'rebind' : 'none';
  return s.stalledMs >= 8000 + (s.tried - 1) * 30000 ? 'refresh' : 'none';
}

/**
 * The host's own camera after returning from another app. A camera the phone closed is opened
 * again at once; one the phone has muted gets 2.5 s to recover, then it is opened again.
 * Preview frame counters alone never stop a live, unmuted camera — some phones don't update them.
 * At most twice per real return from a hidden app, never merely on keyboard/menu focus.
 */
export function hostCameraStep(s: { ended: boolean; muted: boolean; moved: boolean; sinceBackMs: number; tried: number }): 'none' | 'wait' | 'reopen' {
  if (s.tried >= 2) return 'none';
  if (s.ended) return 'reopen';
  if (!s.muted) return 'none';
  return s.sinceBackMs >= 2500 ? 'reopen' : 'wait';
}

/** Only a real app return / restored page may arm a destructive host-camera check. */
export function hostCameraReturned(wasHidden: boolean, restoredPage: boolean): boolean {
  return wasHidden || restoredPage;
}

/** Frames shown so far; changes only while the picture really moves. */
export function liveFrames(v: HTMLVideoElement): number {
  const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality().totalVideoFrames : undefined;
  if (typeof q === 'number') return q;
  const w = (v as HTMLVideoElement & { webkitDecodedFrameCount?: number }).webkitDecodedFrameCount;
  return typeof w === 'number' ? w : Math.round(v.currentTime * 1000);
}

/** The Android app's own floating window (absent in browsers and in older app versions). */
export type NativePip = { setActive: (on: boolean) => void; enter: () => void };
export function nativePip(): NativePip | null {
  if (typeof window === 'undefined') return null;
  const b = (window as Window & { BixPip?: Partial<NativePip> }).BixPip;
  return b && typeof b.setActive === 'function' && typeof b.enter === 'function' ? (b as NativePip) : null;
}
/** Fired by the Android app when its floating window opens (detail true) or closes. */
export const BIX_PIP_EVENT = 'bixpip';
