import { createFileRoute, Link } from '@tanstack/react-router';
import foxLogoOnboard from '@/assets/bixlink-logo-gold.webp';
import { readEntry } from '@/lib/hub-entry';
import { createPortal } from 'react-dom';
const COMM_TABS: string[] = ['chat', 'group', 'updates', 'call', 'community', 'setting', 'newgroup', 'starred', 'boardroom', 'vault', 'contacts'];
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, ShieldCheck, MessageCircle, Phone, Video, Lock, Send, ArrowLeft, Crown, ImagePlus, Mic, Square, Coins, Paperclip, X, Play, Pause } from 'lucide-react';
import { MemberGate } from '@/components/MemberGate';
import callGateImg from '@/assets/eco/call.webp';
import { startBixCall, VQ_KEY, type VideoQuality } from '@/components/BixCall';
import { BixGroupMeeting } from '@/components/BixGroupMeeting';
import { ROOM_KEY_RE } from '@/lib/bix-room-link';
import { BixGroups } from '@/components/BixGroups';
import { useMember } from '@/lib/useMember';
import { CommunityTab, NotifyCard, RingPrompt } from '@/components/BixCommExtras';
import { supabase } from '@/integrations/supabase/client';
import { BixShell } from '@/components/BixShell';
import { BixAvatar, useBixCard } from '@/components/BixAvatar';
import { StoryBar } from '@/components/BixStories';
import { pushNotify } from '@/lib/bix-push';
import { compressImage } from '@/lib/bix-image';
import { BixPhotoEditor, type PhotoEditorHandle } from '@/components/BixPhotoEditor';
import { ComposerLink, LinkCard, LinkText } from '@/components/BixLinkPreview';
import { Grid3x3 } from 'lucide-react';
import { Camera, MoreVertical, QrCode, ScanLine, UserPlus, Trash2, Info, MapPin, FileText, Receipt, Images, Smile } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BixIdentityScanner } from '@/components/BixIdentityScanner';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { getBixPay } from '@/lib/bixlink.functions';
import { CONTACTS_EVENT, addContact, readContacts, removeContact, parseBixId, type BixContact } from '@/lib/bix-contacts';
import { ChatThemePicker } from '@/components/ChatThemePicker';
import { playDtmf, getRingVolume, setRingVolume, RINGTONES, getRingId, setRingId, startChosenRingtone, saveDeviceRingtone, loadDeviceRingtone, clearDeviceRingtone } from '@/lib/bix-tones';
import { ecosystemHead } from '@/lib/ecosystem-seo';
import { StickerButton, StickerSheet, STICKER_BODY } from '@/components/BixStickers';
import { getBcTheme, setBcTheme, applyBcTheme } from '@/lib/bix-theme';
import { NativeDeviceSettings } from '@/components/NativeDeviceSettings';
import { useDesignAccess } from '@/lib/design-release';
import '@/components/bixcall-lux.css';
import { BoardroomStage, SecureVault, ContactProfiles } from '@/components/BixCallSuites';
import { Button } from '@/components/ui/button';
import { CsDeskGate } from '@/components/CsTriage';
import { BixCallMark, IconSkinPicker } from '@/components/BixCallMark';
import { canEditAt, plainText } from '@/lib/bix-chat-format';
import { MAX_PINS, arrangeThreads, canPin, flagOf, type ChatFilter, type ChatFlag, type ChatFlags } from '@/lib/bix-chat-flags';
import { Pin, Heart } from 'lucide-react';
import { seenLabel } from '@/lib/bix-group-chat';
import { ChatBox, JumpLatest, readDraft, useChatDraft, useJumpLatest } from '@/components/BixChatAids';
import { BixConfirmDialog, type BixConfirmState } from '@/components/BixConfirmDialog';
import { toast } from 'sonner';
import { useDismissMenu } from '@/hooks/use-dismiss-menu';
import { MessageCirclePlus, PhoneIncoming, PhoneOutgoing, PhoneMissed } from 'lucide-react';
import { callLabel, callTone, photoCaption } from '@/lib/bix-chat-room';

export const Route = createFileRoute('/call')({
  head: () => ecosystemHead('/call', 'BIX CALL — Chat, Panggilan Suara & Video | BIXLINK', 'Kenali BIX CALL untuk chat, panggilan suara, video dan grup antaranggota BIXLINK. Akun diperlukan; akses mengikuti ketentuan layanan.'),
  validateSearch: (s: Record<string, unknown>): CallSearch => {
    const out: CallSearch = {}; const t = s['tab'], c = s['chat'], n = s['n'];
    if (typeof t === 'string' && COMM_TABS.includes(t)) out.tab = t as CommTab;
    if (typeof c === 'string') out.chat = c;
    if (typeof n === 'string') out.n = n;
    const j = s['join']; if (typeof j === 'string' && /^[A-Z0-9]{6,7}$/i.test(j)) { out.join = j.toUpperCase(); out.tab = 'group'; }
    const r = s['room']; if (typeof r === 'string' && ROOM_KEY_RE.test(r.toLowerCase())) { out.room = r.toLowerCase(); out.tab = 'boardroom'; }
    return out;
  },
  component: CallPage,
});
type CommTab = 'chat' | 'group' | 'updates' | 'call' | 'community' | 'setting' | 'newgroup' | 'starred' | 'boardroom' | 'vault' | 'contacts';
type Star = { id: string; peer: string; name: string; body: string; at: string; edited?: boolean };
const readStars = (): Star[] => { try { return JSON.parse(localStorage.getItem('bc-starred') ?? '[]') as Star[]; } catch { return []; } };
const writeStars = (l: Star[]) => { try { localStorage.setItem('bc-starred', JSON.stringify(l.slice(0, 300))); } catch { /* optional */ } };
function StarredList({ peer, onOpen }: { peer?: string; onOpen?: (id: string, name: string) => void }) {
  const [l, setL] = useState<Star[]>([]);
  useEffect(() => { setL(readStars()); }, []);
  const rows = l.filter(x => !peer || x.peer === peer);
  return <section className="comm-card"><h3 className="comm-h">⭐ Pesan berbintang</h3>
    {rows.length === 0 ? <p className="text-xs text-muted-foreground">Belum ada. Tekan lama pesan lalu pilih ⭐ Bintangi.</p> : <ul className="comm-list">{rows.map(x => <li key={x.id} className="comm-row"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen?.(x.peer, x.name)}><b className="block truncate text-sm">@{x.name}</b><small className="block truncate text-muted-foreground">{plainText(x.body)}</small><small className="block text-[10px] text-muted-foreground">{x.edited ? 'Diedit · ' : ''}{new Date(x.at).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></button><button type="button" aria-label="Hapus bintang" onClick={() => { const n = l.filter(y => y.id !== x.id); setL(n); writeStars(n); }}>✕</button></li>)}</ul>}
  </section>;
}
type CallSearch = { tab?: CommTab; chat?: string; n?: string; join?: string; room?: string };

