import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Download, Eye, MessageCircle, MoreHorizontal, Plus, Share2, Trash2, Type, Video as VideoIcon, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { BixAvatar, useSignedUrl } from '@/components/BixAvatar';
import { invalidateCard, saveStatus } from '@/lib/bix-avatar';
import { Link } from '@tanstack/react-router';
import { compressImage } from '@/lib/bix-image';

export type Story = { id: string; kind: 'text' | 'photo' | 'video'; media_path: string | null; caption: string | null; bg: string; created_at: string; viewed: boolean; views?: number | null };
export type StoryGroup = { user_id: string; name: string; avatar_path: string | null; mine: boolean; unseen: boolean; stories: Story[] };

const BGS = [['gold', 'Emas'], ['violet', 'Ungu'], ['emerald', 'Zamrud'], ['obsidian', 'Obsidian'], ['ruby', 'Ruby']] as const;
const PHOTO_MS = 6000;
const ago = (iso: string) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m} mnt lalu` : `${Math.floor(m / 60)} hours ago`; };

export function useStoryFeed(me: string) {
  const [groups, setGroups] = useState<StoryGroup[] | null>(null);
  const load = useCallback(async () => { const { data } = await supabase.rpc('bix_story_feed' as never); setGroups((data as StoryGroup[] | null) ?? []); }, []);
  useEffect(() => { if (!me) return; void load(); const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [me, load]);
  return { groups, reload: load };
}

/** WhatsApp-style story strip at the top of BIX CHAT. */
export function StoryBar({ me, myName, list: asList }: { me: string; myName: string; list?: boolean }) {
  const { groups, reload } = useStoryFeed(me);
  const [view, setView] = useState<number | null>(null);
  const [compose, setCompose] = useState<false | 'text' | 'photo'>(false);
  const list = groups ?? [];
  const mineIdx = list.findIndex(g => g.mine);
  const others = list.filter(g => !g.mine);
  const portals = <>
    {view !== null && list[view] && createPortal(<StoryViewer me={me} groups={list} start={view} onClose={() => { setView(null); void reload(); }} onDeleted={() => void reload()}/>, document.body)}
    {compose && createPortal(<StoryComposer me={me} start={compose} onClose={() => setCompose(false)} onPosted={() => { setCompose(false); void reload(); invalidateCard(me); }}/>, document.body)}
  </>;
  if (asList) return <section className="bx-upd" aria-label="Status">
    <h3>Status</h3>
    <button type="button" className="bx-upd-row" onClick={() => mineIdx >= 0 ? setView(mineIdx) : setCompose('text')}>
      <span className="bx-upd-me"><BixAvatar userId={me} name={myName} className="bx-story-ava" story={mineIdx >= 0 ? 'seen' : null}/><i onClick={e => { e.stopPropagation(); setCompose('text'); }}><Plus size={13}/></i></span>
      <span><b>{mineIdx >= 0 ? 'Status saya' : 'Add Status'}</b><small>{mineIdx >= 0 ? `${list[mineIdx]?.stories.length ?? 0} updates · tap to view` : 'Will disappear after 24 hours'}</small></span>
    </button>
    <p className="bx-upd-label">Recent updates</p>
    {groups === null ? <p className="bx-stories-empty">Loading…</p> : others.length === 0 ? <p className="bx-stories-empty">Status from chat contacts, network team, and mutual followers will appear here for 24 hours.</p>
      : others.map(g => { const i = list.indexOf(g); const last = g.stories[g.stories.length - 1]; return <button key={g.user_id} type="button" className="bx-upd-row" onClick={() => setView(i)}>
        <BixAvatar userId={g.user_id} path={g.avatar_path} name={g.name} className="bx-story-ava" story={g.unseen ? 'new' : 'seen'}/>
        <span><b>@{g.name}</b><small>{last ? ago(last.created_at) : ''}</small></span></button>; })}
    <div className="bx-upd-fabs"><button type="button" aria-label="Status teks" className="is-pen" onClick={() => setCompose('text')}><Type size={18}/></button><button type="button" aria-label="Photo or video status" onClick={() => setCompose('photo')}><Camera size={22}/></button></div>
    {portals}
  </section>;
  return <section className="bx-stories" aria-label="24-hour Story">
    <div className="bx-stories-row">
      <div className="bx-story-me">
        <button type="button" className="bx-story-item" onClick={() => mineIdx >= 0 ? setView(mineIdx) : setCompose('text')}>
          <BixAvatar userId={me} name={myName} className="bx-story-ava" story={mineIdx >= 0 ? 'seen' : null}/>
          <small>Story saya</small>
        </button>
        <button type="button" className="bx-story-add" aria-label="Buat story" onClick={() => setCompose('text')}><Plus size={13}/></button>
      </div>
      {others.map(g => { const i = list.indexOf(g); return <button key={g.user_id} type="button" className="bx-story-item" onClick={() => setView(i)}>
        <BixAvatar userId={g.user_id} path={g.avatar_path} name={g.name} className="bx-story-ava" story={g.unseen ? 'new' : 'seen'}/>
        <small>@{g.name}</small>
      </button>; })}
      {groups && others.length === 0 && <p className="bx-stories-empty">Stories from chat contacts, network team, and mutual followers will appear here for 24 hours.</p>}
    </div>
    {portals}
  </section>;
}

function StoryMedia({ s, onReady, onEnded, paused }: { s: Story; onReady: (ms: number) => void; onEnded: () => void; paused: boolean }) {
  const url = useSignedUrl('bix-stories', s.media_path);
  const vref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (s.kind === 'text') onReady(PHOTO_MS); }, [s.id, s.kind, onReady]);
  useEffect(() => { const v = vref.current; if (!v) return; if (paused) v.pause(); else void v.play().catch(() => {}); }, [paused, url]);
  if (s.kind === 'text') return <div className={`bx-sv-text is-${s.bg}`}><p>{s.caption}</p></div>;
  if (!url) return <div className="bx-sv-wait">Loading…</div>;
  if (s.kind === 'photo') return <img className="bx-sv-media" src={url} alt="Story" onLoad={() => onReady(PHOTO_MS)}/>;
  return <video ref={vref} className="bx-sv-media" src={url} playsInline autoPlay onLoadedMetadata={e => onReady(Math.min(30, e.currentTarget.duration || 15) * 1000)} onEnded={onEnded}/>;
}

export function StoryViewer({ me, groups, start, onClose, onDeleted }: { me: string; groups: StoryGroup[]; start: number; onClose: () => void; onDeleted: () => void }) {
  const [gi, setGi] = useState(start);
  const g = groups[gi];
  const firstUnseen = (x?: StoryGroup) => Math.max(0, x ? x.stories.findIndex(s => !s.viewed && !x.mine) : 0);
  const [si, setSi] = useState(() => firstUnseen(groups[start]));
  const [dur, setDur] = useState(0);
  const [paused, setPaused] = useState(false);
  const [prog, setProg] = useState(0);
  const [viewers, setViewers] = useState<{ user_id: string; name: string; avatar_path: string | null; at: string; reaction?: string | null }[] | null>(null);
  const [replies, setReplies] = useState<{ id: string; user_id: string; name: string; avatar_path: string | null; body: string; at: string }[]>([]);
  const [act, setAct] = useState<'views' | 'reacts' | 'replies'>('views');
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState(false);
  const s = g?.stories[si];

  const next = useCallback(() => {
    if (!g) return onClose();
    if (si < g.stories.length - 1) { setSi(si + 1); return; }
    if (gi < groups.length - 1) { setGi(gi + 1); setSi(firstUnseen(groups[gi + 1])); return; }
    onClose();
  }, [g, si, gi, groups, onClose]);
  const prev = () => { if (si > 0) setSi(si - 1); else if (gi > 0) { setGi(gi - 1); setSi(0); } };

  useEffect(() => { setDur(0); setProg(0); setViewers(null); if (s && !g.mine && !s.viewed) void supabase.rpc('bix_story_mark_view' as never, { p_id: s.id } as never).then(() => {}); }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dur || paused || viewers) return;
    const t0 = Date.now() - prog * dur;
    const id = setInterval(() => { const p = (Date.now() - t0) / dur; if (p >= 1) { clearInterval(id); next(); } else setProg(p); }, 60);
    return () => clearInterval(id);
  }, [dur, paused, viewers, next]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); });
  const onReady = useCallback((ms: number) => setDur(ms), []);
  if (!g || !s) return null;

  const del = async () => {
    const { data, error } = await supabase.rpc('bix_story_delete' as never, { p_id: s.id } as never);
    if (error) { setNote(error.message); return; }
    const p = data as string | null; if (p) void supabase.storage.from('bix-stories').remove([p]);
    onDeleted(); onClose();
  };
  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(''), 2500); };
  const saveMedia = async () => {
    try {
      const { data, error } = await supabase.storage.from('bix-stories').download(s.media_path!);
      if (error || !data) throw new Error('Gagal menyimpan');
      const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = s.media_path!.split('/').pop() || 'story';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); flash('Story disimpan ke perangkat');
    } catch (e) { flash(e instanceof Error ? e.message : 'Gagal menyimpan'); }
  };
  const share = async () => {
    const text = `Story @${g.name} di BIX CALL${s.caption ? `: ${s.caption}` : ''}`;
    try { if (navigator.share) { await navigator.share({ title: 'BIX CALL Story', text, url: `${location.origin}/call?tab=updates` }); return; } await navigator.clipboard.writeText(text); flash('Teks story disalin'); } catch { /* cancelled */ }
  };
  const openViewers = async () => {
    setPaused(true); setAct('views'); setViewers([]); setReplies([]);
    const { data } = await supabase.rpc('bix_story_activity' as never, { p_id: s.id } as never);
    const d = data as { viewers?: typeof viewers; replies?: typeof replies } | null;
    setViewers(d?.viewers ?? []); setReplies(d?.replies ?? []);
  };
  const sendReply = async () => {
    const b = reply.trim(); if (!b) return;
    const { error } = await supabase.rpc('bix_story_reply' as never, { p_id: s.id, p_body: b } as never);
    setReply(''); setPaused(false); setNote(error ? error.message : 'Balasan terkirim ke chat'); setTimeout(() => setNote(''), 2500);
  };
  const react = async (e: string) => {
    void supabase.rpc('bix_story_react' as never, { p_id: s.id, p_emoji: e } as never).then(() => {});
    const { error } = await supabase.rpc('bix_chat_send' as never, { p_to: g.user_id, p_body: `${e} Reaksi untuk story`, p_reply: null } as never);
    flash(error ? error.message : `Reaksi ${e} terkirim ke chat`);
  };
  const hold = { onPointerDown: () => setPaused(true), onPointerUp: () => setPaused(false), onPointerLeave: () => setPaused(false) };

  const ago2 = (iso: string) => { const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };
  return <div className="bx-sv bx-sv-lux" role="dialog" aria-modal="true" aria-label={`Story @${g.name}`}>
    <div className="bx-sv-bars">{g.stories.map((x, i) => <i key={x.id}><b style={{ width: `${i < si ? 100 : i === si ? prog * 100 : 0}%` }}/></i>)}</div>
    <header className="bx-sv-head">
      <span className="bx-sv-ava"><BixAvatar userId={g.user_id} path={g.avatar_path} name={g.name} className="comm-ava" ring={false}/></span>
      <span className="min-w-0 flex-1"><span className="bx-sv-id"><b className="truncate">{g.mine ? 'Story saya' : g.name}</b><em>💎 MEMBER</em></span><small>{ago2(s.created_at)}</small></span>
      <button type="button" className="bx-sv-more" aria-label="Opsi story" aria-expanded={menu} onClick={() => { setMenu(!menu); setPaused(!menu); }}><MoreHorizontal size={18}/></button>
      <button type="button" className="bx-sv-x" aria-label="Close" onClick={onClose}><X size={20}/></button>
      {menu && <div className="bx-sv-menu" role="menu">
        {s.kind !== 'text' && s.media_path && <button type="button" role="menuitem" onClick={() => { setMenu(false); void saveMedia(); }}><Download size={15}/> Simpan</button>}
        <button type="button" role="menuitem" onClick={() => { setMenu(false); void share(); }}><Share2 size={15}/> Bagikan</button>
        {g.mine && <button type="button" role="menuitem" onClick={() => { setMenu(false); void del(); }}><Trash2 size={15}/> Hapus</button>}
      </div>}
    </header>
    <div className="bx-sv-stage" {...hold}>
      <StoryMedia key={s.id} s={s} onReady={onReady} onEnded={next} paused={paused || !!viewers}/>
      {s.caption && s.kind !== 'text' && <p className="bx-sv-cap">{s.caption}</p>}
      <button type="button" className="bx-sv-tap is-prev" aria-label="Previous" onClick={prev}/>
      <button type="button" className="bx-sv-tap is-next" aria-label="Next" onClick={next}/>
      <span className="bx-sv-crystal" aria-hidden="true"/>
    </div>
    {note && <p className="bx-sv-note" role="status">{note}</p>}
    <footer className="bx-sv-foot">
      {g.mine ? <button type="button" className="bx-sv-views" onClick={() => void openViewers()}><Eye size={15}/> {s.views ?? 0} dilihat · Aktivitas</button>
        : <form className="bx-sv-bar" onSubmit={e => { e.preventDefault(); void sendReply(); }}><MessageCircle size={16} className="bx-sv-bubble"/><input value={reply} onFocus={() => setPaused(true)} onBlur={() => !reply && setPaused(false)} onChange={e => setReply(e.target.value)} maxLength={300} placeholder="Reply..."/>{reply.trim() ? <button type="submit" className="bx-sv-send">Send</button> : <><span className="bx-sv-div"/>{['💛', '👍', '🔥', '🚀'].map(e => <button key={e} type="button" className="bx-sv-react" aria-label={`Kirim reaksi ${e}`} onClick={() => void react(e)}>{e}</button>)}</>}</form>}
    </footer>
    {viewers && <div className="comm-sheet-bg" onClick={() => { setViewers(null); setPaused(false); }}><div className="comm-sheet" onClick={e => e.stopPropagation()}>
      <b className="comm-sheet-title">Aktivitas story</b>
      <div className="bx-sv-tabs" role="tablist">{([['views', '👁', 'Dilihat', viewers.length], ['reacts', '💛', 'Reaksi', viewers.filter(v => v.reaction).length], ['replies', '💬', 'Balasan', replies.length]] as const).map(([k, ic, l, n]) => <button key={k} type="button" role="tab" aria-selected={act === k} className={act === k ? 'is-on' : ''} onClick={() => setAct(k)}><span aria-hidden="true">{ic}</span>{l}<b>{n}</b></button>)}</div>
      {act === 'replies' ? (replies.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">Belum ada balasan untuk story ini.</p>
        : <ul className="bx-sv-viewers">{replies.map(r => <li key={r.id} className="is-reply"><BixAvatar userId={r.user_id} path={r.avatar_path} name={r.name} ring={false}/><span><b>@{r.name}</b><em>{r.body}</em></span><Link to="/call" search={{ chat: r.user_id }} onClick={onClose} aria-label={`Balas @${r.name} di chat`}>Balas</Link></li>)}</ul>)
        : (() => { const rows = act === 'reacts' ? viewers.filter(v => v.reaction) : viewers; return rows.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">{act === 'reacts' ? 'Belum ada reaksi.' : 'Belum ada yang melihat.'}</p>
          : <ul className="bx-sv-viewers">{rows.map(v => <li key={v.user_id}><BixAvatar userId={v.user_id} path={v.avatar_path} name={v.name} ring={false}/><b>@{v.name}</b>{v.reaction && <i className="bx-sv-vreact" aria-label={`Reaksi ${v.reaction}`}>{v.reaction}</i>}<small>{new Date(v.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></li>)}</ul>; })()}
      <button type="button" className="ghost" onClick={() => { setViewers(null); setPaused(false); }}>Close</button>
    </div></div>}
  </div>;
}

export function StoryComposer({ me, start, onClose, onPosted }: { me: string; start?: 'text' | 'photo'; onClose: () => void; onPosted: () => void }) {
  const opened = useRef(false);
  useEffect(() => { if (start === 'photo' && !opened.current) { opened.current = true; mediaRef.current?.click(); } }, [start]);
  const mediaRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'text' | 'photo' | 'video'>('text');
  const [text, setText] = useState('');
  const [bg, setBg] = useState('gold');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('');
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = async (f: File, kind: 'photo' | 'video') => {
    setErr('');
    if (kind === 'photo' && (!f.type.startsWith('image/') || f.size > 10 * 1024 * 1024)) return setErr('JPG/PNG/WebP photo, max 10 MB.');
    if (kind === 'video') {
      if (!f.type.startsWith('video/') || f.size > 30 * 1024 * 1024) return setErr('Video maksimal 30 MB.');
      const u = URL.createObjectURL(f);
      const d = await new Promise<number>(r => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => r(v.duration); v.onerror = () => r(0); v.src = u; });
      URL.revokeObjectURL(u);
      if (d > 31) return setErr('Video duration maximum 30 seconds.');
    }
    setMode(kind); setFile(f); setPreview(URL.createObjectURL(f));
  };
  const post = async () => {
    setBusy(true); setErr('');
    try {
      let path: string | null = null;
      if (mode !== 'text') {
        if (!file) throw new Error('Select media first');
        const ext = (file.name.split('.').pop() || (mode === 'photo' ? 'jpg' : 'mp4')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        path = `${me}/${crypto.randomUUID()}.${ext}`;
        const body = mode === 'photo' ? await compressImage(file) : file;
        const up = await supabase.storage.from('bix-stories').upload(path, body, { contentType: body.type || file.type, upsert: false });
        if (up.error) throw new Error(up.error.message);
      }
      const { error } = await supabase.rpc('bix_story_post' as never, { p_kind: mode, p_path: path, p_caption: text, p_bg: bg } as never);
      if (error) { if (path) void supabase.storage.from('bix-stories').remove([path]); throw new Error(error.message); }
      try { navigator.vibrate?.(15); } catch { /* optional */ }
      onPosted();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to post story'); } finally { setBusy(false); }
  };
  const quickStatus = async () => { try { await saveStatus(me, text); setStatus('Profile status updated'); setTimeout(() => setStatus(''), 2500); } catch (e) { setErr(e instanceof Error ? e.message : 'Gagal'); } };

  return <div className="comm-sheet-bg" onClick={onClose}><div className="comm-sheet bx-sc" role="dialog" aria-label="Buat story" onClick={e => e.stopPropagation()}>
    <div className="bx-sc-head"><b>Create Story · 24 hours</b><button type="button" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
    <div className="bx-sc-modes">
      <button type="button" className={mode === 'text' ? 'is-on' : ''} onClick={() => { setMode('text'); setFile(null); setPreview(''); }}><Type size={15}/>Teks</button>
      <button type="button" className={mode === 'photo' ? 'is-on' : ''} onClick={() => photoRef.current?.click()}><Camera size={15}/>Photo</button>
      <button type="button" className={mode === 'video' ? 'is-on' : ''} onClick={() => videoRef.current?.click()}><VideoIcon size={15}/>Video</button>
    </div>
    <input ref={photoRef} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f, 'photo'); }}/>
    <input ref={mediaRef} type="file" accept="image/*,video/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f, f.type.startsWith('video/') ? 'video' : 'photo'); }}/>
    <input ref={videoRef} type="file" accept="video/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f, 'video'); }}/>
    {mode === 'text' ? <div className={`bx-sc-canvas bx-sv-text is-${bg}`}><textarea value={text} onChange={e => setText(e.target.value)} maxLength={200} placeholder="Write your status…" aria-label="Teks story"/></div>
      : preview && <div className="bx-sc-canvas">{mode === 'photo' ? <img src={preview} alt="Pratinjau story"/> : <video src={preview} controls playsInline/>}</div>}
    {mode === 'text' ? <div className="bx-sc-bgs">{BGS.map(([k, l]) => <button key={k} type="button" aria-label={`Latar ${l}`} className={`is-${k}${bg === k ? ' is-on' : ''}`} onClick={() => setBg(k)}/>)}</div>
      : <input className="comm-input" value={text} onChange={e => setText(e.target.value)} maxLength={200} placeholder="Keterangan (opsional)"/>}
    {err && <p className="comm-err">{err}</p>}
    {status && <p className="comm-busy">{status}</p>}
    {mode !== 'text' && file && <p className="bx-sc-ready">✓ {mode === 'video' ? 'Video' : 'Foto'} siap disimpan</p>}
    <button type="button" className="comm-save bx-sc-save" disabled={busy || (mode === 'text' ? !text.trim() : !file)} onClick={() => void post()}>{busy ? 'Menyimpan…' : 'Simpan & Pasang Story'}</button>
    {mode === 'text' && text.trim() && <button type="button" className="ghost" onClick={() => void quickStatus()}>Set as profile status only</button>}
    <small className="bx-sc-hint">Visible to chat contacts, network team, and mutual followers. Automatically disappears after 24 hours · max 10 active stories.</small>
  </div></div>;
}
