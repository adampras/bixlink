// Server-only: shared TxID screening for every member path that submits a deposit TxID.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { depositFreezeUntil, findLookalike, LOOKALIKE_WINDOW_MS, type DepositAttempt, type KnownHash } from './txhash-guard';

type Admin = SupabaseClient<Database>;
export type GuardResult = { ok: true } | { ok: false; reason: string };
type HashTable = 'wallet_transactions' | 'deposit_intents' | 'bix_fleet_orders';

async function othersHashes(admin: Admin, table: HashTable, userId: string): Promise<KnownHash[]> {
  const out: KnownHash[] = [];
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await admin.from(table).select('tx_hash,user_id').not('tx_hash', 'is', null).neq('user_id', userId).order('created_at').range(from, from + 999);
    if (error) throw new Error('Could not check this TxID right now. Please try again.');
    for (const r of data ?? []) if (r.tx_hash) out.push({ hash: r.tx_hash, userId: r.user_id });
    if ((data?.length ?? 0) < 1000) break;
  }
  return out;
}

/** Blocks paused accounts and TxIDs disguised from another account's TxID; records the attempt for Owner 1. */
export async function guardTxHash(admin: Admin, userId: string, hash: string): Promise<GuardResult> {
  const now = Date.now();
  const { data: rows, error } = await admin.from('bix_deposit_fraud_attempts').select('kind,created_at').eq('user_id', userId).gte('created_at', new Date(now - LOOKALIKE_WINDOW_MS).toISOString()).limit(200);
  if (error) throw new Error('Could not check this TxID right now. Please try again.');
  const attempts: DepositAttempt[] = (rows ?? []).map(r => ({ kind: r.kind as DepositAttempt['kind'], at: new Date(r.created_at).getTime() }));
  const until = depositFreezeUntil(attempts, now);
  if (until) return { ok: false, reason: `TxID submission is paused for this account after repeated invalid TxIDs. Try again in ${Math.ceil((until - now) / 60_000)} minutes.` };
  const known = (await Promise.all((['wallet_transactions', 'deposit_intents', 'bix_fleet_orders'] as const).map(t => othersHashes(admin, t, userId)))).flat();
  const match = findLookalike(hash, known, userId);
  if (!match) return { ok: true };
  await admin.from('bix_deposit_fraud_attempts').insert({ user_id: userId, tx_hash: hash, kind: 'lookalike', matched_hash: match.hash, matched_user: match.userId });
  return { ok: false, reason: 'TxID rejected: it imitates a transaction that belongs to another account. This attempt has been recorded.' };
}

/** A TxID that does not exist on the blockchain never enters the review queue; it is only counted. */
export async function recordMissingTxHash(admin: Admin, userId: string, hash: string) {
  await admin.from('bix_deposit_fraud_attempts').insert({ user_id: userId, tx_hash: hash, kind: 'not_found' });
}