type Peer = { user_id: string; name: string; whatsapp?: string | null; can_call: boolean; avatar_path?: string | null; status_text?: string | null };
type Row = { id: string; caller_id: string; callee_id: string; kind: string; status: string; created_at: string };
type Tier = { stake: number; chat: boolean; voice: boolean; video: boolean; vip: boolean; tier: string; chat_enabled: boolean; min: { chat: number; voice: number; video: number; vip: number } };
type Thread = { peer: string; name: string; body: string; at: string; mine: boolean; unread: number; online?: boolean };
type Msg = { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null; delivered_at?: string | null; reactions?: Record<string, string>; pinned_at?: string | null; kind?: string; media_path?: string | null; meta?: { amount?: number; note?: string | null; name?: string; size?: number; mime?: string; status?: string } | null; reply_to?: string | null; reply_body?: string | null; forwarded?: boolean; deleted_at?: string | null; edited_at?: string | null; hidden_by?: string[] };
type PeerState = { online?: boolean; typing?: boolean; last_seen?: string | null };
const seenText = (s: PeerState) => s.typing ? 'mengetik…' : s.online ? 'online' : s.last_seen ? seenLabel(s.last_seen) : 'ENCRYPTED CHAT';
const urlCache = new Map<string, { url: string; expiresAt: number }>();
const cachedMedia = (path?: string | null) => {
  const entry = path ? urlCache.get(path) : undefined;
  return entry && entry.expiresAt > Date.now() ? entry.url : '';
};
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '🔥'];
const fmtSize = (n = 0) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const fileIcon = (name = '') => { const e = name.split('.').pop()?.toLowerCase() ?? ''; return e === 'pdf' ? 'PDF' : ['xls', 'xlsx', 'csv'].includes(e) ? 'XLS' : ['doc', 'docx'].includes(e) ? 'DOC' : ['ppt', 'pptx'].includes(e) ? 'PPT' : ['zip', 'rar'].includes(e) ? 'ZIP' : 'FILE'; };
const fmtBix = (n?: number) => Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 4 });
/** Mono 16 kHz 16-bit WAV with gentle normalisation. */
function encodeWav(bufs: Float32Array[], rate: number, gain: number): Blob {
  const out = 16000; const step = rate / out; const len = bufs.reduce((n, b) => n + b.length, 0); const all = new Float32Array(len); let o = 0; for (const b of bufs) { all.set(b, o); o += b.length; }
  const n = Math.floor(len / step); const buf = new ArrayBuffer(44 + n * 2); const v = new DataView(buf);
  const w = (off: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(off + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, out, true); v.setUint32(28, out * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const x = Math.max(-1, Math.min(1, (all[Math.floor(i * step)] ?? 0) * Math.max(1, gain))); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}
function dayLabel(iso: string) {
  const d = new Date(iso); const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'HARI INI';
  if (d.toDateString() === y.toDateString()) return 'KEMARIN';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' }).toUpperCase();
}
function VoiceNote({ url, refresh, message, mine }: { url: string; refresh: () => Promise<string>; message: Msg; mine: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(1); const [play, setPlay] = useState(false); const [t, setT] = useState(0); const [dur, setDur] = useState(0); const [status, setStatus] = useState<'idle' | 'retry' | 'loading'>('idle');
  const next = () => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (ref.current) ref.current.playbackRate = r; };
  const blob = useRef('');
  useEffect(() => {
    return () => { if (blob.current) URL.revokeObjectURL(blob.current); };
  }, []);
  const toggle = () => {
    const a = ref.current; if (!a || status === 'loading') return;
    if (!a.paused) { a.pause(); return; }
    a.muted = false; a.volume = 1; a.playbackRate = rate;
    if (!a.src) a.src = url;
    // Keep the first play in the tap; async recovery may require a second gesture on mobile.
    setStatus('loading');
    void a.play().then(() => setStatus('idle')).catch(async (error: unknown) => {
      if (ref.current !== a) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError') { setStatus('retry'); return; }
      try {
        const fresh = await refresh();
        const response = await fetch(fresh, { signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error('Audio unavailable');
        const file = await response.blob();
        if (ref.current !== a) return;
        const ext = new URL(fresh).pathname.split('.').pop()?.toLowerCase();
        const type = ext === 'wav' ? 'audio/wav' : ext === 'm4a' || ext === 'mp4' ? 'audio/mp4' : ext === 'ogg' ? 'audio/ogg' : ext === 'aac' ? 'audio/aac' : 'audio/webm';
        if (blob.current) URL.revokeObjectURL(blob.current);
        blob.current = URL.createObjectURL(new Blob([file], { type: file.type.startsWith('audio/') ? file.type : type }));
        a.src = blob.current; a.playbackRate = rate;
        await a.play();
        if (ref.current === a) setStatus('idle');
      } catch { if (ref.current === a) setStatus('retry'); }
    });
  };
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const mm = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  const pct = dur > 0 ? Math.min(100, (t / dur) * 100) : 0;
  const bars = useMemo(() => Array.from({ length: 20 }, (_, i) => 25 + ((i * 19 + i * i * 7) % 70)), []);
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => { e.stopPropagation(); const a = ref.current; if (!a || !dur) return; const r = e.currentTarget.getBoundingClientRect(); a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur; };
  return <span className={`comm-voice${play ? ' is-playing' : ''}`} onPointerDown={stop} onPointerUp={stop} onTouchStart={stop} onClick={stop} onDoubleClick={stop} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }} style={{ WebkitTouchCallout: 'none', userSelect: 'none' }}>
    <audio ref={ref} preload="none" playsInline onPlaying={() => setPlay(true)} onPause={() => setPlay(false)} onEnded={() => { setPlay(false); setT(0); }} onDurationChange={e => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDur(d); }} onTimeUpdate={e => setT(e.currentTarget.currentTime)} onError={() => setPlay(false)}/>
    <Button variant="ghost" size="icon" type="button" className="comm-vplay" disabled={status === 'loading'} onClick={e => { e.stopPropagation(); toggle(); }} aria-label={play ? 'Jeda' : status === 'retry' ? 'Coba putar pesan suara lagi' : 'Putar pesan suara'}>{play ? <Pause size={15} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}</Button>
    <span className="comm-vwave" onClick={seek} role="slider" aria-label="Posisi pesan suara" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      {bars.map((v, i) => <i key={i} className={(i / bars.length) * 100 < pct ? 'is-on' : ''} style={{ height: `${v}%` }}/>)}
      <b style={{ left: `${pct}%` }}/>
    </span>
    <span className="comm-vmeta"><small className="comm-vtime" role="status">{status === 'loading' ? '…' : status === 'retry' ? 'Coba lagi' : mm(play || t ? t : dur)}</small>
      <span className="comm-vreceipt">{message.pinned_at && '📌 '}{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{mine && <span className={`comm-tick ${message.read_at ? 'is-read' : message.delivered_at ? 'is-delivered' : 'is-sent'}`} aria-label={message.read_at ? 'Dibaca' : message.delivered_at ? 'Diterima perangkat' : 'Terkirim'}><Ticks two={!!(message.read_at || message.delivered_at)}/></span>}</span>
    </span>
    <Button variant="ghost" size="sm" type="button" className="comm-rate" onClick={e => { e.stopPropagation(); next(); }} aria-label="Kecepatan putar">{rate}×</Button>
  </span>;
}
function ChatMedia({ m, me, onAct }: { m: Msg; me: string; onAct: (m: Msg, a: 'pay' | 'decline' | 'cancel') => void }) {
  const path = m.media_path;
  const [url, setUrl] = useState(() => cachedMedia(path));
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const download = m.kind === 'file' ? m.meta?.name || true : undefined;
  const refresh = useCallback(async () => {
    if (!path) throw new Error('Lampiran tidak tersedia');
    const { data, error } = await supabase.storage.from('bix-chat').createSignedUrl(path, 3600, download ? { download } : undefined);
    if (error || !data?.signedUrl) throw new Error('Lampiran tidak tersedia');
    urlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 3500000 });
    return data.signedUrl;
  }, [path, download]);
  useEffect(() => {
    if (!path) return;
    let active = true;
    const cached = cachedMedia(path);
    if (cached) setUrl(cached);
    else void refresh().then(value => { if (active) setUrl(value); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [path, refresh, attempt]);
  if (m.kind === 'pay') return <span className="comm-paycard"><b>🪙 {fmtBix(m.meta?.amount)} BIX</b><small>BIX PAY · terkirim{m.meta?.note ? ` · ${m.meta.note}` : ''}</small></span>;
  if (m.kind === 'request') {
    const st = m.meta?.status ?? 'open'; const mine = m.sender_id === me;
    return <span className={`comm-reqcard is-${st}`}><em>🧾 TAGIHAN BIX</em><b>{fmtBix(m.meta?.amount)} BIX</b>{m.meta?.note && <small>{m.meta.note}</small>}
      {st === 'open' ? (mine ? <span className="comm-req-act"><i>Menunggu pembayaran</i><button type="button" onClick={() => onAct(m, 'cancel')}>Batalkan</button></span>
        : <span className="comm-req-act"><button type="button" className="is-pay" onClick={() => onAct(m, 'pay')}>Bayar Sekarang</button><button type="button" onClick={() => onAct(m, 'decline')}>Tolak</button></span>)
        : <i className="comm-req-st">{st === 'paid' ? '✓ Lunas via BIX PAY' : st === 'declined' ? 'Ditolak' : 'Dibatalkan'}</i>}
    </span>;
  }
  if (!url) return failed ? <button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Muat ulang lampiran</button> : <span className="comm-media-wait">Memuat…</span>;
  if (m.kind === 'image' && m.body === STICKER_BODY) return <img src={url} alt="Stiker" className="comm-sticker" loading="lazy"/>;
  if (m.kind === 'image') return <><a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Foto chat" className="comm-img" loading="lazy"/></a>{photoCaption(m.body, STICKER_BODY) && <span className="bc-cap"><LinkText text={photoCaption(m.body, STICKER_BODY)}/></span>}</>;
  if (m.kind === 'file' && (m.meta?.mime ?? '').startsWith('video/')) return <video src={url} controls playsInline preload="metadata" className="comm-img"/>;
  if (m.kind === 'file') return <a className="comm-filecard" href={url} target="_blank" rel="noopener noreferrer"><i>{fileIcon(m.meta?.name)}</i><span><b>{m.meta?.name ?? 'Dokumen'}</b><small>{fmtSize(m.meta?.size)} · Unduh</small></span></a>;
  return <VoiceNote url={url} refresh={refresh} message={m} mine={m.sender_id === me}/>;
}
const PERMS = [['all', 'Semua member'], ['friends', 'Saling follow'], ['network', 'Tim jaringan'], ['none', 'Tidak menerima']] as const;
const TIER_LABEL: Record<string, string> = { free: 'FREE · Chat', voice: 'CALLER · Voice', video: 'PRO · Video HD', vip: '👑 VIP CALLER' };

function CallPage() {
  const { user, ready } = useMember();
  const da = useDesignAccess(user?.id).data;
  const lux = !!(da?.owner1 || da?.next_gen);
  useEffect(() => { if (!lux) return; document.documentElement.dataset['bcLux'] = '1'; return () => { delete document.documentElement.dataset['bcLux']; }; }, [lux]);
  if (ready && !user) return <BixCallGate/>;
  return <BixShell><div className="bixcall-page">
    {user && <BixCallOnboard userId={user.id}/>}
    <MemberGate ready={ready} signedIn={!!user} title="BIX CALL"><CallInner/></MemberGate>
  </div></BixShell>;
}

function BixCallOnboard({ userId }: { userId: string }) {
  const key = `bixcall-onboarded:${userId}`;
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState('');
  const [status, setStatus] = useState('Ada di BIX CALL'); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { try { if (readEntry() === 'call' && !localStorage.getItem(key)) setStep(1); } catch { /* blocked */ } }, [key]);
  if (!step) return null;
  const finish = async () => {
    setBusy(true); setErr('');
    try {
      const av = await import('@/lib/bix-avatar');
      if (file) await av.uploadAppAvatar('bixcall', userId, file);
      if (status.trim()) await av.saveStatus(userId, status.trim());
      localStorage.setItem(key, '1'); setStep(0);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Gagal menyimpan, coba lagi.'); } finally { setBusy(false); }
  };
  return <div className="bco" role="dialog" aria-label="Selamat datang di BIX CALL"><div className="bco-card">
    {step === 1 ? <>
      <img src={foxLogoOnboard} alt="" width={64} height={64} className="mx-auto"/>
      <h1>Selamat datang di BIX CALL</h1>
      <p>Saluran komunikasi resmi Anda bersama sponsor dan tim.</p>
      <div className="bco-li">🔒<span>Chat & panggilan terenkripsi antar member</span></div>
      <div className="bco-li">📹<span>Panggilan suara & video HD lewat internet</span></div>
      <div className="bco-li">🎙️<span>Voice note, grup, dan status 24 jam</span></div>
      <button type="button" className="bco-go" onClick={() => setStep(2)}>Lanjut</button>
    </> : <>
      <h1>Info profil</h1>
      <p>Pasang foto dan status agar teman mudah mengenali Anda.</p>
      <label className="bco-av">{preview ? <img src={preview} alt="Foto profil"/> : <span style={{ fontSize: 34 }}>📷</span>}
        <input type="file" accept="image/*" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }}/></label>
      <small style={{ opacity: .6 }}>Ketuk lingkaran untuk pilih foto</small>
      <input type="text" maxLength={80} value={status} onChange={e => setStatus(e.target.value)} placeholder="Status / info"/>
      <div className="bco-chips">{['Ada di BIX CALL', 'Siap kolaborasi', 'Sibuk', 'Hanya panggilan penting'].map(o => <button type="button" key={o} className={status === o ? 'on' : ''} onClick={() => setStatus(o)}>{o}</button>)}</div>
      {err && <p style={{ color: '#f87171', marginTop: 8 }}>{err}</p>}
      <button type="button" className="bco-go" disabled={busy} onClick={() => void finish()}>{busy ? 'Menyimpan…' : 'Mulai Chat'}</button>
      <button type="button" style={{ marginTop: 10, fontSize: 12, opacity: .6 }} onClick={() => { try { localStorage.setItem(key, '1'); } catch { /* blocked */ } setStep(0); }}>Lewati</button>
    </>}
  </div></div>;
}

function BixCallGate() {
  return <main className="bcg" aria-label="BIX CALL sign in">
    <div className="bcg-stars" aria-hidden/>
    <div className="bcg-wave" aria-hidden>{Array.from({ length: 28 }, (_, n) => <i key={n} style={{ animationDelay: `${(n % 7) * 0.18}s`, height: `${18 + ((n * 37) % 60)}%` }}/>)}</div>
    <Link to="/" className="bcg-back"><ArrowLeft className="size-4"/>Ecosystem</Link>
    <section className="bcg-card">
      <div className="bcg-orb"><i className="bcg-ring"/><i className="bcg-ring bcg-ring-2"/><img src={callGateImg} alt="" width={384} height={384}/></div>
      <h1 className="bcg-title">BIX CALL</h1>
      <p className="bcg-sub">Encrypted voice &amp; HD video — private, crystal-clear, community-powered.</p>
      <div className="bcg-chips"><span><ShieldCheck className="size-3.5"/>Encrypted</span><span><Mic className="size-3.5"/>Studio Voice</span><span><Video className="size-3.5"/>HD Video</span></div>
      <Link to="/register" search={{ entry: 'call', ref: typeof window !== 'undefined' ? window.localStorage.getItem('bixlink-ref') ?? undefined : undefined }} className="bcg-cta">Daftar cepat 15 detik</Link>
      <Link to="/auth" className="bcg-ghost">Sign in</Link>
      <small className="bcg-note">No deposit needed — just chat and call.</small>
    </section>
  </main>;
}

function CallInner() {
  const [me, setMe] = useState('');
  const tab: CommTab = Route.useSearch().tab ?? 'chat';
  const invite = Route.useSearch().room;
  const [tier, setTier] = useState<Tier | null>(null);
  const [chatWith, setChatWith] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => { void (async () => {
    const { data: u } = await supabase.auth.getUser(); setMe(u.user?.id ?? '');
    const { data } = await supabase.rpc('bix_comm_me' as never); setTier(data as Tier | null);
    const sp = new URLSearchParams(window.location.search); const c = sp.get('chat');
    if (c) setChatWith({ id: c, name: sp.get('n') ?? 'Member' });
  })(); }, []);
  useEffect(() => applyBcTheme(), []);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setChatWith(null); window.scrollTo({ top: 0 }); }, [tab]);

  if (chatWith) return <><ChatRoom me={me} peer={chatWith} tier={tier} onBack={() => setChatWith(null)}/><CsDeskGate me={me} peer={chatWith}/></>;
  const open = (id: string, name: string) => setChatWith({ id, name });
  const TITLE: Record<CommTab, string> = { chat: 'CHAT', group: 'GROUP', updates: 'UPDATES', call: 'CALLS', community: 'COMMUNITY', setting: 'SETTINGS', newgroup: 'NEW GROUP', starred: 'BERBINTANG', boardroom: 'BOARDROOM', vault: 'VAULT', contacts: 'KONTAK' };
  const view: CommTab = tab;

  return <main className="mx-auto w-full px-3 pt-0 pb-4">
    <div className="bc-head bc-head--wa">
      <div className="bc-toprow"><BixCallMark size={30}/><b className="bc-brand">BIX<span>CALL</span><em>{TITLE[view]}</em></b><ContactQr/><CommMenu tierLabel={tier ? TIER_LABEL[tier.tier] : ''}/></div>
      <div className="bc-head__search"><FindMember bar me={me} tier={tier} onChat={open}/></div>
    </div>

    {view === 'chat' && <><RingPrompt/><NewChatFab me={me} tier={tier} onChat={open}/><ChatTab me={me} tier={tier} onOpen={open}/></>}
    {view === 'starred' && <StarredList onOpen={open}/>}
    {view === 'boardroom' && <BoardroomStage><BixGroupMeeting me={me} tier={tier} invite={invite}/></BoardroomStage>}
    {view === 'vault' && <SecureVault me={me}/>}
    {view === 'contacts' && <ContactProfiles onChat={open}/>}
    {view === 'group' && <BixGroups me={me}/>}
    {view === 'newgroup' && <BixGroups me={me} createOnly/>}
    {view === 'updates' && <StoryBar me={me} myName="Saya" list/>}
    {view === 'call' && <CallTab me={me} tier={tier} onChat={open}/>}
    {view === 'community' && <CommunityTab render={(id, name) => <ActionButtons peerId={id} name={name} tier={tier} canCall onChat={open}/>}/>}
    {view === 'setting' && <><SetGroup t="🎨 Tampilan & Tema"/><AppearanceCard/><IconSkinPicker/><ChatThemePicker/><SetGroup t="🔔 Suara & Dering"/><section className="comm-card"><RingSetting/></section><SetGroup t="📹 Kualitas Video Call"/><VideoQualitySetting/><SetGroup t="🛡️ Perangkat & Izin"/><NotifyCard/><PrivacyTab tier={tier}/><SetGroup t="Paket Anda"/><TierLadder tier={tier}/><h3 className="comm-h mt-5">Community</h3><CommunityTab render={(id, name) => <ActionButtons peerId={id} name={name} tier={tier} canCall onChat={open}/>}/></>}
  </main>;
}

function SetGroup({ t }: { t: string }) { return <h2 className="bc-setgroup">{t}</h2>; }
function AppearanceCard() {
  const [m, setM] = useState('dark');
  useEffect(() => { setM(getBcTheme()); }, []);
  const pick = (v: string) => { setM(v); setBcTheme(v); };
  return <section className="comm-card"><h3 className="comm-h">Mode tampilan</h3>
    <div className="comm-perms">{([['dark', '🌙 Gelap'], ['light', '☀️ Terang'], ['auto', '⚙️ Otomatis']] as const).map(([v, l]) => <button key={v} type="button" className={m === v ? 'is-on' : ''} onClick={() => pick(v)}>{l}</button>)}</div>
    <small className="mt-2 block text-[11px] text-muted-foreground">Huruf, angka dan ikon menyesuaikan warna otomatis. "Otomatis" mengikuti setelan HP.</small></section>;
}

