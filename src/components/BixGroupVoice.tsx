import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { VOICE_MAX_MS, VOICE_MIN_MS, clock, voiceFile } from '@/lib/bix-group-chat';

const links = new Map<string, { at: number; p: Promise<string> }>();
/** Voice files are private: group members get a short-lived link, cached per file. */
function voiceLink(path: string, fresh = false): Promise<string> {
  let hit = links.get(path);
  if (fresh || !hit || Date.now() - hit.at > 50 * 60_000) {
    hit = { at: Date.now(), p: Promise.resolve(supabase.storage.from('bix-chat').createSignedUrl(path, 3600)).then(({ data }) => data?.signedUrl ?? '').catch(() => '') };
    links.set(path, hit);
  }
  return hit.p;
}

/** Group voice note player: play/pause, tappable waveform, timer and 1× / 1.5× / 2× speed. */
export function GroupVoice({ path }: { path: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState(''); const [play, setPlay] = useState(false); const [t, setT] = useState(0); const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1); const [state, setState] = useState<'idle' | 'loading' | 'retry'>('idle');
  useEffect(() => { let on = true; void voiceLink(path).then(u => { if (on) setUrl(u); }); return () => { on = false; }; }, [path]);
  const bars = useMemo(() => Array.from({ length: 22 }, (_, i) => 25 + ((i * 19 + i * i * 7) % 70)), []);
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const toggle = () => {
    const a = ref.current; if (!a || state === 'loading') return;
    if (!a.paused) { a.pause(); return; }
    if (!url) { setState('retry'); void voiceLink(path, true).then(setUrl); return; }
    if (!a.src) a.src = url;
    a.muted = false; a.volume = 1; a.playbackRate = rate; setState('loading');
    // The first play stays inside the tap; an expired link is renewed for the next tap.
    void a.play().then(() => setState('idle')).catch(() => { setState('retry'); void voiceLink(path, true).then(u => { if (ref.current && u) ref.current.src = u; }); });
  };
  const next = () => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (ref.current) ref.current.playbackRate = r; };
  const pct = dur > 0 ? Math.min(100, (t / dur) * 100) : 0;
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => { e.stopPropagation(); const a = ref.current; if (!a || !dur) return; const r = e.currentTarget.getBoundingClientRect(); a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur; };
  return <span className={`comm-voice bx-grp-voice${play ? ' is-playing' : ''}`} onClick={stop} onPointerDown={stop} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}>
    <audio ref={ref} preload="none" playsInline onPlaying={() => setPlay(true)} onPause={() => setPlay(false)} onEnded={() => { setPlay(false); setT(0); }} onDurationChange={e => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDur(d); }} onTimeUpdate={e => setT(e.currentTarget.currentTime)} onError={() => setPlay(false)}/>
    <button type="button" className="comm-vplay" disabled={state === 'loading'} aria-label={play ? 'Jeda pesan suara' : 'Putar pesan suara'} onClick={e => { e.stopPropagation(); toggle(); }}>{play ? <Pause size={15} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}</button>
    <span className="comm-vwave" onClick={seek} role="slider" aria-label="Posisi pesan suara" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      {bars.map((v, i) => <i key={i} className={(i / bars.length) * 100 < pct ? 'is-on' : ''} style={{ height: `${v}%` }}/>)}
      <b style={{ left: `${pct}%` }}/>
    </span>
    <small className="comm-vtime" role="status">{state === 'loading' ? '…' : state === 'retry' ? 'Ketuk lagi' : clock(play || t ? t : dur)}</small>
    <button type="button" className="comm-rate" aria-label="Kecepatan putar" onClick={e => { e.stopPropagation(); next(); }}>{rate}×</button>
  </span>;
}

/** Phone microphone recorder for group voice notes (max 2 minutes); a cancelled or too-short take is dropped. */
export function useVoiceRecorder(onDone: (blob: Blob, ext: string) => void, onError: (message: string) => void) {
  const [recording, setRecording] = useState(false); const [secs, setSecs] = useState(0);
  const halt = useRef<((send: boolean) => void) | null>(null); const done = useRef(onDone); done.current = onDone;
  useEffect(() => { if (!recording) return; const t = setInterval(() => setSecs(x => x + 1), 1000); return () => clearInterval(t); }, [recording]);
  useEffect(() => () => halt.current?.(false), []);
  const start = async () => {
    if (halt.current) return;
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('no-recorder');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t));
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = []; const t0 = Date.now(); let send = true;
      mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (!send || !chunks.length) return;
        if (Date.now() - t0 < VOICE_MIN_MS) { onError('Rekaman terlalu singkat. Tahan sedikit lebih lama.'); return; }
        const f = voiceFile(mr.mimeType || mime || 'audio/webm');
        done.current(new Blob(chunks, { type: f.type }), f.ext);
      };
      const cap = setTimeout(() => halt.current?.(true), VOICE_MAX_MS);
      halt.current = s => { halt.current = null; send = s; clearTimeout(cap); setRecording(false); if (mr.state !== 'inactive') mr.stop(); else stream.getTracks().forEach(t => t.stop()); };
      setSecs(0); mr.start(250); setRecording(true);
    } catch { onError('Izin mikrofon ditolak atau perekam tidak didukung di perangkat ini.'); }
  };
  return { recording, secs, start, stop: () => halt.current?.(true), cancel: () => halt.current?.(false) };
}
