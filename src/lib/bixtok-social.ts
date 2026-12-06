/** Pure BIXTOK comment-thread, hashtag and feedback helpers. */
import { tagsOf } from '@/lib/bixtok-foryou';

export type Cmt = { id: string; user_id: string; author_name: string; body: string; created_at: string; parent_id: string | null; pinned: boolean };
export type Thread = Cmt & { replies: Cmt[] };

/** Pinned comment first, then newest; replies sit under their comment, oldest first. */
export function threadComments(rows: Cmt[]): Thread[] {
  const roots = new Map<string, Thread>();
  for (const r of rows) if (!r.parent_id) roots.set(r.id, { ...r, replies: [] });
  for (const r of rows) if (r.parent_id) roots.get(r.parent_id)?.replies.push(r);
  const out = [...roots.values()];
  for (const t of out) t.replies.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at));
}

/** Hashtags used by the most videos, ties broken by likes. */
export function trendingTags(videos: { caption: string; likes: number }[], limit = 8): { tag: string; count: number }[] {
  const m = new Map<string, { count: number; likes: number }>();
  for (const v of videos) for (const t of new Set(tagsOf(v.caption))) { const c = m.get(t) ?? { count: 0, likes: 0 }; c.count++; c.likes += Number(v.likes) || 0; m.set(t, c); }
  return [...m.entries()].sort((a, b) => b[1].count - a[1].count || b[1].likes - a[1].likes || a[0].localeCompare(b[0])).slice(0, limit).map(([tag, c]) => ({ tag, count: c.count }));
}

/** A video belongs to a hashtag page only on an exact tag match (#bix must not open #bixlink). */
export const hasTag = (caption: string, tag: string) => tagsOf(caption).includes(tag.toLowerCase());

/** Splits a caption into plain text and tappable hashtags. */
export function captionParts(text: string): { text: string; tag?: string }[] {
  const out: { text: string; tag?: string }[] = []; let last = 0;
  for (const m of text.matchAll(/#[\p{L}\d_]+/gu)) {
    const i = m.index ?? 0; if (i > last) out.push({ text: text.slice(last, i) });
    out.push({ text: m[0], tag: m[0].toLowerCase() }); last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const REPORT_REASONS = ['Spam or misleading', 'Scam or fraud', 'Violence or dangerous acts', 'Nudity or sexual content', 'Hate or harassment', 'Other'] as const;

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'now'; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`; return `${Math.floor(s / 604800)}w`;
}
