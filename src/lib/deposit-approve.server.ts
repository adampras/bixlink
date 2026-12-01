// Server-only: the single rule for approving a pending deposit that carries a TxID.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { verifyUsdtDeposit, type DepositNetwork } from './deposit.server';

type Admin = SupabaseClient<Database>;
export type ApprovalPatch = { amount_usd?: number; net_usd?: number; verified_at?: string; note?: string };

/**
 * Extra fields to save when approving. A deposit with a TxID is re-checked on the blockchain and credited with the
 * on-chain amount; when that check fails this throws, so nobody can approve it by hand. Other rows return {}.
 */
export async function onChainApprovalPatch(admin: Admin, id: string): Promise<ApprovalPatch> {
  const { data: tx, error } = await admin.from('wallet_transactions').select('type,tx_hash,network,address,note,verified_at').eq('id', id).maybeSingle();
  if (error) throw new Error('Could not read this transaction.');
  if (!tx || tx.type !== 'deposit' || tx.verified_at) return {};
  if (!tx.tx_hash) {
    // Reported transfer without a TxID: manual approval only while Owner 1 has opened the switch (the database enforces it too).
    if (!(await manualApprovalOpen(admin))) throw new Error('Persetujuan manual tanpa TxID sedang dikunci. Deposit hanya disetujui dengan TxID sah — tautkan TxID lewat On-chain Check.');
    return {};
  }
  if (!tx.network || !tx.address) throw new Error('Tidak bisa disetujui: TxID ini tidak punya wallet tujuan untuk dicek di blockchain. Silakan tolak.');
  const r = await verifyUsdtDeposit(tx.network as DepositNetwork, tx.tx_hash, tx.address, /USDC/.test(tx.note ?? '') ? 'USDC' : 'USDT');
  if (!r.ok) throw new Error(`Tidak bisa disetujui — cek blockchain gagal: ${r.reason}`);
  if (r.amount < 1) throw new Error('Tidak bisa disetujui: dana di blockchain kurang dari 1 USD.');
  const amount = Math.floor(r.amount * 100) / 100;
  return { amount_usd: amount, net_usd: amount, verified_at: new Date().toISOString(), note: `${tx.note ? `${tx.note} · ` : ''}On-chain verified at review` };
}

export const MANUAL_APPROVE_KEY = 'deposit_manual_approve';

/** Missing setting = locked. */
export async function manualApprovalOpen(admin: Admin): Promise<boolean> {
  const { data } = await admin.from('app_settings').select('value').eq('key', MANUAL_APPROVE_KEY).maybeSingle();
  return (data?.value as { enabled?: boolean } | null)?.enabled === true;
}
