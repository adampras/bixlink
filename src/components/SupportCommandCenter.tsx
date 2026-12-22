import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Download, ExternalLink, FileText, Search, Send, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { CS_QUICK_REPLIES, deskForOperator, threadMatches, type DeskLang } from '@/lib/cs-desk';
import { photoCaption } from '@/lib/bix-chat-room';
import { VOICE_BODY } from '@/lib/bix-group-chat';
import { STICKER_BODY } from '@/components/BixStickers';
import { SupportLoanPanel } from '@/components/SupportLoanPanel';

type Op = { id: string; code: string | null; name: string; active: boolean };
type Thread = { peer: string; name: string; code?: string | null; last: string; at: string; mine: boolean; unread: number; network: 'admin1' | 'admin2' };
type Msg = { id: string; mine: boolean; body: string; at: string; kind?: string | null; path?: string | null; file?: string | null };
type Zoom = { url: string; name: string };
const rpc = async <T,>(fn: string, args?: Record<string, unknown>) => { const { data, error } = await supabase.rpc(fn as never, args as never); if (error) throw error; return data as unknown as T; };

/** Text shown under an attachment: the default photo/voice/sticker labels are hidden because the attachment itself is visible. */
const caption = (m: Msg) => !m.path ? m.body : m.kind === 'image' ? photoCaption(m.body, STICKER_BODY) : m.kind === 'voice' && m.body === VOICE_BODY ? '' : m.kind === 'file' ? '' : m.body;

/** Attachment of an official CS conversation, opened through a short-lived private link (Owner 1 only on the server). */
function Attachment({ m, onOpen }: { m: Msg; onOpen: (z: Zoom) => void }) {
  const path = m.path ?? '';
  const [url, setUrl] = useState(''); const [bad, setBad] = useState(false);
  useEffect(() => {
    let on = true; setUrl(''); setBad(false);
    void supabase.storage.from('bix-chat').createSignedUrl(path, 3600).then(({ data }) => { if (!on) return; if (data?.signedUrl) setUrl(data.signedUrl); else setBad(true); });
    return () => { on = false; };
  }, [path]);
  if (bad) return <span className="csc-miss">Lampiran tidak bisa dimuat.</span>;
  if (!url) return <span className="csc-miss">Memuat lampiran…</span>;
  if (m.kind === 'image') return <button type="button" className="csc-photo" aria-label="Buka foto" onClick={() => onOpen({ url, name: path.split('/').pop() || 'foto.jpg' })}><img src={url} alt="Foto dari member" loading="lazy" onError={() => setBad(true)}/></button>;
  if (m.kind === 'voice') return <audio className="csc-audio" controls preload="none" src={url}/>;
  return <a className="csc-file" href={url} target="_blank" rel="noreferrer"><FileText size={16}/><span>{m.file || 'Dokumen'}</span></a>;
}

