import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';

/** Verifies the private consortium PIN server-side and only when the owner switch is ON. */
export const unlockConsortium = createServerFn({ method: 'POST' })
  .inputValidator((i) => z.object({ pin: z.string().min(4).max(12) }).parse(i))
  .handler(async ({ data }) => {
    const sb = createClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!, { auth: { persistSession: false } });
    const { data: row } = await sb.from('app_settings').select('value').eq('key', 'readiness').maybeSingle();
    const value = (row?.value ?? {}) as { consortiumVaultEnabled?: boolean };
    if (!value.consortiumVaultEnabled) return { ok: false, reason: 'closed' as const };
    // No built-in PIN: the desk stays closed until the owner stores CONSORTIUM_PIN as a secret.
    const pin = process.env['CONSORTIUM_PIN'];
    if (!pin || pin.length < 4) return { ok: false, reason: 'closed' as const };
    return data.pin === pin ? { ok: true as const } : { ok: false, reason: 'pin' as const };
  });
