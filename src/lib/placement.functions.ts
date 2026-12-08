import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { hasVerifiedEmail } from '@/lib/wallet-login';

/**
 * A verified member registers a new member placed under themselves or one of their own downlines (Model A).
 * The new account is never pre-confirmed: its owner must open the confirmation email, exactly like public sign-up.
 */
export const registerPlacedMember = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: { placementId: string; email: string; password: string; fullName: string; username: string }) => z.object({
    placementId: z.string().uuid(),
    email: z.string().trim().email().max(160),
    password: z.string().min(8).max(200).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/).regex(/[^A-Za-z0-9]/),
    fullName: z.string().trim().min(2).max(80),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,24}$/),
  }).parse(d))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: me } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const caller = me.user ? { ...(me.user.email ? { email: me.user.email } : {}), ...(me.user.email_confirmed_at ? { email_confirmed_at: me.user.email_confirmed_at } : {}) } : null;
    if (!hasVerifiedEmail(caller)) throw new Error('Verify your own email before registering members');
    const { inDownline, provisionMember } = await import('./member-account.server');
    if (!(await inDownline(supabaseAdmin, context.userId, data.placementId))) throw new Error('Placement must be within your network');
    const { data: free } = await supabaseAdmin.rpc('bix_username_available', { p_username: data.username });
    if (!free) throw new Error('Username is already taken');
    const email = data.email.toLowerCase();
    const { data: u, error } = await supabaseAdmin.auth.admin.createUser({ email, password: data.password, email_confirm: false, user_metadata: { full_name: data.fullName, username: data.username } });
    if (error) throw new Error(error.message);
    const newId = u.user?.id;
    if (newId) await provisionMember(supabaseAdmin, newId, data.fullName, data.username, data.placementId);
    // Send the same confirmation email public sign-up sends; the member can also request it again from the sign-in page.
    let emailSent = false;
    try {
      const { getRequest } = await import('@tanstack/react-start/server');
      const origin = new URL(getRequest().url).origin;
      const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
      const pub = createClient(process.env['SUPABASE_URL']!, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          if (key.startsWith('sb_') && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
          headers.set('apikey', key);
          return fetch(input, { ...init, headers });
        } },
      });
      const sent = await pub.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${origin}/auth?verified=1` } });
      emailSent = !sent.error;
    } catch (e) { console.error('placement confirmation email', e instanceof Error ? e.message : e); }
    return { ok: true, emailSent };
  });