/** Owner 1 desk: one page to read and answer every official CS inbox, tagged by Admin 1 / Admin 2 network. */
export function SupportCommandCenter() {
  const qc = useQueryClient();
  const ops = useQuery({ queryKey: ['support-operators'], queryFn: () => rpc<Op[]>('bix_support_operators_list') });
  const [op, setOp] = useState<string | null>(null);
  const [peer, setPeer] = useState<Thread | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread' | 'admin1' | 'admin2'>('all');
  const [find, setFind] = useState('');
  const [lang, setLang] = useState<DeskLang>('id');
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const list = ops.data ?? [];
  const cur = op ?? list[0]?.id ?? null;
  const inboxes = useQuery({ queryKey: ['support-inboxes', list.map(o => o.id).join()], enabled: list.length > 0, refetchInterval: 8000,
    queryFn: async () => Object.fromEntries(await Promise.all(list.map(async o => [o.id, await rpc<Thread[]>('bix_support_inbox', { p_op: o.id }).catch(() => [])]))) as Record<string, Thread[]> });
  const thread = useQuery({ queryKey: ['support-thread', cur, peer?.peer], enabled: !!cur && !!peer, refetchInterval: 5000,
    queryFn: () => rpc<Msg[]>('bix_support_thread', { p_op: cur, p_peer: peer!.peer }) });
  const seen = useRef<Record<string, number>>({});
  useEffect(() => {
    const d = inboxes.data; if (!d) return;
    for (const o of list) {
      const n = (d[o.id] ?? []).reduce((s, t) => s + t.unread, 0); const prev = seen.current[o.id];
      if (prev !== undefined && n > prev) { navigator.vibrate?.(30); try { if (Notification.permission === 'granted') new Notification(`CS @${o.name}: ${n - prev} pesan baru`); } catch { /* optional */ } }
      seen.current[o.id] = n;
    }
  }, [inboxes.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [thread.data?.length]);

  const send = async () => {
    if (!cur || !peer || !text.trim()) return; setBusy(true); setErr('');
    try { await rpc('bix_support_reply', { p_op: cur, p_peer: peer.peer, p_body: text }); setText(''); await qc.invalidateQueries({ queryKey: ['support-thread'] }); await qc.invalidateQueries({ queryKey: ['support-inboxes'] }); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Gagal mengirim.'); } finally { setBusy(false); }
  };
  if (!list.length) return null;
  const threads = (inboxes.data?.[cur ?? ''] ?? []).filter(t => (filter === 'all' || (filter === 'unread' ? t.unread > 0 : t.network === filter)) && threadMatches(t, find));
  const tag = (n: Thread['network']) => <span className={`csc-tag is-${n}`}>{n === 'admin1' ? 'Jaringan Admin 1' : 'Jaringan Admin 2'}</span>;
  const quick = cur ? CS_QUICK_REPLIES[deskForOperator(cur, list)?.id ?? 'cs1'] : [];
  const FILTERS = { all: 'Semua', unread: 'Belum dibaca', admin1: 'Admin 1', admin2: 'Admin 2' } as const;

  return <section className="csc mt-6 grid gap-3 rounded-2xl border border-border p-3" aria-label="Pusat chat CS">
    <div className="flex items-center justify-between gap-2"><b className="text-sm">Pusat Chat CS (Admin 1)</b>
      {typeof Notification !== 'undefined' && Notification.permission === 'default' && <button type="button" className="text-xs text-primary underline" onClick={() => void Notification.requestPermission()}>Aktifkan notifikasi</button>}</div>
    <div className="csc-ops" role="tablist">{list.map(o => { const n = (inboxes.data?.[o.id] ?? []).reduce((s, t) => s + t.unread, 0);
      return <button key={o.id} type="button" role="tab" aria-selected={o.id === cur} className="csc-op" onClick={() => { setOp(o.id); setPeer(null); }}>
        <b>@{o.name}</b><small>{o.active ? 'Aktif' : 'Istirahat'}</small>{n > 0 && <em>{n}</em>}</button>; })}</div>
    {!peer ? <>
      <label className="csc-find"><Search size={15} aria-hidden="true"/><input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Cari username, kode member atau isi pesan" aria-label="Cari chat member" maxLength={60}/></label>
      <div className="flex flex-wrap gap-1 text-xs">{(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map(f => <button key={f} type="button" aria-pressed={filter === f} className="csc-filter" onClick={() => setFilter(f)}>{FILTERS[f]}</button>)}</div>
      <div className="grid max-h-[55vh] gap-1 overflow-y-auto">
        {threads.map(t => <button key={t.peer} type="button" className="csc-thread" onClick={() => setPeer(t)}>
          <span className="min-w-0 text-left"><b className="block truncate">@{t.name}{t.code && <i className="csc-code">{t.code}</i>}</b><small className="block truncate text-muted-foreground">{t.mine ? 'Anda: ' : ''}{t.last}</small></span>
          <span className="grid shrink-0 justify-items-end gap-1">{tag(t.network)}{t.unread > 0 && <em className="csc-badge">{t.unread}</em>}</span>
        </button>)}
        {inboxes.isSuccess && threads.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">{find || filter !== 'all' ? 'Tidak ada chat yang cocok.' : 'Belum ada chat masuk.'}</p>}
      </div>
    </> : <div className="grid gap-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2"><button type="button" className="text-xs text-primary" onClick={() => setPeer(null)}>← Kembali</button>
        <span className="min-w-0"><b className="block truncate text-sm">@{peer.name}</b>{peer.code && <small className="block truncate text-[10px] text-muted-foreground">{peer.code}</small>}</span>{tag(peer.network)}</div>
      {cur && peer.network === 'admin1' && <SupportLoanPanel key={peer.peer} op={cur} peer={peer.peer} name={peer.name} code={peer.code ?? null}/>}
      <div className="csc-log">{(thread.data ?? []).map(m => { const note = caption(m);
        return <div key={m.id} className={`csc-msg${m.mine ? ' is-mine' : ''}`}>{m.path && <Attachment m={m} onOpen={setZoom}/>}{note && <p>{note}</p>}<time>{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>; })}<div ref={end}/></div>
      <div className="csc-quick" role="group" aria-label="Balasan cepat">
        <button type="button" className="csc-lang" aria-label="Ganti bahasa balasan cepat" onClick={() => setLang(l => l === 'id' ? 'en' : 'id')}>{lang.toUpperCase()}</button>
        {quick.map(q => <button key={q.id} type="button" onClick={() => setText(q[lang])}>{q[lang]}</button>)}
      </div>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void send(); }}>
        <input className="form-input flex-1" value={text} onChange={e => setText(e.target.value)} placeholder="Balas sebagai CS…" maxLength={1000}/>
        <button type="submit" disabled={busy || !text.trim()} aria-label="Kirim" className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"><Send size={16}/></button>
      </form>{err && <p className="text-xs text-destructive">{err}</p>}
    </div>}
    <Dialog.Root open={!!zoom} onOpenChange={o => { if (!o) setZoom(null); }}>
      <Dialog.Portal><Dialog.Overlay className="csc-zoom-bg"/>
        <Dialog.Content className="csc-zoom" aria-describedby={undefined} onClick={() => setZoom(null)}>
          <Dialog.Title className="sr-only">Foto dari member</Dialog.Title>
          {zoom && <img src={zoom.url} alt="Foto dari member" onClick={e => e.stopPropagation()}/>}
          {zoom && <div className="csc-zoom-bar" onClick={e => e.stopPropagation()}>
            <a href={`${zoom.url}&download=${encodeURIComponent(zoom.name)}`}><Download size={16}/>Unduh</a>
            <a href={zoom.url} target="_blank" rel="noreferrer"><ExternalLink size={16}/>Tab baru</a>
            <Dialog.Close asChild><button type="button"><X size={16}/>Tutup</button></Dialog.Close>
          </div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </section>;
}
