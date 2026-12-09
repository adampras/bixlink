import { useSyncExternalStore } from 'react';

/** Owner 1 preview of unreleased presentation polish. Display-only: it never widens data or permissions. */
export const POLISH_KEY = 'bix-polish';
const EVENT = 'bix-polish-change';

/**
 * Who sees the preview: a signed-in account only when the server says it is Owner 1.
 * Signed out (login / register screens) it follows the device that Owner 1 last used,
 * because no account exists to ask yet.
 */
export function polishVisible(signedIn: boolean, owner1: boolean | undefined, remembered: boolean): boolean {
  return signedIn ? owner1 === true : remembered;
}

export function applyPolish(on: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset['polish'] = on ? 'on' : 'off';
  window.dispatchEvent(new Event(EVENT));
}

const subscribe = (cb: () => void) => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); };
const read = () => document.documentElement.dataset['polish'] === 'on';

/** True only while the Owner 1 preview is on for this screen. */
export function usePolish(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
