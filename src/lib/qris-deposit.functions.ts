import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { qrisVerdict, rupiah, QRIS_PROOF_MAX_BYTES, QRIS_PROOF_TYPES, type QrisRow } from './qris-deposit';
import { idrPayout } from './admin-operations';
import { readQrisReceipt, usdIdrRate } from './qris-deposit.server';

const BUCKET = 'bix-qris-proofs';
const fail = (e: { message?: string } | null) => { if (e) throw new Error(e.message || 'Permintaan gagal'); };

/** Live rate for the estimate shown before a deposit is created. */
export const getQrisRate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async () => ({ rate: await usdIdrRate() }));

/** Creates the deposit at the rate the server reads now; the member's browser never supplies a rate. */
export const createQrisDeposit = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { idr: number }) => z.object({ idr: z.number().int().positive().max(1_000_000_000) }).parse(d))
  .handler(async ({ context, data }) => {
    const rate = await usdIdrRate();
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: row, error } = await supabaseAdmin.rpc('bix_qris_create', { p_user: context.userId, p_idr: data.idr, p_rate: rate });
    fail(error);
    return row as unknown as QrisRow;
  });

/** Reads the uploaded receipt automatically and files the deposit for the admin; nothing is credited here. */
export const submitQrisProof = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; path: string }) => z.object({ id: z.string().uuid(), path: z.string().min(10).max(200).regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/) }).parse(d))
  .handler(async ({ context, data }) => {
    if (!data.path.startsWith(`${context.userId}/${data.id}.`)) throw new Error('Bukti transfer tidak valid');
    const { data: mine, error: findError } = await context.supabase.from('bix_qris_deposits').select('id,amount_idr,status').eq('id', data.id).maybeSingle();
    fail(findError);
    if (!mine || mine.status !== 'awaiting_proof') throw new Error('Deposit QRIS tidak ditemukan atau sudah diproses');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const file = await supabaseAdmin.storage.from(BUCKET).download(data.path);
    if (file.error || !file.data) throw new Error('Bukti transfer belum terunggah. Coba unggah lagi.');
    if (file.data.size > QRIS_PROOF_MAX_BYTES || !(QRIS_PROOF_TYPES as readonly string[]).includes(file.data.type)) throw new Error('Gunakan foto JPG, PNG atau WebP maksimal 5 MB');
    const receipt = await readQrisReceipt(new Uint8Array(await file.data.arrayBuffer()), file.data.type);
    const { data: row, error } = await supabaseAdmin.rpc('bix_qris_attach', { p_user: context.userId, p_id: data.id, p_path: data.path, p_verdict: qrisVerdict(receipt, Number(mine.amount_idr)), p_ai: receipt ?? {} });
    fail(error);
    return row as unknown as QrisRow;
  });

export type QrisQueueRow = QrisRow & { username: string | null; code: string | null; proof_url: string | null; ai_data: { amount_idr?: number | null; merchant?: string | null; reference?: string | null; paid_at?: string | null } | null };

/** Admin queue with short-lived links to the private receipt photos; the database decides who is an admin. */
export const listQrisQueue = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { status: 'pending' | 'approved' | 'rejected' }) => z.object({ status: z.enum(['pending', 'approved', 'rejected']) }).parse(d))
  .handler(async ({ context, data }): Promise<QrisQueueRow[]> => {
    const { data: rows, error } = await context.supabase.rpc('bix_qris_queue', { p_status: data.status });
    fail(error);
    const list = (Array.isArray(rows) ? rows : []) as unknown as (Omit<QrisQueueRow, 'proof_url'> & { proof_path: string | null })[];
    const paths = list.map(r => r.proof_path).filter((p): p is string => !!p);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const signed = paths.length ? (await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, 600)).data ?? [] : [];
    const url = new Map(signed.map(s => [s.path, s.signedUrl]));
    return list.map(({ proof_path, ...r }) => ({ ...r, proof_url: proof_path ? url.get(proof_path) ?? null : null }));
  });

/** Rupiah withdrawal to a bank account: the database applies every existing withdrawal rule and hold; the server records the rate and the rupiah to transfer. */
export const requestIdrWithdraw = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { amount: number; bank: string; account: string; holder: string }) => z.object({ amount: z.number().min(10).max(10000), bank: z.string().trim().min(2).max(40), account: z.string().trim().min(5).max(40), holder: z.string().trim().min(3).max(60) }).parse(d))
  .handler(async ({ context, data }) => {
    const rate = await usdIdrRate();
    const { data: id, error } = await context.supabase.rpc('bix_idr_withdraw_request', { p_amount: data.amount, p_bank: data.bank, p_account: data.account, p_holder: data.holder });
    fail(error);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const own = supabaseAdmin.from('wallet_transactions');
    const { data: row } = await own.select('net_usd').eq('id', id as string).eq('user_id', context.userId).maybeSingle();
    const idr = idrPayout(Number(row?.net_usd ?? 0), rate);
    const { error: noteError } = await supabaseAdmin.from('wallet_transactions').update({ note: `Kurs ${rupiah(rate)} / USDT · transfer ${rupiah(idr)}` })
      .eq('id', id as string).eq('user_id', context.userId).eq('type', 'withdraw').eq('status', 'pending').eq('network', 'IDR-BANK');
    if (noteError) console.error('idr withdraw note', noteError.message);
    try { const { dispatchWalletAlerts } = await import('@/lib/notify.server'); await dispatchWalletAlerts(supabaseAdmin); } catch (e) { console.error('notify', e instanceof Error ? e.message : 'failed'); }
    return { id: id as string, rate, idr };
  });
