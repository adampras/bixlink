import { useSyncExternalStore } from 'react';

/**
 * Sovereign Cyber-Lux look (sovereign-lux.css): shown to Owner 1 and its network, never to the Owner 2 tree.
 * Signed-in accounts follow the server's network answer; signed-out visitors see it unless this device was
 * last told "off" (an Owner 2 account signed in here, or the invitation code belongs to the Owner 2 tree).
 * Display-only: it never changes what an account may do.
 */
export const SOV_KEY = 'bix-sov';
const SOV_EVENT = 'bix-sov-change';

export type SovAccess = { ok?: boolean | undefined; owner2: boolean };

/** true/false = show/hide; null = not decided yet, keep what the page already shows. */
export function sovereignVisible(signedIn: boolean, access: SovAccess | null | undefined, remembered: string | null): boolean | null {
  if (signedIn) return access?.ok ? !access.owner2 : null;
  return remembered !== 'off';
}

/** The invitation code a signed-out visitor arrived with (link first, then the one kept for sign-up). */
export function refCode(search: string, stored: string | null): string | null {
  for (const raw of [new URLSearchParams(search).get('ref'), stored]) {
    const code = raw?.trim().toUpperCase();
    if (code && /^BIX-\d{6}$/.test(code)) return code;
  }
  return null;
}

/** Server answer for an invitation code: Owner 1 network → on, Owner 2 tree → off, unknown code → no change. */
export function refDecision(answer: unknown): 'on' | 'off' | null {
  return answer === true ? 'on' : answer === false ? 'off' : null;
}

export function rememberedSovereign(): string | null {
  try { return window.localStorage.getItem(SOV_KEY); } catch { return null; }
}

export function applySovereign(on: boolean, remember: boolean) {
  document.documentElement.dataset['sov'] = on ? 'on' : 'off';
  if (remember) { try { window.localStorage.setItem(SOV_KEY, on ? 'on' : 'off'); } catch { /* private mode */ } }
  window.dispatchEvent(new Event(SOV_EVENT));
}

const read = () => document.documentElement.dataset['sov'] === 'on';
const subscribe = (notify: () => void) => { window.addEventListener(SOV_EVENT, notify); return () => window.removeEventListener(SOV_EVENT, notify); };

/** True while the Sovereign look is on for this document. */
export function useSovereign(): boolean {
  return useSyncExternalStore(subscribe, read, () => true);
}

/** Phone tilt (degrees) → sheen offset in -1…1. A phone held at about 45° is the resting position. */
export function sheenShift(gamma: number, beta: number): { x: number; y: number } {
  const clamp = (v: number) => Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  return { x: clamp(gamma / 30), y: clamp((beta - 45) / 30) };
}
