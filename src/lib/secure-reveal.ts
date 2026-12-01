/** Deposit address shield: the address/QR is painted only while the member holds it, never while the page is in the background. */
export const REVEAL_MAX_MS = 15_000;

/** Keys that may keep the shield open (keyboard hold). Any other key press closes it — screenshot shortcuts always involve another key. */
export function concealOnKey(key: string, holdingByKeyboard: boolean): boolean {
  if (holdingByKeyboard && (key === ' ' || key === 'Enter')) return false;
  return true;
}

/** Forensic mark stamped across the revealed address: who opened it and when (UTC, to the minute). */
export function watermarkLabel(code: string | null | undefined, at: Date): string {
  const who = (code ?? '').trim() || 'BIXLINK';
  return `${who} · ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
