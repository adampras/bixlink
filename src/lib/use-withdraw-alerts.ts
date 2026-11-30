import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getPendingWithdrawAlerts } from '@/lib/admin-operations.functions';

export function useWithdrawAlerts(userId: string | undefined, enabled: boolean) {
  const load = useServerFn(getPendingWithdrawAlerts);
  return useQuery({ queryKey: ['admin-pending-withdraws', userId], queryFn: () => load(), enabled: Boolean(userId) && enabled,
    staleTime: 15_000, refetchInterval: 20_000, refetchIntervalInBackground: false, retry: 1 });
}