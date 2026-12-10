import { useSyncExternalStore } from 'react';

/**
 * Lux polish looks (lux-polish.css). Released to every visitor on 2026-12-10: the root document
 * carries data-polish="on", so the looks are there from the first paint. Display-only.
 */
const read = () => document.documentElement.dataset['polish'] === 'on';
const subscribe = () => () => {};

/** True while the lux polish looks are on for this document. */
export function usePolish(): boolean {
  return useSyncExternalStore(subscribe, read, () => true);
}
