import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { EyeOff, Flag, Heart, MessageCircle, Pin, Trash2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { REPORT_REASONS, threadComments, timeAgo, type Cmt } from '@/lib/bixtok-social';

type VideoRef = { id: string; creator_id: string | null; creator_name: string; caption: string };

/** Videos this member marked "not interested" or reported; they stay out of the member's own feed. */
export function useHiddenVideos(me: string | undefined) {
  const q = useQuery({ queryKey: ['bixtok-hidden', me], enabled: Boolean(me), staleTime: 60_000, queryFn: async () => {
    const { data } = await supabase.from('bixtok_video_flags').select('video_id').eq('user_id', me!);
    return new Set((data ?? []).map(r => r.video_id));
  } });
  return q.data ?? new Set<string>();
}

export function BixtokMoreSheet({ video, me, onClose, onNote, onHidden }: { video: VideoRef; me: string; onClose: () => void; onNote: (m: string) => void; onHidden: (v: VideoRef) => void }) {
  const qc = useQueryClient(); const [report, setReport] = useState(false); const [busy, setBusy] = useState(false);
  const flag = async (kinds: { kind: 'hide' | 'report'; reason: string }[], ok: string) => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.from('bixtok_video_flags').upsert(kinds.map(k => ({ user_id: me, video_id: video.id, kind: k.kind, reason: k.reason })), { onConflict: 'user_id,video_id,kind', ignoreDuplicates: true });
    setBusy(false);
    if (error) return onNote(`Could not save: ${error.message}`);
    onHidden(video); await qc.invalidateQueries({ queryKey: ['bixtok-hidden', me] }); onNote(ok); onClose();
  };
  return <div className="bxt-cmt-wrap" onClick={onClose}><div className="bxt-cmt bxt-more" role="dialog" aria-label="More options" onClick={e => e.stopPropagation()}>
    <header><b>{report ? 'Why are you reporting this video?' : `@${video.creator_name}`}</b><button aria-label="Close" onClick={onClose}><X size={18}/></button></header>
    {report ? <div className="bxt-more-list">{REPORT_REASONS.map(r => <button key={r} type="button" disabled={busy} onClick={() => void flag([{ kind: 'report', reason: r }, { kind: 'hide', reason: '' }], 'Report sent. This video is hidden from your feed.')}>{r}</button>)}</div>
      : <div className="bxt-more-list">
        <button type="button" disabled={busy} onClick={() => void flag([{ kind: 'hide', reason: '' }], 'Got it. You will see fewer videos like this.')}><EyeOff size={18}/> Not interested</button>
        <button type="button" className="danger" onClick={() => setReport(true)}><Flag size={18}/> Report</button>
      </div>}
  </div></div>;
}

