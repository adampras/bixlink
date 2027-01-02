// Company QRIS deposit (merchant "bixlink go"): pure rules shared by the wallet, the admin queue and the server.
export const QRIS_MERCHANT = { name: 'bixlink go', nmid: 'ID1026678669908' } as const;
export const QRIS_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const QRIS_PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type QrisStatus = 'awaiting_proof' | 'pending' | 'approved' | 'rejected' | 'expired';
export type QrisVerdict = 'match' | 'check' | 'duplicate';
export type QrisRow = { id: string; amount_idr: number; rate_idr: number; amount_usdt: number; status: QrisStatus; ai_verdict: QrisVerdict | null; reference: string | null; note: string | null; created_at: string; proof_at: string | null; decided_at: string | null };
/** Where members pay: set by the admin, falls back to the official bixlink go QRIS. qr_path is a private storage path, never a link. */
export type QrisPay = { merchant: string; nmid: string; qr_path: string | null; bank_name: string | null; bank_account: string | null; bank_holder: string | null };
/** What a screen shows: the image as a short-lived link; custom means the built-in QRIS must not be shown in its place. */
export type QrisPayView = { merchant: string; nmid: string; custom: boolean; qrUrl: string | null; bankName: string | null; bankAccount: string | null; bankHolder: string | null };
export const QRIS_PAY_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export type QrisMe = { eligible: boolean; open: boolean; wd_open?: boolean; pay?: QrisPay | null; min_idr: number; max_idr: number; pending_usdt: number; rows: QrisRow[] };
/** What the reader extracted from the uploaded receipt; every field may be missing. */
export type QrisReceipt = { is_receipt: boolean; success: boolean; amount_idr: number | null; merchant: string | null; reference: string | null; paid_at: string | null };

/** USDT credited for a rupiah amount at a rate, floored to cents so a member is never credited more than was paid. */
export const qrisUsdt = (idr: number, rate: number): number => (idr > 0 && rate > 0 ? Math.floor((idr / rate) * 100) / 100 : 0);

/**
 * Automatic first reading of a receipt. 'match' only when it is a successful payment of exactly the requested
 * rupiah amount to one of the current official payees (QRIS merchant or bank account holder) with a reference
 * number; anything else needs the admin's eyes. With no payee given, the built-in "bixlink" merchant is expected.
 * The server still downgrades a reused reference to 'duplicate' and the admin always makes the final decision.
 */
const flat = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function qrisVerdict(receipt: QrisReceipt | null, expectedIdr: number, payees: (string | null | undefined)[] = []): 'match' | 'check' {
  if (!receipt || !receipt.is_receipt || !receipt.success) return 'check';
  if (receipt.amount_idr === null || Math.round(receipt.amount_idr) !== Math.round(expectedIdr)) return 'check';
  const names = payees.map(flat).filter(n => n.length >= 3);
  const printed = flat(receipt.merchant);
  if (!(names.length ? names : ['bixlink']).some(n => printed.includes(n))) return 'check';
  if ((receipt.reference ?? '').replace(/[^a-z0-9]/gi, '').length < 6) return 'check';
  return 'match';
}

export const QRIS_VERDICT_LABEL: Record<QrisVerdict, string> = { match: 'Cocok', check: 'Perlu Cek', duplicate: 'Duplikat' };
export const QRIS_STATUS_LABEL: Record<QrisStatus, string> = { awaiting_proof: 'Menunggu bukti', pending: 'Menunggu verifikasi', approved: 'Masuk saldo', rejected: 'Ditolak', expired: 'Kedaluwarsa' };
export const rupiah = (v: number) => 'Rp' + Math.round(Number(v) || 0).toLocaleString('id-ID');
