// Client-safe rules that stop disguised deposit TxIDs (someone else's TxID with one or a few characters changed).

/** Up to this many changed characters still counts as the same TxID in disguise. */
export const LOOKALIKE_MAX_CHANGES = 8;
/** Matching start + end characters that count as a disguise even when the middle was rewritten. */
export const LOOKALIKE_SHARED_ENDS = 12;
/** Two disguised TxIDs within 24 hours pause the deposit form for 2 hours. */
export const LOOKALIKE_STRIKES = 2;
export const LOOKALIKE_WINDOW_MS = 24 * 3600_000;
export const LOOKALIKE_FREEZE_MS = 2 * 3600_000;
/** Five TxIDs that do not exist on the blockchain within 1 hour pause the form for 1 hour. */
export const NOT_FOUND_STRIKES = 5;
export const NOT_FOUND_WINDOW_MS = 3600_000;
export const NOT_FOUND_FREEZE_MS = 3600_000;

export const hashCore = (hash: string) => hash.trim().toLowerCase().replace(/^0x/, '');

/** A real TxID is exactly 64 hex characters (EVM networks with 0x in front, TRON without). */
export const isTxHashFormat = (network: string, hash: string) =>
  network === 'TRC20' ? /^[0-9a-fA-F]{64}$/.test(hash) : /^0x[0-9a-fA-F]{64}$/.test(hash);

/** True when two different TxIDs are too similar to be a coincidence. */
export function isLookalike(a: string, b: string): boolean {
  const x = hashCore(a); const y = hashCore(b);
  if (x === y || x.length !== 64 || y.length !== 64) return false;
  let changes = 0; let start = 0; let end = 0;
  for (let i = 0; i < 64; i++) if (x[i] !== y[i]) changes++;
  while (start < 64 && x[start] === y[start]) start++;
  while (end < 64 - start && x[63 - end] === y[63 - end]) end++;
  return changes <= LOOKALIKE_MAX_CHANGES || start + end >= LOOKALIKE_SHARED_ENDS;
}

export type KnownHash = { hash: string; userId: string };

/** The TxID of another account that this one imitates, if any. A member's own TxIDs never count. */
export const findLookalike = (hash: string, known: KnownHash[], userId: string) =>
  known.find(k => k.userId !== userId && isLookalike(hash, k.hash)) ?? null;

export type DepositAttempt = { kind: 'lookalike' | 'not_found'; at: number };

/** Time (ms) until which the deposit form stays paused for this account, or null when it is open. */
export function depositFreezeUntil(attempts: DepositAttempt[], now: number): number | null {
  const recent = (kind: DepositAttempt['kind'], window: number) => attempts.filter(a => a.kind === kind && a.at <= now && now - a.at <= window).map(a => a.at);
  const look = recent('lookalike', LOOKALIKE_WINDOW_MS); const missing = recent('not_found', NOT_FOUND_WINDOW_MS);
  const until = Math.max(
    look.length >= LOOKALIKE_STRIKES ? Math.max(...look) + LOOKALIKE_FREEZE_MS : 0,
    missing.length >= NOT_FOUND_STRIKES ? Math.max(...missing) + NOT_FOUND_FREEZE_MS : 0,
  );
  return until > now ? until : null;
}
