import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type RemoteTrack, type Participant } from 'livekit-client';
import { useServerFn } from '@tanstack/react-start';
import { Users, Mic, MicOff, Video, VideoOff, PhoneOff, Copy, Check, Hand, AudioLines, UserPlus, MoreHorizontal, ShieldCheck, Crown, MessageSquare, Search, Send, MonitorUp, Maximize, Lock, KeyRound, Link2, Globe, Share2, X, DoorOpen } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { getBixRoomToken } from '@/lib/bix-call.functions';
import { copyText } from '@/lib/copy-text';
import { inviteText, roomKeyFrom, roomLink } from '@/lib/bix-room-link';
import { openVoiceShield, type VoiceShield } from '@/lib/bix-voice';

type Tier = { voice?: boolean; video?: boolean } | null;
type Mode = 'approval' | 'pin' | 'link';
type LobbyRoom = { id: string; title: string; video: boolean; mine: boolean; code: string | null; key: string | null; mode: Mode | 'code'; listed: boolean; waiting: number; host: string };
type Knock = { key: string; state: 'wait' | 'pin' | 'denied' | 'gone'; title?: string | undefined; host?: string | undefined; bad?: boolean | undefined; left?: number | undefined };
const MODES = [['approval', 'Izin Host', 'Tamu menunggu sampai Anda izinkan', ShieldCheck], ['pin', 'PIN', 'Tamu masuk dengan PIN rapat', KeyRound], ['link', 'Tautan', 'Pemegang tautan langsung masuk', Link2]] as const;
const BADGE = { approval: ['Izin Host', ShieldCheck], pin: ['PIN', KeyRound], link: ['Tautan', Link2], code: ['Ruangan lama', Lock] } as const;