/** Settings shortcut only (themes, ringtone, notifications, privacy) — tab navigation stays in the dock. */
function CommMenu({ tierLabel }: { tierLabel?: string | undefined }) {
  const [o, setO] = useState(false);
  const menuRef = useDismissMenu(o, () => setO(false));
  const qr = (k: 'scan' | 'show') => window.dispatchEvent(new CustomEvent('bc-qr', { detail: k }));
  const go = [['boardroom', 'Boardroom'], ['vault', 'Secure Vault'], ['contacts', 'Profil kontak'], ['newgroup', 'Grup baru'], ['community', 'Komunitas'], ['starred', 'Berbintang'], ['call', 'Riwayat panggilan'], ['setting', 'Pengaturan']] as const;
  return <span ref={menuRef} className="comm-kebab"><Button variant="ghost" size="icon" type="button" aria-label="Pengaturan BIX CALL" aria-expanded={o} onClick={() => setO(v => !v)}><MoreVertical size={18}/></Button>
    {o && <span className="comm-kebab-menu" role="menu" onClick={() => setO(false)}>{tierLabel && <span className="comm-kebab-tier">Paket: {tierLabel}</span>}<Button variant="ghost" type="button" role="menuitem" onClick={() => qr('scan')}>Pindai QR</Button><Button variant="ghost" type="button" role="menuitem" onClick={() => qr('show')}>QR kontak saya</Button>{go.map(([t, l]) => <Link key={t} to="/call" search={{ tab: t }} role="menuitem">{l}</Link>)}</span>}</span>;
}

/** Bare 6-digit numbers are BIX-IDs: 123456 → BIX-123456. */
const normQuery = (t: string) => /^\d{6}$/.test(t.trim()) ? `BIX-${t.trim()}` : t;
function SaveContactBtn({ id, name, code }: { id: string; name: string; code?: string | null | undefined }) {
  const [saved, setSaved] = useState(false);
  useEffect(() => { setSaved(readContacts().some(c => c.id === id)); }, [id]);
  return <button type="button" className="bc-save-contact" disabled={saved} onClick={() => { addContact({ id, name, code: code ?? '' }); setSaved(true); try { navigator.vibrate?.(15); } catch { /* optional */ } }}>{saved ? '✓ Tersimpan' : '+ Simpan Kontak'}</button>;
}
type Found = Peer & { code?: string | null; via?: string };
const VIA: Record<string, string> = { id: 'BIX-ID', username: 'Username', whatsapp: 'WhatsApp' };
function FindMember({ me, tier, onChat, bar }: { bar?: boolean; me: string; tier: Tier | null; onChat: (id: string, name: string) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => { try { setRecent(JSON.parse(localStorage.getItem('bixcall-recent') ?? '[]')); } catch { /* ignore */ } }, []);
  useEffect(() => { if (!bar) return; const h = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t) { void find(t); window.scrollTo({ top: 0, behavior: 'smooth' }); } }; window.addEventListener('bix-find', h); return () => window.removeEventListener('bix-find', h); });
  const find = async (term = q) => {
    const t = term.trim(); if (t.length < 3) return;
    setBusy(true); setQ(t);
    const { data } = await supabase.rpc('bix_call_find' as never, { p_query: normQuery(t) } as never);
    setBusy(false); setFound((data as Found | null) ?? null);
    if (data) { const r = [t, ...recent.filter(x => x !== t)].slice(0, 3); setRecent(r); localStorage.setItem('bixcall-recent', JSON.stringify(r)); }
  };
  const copy = (c: string) => { void navigator.clipboard?.writeText(c); try { navigator.vibrate?.(10); } catch { /* optional */ } };
  return <section className={bar ? 'bc-wrap' : 'comm-card'}>
    {!bar && <h3 className="comm-h">Lacak member</h3>}
    <div className={bar ? 'bc-bar' : 'comm-search'}>{bar ? <span className="bc-logo" aria-label="BIX CALL"><BixCallMark size={40}/><i/></span> : <Search size={15}/>}<input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && void find()} placeholder={bar ? "Cari BIX-ID, @username, no. WA…" : "BIX-ID, @username atau no. WA"}/>
      {q && <button type="button" className="comm-clear" aria-label="Hapus" onClick={() => { setQ(''); setFound(undefined); }}>✕</button>}
      <button onClick={() => void find()} disabled={busy} aria-label="Cari">{busy ? '…' : bar ? <Search size={15}/> : 'Cari'}</button></div>
    {(!bar || q) && <div className="comm-chips"><span>BIX-ID</span><span>@Username</span><span>No. WA</span>
      {recent.map(r => <button key={r} onClick={() => void find(r)}>↺ {r}</button>)}</div>}
    {found === null && <p className="mt-2 text-xs text-muted-foreground">Member tidak ditemukan. Nomor WA hanya bisa dicari jika pemiliknya mengaktifkan tombol WhatsApp.</p>}
    {found && <div className="comm-peer"><BixAvatar app="bixcall" userId={found.user_id} name={found.name}/>
      <span className="min-w-0 flex-1"><b className="block truncate">@{found.name}</b>{found.status_text && <em className="comm-statusline">{found.status_text}</em>}
        <span className="comm-meta">{found.code && <button onClick={() => copy(found.code!)}>{found.code} ⧉</button>}{found.whatsapp && <i>WA terhubung</i>}{found.via && <small>via {VIA[found.via]}</small>}</span></span>
      {found.user_id === me ? <small>Akun Anda</small> : <ActionButtons peerId={found.user_id} name={found.name} tier={tier} canCall={found.can_call} onChat={onChat}/>}</div>}
    {found && found.user_id !== me && <SaveContactBtn id={found.user_id} name={found.name} code={found.code}/>}
  </section>;
}

function ActionButtons({ peerId, name, tier, canCall, onChat, compact }: { compact?: boolean; peerId: string; name: string; tier: Tier | null; canCall: boolean; onChat: (id: string, name: string) => void }) {
  const [hint, setHint] = useState('');
  const call = (k: 'voice' | 'video') => {
    if (!tier?.[k]) { setHint(`Perlu staking aktif $${tier?.min[k] ?? '-'} untuk ${k === 'voice' ? 'panggilan suara' : 'panggilan video'}`); setTimeout(() => setHint(''), 3500); return; }
    if (!canCall) { setHint('Member ini tidak menerima panggilan dari Anda'); setTimeout(() => setHint(''), 3500); return; }
    startBixCall(peerId, name, k);
  };
  if (compact) return <span className="bc-room-calls">
    <button type="button" aria-label="Panggilan video" className={tier?.video ? '' : 'is-locked'} onClick={() => call('video')}>{tier?.video ? <Video size={20}/> : <Lock size={16}/>}</button>
    <button type="button" aria-label="Panggilan suara" className={tier?.voice ? '' : 'is-locked'} onClick={() => call('voice')}>{tier?.voice ? <Phone size={19}/> : <Lock size={16}/>}</button>
    {hint && <em className="comm-hint">{hint} · <Link to="/stake">Staking</Link></em>}
  </span>;
  return <span className="comm-actions">
    <button aria-label="Chat" onClick={() => onChat(peerId, name)}><MessageCircle size={15}/></button>
    <button aria-label="Panggilan suara" className={tier?.voice ? '' : 'is-locked'} onClick={() => call('voice')}>{tier?.voice ? <Phone size={15}/> : <Lock size={13}/>}</button>
    <button aria-label="Panggilan video" className={tier?.video ? '' : 'is-locked'} onClick={() => call('video')}>{tier?.video ? <Video size={15}/> : <Lock size={13}/>}</button>
    <Link to="/pay" aria-label={`Kirim BIX ke @${name}`} title="Kirim BIX PAY" className="comm-pay-btn"><Coins size={15}/></Link>
    {hint && <em className="comm-hint">{hint} · <Link to="/stake">Staking</Link></em>}
  </span>;
}

function ChatTab({ me, tier, onOpen }: { me: string; tier: Tier | null; onOpen: (id: string, name: string) => void }) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  useEffect(() => {
    const load = async () => { void supabase.rpc('bix_chat_sync' as never, {} as never); void supabase.rpc('bix_chat_delivered' as never).then(() => {}); const { data } = await supabase.rpc('bix_chat_threads' as never); setThreads((data as Thread[] | null) ?? []); };
    void load(); const t = setInterval(() => void load(), 6000); return () => clearInterval(t);
  }, []);
  const [act, setAct] = useState<Thread | null>(null);
  const [flt, setFlt] = useState<ChatFilter>('all');
  const [flags, setFlags] = useState<ChatFlags>({});
  useEffect(() => { if (!me) return; void supabase.from('bix_chat_flags').select('peer_id,pinned,favorite').then(({ data }) => setFlags(Object.fromEntries((data ?? []).map(r => [r.peer_id, { pinned: r.pinned, favorite: r.favorite }])))); }, [me]);
  const setFlag = async (t: Thread, patch: Partial<ChatFlag>) => {
    setAct(null);
    const cur = flagOf(flags, t.peer); const next = { ...cur, ...patch };
    if (patch.pinned && !canPin(flags, t.peer)) { toast.error(`Maksimal ${MAX_PINS} chat disematkan. Lepas satu sematan dulu.`); return; }
    setFlags(f => ({ ...f, [t.peer]: next }));
    const { error } = await supabase.from('bix_chat_flags').upsert({ user_id: me, peer_id: t.peer, ...next }, { onConflict: 'user_id,peer_id' });
    if (error) { setFlags(f => ({ ...f, [t.peer]: cur })); toast.error(error.message); }
  };
  const shown = arrangeThreads(threads ?? [], flags, flt);
  const unreadChats = (threads ?? []).filter(t => t.unread > 0).length;
  const holdT = useRef<number | undefined>(undefined);
  const [confirmDlg, setConfirmDlg] = useState<BixConfirmState | null>(null);
  const clearThread = (t: Thread) => {
    setAct(null);
    setConfirmDlg({
      title: `Hapus percakapan @${t.name}?`,
      body: 'Seluruh riwayat percakapan ini akan hilang dari perangkat Anda.',
      confirmLabel: 'Hapus',
      tone: 'danger',
      onConfirm: async () => {
        const { data } = await supabase.from('bix_messages' as never).select('id').or(`and(sender_id.eq.${me},recipient_id.eq.${t.peer}),and(sender_id.eq.${t.peer},recipient_id.eq.${me})`).limit(1000);
        const ids = ((data as { id: string }[] | null) ?? []).map(x => x.id);
        for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map(id => supabase.rpc('bix_chat_delete' as never, { p_id: id, p_everyone: false } as never)));
        try { localStorage.setItem(`bc-clear-${t.peer}`, new Date().toISOString()); } catch { /* optional */ }
        setThreads(l => (l ?? []).filter(x => x.peer !== t.peer));
      },
    });
  };
  return <>
    <BixConfirmDialog state={confirmDlg} onClose={() => setConfirmDlg(null)}/>
    {act && createPortal(<div className="comm-sheet-bg" onClick={() => setAct(null)}><div className="comm-sheet" role="menu" onClick={e => e.stopPropagation()}>
      <b className="comm-sheet-title">@{act.name}</b>
      <button type="button" onClick={() => { const a = act; setAct(null); onOpen(a.peer, a.name); }}>💬 Buka chat</button>
      <button type="button" onClick={() => { const a = act; setAct(null); startBixCall(a.peer, a.name, 'voice'); }}>📞 Panggilan suara</button>
      <button type="button" onClick={() => { const a = act; setAct(null); startBixCall(a.peer, a.name, 'video'); }}>📹 Panggilan video</button>
      <button type="button" onClick={() => void setFlag(act, { pinned: !flagOf(flags, act.peer).pinned })}>{flagOf(flags, act.peer).pinned ? '📌 Lepas sematan' : '📌 Sematkan di atas'}</button>
      <button type="button" onClick={() => void setFlag(act, { favorite: !flagOf(flags, act.peer).favorite })}>{flagOf(flags, act.peer).favorite ? '💛 Hapus dari Favorit' : '💛 Tambah ke Favorit'}</button>
      <button type="button" onClick={() => { addContact({ id: act.peer, name: act.name, code: '' }); setAct(null); }}>👤 Simpan kontak</button>
      <button type="button" className="danger" onClick={() => void clearThread(act)}>🗑 Hapus seluruh percakapan</button>
      <button type="button" className="ghost" onClick={() => setAct(null)}>Batal</button>
    </div></div>, document.body)}
    {tier && !tier.chat && <p className="comm-lock"><Lock size={13}/>{tier.chat_enabled ? `BIX CHAT terbuka dengan staking mulai $${tier.min.chat}.` : 'BIX CHAT sedang ditutup oleh Admin.'}</p>}
    <nav className="bc-wa-chips">{(['all', 'unread', 'fav'] as const).map(k => <button key={k} type="button" className={flt === k ? 'is-on' : ''} aria-pressed={flt === k} onClick={() => setFlt(k)}>{k === 'all' ? 'Semua' : k === 'unread' ? 'Belum dibaca' : 'Favorit'}{k === 'unread' && unreadChats > 0 && <i className="bc-chip-n">{unreadChats}</i>}</button>)}<Link to="/call" search={{ tab: 'group' }}>Grup</Link></nav>
    <section className="comm-card bc-wa-list">
      {threads === null ? <p className="text-xs text-muted-foreground">Memuat…</p> : threads.length === 0 ? <p className="text-xs text-muted-foreground">Belum ada obrolan. Ketuk tombol emas di kanan bawah untuk mulai chat baru.</p> : shown.length === 0 ? <p className="text-xs text-muted-foreground">{flt === 'fav' ? 'Belum ada chat favorit. Tekan ⋮ pada chat lalu pilih Tambah ke Favorit.' : 'Semua pesan sudah dibaca.'}</p> :
        <ul className="comm-list">{shown.map(t => <li key={t.peer} className="comm-thread bx-chat-history"><Button variant="ghost" type="button" className="bx-chat-history-open" onClick={() => onOpen(t.peer, t.name)} onPointerDown={() => { holdT.current = window.setTimeout(() => { try { navigator.vibrate?.(12); } catch { /* optional */ } setAct(t); }, 480); }} onPointerUp={() => window.clearTimeout(holdT.current)} onPointerLeave={() => window.clearTimeout(holdT.current)} onContextMenu={e => { e.preventDefault(); setAct(t); }}><BixAvatar app="bixcall" userId={t.peer} name={t.name} online={t.online}/>
          <span className="min-w-0 flex-1 text-left"><b className="block truncate text-sm">@{t.name}{flagOf(flags, t.peer).favorite && <Heart size={11} className="bc-fav" aria-label="Favorit"/>}</b>{(() => { const d = plainText(readDraft(`p-${t.peer}`)); return d ? <small className="block truncate text-muted-foreground"><i className="bc-draft">Draf:</i> {d}</small> : <small className="block truncate text-muted-foreground">{t.mine ? 'Anda: ' : ''}{plainText(t.body)}</small>; })()}</span>
          <span className="bx-chat-history-stamp">{flagOf(flags, t.peer).pinned && <Pin size={12} className="bc-pin" aria-label="Disematkan"/>}<small className="block text-[10px] text-muted-foreground">{new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>{t.unread > 0 && <i className="comm-badge">{t.unread}</i>}</span></Button><Button variant="ghost" size="icon" type="button" className="comm-thread-more" aria-label={`Opsi @${t.name}`} onClick={() => setAct(t)}><MoreVertical size={16}/></Button></li>)}</ul>}
    </section>
  </>;
}

