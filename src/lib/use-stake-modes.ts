import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_MODES, readStakeModes } from '@/lib/stake-modes';

/** Which staking methods are open for this member, the member's BIX reference price and the BIX bought and ready to stake. */
export function useStakeModes(userId: string | undefined) {
  const q = useQuery({
    queryKey: ['stake-modes', userId], enabled: !!userId, staleTime: 15_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_stake_modes'); if (error) throw error; return readStakeModes(data); },
  });
  return { modes: q.data ?? DEFAULT_MODES, refetch: q.refetch };
}
