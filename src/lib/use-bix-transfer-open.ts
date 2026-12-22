import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** The same server decision used by BIX PAY: own-network switch or selected sender; other networks retain the central setting. */
export function useBixTransferOpen(userId?: string | undefined) {
  return useQuery({
    queryKey: ['bix-transfer-open', userId], enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_transfer_open');
      if (error) throw error;
      return data === true;
    },
  });
}
