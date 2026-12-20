// Staking payment methods. The server decides which are open (bix_stake_modes) and enforces it on every staking path;
// these helpers only shape what the member sees.
export type StakeMode = 'usdt' | 'hybrid' | 'bix';
export const STAKE_MODES: readonly StakeMode[] = ['usdt', 'hybrid', 'bix'];
export const MODE_LABEL: Record<StakeMode, string> = { usdt: '100% USDT', hybrid: '70% USDT · 30% BIX', bix: '100% BIX' };

export type StakeModes = { usdt: boolean; hybrid: boolean; bix: boolean; price: number; stakableBix: number; supplyLeft: number | null };
/** Unknown or unreadable answer: the two long-standing methods stay available, 100% BIX stays closed. */
export const DEFAULT_MODES: StakeModes = { usdt: true, hybrid: true, bix: false, price: 0, stakableBix: 0, supplyLeft: null };

export function readStakeModes(raw: unknown): StakeModes {
  if (!raw || typeof raw !== 'object') return DEFAULT_MODES;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  return {
    usdt: r['usdt'] === true, hybrid: r['hybrid'] === true, bix: r['bix'] === true,
    price: num(r['price']), stakableBix: num(r['stakable_bix']),
    supplyLeft: r['supply_left'] === null || r['supply_left'] === undefined ? null : num(r['supply_left']),
  };
}

export const openModes = (m: StakeModes): StakeMode[] => STAKE_MODES.filter(k => m[k]);

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
/** BIX a package needs at the member's reference price — the same rounding the server uses. */
export function bixForStake(priceUsd: number, reference: number): number {
  return reference > 0 && priceUsd > 0 ? round6(priceUsd / reference) : 0;
}
/** USDT still to spend on BIX so the package is covered; purchases are at least 1 USDT. 0 = nothing to buy. */
export function buyShortfallUsd(priceUsd: number, reference: number, stakableBix: number): number {
  const short = bixForStake(priceUsd, reference) - Math.max(0, stakableBix);
  if (!(short > 1e-6)) return 0;
  return Math.max(1, Math.ceil((short * reference - 1e-6) * 100) / 100);
}
