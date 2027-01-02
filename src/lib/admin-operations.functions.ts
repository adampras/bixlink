import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { reviewerLeaderSchema, type DepositSnapshot, type MemberFilter, type MemberKind, type WithdrawSnapshot } from '@/lib/admin-operations';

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
  depositsApprovedCount: number; withdrawsApprovedCount: number; withdrawsPaidUsd: number; withdrawsRejectedCount: number; idrWithdrawsApprovedUsd: number;
  qrisApprovedUsd: number; qrisApprovedCount: number; qrisPendingUsd: number; qrisPendingCount: number;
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
  realDepositUsd: number; depositCount: number; lastDepositAt: string | null; loanUsd: number; kind: MemberKind;
  archived: boolean; archivedAt: string | null;
};
export type NetworkMemberList = { counts: Record<MemberFilter, number>; rows: NetworkMember[] };
export const getNetworkMembers = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { q: string; kind: MemberFilter }) => z.object({ q: z.string().trim().max(80), kind: z.enum(['all', 'real', 'loan', 'mixed', 'none', 'archived']) }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: list, error } = await context.supabase.rpc('bix_reviewer_members', { p_q: data.q, p_limit: 200, p_kind: data.kind });
    if (error) throw new Error('Daftar member belum dapat dimuat.');
    return list as unknown as NetworkMemberList;
  });

/** Pending deposits (crypto and QRIS) of the network the server scopes to this admin. */
export const getPendingDepositAlerts = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('bix_pending_deposit_alerts');
    if (error) throw new Error('Deposit masuk belum dapat dimuat.');
    return data as unknown as DepositSnapshot;
  });

export type DepositFraudAttempt = { id: string; createdAt: string; kind: 'lookalike' | 'not_found'; txHash: string; matchedHash: string | null; username: string; fullName: string; matchedUsername: string | null };

/** Owner 1 only (RLS): recent TxIDs refused as disguised or missing from the blockchain. */
export const getDepositFraudAttempts = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: owner } = await context.supabase.rpc('bix_is_owner1');
    if (owner !== true) throw new Error('Owner 1 access required');
    const { data: rows, error } = await context.supabase.from('bix_deposit_fraud_attempts').select('id,user_id,tx_hash,kind,matched_hash,matched_user,created_at').order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error('Catatan TxID mencurigakan belum dapat dimuat.');
    const ids = [...new Set((rows ?? []).flatMap(r => (r.matched_user ? [r.user_id, r.matched_user] : [r.user_id])))];
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: people } = ids.length ? await supabaseAdmin.from('profiles').select('user_id,username,full_name').in('user_id', ids) : { data: [] };
    const who = new Map((people ?? []).map(p => [p.user_id, p]));
    return (rows ?? []).map((r): DepositFraudAttempt => ({
      id: r.id, createdAt: r.created_at, kind: r.kind === 'lookalike' ? 'lookalike' : 'not_found', txHash: r.tx_hash, matchedHash: r.matched_hash,
      username: who.get(r.user_id)?.username ?? '—', fullName: who.get(r.user_id)?.full_name ?? '',
      matchedUsername: r.matched_user ? who.get(r.matched_user)?.username ?? null : null,
    }));
  });

/** Owner 1 switch: may reported deposits without a TxID be approved by hand? Locked unless explicitly opened. */
export const getManualDepositApproval = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: owner } = await context.supabase.rpc('bix_is_owner1');
    if (owner !== true) throw new Error('Owner 1 access required');
    const { data } = await context.supabase.from('app_settings').select('value').eq('key', 'deposit_manual_approve').maybeSingle();
    return { open: (data?.value as { enabled?: boolean } | null)?.enabled === true };
  });

export const setManualDepositApproval = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { open: boolean }) => z.object({ open: z.boolean() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: owner } = await context.supabase.rpc('bix_is_owner1');
    if (owner !== true) throw new Error('Owner 1 access required');
    const { error } = await context.supabase.from('app_settings').upsert({ key: 'deposit_manual_approve', value: { enabled: data.open } });
    if (error) throw new Error('Saklar belum dapat disimpan.');
    return { open: data.open };
  });

export type BonusQueueBucket = { days: number; n: number; usd: number; users: number; n_idle: number; usd_idle: number; users_idle: number };
export type BonusQueueStats = {
  total: { n: number; usd: number; users: number; oldest: string | null };
  buckets: BonusQueueBucket[];
  archive: { n: number; usd: number; users: number; last_at: string | null };
};

/** Owner 1 only (checked again inside each RPC): the held assistance-bonus queue and its archive. */
export const getBonusQueueStats = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('bix_bonus_queue_stats');
    if (error) throw new Error(error.message.includes('Owner 1') ? 'Hanya Owner 1 yang dapat membuka antrean bonus.' : 'Antrean bonus belum dapat dimuat.');
    return data as unknown as BonusQueueStats;
  });

export const archiveBonusQueue = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { days: number; idleOnly: boolean }) => z.object({ days: z.union([z.literal(7), z.literal(14), z.literal(30)]), idleOnly: z.boolean() }).parse(data))
  .handler(async ({ context, data }) => {
    const { data: res, error } = await context.supabase.rpc('bix_bonus_queue_archive', { p_days: data.days, p_idle_only: data.idleOnly });
    if (error) throw new Error(error.message.includes('Owner 1') ? 'Hanya Owner 1 yang dapat mengarsipkan antrean bonus.' : 'Antrean bonus belum dapat diarsipkan.');
    return res as unknown as { n: number; usd: number };
  });

export const restoreBonusQueue = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: res, error } = await context.supabase.rpc('bix_bonus_queue_restore');
    if (error) throw new Error(error.message.includes('Owner 1') ? 'Hanya Owner 1 yang dapat memulihkan arsip bonus.' : 'Arsip bonus belum dapat dipulihkan.');
    return res as unknown as { n: number; usd: number };
  });
