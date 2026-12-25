/** BIX SPIN display types and hints. The server (bix_spin_play) decides every spin, quota and prize; nothing here grants a spin. */
export type SpinSegment = { bix: number; pct: number };
export type SpinTier = { min: number; spins: number };
export type SpinHistory = { id: string; prize: number; source: 'free' | 'bixp'; at: string };
export type OpenSpin = {
  open: true; poolOpen: boolean; segments: SpinSegment[]; tiers: SpinTier[]; stakeUsd: number; quota: number; freeUsed: number; bixpUsed: number;
  vbixCost: number; vbixDailyMax: number; vbixBalance: number; resetAt: string; history: SpinHistory[];
};
export type SpinState = { open: false } | OpenSpin;
export type SpinResult = { segment: number; prize: number; state: SpinState };

/** Which spin the button offers next: free spins first, then BIXP (cost per spin, daily limit), otherwise none. */
export function spinAction(s: OpenSpin): 'free' | 'bixp' | 'none' {
  if (!s.poolOpen) return 'none';
  if (s.freeUsed < s.quota) return 'free';
  if (s.bixpUsed < s.vbixDailyMax && s.vbixBalance >= s.vbixCost) return 'bixp';
  return 'none';
}

/** Next wheel rotation (deg, always forward) that puts the centre of segment `index` under the top pointer. */
export function spinAngle(current: number, index: number, count: number, turns = 6): number {
  const step = 360 / Math.max(1, count);
  return Math.ceil(current / 360) * 360 + turns * 360 + (360 - (index + 0.5) * step);
}

/** Position of the member's stake in the tier list (highest tier whose minimum is reached). */
export function tierIndex(tiers: SpinTier[], stakeUsd: number): number {
  let at = -1;
  tiers.forEach((t, i) => { if (stakeUsd >= t.min && (at < 0 || t.min >= (tiers[at]?.min ?? 0))) at = i; });
  return at;
}

/** Average prize per spin for a weighted list (owner panel hint). */
export function expectedPrize(rows: { bix: number; w: number }[]): number {
  const total = rows.reduce((a, r) => a + r.w, 0);
  return total > 0 ? rows.reduce((a, r) => a + r.bix * r.w, 0) / total : 0;
}
