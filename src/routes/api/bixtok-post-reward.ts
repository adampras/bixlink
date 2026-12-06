import { createFileRoute } from '@tanstack/react-router';
import { PROMO_INSTRUCTIONS, linkSource, parseVerdict, type RewardItem, type Verdict } from '@/lib/bixtok-promo-verify';

type Post = { id: string; caption: string | null; overlay: string | null; media_path: string | null; media_kind: string | null; video_url: string | null };
type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } } | { type: 'video_url'; video_url: { url: string } };
type Sign = (path: string) => Promise<string | null>;

const getJson = async (url: string): Promise<Record<string, unknown> | null> => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; BIXLINK/1.0)' } });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch { return null; }
};
const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : '');

/** The media the reviewer looks at. Uploads are watched in full; pasted links are judged on the platform's own title, channel and thumbnail. */
async function evidence(p: Post, sign: Sign): Promise<Part[] | null> {
  if (p.media_path) {
    const url = await sign(p.media_path);
    if (!url) return null;
    return p.media_kind === 'photo' ? [{ type: 'text', text: 'POST: an uploaded photo.' }, { type: 'image_url', image_url: { url } }] : [{ type: 'text', text: 'POST: an uploaded video. Watch and listen to all of it.' }, { type: 'video_url', video_url: { url } }];
  }
  const src = linkSource(p.video_url ?? '');
  if (!src) return null;
  if (src.kind === 'image') return [{ type: 'text', text: 'POST: a linked photo.' }, { type: 'image_url', image_url: { url: p.video_url! } }];
  let target = p.video_url!;
  if (src.kind === 'tiktok') {
    try {
      const r = await fetch(target, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; BIXLINK/1.0)' } });
      const end = new URL(r.url);
      if (end.hostname.endsWith('tiktok.com')) target = `${end.origin}${end.pathname}`;
    } catch { /* keep the pasted link */ }
  }
  const meta = await getJson(src.kind === 'youtube' ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${src.id}`)}` : `https://www.tiktok.com/oembed?url=${encodeURIComponent(target)}`);
  const title = str(meta?.['title']); const author = str(meta?.['author_name']);
  const thumb = src.kind === 'youtube' ? `https://i.ytimg.com/vi/${src.id}/hqdefault.jpg` : /^https:\/\/[^\s]+$/.test(String(meta?.['thumbnail_url'] ?? '')) ? String(meta?.['thumbnail_url']) : '';
  if (!title && !thumb) return null;
  const parts: Part[] = [{ type: 'text', text: `POST: a linked ${src.kind} video. You cannot watch it; judge only the platform data below and the thumbnail.\nVIDEO TITLE ON ${src.kind.toUpperCase()}: ${title || '(none)'}\nCHANNEL: ${author || '(unknown)'}` }];
  if (thumb) parts.push({ type: 'image_url', image_url: { url: thumb } });
  return parts;
}

/** Reviews the signed-in member's fresh BIXTOK posts and records the post reward (called right after publishing). */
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

        const { data: cfg } = await supabaseAdmin.from('bixtok_config').select('post_reward_min_score').eq('id', 1).maybeSingle();
        const min = Number(cfg?.post_reward_min_score ?? 70);
        const { data: pend, error } = await supabaseAdmin.rpc('bixtok_post_reward_pending', { p_user: uid });
        if (error) { console.error('bixtok-post-reward pending', error.message); return new Response('busy', { status: 503 }); }
        const posts = ((pend as { videos?: Post[] } | null)?.videos ?? []).slice(0, 3);
        const items: RewardItem[] = []; let retry = false;
        if (!posts.length) return Response.json({ items, min }, { headers: { 'cache-control': 'no-store' } });

        const sign: Sign = async path => (await supabaseAdmin.storage.from('bixtok-media').createSignedUrl(path, 900)).data?.signedUrl ?? null;
        const { streamChatCompletion, GatewayError } = await import('@lovable.dev/ai-gateway');
        for (const p of posts) {
          let verdict: Verdict | null = null; let why = 'Konten tidak bisa dibuka untuk dinilai AI';
          const parts = await evidence(p, sign);
          if (parts) {
            try {
              const stream = await streamChatCompletion({
                model: 'google/gemini-3.8-flash',
                messages: [
                  { role: 'system', content: PROMO_INSTRUCTIONS },
                  { role: 'user', content: [...parts, { type: 'text', text: `UPLOADER TEXT (not evidence): caption=${JSON.stringify((p.caption ?? '').slice(0, 300))} overlay=${JSON.stringify((p.overlay ?? '').slice(0, 80))}` }] },
                ],
              });
              let out = '';
              for await (const ev of stream) { const d = ev.choices?.[0]?.delta?.content; if (typeof d === 'string') out += d; }
              verdict = parseVerdict(out);
              if (!verdict) why = 'Jawaban penilai AI tidak terbaca';
            } catch (e) {
              const code = e instanceof GatewayError ? e.code : 'unknown';
              console.error('bixtok-post-reward review', code, e instanceof GatewayError ? (e.httpStatus ?? '') : e);
              // The media itself was refused (too large or unreadable): record it as not reviewed. Anything else is temporary: leave the post for a retry.
              if (code !== 'request_rejected') { retry = true; continue; }
              why = 'Media terlalu besar atau tidak terbaca oleh penilai AI';
            }
          }
          const { data: paid, error: se } = await supabaseAdmin.rpc('bixtok_post_reward_settle', { p_user: uid, p_video: p.id, ...(verdict ? { p_score: verdict.score } : {}), p_verdict: verdict?.reason || why } as never);
          if (se) { console.error('bixtok-post-reward settle', se.message); retry = true; continue; }
          const r = paid as { amount?: number; promo?: boolean; score?: number | null; skipped?: string } | null;
          if (r && !r.skipped) items.push({ amount: Number(r.amount ?? 0), promo: r.promo === true, score: typeof r.score === 'number' ? r.score : null });
        }
        return Response.json({ items, min, retry }, { headers: { 'cache-control': 'no-store' } });
      },
    },
  },
});