/** Boardroom lobby: rooms are private to their host; guests enter only through the long invitation link (host approval, PIN or link rule decided on the server). */
export function BixGroupMeeting({ me, tier, invite }: { me: string; tier: Tier; invite?: string | undefined }) {
  const [rooms, setRooms] = useState<LobbyRoom[]>([]); const [canList, setCanList] = useState(false);
  const [pane, setPane] = useState<'create' | 'join'>(invite ? 'join' : 'create');
  const [title, setTitle] = useState(''); const [video, setVideo] = useState(false);
  const [mode, setMode] = useState<Mode>('approval'); const [pin, setPin] = useState(''); const [listed, setListed] = useState(false);
  const [link, setLink] = useState(''); const [msg, setMsg] = useState('');
  const [knock, setKnock] = useState<Knock | null>(null); const [guestPin, setGuestPin] = useState('');
  const [active, setActive] = useState<string | null>(null); const [copied, setCopied] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('bix_room_lobby');
    const d = data as { can_list?: boolean; rooms?: LobbyRoom[] } | null;
    setRooms(d?.rooms ?? []); setCanList(!!d?.can_list);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 15000); return () => clearInterval(t); }, [load]);
  const doKnock = useCallback(async (key: string, p?: string) => {
    const { data, error } = await supabase.rpc('bix_room_knock', p ? { p_key: key, p_pin: p } : { p_key: key });
    const d = data as { state?: string; code?: string; title?: string; host?: string; bad?: boolean; left?: number } | null;
    if (error || !d) { setKnock({ key, state: 'gone' }); return; }
    if (d.state === 'in' && d.code) { setKnock(null); setGuestPin(''); setActive(d.code); return; }
    const state = d.state === 'wait' || d.state === 'pin' || d.state === 'denied' ? d.state : 'gone';
    setKnock({ key, state, title: d.title, host: d.host, bad: d.bad, left: d.left });
  }, []);
  useEffect(() => { if (invite) void doKnock(invite); }, [invite, doKnock]);
  const waitKey = knock?.state === 'wait' ? knock.key : '';
  useEffect(() => { if (!waitKey) return; const t = setInterval(() => void doKnock(waitKey), 3000); return () => clearInterval(t); }, [waitKey, doKnock]);

  const create = async () => {
    setMsg('');
    if (!tier?.voice) { setMsg('Panggilan grup memerlukan staking aktif sesuai ketentuan jaringan Anda.'); return; }
    if (title.trim().length < 2) { setMsg('Isi nama ruangan dulu.'); return; }
    if (mode === 'pin' && !/^\d{4,6}$/.test(pin)) { setMsg('PIN harus 4–6 angka.'); return; }
    const { data, error } = await supabase.rpc('bix_room_create', { p_title: title.trim(), p_video: video && !!tier.video, p_mode: mode, p_pin: mode === 'pin' ? pin : '', p_listed: listed });
    if (error) { setMsg(error.message || 'Gagal membuat ruangan.'); return; }
    const d = data as { code?: string } | null;
    setTitle(''); setPin(''); await load(); if (d?.code) setActive(d.code);
  };
  const join = () => {
    const k = roomKeyFrom(link);
    if (!k) { setMsg('Tempel tautan undangan lengkap dari Host. Kode pendek tidak berlaku lagi.'); return; }
    setMsg(''); void doKnock(k);
  };
  const closeRoom = async (id: string) => { await supabase.from('bix_call_rooms').update({ status: 'closed' }).eq('id', id); void load(); };
  const flash = (id: string) => { setCopied(id); setTimeout(() => setCopied(''), 1800); };
  const copyLink = async (r: LobbyRoom) => { if (r.key && await copyText(roomLink(r.key))) flash(r.id); };
  const share = async (r: LobbyRoom) => {
    if (!r.key) return; const text = inviteText(r.title, r.host, r.key);
    if (typeof navigator.share === 'function') { try { await navigator.share({ title: r.title, text }); } catch { /* dismissed */ } return; }
    if (await copyText(text)) flash(r.id);
  };
  if (active) return <MeetingStage code={active} me={me} onLeave={() => { setActive(null); void load(); }}/>;

  const card = (r: LobbyRoom) => { const [label, Icon] = BADGE[r.mode] ?? BADGE.code; return <li key={r.id} className="bxr-card">
    <span className="bxr-ic">{r.video ? <Video size={18}/> : <Mic size={18}/>}<span className="bxr-eq" aria-hidden="true"><i/><i/><i/><i/></span></span>
    <div className="bxr-info"><b>{r.title}</b><small>{r.video ? 'Video' : 'Suara'} · Host @{r.host}</small>
      <span className="bxr-tags"><em><Icon size={11}/>{label}</em>{r.listed && <em className="is-pub"><Globe size={11}/>Rapat resmi</em>}{r.waiting > 0 && <em className="is-wait">{r.waiting} menunggu izin</em>}</span></div>
    <div className="bxr-acts">
      <button type="button" className="bxr-go" onClick={() => { if (r.mine && r.code) setActive(r.code); else if (r.key) void doKnock(r.key); }}><DoorOpen size={14}/> Masuk ruangan</button>
      {r.mine && r.key && <button type="button" aria-label={`Salin tautan undangan ${r.title}`} onClick={() => void copyLink(r)}>{copied === r.id ? <Check size={15}/> : <Copy size={15}/>}</button>}
      {r.mine && r.key && <button type="button" aria-label={`Bagikan undangan ${r.title}`} onClick={() => void share(r)}><Share2 size={15}/></button>}
      {r.mine && <button type="button" className="is-danger" aria-label={`Tutup ruangan ${r.title}`} onClick={() => void closeRoom(r.id)}><X size={15}/></button>}
    </div>
    {r.mine && r.key && <code className="bxr-link">{roomLink(r.key)}</code>}
  </li>; };
  const mine = rooms.filter(r => r.mine); const official = rooms.filter(r => !r.mine);

  return <section className="bxr">
    {knock && <div className={`bxr-knock is-${knock.state}`} role="status" aria-live="polite">
      {knock.state === 'wait' && <><span className="bxr-ring" aria-hidden="true"/><b>Menunggu izin Host</b><p>{knock.host ? `@${knock.host}` : 'Host'} akan mengizinkan Anda masuk ke “{knock.title}”. Biarkan halaman ini terbuka.</p></>}
      {knock.state === 'pin' && <form onSubmit={e => { e.preventDefault(); if (/^\d{4,6}$/.test(guestPin)) void doKnock(knock.key, guestPin); }}>
        <KeyRound size={22}/><b>Masukkan PIN rapat</b><p>“{knock.title}” · Host {knock.host ? `@${knock.host}` : ''}</p>
        <input className="bxr-input is-pin" aria-label="PIN rapat" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="••••" value={guestPin} onChange={e => setGuestPin(e.target.value.replace(/\D/g, '').slice(0, 6))}/>
        {knock.bad && <p className="bxr-msg" role="alert">PIN salah. Sisa {knock.left ?? 0} percobaan.</p>}
        <button type="submit" className="bxr-cta" disabled={!/^\d{4,6}$/.test(guestPin)}>Masuk ruangan</button></form>}
      {knock.state === 'denied' && <><Lock size={22}/><b>Tidak diizinkan masuk</b><p>Host tidak mengizinkan Anda masuk ke ruangan ini.</p></>}
      {knock.state === 'gone' && <><Lock size={22}/><b>Tautan tidak berlaku</b><p>Ruangan sudah ditutup atau tautan undangan salah. Minta tautan baru ke Host.</p></>}
      <button type="button" className="bxr-cancel" onClick={() => { setKnock(null); setGuestPin(''); }}>{knock.state === 'wait' || knock.state === 'pin' ? 'Batal' : 'Tutup'}</button>
    </div>}
    <div className="bxr-seg" role="tablist" aria-label="Boardroom">
      <button type="button" role="tab" aria-selected={pane === 'create'} onClick={() => { setPane('create'); setMsg(''); }}><Crown size={15}/> Mulai rapat</button>
      <button type="button" role="tab" aria-selected={pane === 'join'} onClick={() => { setPane('join'); setMsg(''); }}><Link2 size={15}/> Masuk via tautan</button>
    </div>
    {pane === 'create' ? <div className="bxr-panel">
      <label htmlFor="bxr-title">Nama ruangan</label>
      <input id="bxr-title" className="bxr-input" placeholder="Contoh: Rapat Leader Mingguan" value={title} onChange={e => setTitle(e.target.value)} maxLength={60}/>
      <label className="bxr-switch"><Video size={16}/><span>Mode Video<small>{tier?.video ? 'Video tersedia' : 'Memerlukan tier PRO'}</small></span><input type="checkbox" role="switch" aria-label="Mode Video" checked={video} disabled={!tier?.video} onChange={e => setVideo(e.target.checked)}/><i aria-hidden="true"/></label>
      <fieldset className="bxr-modes"><legend>Privasi ruangan</legend>{MODES.map(([v, l, d, I]) => <label key={v} className={mode === v ? 'is-on' : ''}><input type="radio" name="bxr-mode" checked={mode === v} onChange={() => setMode(v)}/><I size={16}/><b>{l}</b><small>{d}</small></label>)}</fieldset>
      {mode === 'pin' && <><label htmlFor="bxr-pin">PIN rapat (4–6 angka)</label><input id="bxr-pin" className="bxr-input is-pin" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="••••" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}/></>}
      {canList && <label className="bxr-switch"><Globe size={16}/><span>Tampilkan di lobi komunitas<small>Rapat resmi terlihat oleh semua member</small></span><input type="checkbox" role="switch" aria-label="Tampilkan di lobi komunitas" checked={listed} onChange={e => setListed(e.target.checked)}/><i aria-hidden="true"/></label>}
      <button type="button" className="bxr-cta" onClick={() => void create()}><Lock size={16}/> Buat ruangan privat</button>
    </div> : <div className="bxr-panel">
      <label htmlFor="bxr-link">Tautan undangan</label>
      <input id="bxr-link" className="bxr-input" placeholder="Tempel tautan undangan dari Host" autoComplete="off" spellCheck={false} value={link} onChange={e => setLink(e.target.value)}/>
      <button type="button" className="bxr-cta is-alt" disabled={!link.trim()} onClick={join}><DoorOpen size={16}/> Masuk ruangan</button>
      <p className="bxr-hint">Masuk hanya lewat tautan resmi dari Host. Kode pendek tidak berlaku lagi.</p>
    </div>}
    {msg && <p className="bxr-msg" role="alert">{msg}</p>}
    <h3 className="bxr-h"><Users size={15}/> Ruangan Saya <small>{mine.length}</small></h3>
    {mine.length === 0 ? <p className="bxr-empty"><Lock size={14}/> Belum ada ruangan. Ruangan yang Anda buat hanya terlihat oleh Anda.</p> : <ul className="bxr-list">{mine.map(card)}</ul>}
    {official.length > 0 && <><h3 className="bxr-h"><Globe size={15}/> Rapat Resmi <small>{official.length}</small></h3><ul className="bxr-list">{official.map(card)}</ul></>}
  </section>;
}

