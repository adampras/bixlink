import { z } from 'zod';

export const LEADER_SEEDS = [100, 500, 1000, 5000] as const;
export const reviewerLeaderSchema = z.object({
  code: z.string().trim().min(1).max(80),
  seedUsd: z.number().refine(value => LEADER_SEEDS.some(seed => seed === value), 'Paket bantuan tidak tersedia.'),
});
export const leaderTargets = (seedUsd: number) => ({ turnover: seedUsd * 5, evaluation: seedUsd * 0.1, days: 30 });

export type WithdrawNotice = { id: string; created_at: string; amount_usd: number; member: string; own?: boolean };
export type WithdrawSnapshot = { allowed: boolean; owner: boolean; count: number; items: WithdrawNotice[] };
export type WithdrawSeen = { since: string; ids: string[] };
export function nextWithdrawNotices(items: WithdrawNotice[], seen: WithdrawSeen | null, now: string) {
  const fresh = seen ? items.filter(item => !seen.ids.includes(item.id) && item.created_at >= seen.since) : [];
  const ids = [...new Set([...items.map(item => item.id), ...(seen?.ids ?? [])])].slice(0, 500);
  return { fresh, seen: { since: seen?.since ?? now, ids } };
}
export type MemberKind = 'real' | 'loan' | 'mixed' | 'none';
export type MemberFilter = 'all' | MemberKind | 'archived';
export const MEMBER_KIND_LABEL: Record<MemberKind, string> = { real: 'Deposit Riil', loan: 'Pinjaman', mixed: 'Riil + Pinjaman', none: 'Belum Ada Dana' };
export type DepositNotice = WithdrawNotice & { via: 'kripto' | 'qris' };
export type DepositSnapshot = { allowed: boolean; owner: boolean; count: number; items: DepositNotice[] };
/** Rupiah paid for a bank withdrawal: net USDT at the server rate, rounded down to whole rupiah. */
export const idrPayout = (netUsd: number, rate: number) => (netUsd > 0 && rate > 0 ? Math.floor(netUsd * rate) : 0);
