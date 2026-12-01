import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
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
export type WithdrawIdentity = {
  userId: string; username: string | null; fullName: string | null; whatsapp: string | null; email: string | null;
  code: string | null; joinedAt: string | null; sponsorCode: string | null; sponsorUsername: string | null;
  network: 'Admin 1' | 'Admin 2'; leaderStatus: string | null; supportKind: string | null; virtualUsd: number;
  ownerAccess: string; wdStatus: 'free' | 'limited' | 'locked'; wdNote: string;
};

/** Server-scoped identities: Owner 1 sees all, Admin 2 only its own downline (enforced in SQL). */
export const getWithdrawIdentities = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { ids: string[] }) => z.object({ ids: z.array(z.string().uuid()).max(300) }).parse(data))
  .handler(async ({ context, data }) => {
    if (!data.ids.length) return {} as Record<string, WithdrawIdentity>;
    const { data: rows, error } = await context.supabase.rpc('bix_withdraw_identities', { p_ids: data.ids });
    if (error) throw new Error('Identitas pemohon belum dapat dimuat.');
    return (rows ?? {}) as unknown as Record<string, WithdrawIdentity>;
  });

export type NetworkFinance = {
  members: number; depositsApprovedUsd: number; depositsPendingUsd: number; depositsPendingCount: number;
  withdrawsApprovedUsd: number; withdrawsPendingUsd: number; withdrawsPendingCount: number;
  stakeRealUsd: number; stakeAssistedUsd: number; leaders: number;
};
/** Financial summary scoped in SQL: Owner 1 global, Admin 2 own downline with Wallet permission. */
export const getNetworkFinance = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('bix_reviewer_finance');
    if (error) throw new Error('Ringkasan keuangan belum dapat dimuat.');
    return data as unknown as NetworkFinance;
  });

export type NetworkMember = {
  userId: string; username: string | null; fullName: string | null; whatsapp: string | null; code: string | null;
  joinedAt: string | null; sponsorUsername: string | null; sponsorCode: string | null; directCount: number;
  realStakeUsd: number; assistedStakeUsd: number; leaderStatus: string | null; supportKind: string | null;
  virtualUsd: number; ownerAccess: string;
};
export const getNetworkMembers = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { q: string }) => z.object({ q: z.string().trim().max(80) }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase.rpc('bix_reviewer_members', { p_q: data.q, p_limit: 200 });
    if (error) throw new Error('Daftar member belum dapat dimuat.');
    return (rows ?? []) as unknown as NetworkMember[];
  });