function CallTab({ me, tier, onChat }: { me: string; tier: Tier | null; onChat: (id: string, name: string) => void }) {
  const [hist, setHist] = useState<(Row & { peer: string; peerId: string; canCall: boolean })[]>([]);
  useEffect(() => { if (!me) return; void (async () => {
    const { data: rows } = await supabase.from('bix_calls' as never).select('*').order('created_at', { ascending: false }).limit(15);
    const list = (rows as Row[] | null) ?? []; const peers = new Map<string, Peer | null>();
    for (const r of list) { const pid = r.caller_id === me ? r.callee_id : r.caller_id; if (!peers.has(pid)) { const { data: p } = await supabase.rpc('bix_call_peer' as never, { p_user: pid } as never); peers.set(pid, p as Peer | null); } }
    setHist(list.map(r => { const pid = r.caller_id === me ? r.callee_id : r.caller_id; const p = peers.get(pid); return { ...r, peerId: pid, peer: p?.name ?? 'Member', canCall: !!p?.can_call }; }));
  })(); }, [me]);
  const [pad, setPad] = useState(false);
  return <>
    {pad && <Dialpad me={me} tier={tier} onChat={onChat}/>}
    <button type="button" className={`comm-fab${pad ? ' is-open' : ''}`} aria-label={pad ? 'Tutup papan tombol angka' : 'Buka papan tombol angka'} onClick={() => setPad(v => !v)}>{pad ? <X size={22}/> : <Grid3x3 size={22}/>}</button>
    <section className="comm-card"><h3 className="comm-h">Riwayat Panggilan</h3>
      {hist.length === 0 ? <p className="text-xs text-muted-foreground">Belum ada riwayat panggilan.</p> : <ul className="comm-list">{hist.map(h => <li key={h.id} className="comm-row">
        {(() => { const out = h.caller_id === me; const tone = callTone(h.status, out); return <>
        <span className={`comm-dir is-${tone}`} aria-hidden="true">{tone === 'miss' ? <PhoneMissed size={17}/> : out ? <PhoneOutgoing size={17}/> : <PhoneIncoming size={17}/>}</span>
        <span className="min-w-0 flex-1"><b className="block truncate text-sm">@{h.peer}</b><small className="text-muted-foreground"><em data-no-translate className={`comm-hbadge is-${tone}`}>{callLabel(h.status, out)}</em> {h.kind === 'video' ? 'Video' : 'Suara'} · {new Date(h.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}</small></span></>; })()}
        <ActionButtons peerId={h.peerId} name={h.peer} tier={tier} canCall={h.canCall} onChat={onChat}/><SaveContactBtn id={h.peerId} name={h.peer}/></li>)}</ul>}
    </section>
  </>;
}

const PAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const SUB: Record<string, string> = { '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL', '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ', '0': '+' };
function Dialpad({ me, tier, onChat }: { me: string; tier: Tier | null; onChat: (id: string, name: string) => void }) {
  const [num, setNum] = useState('');
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const press = (k: string) => { playDtmf(k); try { navigator.vibrate?.(8); } catch { /* optional */ } setFound(undefined); setNum(n => (n + k).slice(0, 20)); };
  const find = async () => {
    const t = num.trim(); if (t.length < 3) return;
    setBusy(true); const { data } = await supabase.rpc('bix_call_find' as never, { p_query: normQuery(t) } as never); setBusy(false);
    setFound((data as Found | null) ?? null);
  };
  return <section className="comm-card comm-dial">
    <h3 className="comm-h">Papan Tombol Angka</h3>
    <div className="comm-dial-num"><input value={num} onChange={e => { setNum(e.target.value.slice(0, 20)); setFound(undefined); }} inputMode="tel" placeholder="BIX-ID atau nomor WA"/>
      {num && <button type="button" aria-label="Hapus angka" onClick={() => { setNum(n => n.slice(0, -1)); setFound(undefined); }}>⌫</button>}</div>
    <div className="comm-dial-pad">{PAD.map(k => <button key={k} type="button" onClick={() => press(k)}><b>{k}</b><small>{SUB[k] ?? ''}</small></button>)}</div>
    <button type="button" className="comm-dial-go" onClick={() => void find()} disabled={busy || num.trim().length < 3}><Phone size={18}/>{busy ? 'Mencari…' : 'Cari & Panggil'}</button>
    {found === null && <p className="mt-2 text-center text-xs text-muted-foreground">Member tidak ditemukan.</p>}
    {found && <div className="comm-peer"><BixAvatar app="bixcall" userId={found.user_id} name={found.name}/><b className="min-w-0 flex-1 truncate">@{found.name}</b>
      {found.user_id === me ? <small>Akun Anda</small> : <ActionButtons peerId={found.user_id} name={found.name} tier={tier} canCall={found.can_call} onChat={onChat}/>}</div>}
    {found && found.user_id !== me && <SaveContactBtn id={found.user_id} name={found.name} code={found.code}/>}
    <SaveNumber/>
  </section>;
}

/** Gold "new chat" button on the Chat tab: saved contacts, member search and the number pad in one sheet. */
function NewChatFab({ me, tier, onChat }: { me: string; tier: Tier | null; onChat: (id: string, name: string) => void }) {
  const [open, setOpen] = useState(false); const [pad, setPad] = useState(false);
  const [ready, setReady] = useState(false); useEffect(() => { setReady(true); }, []);
  const pick = (id: string, name: string) => { setOpen(false); setPad(false); onChat(id, name); };
  return <>
    {/* Rendered on the body so the button stays at the bottom-right corner above the dock, whatever the list length. */}
    {ready && createPortal(<button type="button" className="comm-fab bc-newchat-fab" aria-label="Mulai chat baru" aria-haspopup="dialog" onClick={() => setOpen(true)}><MessageCirclePlus size={24}/></button>, document.body)}
    {open && createPortal(<div className="bixcall-page bc-newchat-bg" onClick={() => setOpen(false)}><div className="bc-newchat" role="dialog" aria-modal="true" aria-label="Mulai chat baru" onClick={e => e.stopPropagation()}>
      <header><b>Mulai chat baru</b><button type="button" aria-label="Tutup" onClick={() => setOpen(false)}><X size={18}/></button></header>
      <FindMember me={me} tier={tier} onChat={pick}/>
      <SavedContacts onChat={pick}/>
      <button type="button" className="bc-newchat-pad" aria-expanded={pad} onClick={() => setPad(v => !v)}><Grid3x3 size={16}/>{pad ? 'Tutup papan tombol angka' : 'Papan tombol angka'}</button>
      {pad && <Dialpad me={me} tier={tier} onChat={pick}/>}
    </div></div>, document.body)}
  </>;
}

function SaveNumber() {
  const [o, setO] = useState(false); const [name, setName] = useState(''); const [num, setNum] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => {
    const t = num.trim(); if (t.length < 3) { setMsg('Isi nomor BIX-ID atau HP'); return; }
    setBusy(true); const { data } = await supabase.rpc('bix_call_find' as never, { p_query: normQuery(t) } as never); setBusy(false);
    const f = data as Found | null;
    if (!f) { setMsg('Nomor belum terdaftar di BIXLINK'); return; }
    addContact({ id: f.user_id, name: name.trim() || f.name, code: f.code ?? t }); try { navigator.vibrate?.(15); } catch { /* optional */ }
    setMsg('✓ Kontak tersimpan'); setName(''); setNum(''); setTimeout(() => { setMsg(''); setO(false); }, 1500);
  };
  if (!o) return <button type="button" className="bc-save-contact" style={{ margin: '.75rem auto 0', display: 'block' }} onClick={() => setO(true)}>+ Simpan Nomor BIX / HP</button>;
  return <div className="comm-savenum" style={{ display: 'grid', gap: '.5rem', marginTop: '.75rem' }}>
    <input className="comm-dial-num" value={name} onChange={e => setName(e.target.value.slice(0, 40))} placeholder="Nama kontak"/>
    <input className="comm-dial-num" value={num} onChange={e => setNum(e.target.value.slice(0, 20))} inputMode="tel" placeholder="BIX-ID atau nomor HP/WA"/>
    <button type="button" className="comm-dial-go" disabled={busy} onClick={() => void save()}>{busy ? 'Menyimpan…' : 'Simpan Kontak'}</button>
    <button type="button" className="text-xs text-muted-foreground" onClick={() => setO(false)}>Batal</button>
    {msg && <p className="text-center text-xs">{msg}</p>}
  </div>;
}

function TierLadder({ tier }: { tier: Tier | null }) {
  if (!tier) return null;
  const steps = [['chat', MessageCircle, 'Chat', tier.min.chat], ['voice', Phone, 'Voice', tier.min.voice], ['video', Video, 'Video HD', tier.min.video], ['vip', Crown, 'VIP', tier.min.vip]] as const;
  return <section className="comm-card"><h3 className="comm-h">Fasilitas paket Anda · staking ${Number(tier.stake).toFixed(0)}</h3>
    <div className="comm-ladder">{steps.map(([k, I, l, m]) => <div key={k} className={tier[k] ? 'is-on' : ''}><I size={16}/><b>{l}</b><small>{Number(m) > 0 ? `$${m}+` : 'Gratis'}</small>{!tier[k] && <Lock size={10} className="comm-ladder-lock"/>}</div>)}</div>
    {!tier.vip && <Link to="/stake" className="comm-upgrade">Upgrade staking package to unlock the next features →</Link>}
  </section>;
}

function PrivacyTab({ tier }: { tier: Tier | null }) {
  const [perm, setPerm] = useState('all');
  const [wa, setWa] = useState('');
  const [pub, setPub] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { void (async () => {
    const { data: s } = await supabase.rpc('bix_call_settings' as never);
    const st = s as { permission?: string; whatsapp?: string; whatsapp_public?: boolean } | null;
    if (st) { setPerm(st.permission ?? 'all'); setWa(st.whatsapp ?? ''); setPub(!!st.whatsapp_public); }
  })(); }, []);
  const save = async () => {
    const { error } = await supabase.rpc('bix_call_settings_save' as never, { p_permission: perm, p_whatsapp: wa, p_public: pub } as never);
    try { navigator.vibrate?.(15); } catch { /* optional */ }
    setMsg(error ? error.message : 'Settings saved'); setTimeout(() => setMsg(''), 3000);
  };
  return <>
    <SetGroup t="Perangkat & Izin"/>
    <CallDiagnostics/>
    <NativeDeviceSettings/>
    <SetGroup t="Privasi & Kontak"/>
    <section className="comm-card">
      <h3 className="comm-h">Who can contact me</h3>
      <div className="comm-perms">{PERMS.map(([v, l]) => <button key={v} onClick={() => setPerm(v)} className={perm === v ? 'is-on' : ''}>{l}</button>)}</div>
      <h3 className="comm-h mt-4">Nomor HP / WhatsApp</h3>
      <input value={wa} onChange={e => setWa(e.target.value)} inputMode="tel" placeholder="+628123456789" className="comm-input"/>
      <label className="comm-check"><input type="checkbox" checked={pub} onChange={e => setPub(e.target.checked)}/>Show WhatsApp button to callers</label>
      <button onClick={() => void save()} className="comm-save">Save</button>
      {msg && <p className="mt-2 text-center text-xs">{msg}</p>}
      <p className="mt-3 flex items-start gap-1.5 text-[10px] text-muted-foreground"><ShieldCheck size={12} className="mt-0.5 shrink-0"/>Chats and calls connect through your BIXLINK account; your number is never shared unless you enable the WhatsApp button.</p>
    </section>
  </>;
}

