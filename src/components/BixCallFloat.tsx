import { useEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import { useBixCard, useSignedUrl } from '@/components/BixAvatar';
import { appAvatarPath } from '@/lib/bix-avatar';

const EDGE = 10;
/** Where a released bubble rests: the nearer side edge, kept fully inside the screen. */
export function restFloat(x: number, y: number, w: number, h: number, W: number, H: number) {
  const side = x + w / 2 < W / 2 ? EDGE : W - w - EDGE;
  return { x: Math.max(EDGE, side), y: Math.min(Math.max(EDGE, y), Math.max(EDGE, H - h - EDGE)) };
}

function FloatPhoto({ peerId, name }: { peerId: string; name: string }) {
  const card = useBixCard(peerId);
  const url = useSignedUrl('bix-avatars', appAvatarPath(card, 'bixcall'));
  return url ? <img src={url} alt=""/> : <b>{name.slice(0, 1).toUpperCase()}</b>;
}

/** Floating in-call bubble shown while a live call is minimised: drag it anywhere, tap it to return. */
export function BixCallFloat({ peerId, name, time, mic, loud, video, stream, onOpen, onMic, onSpeaker, onEnd }: {
  peerId: string; name: string; time: string; mic: boolean; loud: boolean; video: boolean;
  stream: () => MediaStream | null; onOpen: () => void; onMic: () => void; onSpeaker: () => void; onEnd: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const moved = useRef(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const v = vid.current; if (!video || !v) return;
    v.srcObject = stream(); void v.play().catch(() => {});
    return () => { v.srcObject = null; };
  }, [video]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the bubble on screen when the phone rotates or the keyboard resizes the page.
  useEffect(() => {
    const fit = () => { const r = box.current?.getBoundingClientRect(); if (r) setPos(p => p ? restFloat(p.x, p.y, r.width, r.height, window.innerWidth, window.innerHeight) : p); };
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const down = (e: RPointerEvent) => {
    const r = box.current?.getBoundingClientRect(); if (!r) return;
    const ox = e.clientX - r.left, oy = e.clientY - r.top, sx = e.clientX, sy = e.clientY;
    moved.current = false;
    const move = (m: PointerEvent) => {
      if (!moved.current && Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) < 8) return;
      moved.current = true; setDrag(true);
      setPos({ x: m.clientX - ox, y: m.clientY - oy });
    };
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!moved.current) return;
      setDrag(false);
      setPos(restFloat(u.clientX - ox, u.clientY - oy, r.width, r.height, window.innerWidth, window.innerHeight));
      try { navigator.vibrate?.(8); } catch { /* unsupported */ }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  // A drag must never count as a tap on the bubble or its buttons.
  const guard = (e: RMouseEvent) => { if (moved.current) { moved.current = false; e.preventDefault(); e.stopPropagation(); } };

  return <div ref={box} className={`bc-float${video ? ' is-video' : ''}${drag ? ' is-drag' : ''}`} role="group" aria-label={`Panggilan aktif dengan @${name}`}
    style={pos ? { left: pos.x, top: pos.y, right: 'auto' } : undefined} onPointerDown={down} onClickCapture={guard}>
    <button type="button" className="bc-float-main" aria-label="Kembali ke panggilan" onClick={onOpen}>
      <span className="bc-float-av">{video ? <video ref={vid} autoPlay playsInline muted/> : <FloatPhoto peerId={peerId} name={name}/>}</span>
      <span className="bc-float-tx"><b>@{name}</b><small>{time}</small></span>
    </button>
    <div className="bc-float-row">
      <button type="button" className={`bc-float-btn${mic ? '' : ' is-off'}`} aria-label={mic ? 'Senyapkan' : 'Nyalakan mikrofon'} aria-pressed={!mic} onClick={onMic}>{mic ? <Mic size={17}/> : <MicOff size={17}/>}</button>
      <button type="button" className={`bc-float-btn${loud ? ' is-on' : ''}`} aria-label={loud ? 'Matikan loudspeaker' : 'Nyalakan loudspeaker'} aria-pressed={loud} onClick={onSpeaker}>{loud ? <Volume2 size={17}/> : <VolumeX size={17}/>}</button>
      <button type="button" className="bc-float-btn is-end" aria-label="Akhiri panggilan" onClick={onEnd}><PhoneOff size={17}/></button>
    </div>
  </div>;
}