export function MeetingStage({ code, me, onLeave }: { code: string; me: string; onLeave: () => void }) {
  const getToken = useServerFn(getBixRoomToken);
  const roomRef = useRef<Room | null>(null); const shield = useRef<VoiceShield | null>(null);
  const [info, setInfo] = useState<{ title: string; isHost: boolean; id: string; video: boolean; share: boolean; priv: boolean; mode: string | null; key: string | null } | null>(null);
  const [people, setPeople] = useState<Participant[]>([]);
  const [mic, setMic] = useState(true); const [cam, setCam] = useState(false);
  const [err, setErr] = useState(''); const [copied, setCopied] = useState(false);
  const [hands, setHands] = useState<Record<string, boolean>>({});
  const audioBox = useRef<HTMLDivElement>(null);
  const [lux, setLux] = useState(false); const [t0] = useState(() => Date.now()); const [now, setNow] = useState(() => Date.now());
  const [more, setMore] = useState(false);
  const [panel, setPanel] = useState<'people' | 'chat' | null>(null); const [q, setQ] = useState('');
  const [chat, setChat] = useState<{ id: string; who: string; name: string; text: string }[]>([]); const [draft, setDraft] = useState('');
  const [unread, setUnread] = useState(0); const panelRef = useRef(panel); panelRef.current = panel;
  useEffect(() => { setLux(document.documentElement.hasAttribute('data-bc-lux')); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    let room: Room | null = null; let dead = false;
    void (async () => {
      try {
        const res = await getToken({ data: { code } }); if (dead) return;
        setInfo({ title: res.title, isHost: res.isHost, id: res.id, video: res.video, share: res.share, priv: res.priv, mode: res.mode, key: res.key });
        room = new Room({ adaptiveStream: false, dynacast: true }); roomRef.current = room;
        const sync = () => setPeople([room!.localParticipant, ...Array.from(room!.remoteParticipants.values())]);
        room.on(RoomEvent.ParticipantConnected, sync).on(RoomEvent.ParticipantDisconnected, sync)
          .on(RoomEvent.TrackMuted, sync).on(RoomEvent.TrackUnmuted, sync).on(RoomEvent.LocalTrackPublished, sync).on(RoomEvent.LocalTrackUnpublished, sync).on(RoomEvent.TrackUnsubscribed, sync)
          .on(RoomEvent.TrackSubscribed, (t: RemoteTrack) => { if (t.kind === Track.Kind.Audio) { const el = t.attach(); el.volume = 0.8; audioBox.current?.appendChild(el); } sync(); })
          .on(RoomEvent.DataReceived, (p, who) => { try { const m = JSON.parse(new TextDecoder().decode(p)) as { hand?: boolean; muteAll?: boolean; lower?: string; chat?: { id: string; text: string } }; if (m.lower && m.lower === room?.localParticipant.identity) setHands(h => ({ ...h, [m.lower!]: false })); if (who && m.chat && typeof m.chat.text === 'string') { const c = { id: String(m.chat.id), who: who.identity, name: who.name || 'Member', text: m.chat.text.slice(0, 300) }; setChat(l => l.some(x => x.id === c.id) ? l : [...l, c].slice(-200)); if (panelRef.current !== 'chat') setUnread(n => n + 1); } if (m.muteAll) { void room?.localParticipant.setMicrophoneEnabled(false); setMic(false); } if (who && typeof m.hand === 'boolean') setHands(h => ({ ...h, [who.identity]: m.hand! })); } catch { /* ignore */ } });
        await room.connect(res.url, res.token);
        try { const vs = await openVoiceShield(); shield.current = vs; await room.localParticipant.publishTrack(vs.track, { source: Track.Source.Microphone, dtx: true, red: true }); }
        catch { await room.localParticipant.setMicrophoneEnabled(true, { echoCancellation: true, noiseSuppression: true, autoGainControl: true }); }
        // Mute on join: only the host starts live, so hundreds of joiners never collide on audio.
        if (!res.isHost) { await room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mute(); setMic(false); }
        sync();
      } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to join room'); }
    })();
    return () => { dead = true; void room?.disconnect(); shield.current?.stop(); roomRef.current = null; };
  }, [code, getToken]);

  const send = (o: object) => void roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(o)), { reliable: true });
  const toggleMic = async () => { const n = !mic; const pub = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone); if (pub?.track) { if (n) await pub.track.unmute(); else await pub.track.mute(); } setMic(n); };
  const toggleCam = async () => { const n = !cam; await roomRef.current?.localParticipant.setCameraEnabled(n, { resolution: { width: 640, height: 480, frameRate: 24 } }); setCam(n); };
  const hand = () => { const n = !hands[me]; setHands(h => ({ ...h, [me]: n })); send({ hand: n }); };
  const sendChat = () => { const t = draft.trim().slice(0, 300); if (!t) return; const id = `${me}-${Date.now()}`; send({ chat: { id, text: t } }); setChat(l => [...l, { id, who: me, name: 'Anda', text: t }].slice(-200)); setDraft(''); };
  const lower = (id: string) => { setHands(h => ({ ...h, [id]: false })); send({ lower: id }); };
  const openPanel = (k: 'people' | 'chat') => { setPanel(v => v === k ? null : k); if (k === 'chat') setUnread(0); };
  const close = async () => { if (info) await supabase.from('bix_call_rooms').update({ status: 'closed' }).eq('id', info.id); onLeave(); };
  // Screen share: one presenter at a time; the stage follows whoever publishes a screen track.
  const [shareNote, setShareNote] = useState('');
  // Knocks: only the host of an approval room polls, so guests add no load and nobody enters unseen.
  const [asks, setAsks] = useState<{ user: string; name: string; code: string | null }[]>([]);
  const askRoom = info?.isHost && info.mode === 'approval' ? info.id : '';
  useEffect(() => {
    if (!askRoom) return; let on = true;
    const pull = async () => { const { data } = await supabase.rpc('bix_room_requests_list', { p_room: askRoom }); if (on) setAsks((data as { user: string; name: string; code: string | null }[] | null) ?? []); };
    void pull(); const t = setInterval(() => void pull(), 4000); return () => { on = false; clearInterval(t); };
  }, [askRoom]);
  const decide = async (user: string, ok: boolean) => { if (!askRoom) return; setAsks(l => l.filter(a => a.user !== user)); await supabase.rpc('bix_room_decide', { p_room: askRoom, p_user: user, p_ok: ok }); };
  const copyInvite = async () => {
    if (info?.priv && !info.key) { setShareNote('Hanya Host yang dapat membagikan tautan undangan.'); return; }
    if (await copyText(info?.key ? roomLink(info.key) : code)) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
  };
  const privNote = info?.mode === 'pin' ? 'Masuk dengan tautan undangan dan PIN rapat' : info?.mode === 'link' ? 'Masuk hanya lewat tautan undangan' : 'Masuk hanya dengan izin Host';
  const sharer = people.find(p => p.getTrackPublication(Track.Source.ScreenShare)?.track);
  const sharing = sharer?.identity === me;
  const toggleShare = async () => {
    const lp = roomRef.current?.localParticipant; if (!lp) { setShareNote('Ruangan masih menghubungkan. Coba lagi sebentar.'); return; } setShareNote('');
    if (!info?.share) { setShareNote('Bagi layar memerlukan akses video sesuai ketentuan jaringan Anda.'); return; }
    if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') { setShareNote('Bagi layar belum didukung di perangkat ini. Gunakan Chrome atau Edge di laptop/PC.'); return; }
    if (sharer && !sharing) { setShareNote(`${sharer.name || 'Member'} sedang membagikan layar. Tunggu sampai selesai.`); return; }
    try {
      await lp.setScreenShareEnabled(!sharing, { audio: true, resolution: { width: 1920, height: 1080, frameRate: 15 } } as never);
      const mt = lp.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack; if (mt && 'contentHint' in mt) mt.contentHint = 'detail';
    } catch { setShareNote('Bagi layar dibatalkan.'); }
    setPeople(l => [...l]); setMore(false);
  };
  const shareStage = <>{sharer && <ShareStage p={sharer} self={sharing} onStop={() => void toggleShare()}/>}{shareNote && <p className="bbr-note" role="status">{shareNote}</p>}{asks.length > 0 && <div className="bbr-knock" role="status" aria-live="polite">{asks.map(a => <div key={a.user}><span><b>@{a.name}</b><small>{a.code ?? 'Member'} ingin bergabung</small></span><button type="button" onClick={() => void decide(a.user, true)}>Izinkan</button><button type="button" className="is-no" onClick={() => void decide(a.user, false)}>Tolak</button></div>)}</div>}</>;

  if (lux && !err) {
    const sec = Math.floor((now - t0) / 1000); const dur = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':');
    const speaking = people.filter(p => p.isSpeaking);
    const center = speaking[0] ?? people[0];
    const ring = people.filter(p => p !== center).slice(0, 6);
    const audience = people.filter(p => p !== center && !ring.includes(p));
    const unmuted = people.filter(p => !(p.getTrackPublication(Track.Source.Microphone)?.isMuted ?? true)).length;
    const queue = people.filter(p => p.isSpeaking || hands[p.identity]);
    const nm = (p: Participant) => (p.name || 'Member') + (p.identity === me ? ' (Anda)' : '');
    const copy = copyInvite;
    return <section className="bbr">
      <div ref={audioBox} hidden/>
      <header className="bbr-top"><button type="button" aria-label="Keluar" onClick={onLeave} className="bbr-ic">⌄</button><div><b>{info?.title ?? 'Menghubungkan…'}</b><small>{people.length} di ruangan</small></div><span className="bbr-live"><i/>Live</span></header>
      {shareStage}
      <div className="bbr-orbit" aria-label="Panggung pembicara">
        <span className="bbr-halo" aria-hidden/>
        {center && <div className={`bbr-core ${center.isSpeaking ? 'is-speaking' : ''}`}><Tile p={center} hand={!!hands[center.identity]} self={center.identity === me} lux/><b>{nm(center)}</b><small>{center.isSpeaking ? 'Active Speaker' : info?.isHost && center.identity === me ? 'Host' : 'Di panggung'}</small><span className="bbr-wave" aria-hidden>{Array.from({ length: 15 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 5) * 0.12}s` }}/>)}</span></div>}
        {ring.map((p, i) => <div key={p.identity} className={`bbr-seat ${p.isSpeaking ? 'is-speaking' : ''}`} style={{ ['--a' as string]: `${(360 / Math.max(ring.length, 1)) * i - 90}deg` }}><Tile p={p} hand={!!hands[p.identity]} self={p.identity === me} lux/><small>{nm(p)}</small></div>)}
      </div>
      <div className="bbr-dock">
        <button type="button" className={hands[me] ? 'is-on' : ''} onClick={hand}><Hand size={18}/><span>Raise</span></button>
        <button type="button" className={mic ? '' : 'is-off'} onClick={() => void toggleMic()}>{mic ? <Mic size={18}/> : <MicOff size={18}/>}<span>{mic ? 'Mute' : 'Unmute'}</span></button>
        <button type="button" className={`is-speak ${mic ? 'is-live' : ''}`} onClick={() => void toggleMic()} aria-label="Bicara"><AudioLines size={26}/><span>Speak</span></button>
        <button type="button" onClick={() => void copy()}>{copied ? <Check size={18}/> : <UserPlus size={18}/>}<span>{copied ? 'Tersalin' : 'Invite'}</span></button>
        <button type="button" className={more ? 'is-on' : ''} onClick={() => setMore(v => !v)}><MoreHorizontal size={18}/><span>More</span></button>
      </div>
      {more && <div className="bbr-more">
        <button type="button" onClick={() => void toggleShare()}><MonitorUp size={16}/> {sharing ? 'Hentikan bagi layar' : 'Bagi layar presentasi'}</button>
        {info?.video && <button type="button" onClick={() => void toggleCam()}>{cam ? <VideoOff size={16}/> : <Video size={16}/>} {cam ? 'Matikan kamera' : 'Nyalakan kamera'}</button>}
        {info?.isHost && <button type="button" onClick={() => send({ muteAll: true })}><MicOff size={16}/> Mute semua</button>}
        <button type="button" onClick={onLeave}><PhoneOff size={16}/> Keluar ruangan</button>
        {info?.isHost && <button type="button" className="is-danger" onClick={() => void close()}><PhoneOff size={16}/> Tutup ruangan</button>}
      </div>}
      <div className="bbr-tabs"><button type="button" className={panel === 'people' ? 'is-on' : ''} onClick={() => openPanel('people')}><Users size={15}/> Peserta ({people.length})</button><button type="button" className={panel === 'chat' ? 'is-on' : ''} onClick={() => openPanel('chat')}><MessageSquare size={15}/> Chat{unread > 0 && <em>{unread > 99 ? '99+' : unread}</em>}</button></div>
      {panel === 'people' && <div className="bbr-card bbr-roster">
        <label className="bbr-find"><Search size={14}/><input aria-label="Cari peserta" placeholder="Cari nama peserta" value={q} onChange={e => setQ(e.target.value)}/></label>
        <ul>{people.filter(p => (p.name || 'Member').toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => Number(!!hands[b.identity]) - Number(!!hands[a.identity])).slice(0, 300).map(p => { const off = p.getTrackPublication(Track.Source.Microphone)?.isMuted ?? true; return <li key={p.identity}><span className="bbr-av">{(p.name || 'M').slice(0, 1).toUpperCase()}</span><b>{nm(p)}</b>{hands[p.identity] ? <span className="bbr-tag">✋</span> : <span/>}{off ? <MicOff size={14} className="bbr-dim"/> : <Mic size={14} className="bbr-hot"/>}{info?.isHost && hands[p.identity] && p.identity !== me ? <button type="button" onClick={() => lower(p.identity)}>Turunkan</button> : <span/>}</li>; })}</ul>
      </div>}
      {panel === 'chat' && <div className="bbr-card bbr-chat">
        <ol>{chat.length === 0 ? <li className="bbr-empty">Belum ada pesan. Tulis pertanyaan tanpa menyela pembicara.</li> : chat.map(c => <li key={c.id} className={c.who === me ? 'is-me' : ''}><b>{c.who === me ? 'Anda' : c.name}</b><span>{c.text}</span></li>)}</ol>
        <form onSubmit={e => { e.preventDefault(); sendChat(); }}><input aria-label="Pesan chat ruangan" placeholder="Tulis pesan…" maxLength={300} value={draft} onChange={e => setDraft(e.target.value)}/><button type="submit" aria-label="Kirim pesan"><Send size={15}/></button></form>
      </div>}
      <div className="bbr-card"><div className="bbr-card-h"><Crown size={14}/><b>Leader Boardroom</b><span className="bbr-live"><i/>Live</span></div>
        <dl className="bbr-stats"><div><dt>Members</dt><dd>{people.length}</dd></div><div><dt>Mic aktif</dt><dd>{unmuted}</dd></div><div><dt>Audience</dt><dd>{audience.length}</dd></div><div><dt>Duration</dt><dd>{dur}</dd></div></dl></div>
      <div className="bbr-card"><div className="bbr-card-h"><b>Speaking Queue</b></div>
        {queue.length === 0 ? <p className="bbr-empty">Belum ada yang angkat tangan.</p> : <ol className="bbr-queue">{queue.map((p, i) => <li key={p.identity}><em>{i + 1}</em><span className="bbr-av">{(p.name || 'M').slice(0, 1).toUpperCase()}</span><b>{nm(p)}</b><small className={p.isSpeaking ? 'is-speak' : 'is-next'}>{p.isSpeaking ? 'Speaking' : 'Angkat tangan'}</small></li>)}</ol>}</div>
      <div className="bbr-card bbr-secure"><ShieldCheck size={18}/><div><b>{info?.priv ? 'Ruangan privat' : `Kode ruangan ${code}`}</b><small>{info?.priv ? privNote : 'Hanya member dengan kode yang bisa bergabung'}</small></div>{!(info?.priv && !info.key) && <button type="button" onClick={() => void copy()} aria-label={info?.key ? 'Salin tautan undangan' : 'Salin kode'}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button>}</div>
    </section>;
  }
  if (err) return <section className="comm-group mt-4"><p className="comm-group-msg">{err}</p><button type="button" className="comm-group-btn" onClick={onLeave}>Back</button></section>;
  return <section className="comm-meet mt-4">
    <div ref={audioBox} hidden/>
    <header><div><b>{info?.title ?? 'Menghubungkan…'}</b><small>{people.length} peserta · {info?.priv ? 'ruangan privat' : `kode ${code}`}</small></div>
      <button type="button" aria-label="Salin undangan" onClick={() => void copyInvite()}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button></header>
    {shareStage}
    <div className="comm-meet-grid">{people.map(p => <Tile key={p.identity} p={p} hand={!!hands[p.identity]} self={p.identity === me}/>)}</div>
    <div className="comm-meet-bar">
      <button type="button" className={mic ? '' : 'is-off'} onClick={() => void toggleMic()} aria-label="Mikrofon">{mic ? <Mic size={18}/> : <MicOff size={18}/>}</button>
      {info?.video && <button type="button" className={cam ? '' : 'is-off'} onClick={() => void toggleCam()} aria-label="Camera">{cam ? <Video size={18}/> : <VideoOff size={18}/>}</button>}
      <button type="button" className={hands[me] ? 'is-hand' : ''} onClick={hand} aria-label="Angkat tangan"><Hand size={18}/></button>
      <button type="button" className={sharing ? 'is-hand' : ''} onClick={() => void toggleShare()} aria-label={sharing ? 'Hentikan bagi layar' : 'Bagi layar'} aria-pressed={sharing}><MonitorUp size={18}/></button>
      {info?.isHost && <button type="button" onClick={() => send({ muteAll: true })} className="is-text">Mute all</button>}
      <button type="button" className="is-end" onClick={onLeave} aria-label="Leave"><PhoneOff size={18}/></button>
      {info?.isHost && <button type="button" className="is-text is-danger" onClick={() => void close()}>Close room</button>}
    </div>
  </section>;
}

/** Presenter's screen: fitted (never cropped) so slide text stays readable; its audio plays through the room audio box. */
function ShareStage({ p, self, onStop }: { p: Participant; self: boolean; onStop: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const track = p.getTrackPublication(Track.Source.ScreenShare)?.track;
  useEffect(() => { const el = ref.current; if (track && el) { track.attach(el); return () => { track.detach(el); }; } return undefined; }, [track]);
  return <div className="bbr-share">
    <video ref={ref} autoPlay playsInline muted aria-label={`Layar ${p.name || 'Member'}`}/>
    <div className="bbr-share-bar"><span><MonitorUp size={14}/> {self ? 'Anda sedang membagikan layar' : `Layar ${p.name || 'Member'}`}</span>
      {self ? <button type="button" onClick={onStop}>Hentikan</button> : <button type="button" aria-label="Layar penuh" onClick={() => void ref.current?.requestFullscreen?.().catch(() => {})}><Maximize size={14}/></button>}</div>
  </div>;
}

function Tile({ p, hand, self, lux }: { p: Participant; hand: boolean; self: boolean; lux?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const pub = p.getTrackPublication(Track.Source.Camera);
  const track = pub && !pub.isMuted ? pub.track : undefined;
  useEffect(() => { const el = ref.current; if (track && el) { track.attach(el); return () => { track.detach(el); }; } return undefined; }, [track]);
  const muted = p.getTrackPublication(Track.Source.Microphone)?.isMuted ?? true;
  const name = p.name || 'Member';
  if (lux) return <span className="bbr-face">{track ? <video ref={ref} autoPlay playsInline muted={self}/> : <i>{name.slice(0, 1).toUpperCase()}</i>}{hand && <em className="bbr-hand">✋</em>}{muted && <em className="bbr-mute"><MicOff size={10}/></em>}</span>;
  return <div className={`comm-meet-tile ${p.isSpeaking ? 'is-speaking' : ''}`}>
    {track ? <video ref={ref} autoPlay playsInline muted={self}/> : <i>{name.slice(0, 1).toUpperCase()}</i>}
    <span>{hand && '✋ '}{name}{self ? ' (Anda)' : ''}{muted ? ' 🔇' : ''}</span>
  </div>;
}