type PermState = 'granted' | 'denied' | 'prompt' | 'unsupported';
function CallDiagnostics() {
  const [st, setSt] = useState<Record<'mic' | 'cam' | 'notif', PermState>>({ mic: 'prompt', cam: 'prompt', notif: 'prompt' });
  const check = async () => {
    const q = async (n: string): Promise<PermState> => { try { const r = await navigator.permissions.query({ name: n as PermissionName }); return r.state as PermState; } catch { return 'prompt'; } };
    const notif: PermState = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission === 'default' ? 'prompt' : Notification.permission as PermState;
    setSt({ mic: await q('microphone'), cam: await q('camera'), notif });
  };
  useEffect(() => { void check(); }, []);
  const ask = async () => {
    try { const m = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }); m.getTracks().forEach(t => t.stop()); } catch { /* denied */ }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission().catch(() => 'default');
    void check();
  };
  const L: Record<PermState, string> = { granted: '✓ Aktif', denied: '✕ Ditolak', prompt: '• Belum diizinkan', unsupported: '— Tidak didukung' };
  const rows = [['Mikrofon', st.mic], ['Kamera', st.cam], ['Notifikasi', st.notif]] as const;
  return <section className="comm-card"><h3 className="comm-h">Diagnostik perangkat</h3>
    <ul className="bc-diag">{rows.map(([n, v]) => <li key={n}><span>{n}</span><b className={`is-${v}`}>{L[v]}</b></li>)}</ul>
    {rows.some(([, v]) => v === 'denied') && <p className="mt-2 text-[11px] text-muted-foreground">Izin yang ditolak harus diaktifkan lewat Setelan HP → Aplikasi → BIXLINK / Chrome → Izin.</p>}
    <div className="bc-diag-act"><button type="button" onClick={() => void ask()}>Minta izin</button><button type="button" onClick={() => window.dispatchEvent(new Event('bix-call-sim'))}>📞 Uji panggilan masuk</button></div>
  </section>;
}

function VideoQualitySetting() {
  const [q, setQ] = useState<VideoQuality>('auto');
  useEffect(() => { try { const v = localStorage.getItem(VQ_KEY); if (v === 'saver' || v === 'hd') setQ(v); } catch { /* private mode */ } }, []);
  const pick = (v: VideoQuality) => { setQ(v); try { localStorage.setItem(VQ_KEY, v); } catch { /* private mode */ } };
  const opts: [VideoQuality, string, string][] = [['auto', 'Otomatis', 'Menyesuaikan Wi-Fi / seluler — HD saat sinyal kuat, turun mulus saat lemah'], ['saver', 'Hemat Data & Baterai', '540p · ~0,75 Mbps — HP lebih dingin, kuota hemat'], ['hd', 'Kualitas Maksimal', '720p HD · ~2,5 Mbps — terbaik di Wi-Fi']];
  return <section className="comm-card"><div className="flex flex-col gap-2">{opts.map(([v, t, d]) => <button key={v} type="button" onClick={() => pick(v)} aria-pressed={q === v} className={`text-left rounded-2xl border px-3 py-2 ${q === v ? 'border-primary bg-primary/10' : 'border-border'}`}><b className="block text-sm">{q === v ? '● ' : '○ '}{t}</b><small className="text-muted-foreground">{d}</small></button>)}</div><small className="block mt-2 text-muted-foreground">Berlaku pada video call berikutnya.</small></section>;
}
function RingSetting() {
  const [v, setV] = useState(0.7);
  const [id, setId] = useState('lux');
  const [dev, setDev] = useState('');
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => { setV(getRingVolume()); setId(getRingId()); void loadDeviceRingtone().then(f => setDev(f?.name ?? '')); return () => stopRef.current?.(); }, []);
  const test = (rid = id) => { stopRef.current?.(); const stop = startChosenRingtone(rid); stopRef.current = stop; setTimeout(() => { stop(); if (stopRef.current === stop) stopRef.current = null; }, 4000); };
  const pick = (rid: string) => { if (rid === 'device' && !dev) { fileRef.current?.click(); return; } setId(rid); setRingId(rid); test(rid); };
  const upload = async (f: File) => {
    if (!f.type.startsWith('audio/')) { setNote('Select an audio file (MP3, M4A, WAV, OGG).'); return; }
    if (f.size > 8 * 1024 * 1024) { setNote('Maksimal 8 MB.'); return; }
    await saveDeviceRingtone(f); setDev(f.name); setId('device'); setRingId('device'); setNote('Ringtone saved on this phone'); test('device');
  };
  return <><h3 className="comm-h mt-4">Nada dering BIX CALL</h3>
    <div className="comm-ring"><input type="range" min={0} max={1} step={0.1} value={v} aria-label="Volume nada dering" onChange={e => { const n = Number(e.target.value); setV(n); setRingVolume(n); }}/>
      <span>{v === 0 ? 'Senyap' : `${Math.round(v * 100)}%`}</span><button type="button" onClick={() => test()}>▶ Tes</button></div>
    <div className="comm-ring-list">{RINGTONES.map(r => <button key={r.id} type="button" className={id === r.id ? 'is-on' : ''} onClick={() => pick(r.id)}>
      <span>{r.id === 'device' ? `📱 ${dev ? dev : r.name}` : `🔔 ${r.name}`}</span><small>{id === r.id ? '✓ Dipakai' : '▶'}</small></button>)}</div>
    <div className="comm-ring mt-2"><button type="button" onClick={() => fileRef.current?.click()}>📁 {dev ? 'Change tone from phone' : 'Select tone from phone'}</button>
      {dev && <button type="button" onClick={() => { void clearDeviceRingtone(); setDev(''); if (id === 'device') { setId('lux'); setRingId('lux'); } }}>Delete</button>}</div>
    <input ref={fileRef} type="file" accept="audio/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }}/>
    {note && <p className="mt-1 text-center text-[10px] text-muted-foreground">{note}</p>}</>;
}

