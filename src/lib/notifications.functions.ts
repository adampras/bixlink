import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** The signed-in member's own latest BIX and USDT transfers, for the bell. Read-only. */
export const getMyTransferFeed = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const mine = `sender_id.eq.${context.userId},recipient_id.eq.${context.userId}`;
  const [bix, usdt] = await Promise.all([
    context.supabase.from('bix_transfers').select('id,sender_id,sender_code,recipient_code,amount_bix,status,created_at,reversed_at').or(mine).order('created_at', { ascending: false }).limit(20),
    context.supabase.from('bix_usdt_member_transfers').select('id,sender_id,sender_code,recipient_code,amount_usd,created_at').or(mine).order('created_at', { ascending: false }).limit(20),
  ]);
  if (bix.error || usdt.error) throw new Error('Unable to load transfer notifications. Please retry.');
  return { bix: bix.data ?? [], usdt: usdt.data ?? [] };
});
