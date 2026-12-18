/** Member cap indicator and loan-profit pause helpers. Display only: the server decides every amount (bix_cap_status, bix_stake_earned). */
export type CapStatus = {
  packages: number; base_usd: number; cap_usd: number;
  passive_usd: number; passive_usdt: number; passive_bix: number;
  bonus_usd: number; bonus_usdt: number; bonus_bix: number;
  used_usd: number; remaining_usd: number;
};
export type CapLevel = 'ok' | 'near' | 'full';

/** Share of the package cap already received, 0–100. */
export function capPercent(used: number, cap: number): number {
  if (!(cap > 0)) return 0;
  return Math.min(100, Math.max(0, (used / cap) * 100));
}

/** Below 70% on track, 70–99% near the cap, 100% reached. */
export function capLevel(pct: number): CapLevel {
  return pct >= 100 ? 'full' : pct >= 70 ? 'near' : 'ok';
}

/**
 * Milliseconds of a stake that count toward passive profit.
 * `pausedSec` is the paused time the server reported at `fetchedAt`; while the pause is still running nothing after `fetchedAt` counts.
 */
export function earningMs(o: { now: number; started: number; lockMs: number; pausedSec: number; paused: boolean; fetchedAt: number }): number {
  const at = o.paused ? Math.min(o.now, o.fetchedAt) : o.now;
  const inWindow = Math.max(0, Math.min(at, o.started + o.lockMs) - o.started);
  return Math.max(0, inWindow - o.pausedSec * 1000);
}