function Ticks({ two }: { two: boolean }) {
  return <svg viewBox="0 0 18 11" width="17" height="11" aria-hidden style={{ display: 'inline-block', marginLeft: 4, verticalAlign: '-1px' }} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 6l3 3 6-7"/>{two && <path d="M7.5 8.6L8.5 9l6-7"/>}</svg>;
}
const QUICK = ['Halo! 👋', 'Bisa bicara sekarang?', 'Sebentar ya', 'Siap 👍', 'Cek BIX PAY 🪙', 'Terima kasih 🙏'];
function ChatRoom({ me, peer, tier, onBack }: { me: string; peer: { id: string; name: string }; tier: Tier | null; onBack: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [calls, setCalls] = useState<Row[]>([]);
  const tick = useRef(0);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [canCall, setCanCall] = useState(false);
  const [name, setName] = useState(peer.name);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<PeerState>({});
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [menu, setMenu] = useState<Msg | null>(null);
  const [fwd, setFwd] = useState<Msg | null>(null);
  useChatDraft(`p-${peer.id}`, text, setText, !!editing);
  // Search runs on the whole conversation, not only the loaded page, and lists what it finds.
  const [finding, setFinding] = useState(false); const [q, setQ] = useState(''); const [hits, setHits] = useState<Msg[] | null>(null);
  useEffect(() => {
    const s = q.trim(); if (!finding || s.length < 2) { setHits(null); return; }
    let on = true;
    const t = setTimeout(() => {
      void supabase.from('bix_messages' as never).select('*').or(`and(sender_id.eq.${me},recipient_id.eq.${peer.id}),and(sender_id.eq.${peer.id},recipient_id.eq.${me})`).is('deleted_at', null).ilike('body', `%${s.replace(/[\\%_]/g, c => `\\${c}`)}%`).order('created_at', { ascending: false }).limit(50)
        .then(({ data }) => { if (on) setHits(((data as Msg[] | null) ?? []).filter(m => !(m.hidden_by ?? []).includes(me))); });
    }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [q, finding, me, peer.id]);
  const fileRef = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const typingAt = useRef(0);
  const locked = !!tier && !tier.chat;
  const peerCard = useBixCard(peer.id);

  const sync = async (typing: boolean) => {
    const { data } = await supabase.rpc('bix_chat_sync' as never, { p_peer: peer.id, p_typing: typing } as never);
    if (data) setState(data as PeerState);
  };
  useEffect(() => {
    void supabase.rpc('bix_call_peer' as never, { p_user: peer.id } as never).then(({ data }) => { const p = data as Peer | null; if (p) { setCanCall(p.can_call); setName(p.name); } });
    const load = async () => {
      const { data } = await supabase.from('bix_messages' as never).select('*').or(`and(sender_id.eq.${me},recipient_id.eq.${peer.id}),and(sender_id.eq.${peer.id},recipient_id.eq.${me})`).order('created_at', { ascending: false }).limit(80);
      const rows = ((data as Msg[] | null) ?? []).filter(m => !(m.hidden_by ?? []).includes(me)).reverse();
      setMsgs(rows);
      // Starred copies follow later edits and deletions of the message they point at.
      const stars = readStars(); const byId = new Map(rows.map(m => [m.id, m]));
      const synced = stars.flatMap(x => { const m = byId.get(x.id); if (!m) return [x]; if (m.deleted_at) return []; return m.body === x.body && !!m.edited_at === !!x.edited ? [x] : [{ ...x, body: m.body, ...(m.edited_at ? { edited: true } : {}) }]; });
      if (synced.length !== stars.length || synced.some((x, i) => x !== stars[i])) writeStars(synced);
      void supabase.rpc('bix_chat_read' as never, { p_peer: peer.id } as never).then(() => {});
      if (++tick.current % 5 === 1) { const { data: cl } = await supabase.from('bix_calls' as never).select('id,caller_id,callee_id,kind,status,created_at').or(`and(caller_id.eq.${me},callee_id.eq.${peer.id}),and(caller_id.eq.${peer.id},callee_id.eq.${me})`).order('created_at', { ascending: false }).limit(30); const cut = (() => { try { return localStorage.getItem(`bc-clear-${peer.id}`) ?? ''; } catch { return ''; } })(); setCalls(((cl as Row[] | null) ?? []).filter(c => c.created_at > cut)); }
    };
    if (!me) return;
    void load(); void sync(false);
    const t = setInterval(() => void load(), 3000);
    const s = setInterval(() => void sync(Date.now() - typingAt.current < 4000), 2500);
    return () => { clearInterval(t); clearInterval(s); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, peer.id]);
  const firstScroll = useRef(true);
  const feed = useRef<HTMLDivElement>(null); const jl = useJumpLatest(feed, end, msgs.map(m => m.id), msgs[msgs.length - 1]?.sender_id === me);
  useEffect(() => {
    const go = () => { if (jl.pinned.current) end.current?.scrollIntoView({ block: 'end' }); };
    go(); if (!firstScroll.current || msgs.length === 0) return;
    firstScroll.current = false;
    // Images/videos finish loading later and push the list; keep pinning to the newest message briefly.
    const ts = [80, 250, 600, 1200, 2000].map(d => setTimeout(go, d));
    return () => ts.forEach(clearTimeout);
  }, [msgs.length, calls.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Full-screen room that tracks the visible area, so the keyboard never pushes the page up.
  const roomRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const vv = window.visualViewport; const el = roomRef.current;
    document.documentElement.classList.add('comm-room-open');
    const fit = () => { if (!el) return; const h = vv?.height ?? window.innerHeight; el.style.height = `${h}px`; el.style.transform = `translateY(${vv?.offsetTop ?? 0}px)`; window.scrollTo(0, 0); end.current?.scrollIntoView({ block: 'end' }); };
    fit(); vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
    return () => { vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); document.documentElement.classList.remove('comm-room-open'); };
  }, []);

  const onType = (v: string) => {
    setText(v);
    const first = Date.now() - typingAt.current > 4000;
    typingAt.current = v ? Date.now() : 0;
    if (v && first) void sync(true);
  };
  const fail = (e: string) => { setErr(e); setTimeout(() => setErr(''), 4000); };
  const added = (data: unknown) => { setMsgs(m => [...m, data as Msg]); pushNotify('chat', (data as Msg | null)?.id); };

  const send = async () => {
    const b = text.trim(); if (!b) return;
    setText(''); typingAt.current = 0;
    if (editing) {
      const e = editing; setEditing(null);
      const { data, error } = await supabase.rpc('bix_chat_edit' as never, { p_id: e.id, p_body: b } as never);
      if (error) { fail(error.message); setText(b); setEditing(e); return; }
      const row = data as Msg | null; if (row) setMsgs(list => list.map(x => x.id === row.id ? row : x));
      return;
    }
    const r = replyTo; setReplyTo(null);
    const { data, error } = await supabase.rpc('bix_chat_send' as never, { p_to: peer.id, p_body: b, p_reply: r?.id ?? null } as never);
    if (error) { fail(error.message); setText(b); setReplyTo(r); return; }
    void supabase.rpc('bix_chat_read' as never, { p_peer: peer.id } as never).then(() => {});
    added(data);
  };
  const upload = async (blob: Blob, kind: 'image' | 'voice', ext: string, to = peer.id, forwarded = false, body = '') => {
    if (blob.size > 10 * 1024 * 1024) { fail('File maksimal 10 MB'); return false; }
    setBusy(true);
    const path = `${me}/${to}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('bix-chat').upload(path, blob, { contentType: blob.type || 'application/octet-stream' });
    if (up.error) { setBusy(false); fail(up.error.message); return false; }
    const r = forwarded ? null : replyTo; if (!forwarded) setReplyTo(null);
    const { data, error } = await supabase.rpc('bix_chat_send_media' as never, { p_to: to, p_kind: kind, p_path: path, p_body: body, p_reply: r?.id ?? null, p_forwarded: forwarded } as never);
    setBusy(false);
    if (error) { fail(error.message); return false; }
    if (to === peer.id) added(data); else pushNotify('chat', (data as Msg | null)?.id);
    return true;
  };
  const [stkOpen, setStkOpen] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0); const recCancel = useRef(false);
  useEffect(() => { if (!recording) return; const t = setInterval(() => setRecSecs(x => x + 1), 1000); return () => clearInterval(t); }, [recording]);
  const cancelRec = () => { recCancel.current = true; recStop.current?.(); };
  // Voice notes use the phone's hardware MediaRecorder (webm/opus or m4a); a light level meter flags silent recordings.
  const recStop = useRef<(() => void) | null>(null);
  const toggleRec = async () => {
    if (rec.current || recStop.current) { recStop.current?.(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      setRecSecs(0); recCancel.current = false; const t0 = Date.now(); let peak = 0;
      // Level meter only (no ScriptProcessor): detects silent recordings caused by blocked mic permission.
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = AC ? new AC() : null; void ctx?.resume().catch(() => {});
      const an = ctx?.createAnalyser(); if (ctx && an) { an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an); }
      const buf = new Float32Array(512);
      const meter = setInterval(() => { if (!an) return; an.getFloatTimeDomainData(buf); for (let i = 0; i < buf.length; i += 4) peak = Math.max(peak, Math.abs(buf[i]!)); }, 100);
      const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
      const mime = typeof MediaRecorder !== 'undefined' ? types.find(t => MediaRecorder.isTypeSupported?.(t)) : undefined;
      if (typeof MediaRecorder === 'undefined') throw new Error('no-recorder');
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        rec.current = null; clearInterval(meter); stream.getTracks().forEach(t => t.stop()); void ctx?.close().catch(() => {});
        if (recCancel.current || Date.now() - t0 < 700 || !chunks.length) return;
        if (an && peak < 0.003) fail('Suara rekaman sangat pelan — pastikan izin mikrofon BIXLINK aktif.');
        const type = mr.mimeType || mime || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        void upload(new Blob(chunks, { type: type.split(';')[0] ?? type }), 'voice', ext);
      };
      const stop = () => { recStop.current = null; setRecording(false); clearTimeout(cap); if (mr.state !== 'inactive') mr.stop(); };
      const cap = setTimeout(stop, 120000);
      rec.current = mr; mr.start(250); recStop.current = stop; setRecording(true);
    } catch { fail('Izin mikrofon ditolak atau perekam tidak didukung'); }
  };
  const [payOpen, setPayOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The composer's blur traps the fixed backdrop inside it, so outside taps are caught on the document instead.
  useEffect(() => { if (!menuOpen) return; const h = (e: PointerEvent) => { if (!(e.target instanceof Element) || !e.target.closest('.bc-attach, .bc-plus')) setMenuOpen(false); }; document.addEventListener('pointerdown', h, true); return () => document.removeEventListener('pointerdown', h, true); }, [menuOpen]);
  const [roomMenu, setRoomMenu] = useState(false); const [starOpen, setStarOpen] = useState(false);
  const roomMenuRef = useDismissMenu(roomMenu, () => setRoomMenu(false));
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const pay = async () => {
    const a = Number(amt); if (!(a > 0)) return fail('Masukkan jumlah BIX');
    setBusy(true);
    const { data, error } = await supabase.rpc('bix_chat_pay' as never, { p_to: peer.id, p_amount: a, p_note: note } as never);
    setBusy(false);
    if (error) return fail(error.message);
    setPayOpen(false); setAmt(''); setNote(''); try { navigator.vibrate?.(20); } catch { /* optional */ }
    added(data);
  };

  const clearAll = async () => {
    setConfirmDlg({
      title: `Bersihkan chat @${name}?`,
      body: 'Semua teks, gambar, video, dan pesan suara akan hilang dari perangkat Anda.',
      confirmLabel: 'Bersihkan',
      tone: 'danger',
      onConfirm: async () => {
        const ids = msgs.map(m => m.id); setMsgs([]); setCalls([]);
        for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map(id => supabase.rpc('bix_chat_delete' as never, { p_id: id, p_everyone: false } as never)));
        try { localStorage.setItem(`bc-clear-${peer.id}`, new Date().toISOString()); } catch { /* optional */ }
      },
    });
  };
  const remove = async (m: Msg, everyone: boolean) => {
    setMenu(null);
    const { data, error } = await supabase.rpc('bix_chat_delete' as never, { p_id: m.id, p_everyone: everyone } as never);
    if (error) return fail(error.message);
    const p = (data as { path?: string | null } | null)?.path;
    if (p) void supabase.storage.from('bix-chat').remove([p]);
    setMsgs(list => everyone ? list.map(x => x.id === m.id ? { ...x, deleted_at: new Date().toISOString(), body: 'Pesan dihapus', kind: 'text', media_path: null } : x) : list.filter(x => x.id !== m.id));
  };
  const forward = async (m: Msg, to: { id: string; name: string }) => {
    setFwd(null);
    if (m.kind === 'image' || m.kind === 'voice') {
      if (!m.media_path) return fail('Lampiran tidak tersedia');
      setBusy(true);
      const dl = await supabase.storage.from('bix-chat').download(m.media_path);
      setBusy(false);
      if (dl.error || !dl.data) return fail('Gagal memuat lampiran');
      const ext = (m.media_path.split('.').pop() || 'bin').slice(0, 5);
      if (await upload(dl.data, m.kind, ext, to.id, true)) toastOk(`Diteruskan ke @${to.name}`);
      return;
    }
    const { data, error } = await supabase.rpc('bix_chat_send' as never, { p_to: to.id, p_body: m.body, p_forwarded: true } as never);
    if (error) return fail(error.message);
    if (to.id === peer.id) added(data); else { pushNotify('chat', (data as Msg | null)?.id); toastOk(`Diteruskan ke @${to.name}`); }
  };
  const docRef = useRef<HTMLInputElement>(null);
  const [payMode, setPayMode] = useState<'send' | 'request'>('send');
  const sendFile = async (f: File) => {
    if (f.size > 10 * 1024 * 1024) return fail('File maksimal 10 MB');
    setBusy(true);
    const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
    const path = `${me}/${peer.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('bix-chat').upload(path, f, { contentType: f.type || 'application/octet-stream' });
    if (up.error) { setBusy(false); return fail(up.error.message); }
    const { data, error } = await supabase.rpc('bix_chat_send_file' as never, { p_to: peer.id, p_path: path, p_name: f.name, p_size: f.size, p_mime: f.type } as never);
    setBusy(false);
    if (error) return fail(error.message);
    added(data);
    return true;
  };
  const camRef = useRef<HTMLInputElement>(null);
  // Picking a photo or video only opens the review screen; nothing is sent until the member confirms.
  const [draft, setDraft] = useState<{ file: File; url: string; video: boolean } | null>(null);
  const [cap, setCap] = useState('');
  const editRef = useRef<PhotoEditorHandle>(null);
  const closeDraft = () => { setDraft(d => { if (d) URL.revokeObjectURL(d.url); return null; }); setCap(''); };
  const pickMedia = (f: File) => {
    const video = f.type.startsWith('video/');
    if (!video && !f.type.startsWith('image/')) return fail('Pilih file foto atau video.');
    if (video && f.size > 10 * 1024 * 1024) return fail('Video maksimal 10 MB');
    setCap(''); setDraft({ file: f, url: URL.createObjectURL(f), video });
  };
  const sendDraft = async () => {
    const d = draft; if (!d || busy) return;
    const note = cap.trim().slice(0, 1000);
    if (d.video) {
      // The file message carries no text, so a video caption follows as its own message right below it.
      if ((await sendFile(d.file)) !== true) return;
      if (note) { const { data, error } = await supabase.rpc('bix_chat_send' as never, { p_to: peer.id, p_body: note } as never); if (error) fail(error.message); else added(data); }
      closeDraft(); return;
    }
    setBusy(true);
    let src = d.file;
    try { src = (await editRef.current?.exportFile()) ?? d.file; } catch { setBusy(false); return fail('Gagal menyimpan hasil edit foto. Coba lagi.'); }
    const b = await compressImage(src);
    setBusy(false);
    if (await upload(b, 'image', b === src ? (src.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5) : 'jpg', peer.id, false, note)) closeDraft();
  };
  const request = async () => {
    const a = Number(amt); if (!(a > 0)) return fail('Masukkan jumlah BIX');
    setBusy(true);
    const { data, error } = await supabase.rpc('bix_chat_request' as never, { p_to: peer.id, p_amount: a, p_note: note } as never);
    setBusy(false);
    if (error) return fail(error.message);
    setPayOpen(false); setAmt(''); setNote(''); added(data);
  };
  const [confirmDlg, setConfirmDlg] = useState<BixConfirmState | null>(null);
  const runReqAct = async (m: Msg, a: 'pay' | 'decline' | 'cancel') => {
    setBusy(true);
    const { data, error } = await supabase.rpc('bix_chat_request_act' as never, { p_id: m.id, p_action: a } as never);
    setBusy(false);
    if (error) return fail(error.message);
    const st = a === 'pay' ? 'paid' : a === 'decline' ? 'declined' : 'cancelled';
    setMsgs(l => l.map(x => x.id === m.id ? { ...x, meta: { ...x.meta, status: st } } : x));
    if (a === 'pay') { try { navigator.vibrate?.(20); } catch { /* optional */ } added(data); }
  };
  const reqAct = async (m: Msg, a: 'pay' | 'decline' | 'cancel') => {
    if (a === 'pay') {
      setConfirmDlg({
        title: 'Konfirmasi BIX PAY',
        body: `Kirim ${fmtBix(m.meta?.amount)} BIX ke @${name} via BIX PAY?`,
        confirmLabel: 'Kirim BIX',
        tone: 'gold',
        onConfirm: () => runReqAct(m, a),
      });
      return;
    }
    await runReqAct(m, a);
  };
  const react = async (m: Msg, e: string) => {
    setMenu(null);
    const { data, error } = await supabase.rpc('bix_chat_react' as never, { p_id: m.id, p_emoji: e } as never);
    if (error) return fail(error.message);
    setMsgs(l => l.map(x => x.id === m.id ? { ...x, reactions: (data as Record<string, string> | null) ?? {} } : x));
  };
  const pin = async (m: Msg, on: boolean) => {
    setMenu(null);
    const { error } = await supabase.rpc('bix_chat_pin' as never, { p_id: m.id, p_pin: on } as never);
    if (error) return fail(error.message);
    const now = new Date().toISOString();
    setMsgs(l => l.map(x => x.id === m.id ? { ...x, pinned_at: on ? now : null } : on ? { ...x, pinned_at: null } : x));
  };
  const [ok, setOk] = useState('');
  const [quick, setQuick] = useState(false);
  const [picked, setPicked] = useState<string | null>(null); const skipTap = useRef(false);
  const toastOk = (t: string) => { setOk(t); setTimeout(() => setOk(''), 2500); };

  // long-press to open the message menu
  const press = useRef<number | undefined>(undefined);
  const holdStart = (m: Msg) => { if (m.deleted_at) return; press.current = window.setTimeout(() => { try { navigator.vibrate?.(12); } catch { /* optional */ } skipTap.current = true; setPicked(null); setMenu(m); }, 420); };
  const holdEnd = () => { window.clearTimeout(press.current); };
  // Swipe right on a bubble to reply (WhatsApp gesture); vertical scrolling is left alone.
  const swipe = useRef<{ x: number; y: number; m: Msg; el: HTMLElement; dx: number } | null>(null);
  const swipeStart = (e: React.PointerEvent<HTMLElement>, m: Msg) => { if (m.deleted_at || locked || e.pointerType === 'mouse') return; swipe.current = { x: e.clientX, y: e.clientY, m, el: e.currentTarget, dx: 0 }; };
  const swipeMove = (e: React.PointerEvent<HTMLElement>) => { const s0 = swipe.current; if (!s0) return; const dx = e.clientX - s0.x; const dy = Math.abs(e.clientY - s0.y);
    if (dy > 24 && dx < 24) { s0.el.style.transform = ''; swipe.current = null; return; }
    if (dx > 8) { holdEnd(); skipTap.current = true; s0.dx = Math.min(dx, 90); s0.el.style.transform = `translateX(${s0.dx}px)`; s0.el.classList.toggle('is-swipe-ready', s0.dx > 60); } };
  const swipeEnd = (_e: React.PointerEvent<HTMLElement>, cancel = false) => { const s0 = swipe.current; swipe.current = null; if (!s0) return; s0.el.style.transform = ''; s0.el.classList.remove('is-swipe-ready');
    if (!cancel && s0.dx > 60) { try { navigator.vibrate?.(10); } catch { /* optional */ } setReplyTo(s0.m); } };
  const findMsg = (id?: string | null) => msgs.find(x => x.id === id);
  const pinned = msgs.find(x => x.pinned_at && !x.deleted_at);
  const jump = (id: string) => document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  return <main ref={roomRef} className="comm-room is-full mx-auto max-w-xl">
    <header className="comm-room-head">
      <button onClick={async () => { await supabase.rpc('bix_chat_read' as never, { p_peer: peer.id } as never); onBack(); }} aria-label="Kembali"><ArrowLeft size={18}/></button>
      <button type="button" className="comm-head-id" aria-label={`Profil @${name}`} onClick={() => setQuick(true)}><BixAvatar app="bixcall" userId={peer.id} name={name} online={state.online}/></button>
      <span className="min-w-0 flex-1 cursor-pointer" role="button" tabIndex={0} onClick={() => setQuick(true)} onKeyDown={e => { if (e.key === 'Enter') setQuick(true); }}><b className="block truncate text-sm">@{name}</b><small className={`comm-status${state.typing ? ' is-typing' : state.online ? ' is-online' : ' is-off'}`}><i/>{seenText(state)}</small>{peerCard?.status_text && <em className="comm-statusline">{peerCard.status_text}</em>}</span>
      <ActionButtons compact peerId={peer.id} name={name} tier={tier} canCall={canCall} onChat={() => {}}/>
      <span ref={roomMenuRef} className="comm-kebab"><Button variant="ghost" size="icon" type="button" aria-label="Menu chat" aria-expanded={roomMenu} onClick={() => setRoomMenu(v => !v)}><MoreVertical size={19}/></Button>
        {roomMenu && <span className="comm-kebab-menu" role="menu" onClick={() => setRoomMenu(false)}>
          <button type="button" role="menuitem" onClick={() => setPayOpen(true)}>Kirim BIX</button>
          <button type="button" role="menuitem" onClick={() => setFinding(true)}>Cari pesan</button>
          <button type="button" role="menuitem" onClick={() => setStarOpen(true)}>Pesan berbintang</button>
          <Link to="/pay" role="menuitem">BIX PAY</Link>
          <button type="button" role="menuitem" className="danger" onClick={() => void clearAll()}>Bersihkan chat</button>
        </span>}</span>
    </header>
    <p className="bcl-e2e"><Lock size={11}/>Sovereign Encrypted Channel</p>
    {quick && createPortal(<div className="bcl-qp-bg" onClick={() => setQuick(false)}><div className="bcl-qp" role="dialog" aria-label={`Profil @${name}`} onClick={e => e.stopPropagation()}>
      <header><b>@{name}</b><small>{seenText(state)}</small><button type="button" aria-label="Tutup" onClick={() => setQuick(false)}><X size={16}/></button></header>
      <div className="bcl-qp-photo"><BixAvatar app="bixcall" userId={peer.id} name={name} online={state.online}/></div>
      <p className="bcl-qp-about">{peerCard?.status_text || 'Belum ada status.'}</p>
      <nav>
        <button type="button" disabled={!canCall || locked} onClick={() => { setQuick(false); startBixCall(peer.id, name, 'voice'); }}><Phone size={18}/><span>Suara</span></button>
        <button type="button" disabled={!canCall || locked} onClick={() => { setQuick(false); startBixCall(peer.id, name, 'video'); }}><Video size={18}/><span>Video</span></button>
        <button type="button" onClick={() => setQuick(false)}><MessageCircle size={18}/><span>Chat</span></button>
        <Link to="/call" search={{ tab: 'contacts' }} onClick={() => { setQuick(false); onBack(); }}><Info size={18}/><span>Detail</span></Link>
      </nav>
    </div></div>, document.body)}
    {starOpen && <div className="comm-sheet-bg" onClick={() => setStarOpen(false)}><div className="comm-sheet" onClick={e => e.stopPropagation()}><StarredList peer={peer.id} onOpen={() => setStarOpen(false)}/><button type="button" className="ghost" onClick={() => setStarOpen(false)}>Tutup</button></div></div>}
    {finding && <div className="bc-find" role="search">
      <div className="bc-find-bar"><Search size={15}/><input autoFocus value={q} maxLength={60} placeholder="Cari pesan di chat ini…" aria-label="Cari pesan di chat ini" onChange={e => setQ(e.target.value)}/><small>{hits ? `${hits.length} hasil` : 'Min. 2 huruf'}</small><button type="button" aria-label="Tutup pencarian" onClick={() => { setFinding(false); setQ(''); }}><X size={16}/></button></div>
      {hits && <ul className="bc-find-list">{hits.length === 0 ? <li className="is-empty">Tidak ada pesan yang cocok.</li> : hits.map(h => <li key={h.id}><button type="button" onClick={() => { if (findMsg(h.id)) { setFinding(false); setQ(''); setTimeout(() => jump(h.id), 60); } else toastOk('Pesan lama — isi lengkapnya ada di daftar ini'); }}><b>{h.sender_id === me ? 'Anda' : `@${name}`}<small>{new Date(h.created_at).toLocaleString([], { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></b><span>{plainText(h.body)}</span></button></li>)}</ul>}
    </div>}
    {pinned && !finding && <button type="button" className="comm-pinbar" onClick={() => jump(pinned.id)}><b>📌 Disematkan</b><span>{plainText(pinned.body)}</span></button>}
    <div ref={feed} className="comm-msgs" onScroll={jl.onScroll} onClick={() => setPicked(null)}>
      {msgs.length === 0 && <p className="text-center text-xs text-muted-foreground">Mulai percakapan dengan @{name}</p>}
      {[...msgs.map(m => ({ at: m.created_at, m, c: null as Row | null })), ...calls.map(c => ({ at: c.created_at, m: null as Msg | null, c }))].sort((a, b) => a.at.localeCompare(b.at)).map(({ at, m, c }, i, all) => {
        const day = dayLabel(at); const sep = i === 0 || dayLabel(all[i - 1]!.at) !== day ? <div key={`day-${at}`} className="comm-daysep"><span>{day}</span></div> : null;
        const row = (() => {
        if (c) { const out = c.caller_id === me; const missed = ['missed', 'declined', 'cancelled', 'ringing'].includes(c.status); return <div key={`call-${c.id}`} className={`comm-calllog ${missed ? 'is-missed' : ''}`}>
          <span>{c.kind === 'video' ? <Video size={14}/> : <Phone size={14}/>}{missed ? (out ? 'Panggilan tidak dijawab' : 'Panggilan tak terjawab') : out ? 'Panggilan keluar' : 'Panggilan masuk'} · {c.kind === 'video' ? 'Video' : 'Suara'}</span>
          <small>{new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
          <button type="button" aria-label="Panggil balik" onClick={() => startBixCall(peer.id, name, c.kind === 'video' ? 'video' : 'voice')}>Panggil balik</button>
        </div>; }
        if (!m) return null;
        const mine = m.sender_id === me;
        const q = m.reply_to ? findMsg(m.reply_to) : undefined;
        return <p key={m.id} id={`msg-${m.id}`} onDoubleClick={() => { if (!m.deleted_at && !locked) void react(m, '❤️'); }} className={`${mine ? 'is-me' : ''}${m.kind && m.kind !== 'text' ? ' is-media' : ''}${m.kind === 'voice' && !m.deleted_at ? ' is-voice' : ''}${m.kind === 'image' && m.body === STICKER_BODY && !m.deleted_at ? ' is-sticker' : ''}${m.deleted_at ? ' is-deleted' : ''}${picked === m.id ? ' is-picked' : ''}`}
          onClick={e => { if ((e.target as HTMLElement).closest('.comm-voice, .comm-vopt, .bc-quick, button, a, audio, video')) return; e.stopPropagation(); if (skipTap.current) { skipTap.current = false; return; } if (m.deleted_at) return; setPicked(v => v === m.id ? null : m.id); }}
          onPointerDown={e => { skipTap.current = false; if ((e.target as HTMLElement).closest('.comm-voice, .comm-vopt, button, a, audio, video')) return; holdStart(m); swipeStart(e, m); }} onPointerMove={swipeMove} onPointerUp={e => { holdEnd(); swipeEnd(e); }} onPointerLeave={holdEnd} onPointerCancel={e => { holdEnd(); swipeEnd(e, true); }} onContextMenu={e => { e.preventDefault(); if ((e.target as HTMLElement).closest('.comm-voice, .comm-vopt, button')) return; if (!m.deleted_at) setMenu(m); }}>
          {m.forwarded && !m.deleted_at && <em className="comm-fwd">↪ Diteruskan</em>}
          {m.reply_to && !m.deleted_at && <span className="comm-quote"><b>{q ? (q.sender_id === me ? 'Anda' : `@${name}`) : 'Balasan'}</b>{q?.deleted_at ? 'Pesan dihapus' : plainText(q?.body ?? m.reply_body ?? 'Pesan sebelumnya')}</span>}
          {m.deleted_at ? <span>🚫 {mine ? 'Anda menghapus pesan ini' : 'Pesan ini telah dihapus'}</span> : m.kind && m.kind !== 'text' ? <ChatMedia m={m} me={me} onAct={(x, a) => void reqAct(x, a)}/> : <><span className="bc-txt"><LinkText text={m.body}/></span><LinkCard text={m.body}/></>}
          <small className="comm-message-time">{m.pinned_at && '📌 '}{m.edited_at && !m.deleted_at && 'Diedit · '}{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{mine && !m.deleted_at && <span className={`comm-tick ${m.read_at ? 'is-read' : m.delivered_at ? 'is-delivered' : 'is-sent'}`} aria-label={m.read_at ? 'Dibaca (centang 2 hijau)' : m.delivered_at ? 'Diterima perangkat' : 'Terkirim, penerima offline'}><Ticks two={!!(m.read_at || m.delivered_at)}/></span>}</small>
          {!m.deleted_at && Object.keys(m.reactions ?? {}).length > 0 && <span className="comm-reacts">{Object.entries(Object.values(m.reactions ?? {}).reduce<Record<string, number>>((a, e) => { a[e] = (a[e] ?? 0) + 1; return a; }, {})).map(([e, n]) => <button type="button" key={e} className={m.reactions?.[me] === e ? 'is-mine' : ''} onClick={ev => { ev.stopPropagation(); void react(m, e); }}>{e}{n > 1 && <i>{n}</i>}</button>)}</span>}
          {picked === m.id && !m.deleted_at && <span className="bc-quick" role="group" aria-label="Reaksi cepat" ref={el => { el?.scrollIntoView({ block: 'nearest' }); }} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
            {REACTS.map(e => <button key={e} type="button" aria-pressed={m.reactions?.[me] === e} aria-label={`Reaksi cepat ${e}`} disabled={locked} onClick={() => { setPicked(null); void react(m, e); }}>{e}</button>)}
            <button type="button" className="is-tool" aria-label="Balas pesan ini" disabled={locked} onClick={() => { setPicked(null); setReplyTo(m); }}>↩</button>
            <button type="button" className="is-tool" aria-label="Opsi pesan lainnya" onClick={() => { setPicked(null); setMenu(m); }}>⋯</button>
          </span>}
          {!m.deleted_at && m.kind !== 'voice' && <button type="button" className="comm-more" aria-label="Opsi pesan" onClick={() => setMenu(m)}>⋯</button>}
          {!m.deleted_at && m.kind === 'voice' && <button type="button" className="comm-vopt" aria-label="Opsi pesan suara" onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setMenu(m); }}>⋯</button>}
        </p>;
        })();
        return sep ? [sep, row] : row;
      })}
      {state.typing && <p className="comm-typing" aria-live="polite"><i/><i/><i/></p>}
      <JumpLatest away={jl.away} fresh={jl.fresh} onJump={jl.jump}/>
      <div ref={end}/>
    </div>
    {err && <p className="comm-err">{err}</p>}
    {ok && <p className="comm-busy">{ok}</p>}
    {busy && <p className="comm-busy">Mengirim…</p>}
    {menu && <div className="comm-sheet-bg" onClick={() => setMenu(null)}><div className="comm-sheet" role="menu" onClick={e => e.stopPropagation()}>
      <p className="comm-sheet-preview">{plainText(menu.body)}</p>
      <div className="comm-quickacts"><button type="button" disabled={locked} onClick={() => { setReplyTo(menu); setMenu(null); }}>↩<small>Balas</small></button>{(!menu.kind || menu.kind === 'text') && <button type="button" onClick={() => { void navigator.clipboard?.writeText(menu.body); setMenu(null); toastOk('Disalin'); }}>⧉<small>Salin</small></button>}<button type="button" className="danger" onClick={() => void remove(menu, false)}>🗑<small>Hapus</small></button></div>
      <div className="comm-reactbar">{REACTS.map(e => <button type="button" key={e} className={menu.reactions?.[me] === e ? 'is-mine' : ''} onClick={() => void react(menu, e)} aria-label={`Reaksi ${e}`}>{e}</button>)}</div>
      <button type="button" onClick={() => { setReplyTo(menu); setMenu(null); }} disabled={locked}>↩ Balas</button>
      {menu.kind !== 'pay' && menu.kind !== 'request' && menu.kind !== 'file' && <button type="button" onClick={() => { setFwd(menu); setMenu(null); }} disabled={locked}>↪ Teruskan</button>}
      {(!menu.kind || menu.kind === 'text') && <button type="button" onClick={() => { void navigator.clipboard?.writeText(menu.body); setMenu(null); toastOk('Disalin'); }}>⧉ Salin</button>}
      {menu.sender_id === me && (!menu.kind || menu.kind === 'text') && canEditAt(menu.created_at) && <button type="button" disabled={locked} onClick={() => { setEditing(menu); setReplyTo(null); setText(menu.body); setMenu(null); }}>✎ Edit pesan</button>}
      <button type="button" onClick={() => { const l = readStars(); const on = l.some(x => x.id === menu.id); writeStars(on ? l.filter(x => x.id !== menu.id) : [{ id: menu.id, peer: peer.id, name, body: menu.body, at: menu.created_at }, ...l]); setMenu(null); toastOk(on ? 'Bintang dihapus' : '⭐ Dibintangi'); }}>⭐ {readStars().some(x => x.id === menu.id) ? 'Hapus bintang' : 'Bintangi'}</button>
      <button type="button" onClick={() => void pin(menu, !menu.pinned_at)}>📌 {menu.pinned_at ? 'Lepas sematan' : 'Sematkan'}</button>
      <button type="button" onClick={() => void remove(menu, false)}>🗑 Hapus untuk saya</button>
      {menu.sender_id === me && menu.kind !== 'pay' && <button type="button" className="danger" onClick={() => void remove(menu, true)}>🗑 Hapus untuk semua</button>}
      <button type="button" className="ghost" onClick={() => setMenu(null)}>Batal</button>
    </div></div>}
    {draft && createPortal(<div className="bx-grp-draft" role="dialog" aria-modal="true" aria-label="Tinjau sebelum dikirim">
      <header><button type="button" aria-label="Batal kirim" disabled={busy} onClick={closeDraft}><X size={20}/></button><span><b>{draft.video ? 'Tinjau video' : 'Tinjau foto'}</b><small>@{name}</small></span></header>
      {draft.video ? <div className="bx-grp-draft-img"><video src={draft.url} controls playsInline preload="metadata"/></div> : <BixPhotoEditor ref={editRef} url={draft.url} disabled={busy}/>}
      {err && <p className="bx-grp-msg">{err}</p>}
      <form onSubmit={e => { e.preventDefault(); void sendDraft(); }}>
        <textarea rows={1} placeholder="Tambah keterangan (opsional)… Enter untuk baris baru" aria-label={draft.video ? 'Keterangan video' : 'Keterangan foto'} value={cap} maxLength={1000} disabled={busy} onChange={e => setCap(e.target.value)}/>
        <button type="button" className="is-cancel" disabled={busy} onClick={closeDraft}>Batal</button>
        <button type="submit" className="is-send" disabled={busy}><Send size={16}/> {busy ? 'Mengirim…' : draft.video ? 'Kirim video' : 'Kirim foto'}</button>
      </form>
    </div>, document.body)}
    {fwd && <ForwardSheet me={me} msg={fwd} onPick={to => void forward(fwd, to)} onClose={() => setFwd(null)}/>}
    {payOpen && <div className="comm-payform"><div className="comm-paytabs"><button type="button" className={payMode === 'send' ? 'is-on' : ''} onClick={() => setPayMode('send')}>🪙 Kirim BIX</button><button type="button" className={payMode === 'request' ? 'is-on' : ''} onClick={() => setPayMode('request')}>🧾 Minta BIX</button></div><input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="Jumlah BIX" className="comm-input"/><input value={note} onChange={e => setNote(e.target.value)} maxLength={120} placeholder="Catatan (opsional)" className="comm-input"/><div><button type="button" onClick={() => setPayOpen(false)}>Batal</button><button type="button" className="comm-save" onClick={() => void (payMode === 'send' ? pay() : request())} disabled={busy}>{payMode === 'send' ? 'Kirim BIX' : 'Kirim Tagihan'}</button></div><small>{payMode === 'send' ? 'Transfer instan lewat BIX PAY dari saldo BIX Wallet Anda.' : `@${name} menerima kartu tagihan dan bisa membayar dengan satu ketukan.`}</small></div>}
    {editing && <div className="comm-replybar"><span><b>✎ Mengedit pesan</b>{plainText(editing.body)}</span><button type="button" aria-label="Batal edit" onClick={() => { setEditing(null); setText(''); }}>✕</button></div>}
    {replyTo && !editing && <div className="comm-replybar"><span><b>↩ Membalas {replyTo.sender_id === me ? 'diri sendiri' : `@${name}`}</b>{plainText(replyTo.body)}</span><button type="button" aria-label="Batal balas" onClick={() => setReplyTo(null)}>✕</button></div>}
    {!locked && !recording && !replyTo && !editing && <div className="comm-quick">{QUICK.map(q => <button key={q} type="button" onClick={() => onType(text ? `${text} ${q}` : q)}>{q}</button>)}</div>}
    {!locked && !recording && <ComposerLink text={text}/>}
    <form className="comm-compose" onSubmit={e => { e.preventDefault(); void send(); }}>
      {menuOpen && <div className="bc-attach-bg" onClick={() => setMenuOpen(false)}><div className="bc-attach bc-attach-wa" role="menu" onClick={e => e.stopPropagation()}>
        <button type="button" disabled={busy} onClick={() => { setMenuOpen(false); fileRef.current?.click(); }}><i className="is-violet"><Images size={22}/></i>Galeri</button>
        <button type="button" disabled={busy} onClick={() => { setMenuOpen(false); camRef.current?.click(); }}><i className="is-rose"><Camera size={22}/></i>Kamera</button>
        <button type="button" disabled={busy} onClick={() => { setMenuOpen(false); if (!navigator.geolocation) { toastOk('Lokasi tidak didukung perangkat'); return; } navigator.geolocation.getCurrentPosition(p => onType(`📍 Lokasi saya: https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`), () => toastOk('Izin lokasi ditolak'), { enableHighAccuracy: true, timeout: 10000 }); }}><i className="is-teal"><MapPin size={22}/></i>Lokasi</button>
        <button type="button" onClick={() => { setMenuOpen(false); window.dispatchEvent(new CustomEvent('bc-qr', { detail: 'scan' })); }}><i className="is-blue"><ScanLine size={22}/></i>Pindai QR</button>
        <button type="button" disabled={busy} onClick={() => { setMenuOpen(false); docRef.current?.click(); }}><i className="is-indigo"><FileText size={22}/></i>Dokumen</button>
        <button type="button" onClick={() => { setMenuOpen(false); setPayMode('send'); setPayOpen(true); }}><i className="is-gold"><Coins size={22}/></i>Kirim BIX</button>
        <button type="button" onClick={() => { setMenuOpen(false); setPayMode('request'); setPayOpen(true); }}><i className="is-amber"><Receipt size={22}/></i>Minta BIX</button>
        <button type="button" disabled={busy} onClick={() => { setMenuOpen(false); setStkOpen(true); }}><i className="is-pink"><Smile size={22}/></i>Stiker</button>
      </div></div>}
      <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickMedia(f); }}/>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickMedia(f); }}/>
      <input ref={docRef} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.zip" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sendFile(f); }}/>
      {stkOpen && <StickerSheet onClose={() => setStkOpen(false)} onSend={b => upload(b, 'image', b.type === 'image/png' ? 'png' : 'webp', peer.id, false, STICKER_BODY)}/>}
      {recording ? <span className="comm-rec"><button type="button" aria-label="Batalkan rekaman" onClick={cancelRec}><Trash2 size={15}/></button><i/>{String(Math.floor(recSecs / 60)).padStart(2, '0')}:{String(recSecs % 60).padStart(2, '0')} · ketuk ■ untuk kirim</span> : <span className={`bc-wa-pill${text.trim() ? ' is-typing' : ''}`}>
        <StickerButton open={stkOpen} disabled={locked || busy} onOpen={() => setStkOpen(v => !v)}/>
        <ChatBox value={text} onChange={onType} maxLength={4000} placeholder={tier && !tier.chat ? 'Chat terkunci' : 'Tulis pesan…'} disabled={locked} label="Tulis pesan"/>
        <button type="button" aria-label="Lampiran" aria-expanded={menuOpen} className="bc-plus bc-wa-ico" onClick={() => setMenuOpen(v => !v)} disabled={locked}><Paperclip size={18}/></button>
        <button type="button" aria-label="Kamera" tabIndex={text.trim() ? -1 : 0} aria-hidden={text.trim() ? true : undefined} className="bc-wa-ico bc-wa-cam" onClick={() => camRef.current?.click()} disabled={locked || busy}><Camera size={18}/></button>
      </span>}
      {text.trim() ? <button type="submit" className="comm-fab" aria-label="Kirim"><Send size={16}/></button> : <button type="button" aria-label={recording ? 'Stop & kirim' : 'Rekam pesan suara'} className={`comm-fab${recording ? ' is-rec' : ''}`} onClick={() => void toggleRec()} disabled={locked || busy}>{recording ? <Square size={14}/> : <Mic size={16}/>}</button>}
    </form>
    <BixConfirmDialog state={confirmDlg} onClose={() => setConfirmDlg(null)}/>
  </main>;
}

function ForwardSheet({ me, msg, onPick, onClose }: { me: string; msg: Msg; onPick: (to: { id: string; name: string }) => void; onClose: () => void }) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  useEffect(() => { void supabase.rpc('bix_chat_threads' as never).then(({ data }) => setThreads((data as Thread[] | null) ?? [])); }, []);
  return <div className="comm-sheet-bg" onClick={onClose}><div className="comm-sheet" role="dialog" aria-label="Teruskan pesan" onClick={e => e.stopPropagation()}>
    <b className="comm-sheet-title">↪ Teruskan ke…</b>
    <p className="comm-sheet-preview">{plainText(msg.body)}</p>
    {threads === null ? <small>Memuat…</small> : threads.filter(t => t.peer !== me).length === 0 ? <small>Belum ada percakapan lain.</small> :
      <ul className="comm-fwd-list">{threads.filter(t => t.peer !== me).map(t => <li key={t.peer}><button type="button" onClick={() => onPick({ id: t.peer, name: t.name })}><span className={`comm-ava${t.online ? ' is-online' : ''}`}>{t.name.slice(0, 1).toUpperCase()}</span><b>@{t.name}</b></button></li>)}</ul>}
    <button type="button" className="ghost" onClick={onClose}>Batal</button>
  </div></div>;
}

/** My BIX-ID QR + scanner: scanning another member's QR saves them straight into this device's contacts. */
function ContactQr() {
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState('');
  const [hit, setHit] = useState<{ id: string; name: string; code: string } | null>(null);
  const load = useServerFn(getBixPay);
  const mine = useQuery({ queryKey: ['bix-pay'], queryFn: () => load(), enabled: open || scan });
  const code = mine.data?.code ?? '';
  const saveFrom = async (raw: string) => {
    const id = parseBixId(raw);
    if (!id) { setMsg('QR ini bukan BIX-ID member.'); return; }
    const { data } = await supabase.rpc('bix_call_find' as never, { p_query: id } as never);
    const f = data as { user_id: string; name: string } | null;
    if (!f) { setMsg(`${id} tidak ditemukan.`); return; }
    if (id === code) { setMsg('Itu BIX-ID Anda sendiri.'); return; }
    const c = (f as { code?: string }).code ?? id;
    addContact({ id: f.user_id, name: f.name, code: c }); setHit({ id: f.user_id, name: f.name, code: c }); setScan(false); setOpen(false); window.dispatchEvent(new CustomEvent('bix-find', { detail: c })); try { navigator.vibrate?.(20); } catch { /* optional */ }
    setMsg(`@${f.name} (${id}) tersimpan di kontak.`);
  };
  useEffect(() => { const h = (e: Event) => { const k = (e as CustomEvent<string>).detail; setMsg(''); setHit(null); if (k === 'scan') setScan(true); else setOpen(true); }; window.addEventListener('bc-qr', h); return () => window.removeEventListener('bc-qr', h); }, []);
  return <>
    <button type="button" hidden className="bc-qr-btn" aria-label="Pindai QR BIX-ID" title="Pindai QR BIX-ID" onClick={() => { setMsg(''); setHit(null); setScan(true); }}><ScanLine size={18}/></button>
    <button type="button" hidden className="bc-qr-btn" aria-label="QR kontak BIX-ID" onClick={() => { setMsg(''); setHit(null); setOpen(true); }}><QrCode size={18}/></button>
    {open && createPortal(<div className="bc-qr-overlay" onClick={() => setOpen(false)}>
      <div role="dialog" aria-label="QR kontak" className="bc-qr-card" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between"><b className="font-display text-sm tracking-widest">BIX CALL · QR KONTAK</b><button type="button" aria-label="Close" onClick={() => setOpen(false)}><X size={18}/></button></div>
        <div className="pay-qr-plate mt-4">{code ? <QRCodeSVG value={code} size={220} level="M" marginSize={0} className="bc-qr-svg"/> : <div className="grid size-[200px] place-items-center text-xs text-muted-foreground">Memuat…</div>}</div>
        <p className="numeric mt-3 text-center text-lg font-black text-chart-3">{code || '—'}</p>
        <p className="mt-1 text-center text-[11px] text-muted-foreground">Member lain memindai QR ini untuk menyimpan BIX-ID Anda sebagai kontak.</p>
        <button type="button" className="bc-qr-scan mt-4" onClick={() => setScan(true)}><ScanLine size={16}/> Pindai & simpan kontak</button>
        {msg && <p role="status" className="mt-3 text-center text-xs text-chart-2">{msg}</p>}
        {hit && <div className="bc-qr-hit"><b>@{hit.name}</b><small>{hit.code}</small><div>
          <button type="button" onClick={() => { setOpen(false); window.location.assign(`/call?chat=${hit.id}&n=${encodeURIComponent(hit.name)}`); }}><MessageCircle size={14}/> Chat</button>
          <button type="button" onClick={() => { setOpen(false); startBixCall(hit.id, hit.name, 'voice'); }}><Phone size={14}/> Call</button>
          <Link to="/pay" onClick={() => setOpen(false)}><Coins size={14}/> BIX PAY</Link></div></div>}
      </div></div>, document.body)}
    {scan && <BixIdentityScanner code={code} tier="Member" msg={msg} onClose={() => setScan(false)} onResult={raw => void saveFrom(raw)}/>}
  </>;
}

function SavedContacts({ onChat }: { onChat: (id: string, name: string) => void }) {
  const [list, setList] = useState<BixContact[]>([]);
  const [confirmDlg, setConfirmDlg] = useState<BixConfirmState | null>(null);
  useEffect(() => { const r = () => setList(readContacts()); r(); window.addEventListener(CONTACTS_EVENT, r); return () => window.removeEventListener(CONTACTS_EVENT, r); }, []);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (!list.length) return null;
  const askRemove = (c: BixContact) => setConfirmDlg({ title: `Hapus kontak @${c.name}?`, body: 'Kontak ini akan dihapus dari daftar tersimpan di perangkat Anda.', confirmLabel: 'Hapus', tone: 'danger', onConfirm: () => removeContact(c.id) });
  const press = (c: BixContact) => { hold.current = setTimeout(() => askRemove(c), 650); };
  const release = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
  return <section className="comm-card bcl-feed"><h3 className="comm-h"><UserPlus size={13} className="mr-1 inline"/><span className="bcl-feed-k">Kontak tersimpan</span><span className="bcl-feed-t">Chat &amp; Contact Feed</span></h3>
    {list.map(c => <div key={c.id} className="comm-peer bcl-feed-card" onPointerDown={() => press(c)} onPointerUp={release} onPointerLeave={release} onContextMenu={e => { e.preventDefault(); askRemove(c); }}><span className="bcl-medal"><BixAvatar app="bixcall" userId={c.id} name={c.name}/></span><span className="min-w-0 flex-1"><b className="block truncate">@{c.name}</b><span className="comm-meta"><small className="numeric">{c.code}</small><small className="bcl-feed-tier"> · Member</small></span></span>
      <span className="comm-actions"><button aria-label="Chat" className="bcl-feed-chat" onClick={() => onChat(c.id, c.name)}><MessageCircle size={15}/></button><button aria-label="Hapus kontak" className="bcl-feed-del" onClick={() => removeContact(c.id)}><Trash2 size={14}/></button></span></div>)}
    <BixConfirmDialog state={confirmDlg} onClose={() => setConfirmDlg(null)}/>
  </section>;
}
