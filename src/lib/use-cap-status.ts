import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { CapStatus } from '@/lib/cap-status';

/** The signed-in member's cap and passive-profit totals, decided by the server. */
export function useCapStatus(userId?: string | undefined) {
  return useQuery({
    queryKey: ['cap-status', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_cap_status');
      if (error) throw error;
      return data as unknown as CapStatus | null;
    },
  });
}