export function BixtokCommentsSheet({ video, me, onClose, onNote }: { video: VideoRef; me: string; onClose: () => void; onNote: (m: string) => void }) {
  const qc = useQueryClient(); const key = ['bixtok-comments', video.id];
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ id: string; name: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const q = useQuery({ queryKey: key, refetchInterval: 5000, queryFn: async () => {
    const { data, error } = await supabase.from('bixtok_comments').select('id,user_id,author_name,body,created_at,parent_id,pinned').eq('video_id', video.id).order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    const rows = (data ?? []) as Cmt[]; const ids = rows.map(r => r.id);
    if (!ids.length) return { rows, counts: [], own: [] };
    const [cnt, own] = await Promise.all([supabase.rpc('bixtok_comment_like_counts', { p_ids: ids }), supabase.from('bixtok_comment_likes').select('comment_id').in('comment_id', ids).eq('user_id', me)]);
    return { rows, counts: cnt.data ?? [], own: own.data ?? [] };
  } });
  const threads = useMemo(() => threadComments(q.data?.rows ?? []), [q.data]);
  const likeCount = useMemo(() => new Map((q.data?.counts ?? []).map(l => [l.comment_id, Number(l.likes)])), [q.data]);
  const mine = useMemo(() => new Set((q.data?.own ?? []).map(l => l.comment_id)), [q.data]);
  const owner = video.creator_id === me;
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const send = async () => { const body = text.trim(); if (!body) return; setBusy(true);
    const { error } = await supabase.from('bixtok_comments').insert({ video_id: video.id, body, user_id: me, parent_id: reply?.id ?? null });
    setBusy(false); if (error) { onNote(`Comment could not be sent: ${error.message}`); return; }
    if (reply) setOpen(o => ({ ...o, [reply.id]: true })); setText(''); setReply(null); void refresh(); };
  const like = async (id: string) => {
    const { error } = mine.has(id) ? await supabase.from('bixtok_comment_likes').delete().eq('comment_id', id).eq('user_id', me) : await supabase.from('bixtok_comment_likes').insert({ comment_id: id, user_id: me });
    if (error) onNote(error.message); void refresh(); };
  const pin = async (c: Cmt) => { const { error } = await supabase.rpc('bixtok_comment_pin', { p_comment: c.id, p_on: !c.pinned }); if (error) onNote(error.message); else onNote(c.pinned ? 'Comment unpinned' : 'Comment pinned'); void refresh(); };
  const del = async (id: string) => { await supabase.from('bixtok_comments').delete().eq('id', id); void refresh(); };
  const row = (c: Cmt, root: Cmt, isReply: boolean) => <div className={`bxt-cmt-row${isReply ? ' reply' : ''}`} key={c.id}>
    <span>{c.author_name.slice(0, 1).toUpperCase()}</span>
    <div>
      <b>@{c.author_name}{c.user_id === video.creator_id && <i>Creator</i>}{c.pinned && <i className="pin"><Pin size={10}/> Pinned</i>}</b>
      <p>{c.body}</p>
      <div className="bxt-cmt-act"><small>{timeAgo(c.created_at)}</small>
        <button type="button" onClick={() => setReply({ id: root.id, name: c.author_name })}>Reply</button>
        {owner && !isReply && <button type="button" onClick={() => void pin(c)}>{c.pinned ? 'Unpin' : 'Pin'}</button>}
        {c.user_id === me && <button type="button" aria-label="Delete comment" onClick={() => void del(c.id)}><Trash2 size={13}/></button>}
      </div>
    </div>
    <button type="button" aria-label={mine.has(c.id) ? 'Unlike comment' : 'Like comment'} aria-pressed={mine.has(c.id)} className={`bxt-cmt-like${mine.has(c.id) ? ' on' : ''}`} onClick={() => void like(c.id)}><Heart size={16} fill={mine.has(c.id) ? 'currentColor' : 'none'}/><small>{likeCount.get(c.id) ?? 0}</small></button>
  </div>;
  return <div className="bxt-cmt-wrap" onClick={onClose}><div className="bxt-cmt bxt-cmt-v2" role="dialog" aria-label="Comments" onClick={e => e.stopPropagation()}>
    <header><b>{q.data?.rows.length ?? 0} comments</b>{video.creator_id && video.creator_id !== me && <Link to="/call" search={{ chat: video.creator_id } as never} className="bxt-dm" onClick={onClose}><MessageCircle size={14}/> Chat @{video.creator_name}</Link>}<button aria-label="Close comments" onClick={onClose}><X size={18}/></button></header>
    <ul>{q.isLoading ? <li className="muted">Loading…</li> : !threads.length ? <li className="muted">No comments yet. Be the first!</li> : threads.map(t => <li key={t.id} className="bxt-thread">
      {row(t, t, false)}
      {t.replies.length > 0 && <button type="button" className="bxt-cmt-more" aria-expanded={!!open[t.id]} onClick={() => setOpen(o => ({ ...o, [t.id]: !o[t.id] }))}>{open[t.id] ? 'Hide replies' : `View ${t.replies.length} ${t.replies.length === 1 ? 'reply' : 'replies'}`}</button>}
      {open[t.id] && t.replies.map(r => row(r, t, true))}
    </li>)}</ul>
    {reply && <p className="bxt-cmt-replying">Replying to @{reply.name}<button type="button" aria-label="Cancel reply" onClick={() => setReply(null)}><X size={14}/></button></p>}
    <form onSubmit={e => { e.preventDefault(); void send(); }}><input value={text} maxLength={300} onChange={e => setText(e.target.value)} placeholder={reply ? `Reply to @${reply.name}…` : 'Add a comment…'}/><button disabled={busy || !text.trim()}>Send</button></form>
  </div></div>;
}

/** Hashtag page header (while a tag is open) or the trending hashtags strip. */
export function BixtokTagBar({ tag, count, trending, onTag }: { tag: string; count: number; trending: { tag: string; count: number }[]; onTag: (t: string) => void }) {
  if (tag) return <div className="bxt-tagbar on"><b>{tag}</b><small>{count} {count === 1 ? 'video' : 'videos'}</small><button type="button" aria-label="Close hashtag" onClick={() => onTag('')}><X size={15}/></button></div>;
  if (!trending.length) return null;
  return <div className="bxt-tagbar" aria-label="Trending hashtags"><span>🔥</span>{trending.map(t => <button type="button" key={t.tag} onClick={() => onTag(t.tag)}>{t.tag}</button>)}</div>;
}
