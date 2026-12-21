import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Whether the signed-in member may send USDT to other members right now. The server decides per network (bix_usdt_transfer_open); the send RPC enforces the same answer. */
export function useUsdtTransferOpen(userId?: string | undefined) {
  return useQuery({
    queryKey: ['usdt-transfer-open', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_usdt_transfer_open');
      if (error) throw error;
      return data === true;
    },
  });
}
