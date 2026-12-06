import { createFileRoute } from '@tanstack/react-router';
import type { RewardItem } from '@/lib/bixtok-promo-verify';

/** Pays the Admin 1-configured ordinary upload reward without AI or media requests. */
export const Route = createFileRoute('/api/bixtok-post-reward')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
        if (!token) return new Response('Sign in required.', { status: 401 });
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        const { data: u } = await supabaseAdmin.auth.getUser(token);
        const uid = u?.user?.id;
        if (!uid) return new Response('Invalid session.', { status: 401 });

        const { data: pend, error } = await supabaseAdmin.rpc('bixtok_post_reward_pending', { p_user: uid });
        if (error) return new Response('busy', { status: 503 });
        const posts = ((pend as { videos?: { id: string }[] } | null)?.videos ?? []).slice(0, 3);
        const items: RewardItem[] = [];
        let retry = false;
        for (const p of posts) {
          // No score: SQL selects the owner's ordinary upload amount, never the promo amount.
          const { data: paid, error: se } = await supabaseAdmin.rpc('bixtok_post_reward_settle', {
            p_user: uid, p_video: p.id, p_score: null, p_verdict: 'Hadiah unggah sesuai pengaturan Admin 1',
          } as never);
          if (se) { retry = true; continue; }
          const r = paid as { amount?: number; skipped?: string } | null;
          if (r && !r.skipped) items.push({ amount: Number(r.amount ?? 0), promo: false, score: null });
        }
        return Response.json({ items, retry }, { headers: { 'cache-control': 'no-store' } });
      },
    },
  },
});
