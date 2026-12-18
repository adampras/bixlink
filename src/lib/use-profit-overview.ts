import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { earningMs } from '@/lib/cap-status';

export type ProfitInfo = { source: string; claimed: number; pausedSec: number; paused: boolean };
type StakeLike = { id: string; status: string; funded_vusdt?: boolean | null; lock_days: number; activated_at: string | null; created_at: string };

/** Per-stake profit source, claimed total and loan-profit pause, shared by /profit, /stake and HOME under one query key. */
export function useProfitOverview(userId: string | undefined, enabled = true) {
  const q = useQuery({
    queryKey: ['profit-claimed', userId], enabled: !!userId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_profit_overview');
      if (error) throw error;
      return new Map<string, ProfitInfo>((data ?? []).map(x => [x.stake_id, { source: x.source, claimed: Number(x.claimed_usd), pausedSec: Number(x.paused_sec), paused: x.paused === true }]));
    },
  });
  return { overview: q.data, fetchedAt: q.dataUpdatedAt };
}

/** Only assistance-funded stakes can be paused, so pages other than /profit ask the server only when the member has one. */
export const hasPausableStake = (stakes: StakeLike[] | undefined) => (stakes ?? []).some(s => s.status === 'active' && s.funded_vusdt === true);

/** Days of a stake that count toward passive profit at `now`. */
export function earningDays(s: StakeLike, info: ProfitInfo | undefined, now: number, fetchedAt: number): number {
  const started = new Date(s.activated_at ?? s.created_at).getTime();
  return earningMs({ now, started, lockMs: Number(s.lock_days) * 86_400_000, pausedSec: info?.pausedSec ?? 0, paused: info?.paused === true, fetchedAt: fetchedAt || now }) / 86_400_000;
}
