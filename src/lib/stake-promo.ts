import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export type StakePromo = { enabled: boolean; amounts: Record<string, number> };
export type StakePromoAdmin = StakePromo & { updatedAt: string; packages: { id: string; price: number; enabled: boolean; bix: number }[] };

export function readStakePromo(value: unknown): StakePromo {
  if (!value || typeof value !== 'object') return { enabled: false, amounts: {} };
  const v = value as Record<string, unknown>;
  const amounts: Record<string, number> = {};
  if (v['amounts'] && typeof v['amounts'] === 'object') {
    for (const [key, amount] of Object.entries(v['amounts'])) {
      if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) amounts[key] = amount;
    }
  }
  return { enabled: v['enabled'] === true, amounts };
}

export function useStakePromo(userId: string | undefined) {
  return useQuery({ queryKey: ['stake-promo', userId], enabled: !!userId, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_stake_promo_me');
    if (error) throw error;
    return readStakePromo(data);
  }, staleTime: 15_000 });
}