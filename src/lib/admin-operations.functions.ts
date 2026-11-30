import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { reviewerLeaderSchema, type WithdrawSnapshot } from '@/lib/admin-operations';

export const createReviewerSponsoredLeader = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { code: string; seedUsd: number }) => reviewerLeaderSchema.parse(data))
  .handler(async ({ context, data }) => {
    const result = await context.supabase.rpc('reviewer_create_bix_leader', { p_code: data.code, p_virtual: data.seedUsd });
    if (result.error) throw new Error(result.error.message);
    return result.data as unknown as { userId: string; status: string; seedUsd: number; multiple: number; requireTurnover: boolean; reviewedAt: string };
  });

export const getPendingWithdrawAlerts = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('bix_pending_withdraw_alerts');
    if (error) throw new Error('Antrean penarikan belum dapat dimuat.');
    return data as unknown as WithdrawSnapshot;
  });