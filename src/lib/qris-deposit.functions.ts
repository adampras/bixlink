import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { qrisVerdict, rupiah, QRIS_PAY_IMAGE_MAX_BYTES, QRIS_PROOF_MAX_BYTES, QRIS_PROOF_TYPES, type QrisPay, type QrisPayView, type QrisRow } from './qris-deposit';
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
    const { data: payee } = await supabaseAdmin.from('bix_qris_control').select('merchant_name,bank_holder').eq('id', 1).maybeSingle();
    const receipt = await readQrisReceipt(new Uint8Array(await file.data.arrayBuffer()), file.data.type);
    const { data: row, error } = await supabaseAdmin.rpc('bix_qris_attach', { p_user: context.userId, p_id: data.id, p_path: data.path, p_verdict: qrisVerdict(receipt, Number(mine.amount_idr), [payee?.merchant_name, payee?.bank_holder]), p_ai: receipt ?? {} });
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

/** Current payee for the signed-in member (only while the deposit is open to them) or admin; the QR image comes as a one-hour link. */
export const getQrisPay = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<QrisPayView | null> => {
    const { data: me } = await context.supabase.rpc('bix_qris_me');
    let pay = (me as unknown as { pay?: QrisPay | null } | null)?.pay ?? null;
    if (!pay) { const { data: admin } = await context.supabase.rpc('bix_qris_admin_state'); pay = (admin as unknown as { pay?: QrisPay | null } | null)?.pay ?? null; }
    if (!pay) return null;
    let qrUrl: string | null = null;
    if (pay.qr_path) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      qrUrl = (await supabaseAdmin.storage.from(BUCKET).createSignedUrl(pay.qr_path, 3600)).data?.signedUrl ?? null;
    }
    return { merchant: pay.merchant, nmid: pay.nmid, custom: !!pay.qr_path, qrUrl, bankName: pay.bank_name, bankAccount: pay.bank_account, bankHolder: pay.bank_holder };
  });

const PAY_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const isImage = (b: Uint8Array, mime: keyof typeof PAY_EXT) => mime === 'image/jpeg' ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  : mime === 'image/png' ? b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

/** Admin replaces the QRIS image, merchant and bank account. The database checks the admin role and every field; the image is stored privately by the server. */
export const saveQrisPay = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { merchant: string; nmid: string; bank: string; account: string; holder: string; qr: 'keep' | 'default' | 'new'; image?: { mime: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string } }) => z.object({
    merchant: z.string().trim().max(40), nmid: z.string().trim().max(30), bank: z.string().trim().max(40), account: z.string().trim().max(40), holder: z.string().trim().max(60),
    qr: z.enum(['keep', 'default', 'new']), image: z.object({ mime: z.enum(QRIS_PROOF_TYPES), base64: z.string().min(100).max(2_900_000) }).optional(),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { data: admin, error: adminError } = await context.supabase.rpc('bix_qris_admin_state');
    fail(adminError);
    if (!admin) throw new Error('Akses admin dengan izin Wallet diperlukan');
    let path: string | null = data.qr === 'default' ? 'default' : null;
    if (data.qr === 'new') {
      if (!data.image) throw new Error('Pilih gambar QRIS dulu');
      let bytes: Uint8Array;
      try { bytes = Uint8Array.from(atob(data.image.base64), c => c.charCodeAt(0)); } catch { throw new Error('Gambar QRIS tidak valid'); }
      if (bytes.length > QRIS_PAY_IMAGE_MAX_BYTES || !isImage(bytes, data.image.mime)) throw new Error('Gunakan gambar JPG, PNG atau WebP maksimal 2 MB');
      path = `pay/${crypto.randomUUID()}.${PAY_EXT[data.image.mime]}`;
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const up = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: data.image.mime });
      if (up.error) throw new Error('Gambar QRIS gagal disimpan. Coba lagi.');
    }
    const { error } = await context.supabase.rpc('bix_qris_admin_set_pay', { p_merchant: data.merchant, p_nmid: data.nmid, p_qr_path: path as string, p_bank: data.bank, p_account: data.account, p_holder: data.holder });
    fail(error);
    return { ok: true };
  });
