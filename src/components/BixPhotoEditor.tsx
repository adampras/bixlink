import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent as RPointerEvent, type Ref } from 'react';
import { Crop, Minus, Plus, RotateCw, Smile, Sun, Trash2, Undo2 } from 'lucide-react';
import { FULL_BOX, ratioBox, tonePixels, type EditBox } from '@/lib/bix-photo-edit';

export type PhotoEditorHandle = { /** Edited JPEG, or null when the member changed nothing (send the original). Throws when the edit cannot be rendered. */ exportFile: () => Promise<File | null> };
type Sticker = { id: number; ch: string; x: number; y: number; s: number };
type Tab = 'crop' | 'light' | 'icon' | null;
const ICONS = ['✅', '❌', '⭐', '🔥', '🚀', '💰', '🪙', '💎', '👍', '❤️', '🎉', '🦊', '📌', '❗', '⭕', '⬆️', '⬇️', '➡️', '⬅️', '📈', '📉', '🔒', '😀', '🙏'];
const RATIOS: [string, number][] = [['Bebas', 0], ['1:1', 1], ['4:5', 4 / 5], ['16:9', 16 / 9]];
const LOOKS: [string, number, number, boolean][] = [['Normal', 100, 100, false], ['Cerah', 125, 100, false], ['Tajam', 105, 130, false], ['Mono', 100, 110, true]];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function paint(c: HTMLCanvasElement, img: HTMLImageElement, turns: number, box: EditBox, max: number) {
  const W = img.naturalWidth, H = img.naturalHeight, RW = turns % 2 ? H : W, RH = turns % 2 ? W : H;
  const s = Math.min(1, max / Math.max(box.w * RW, box.h * RH));
  c.width = Math.max(1, Math.round(box.w * RW * s)); c.height = Math.max(1, Math.round(box.h * RH * s));
  const ctx = c.getContext('2d'); if (!ctx) return null;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.save(); ctx.translate(-box.x * RW * s + (RW * s) / 2, -box.y * RH * s + (RH * s) / 2); ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(img, (-W * s) / 2, (-H * s) / 2, W * s, H * s); ctx.restore();
  return ctx;
}

/** Photo review stage with crop, rotate, brightness and icon stamps. All work happens in the browser; nothing is uploaded until the parent sends. */
export function BixPhotoEditor({ url, disabled, ref }: { url: string; disabled?: boolean; ref?: Ref<PhotoEditorHandle> }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [turns, setTurns] = useState(0); const [crop, setCrop] = useState<EditBox>(FULL_BOX);
  const [bright, setBright] = useState(100); const [contrast, setContrast] = useState(100); const [mono, setMono] = useState(false);
  const [stickers, setStickers] = useState<Sticker[]>([]); const [sel, setSel] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const stageRef = useRef<HTMLDivElement>(null); const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ mode: string; px: number; py: number; box: EditBox } | null>(null);
  const nextId = useRef(1);

  useEffect(() => { setImg(null); const i = new Image(); i.onload = () => setImg(i); i.src = url; return () => { i.onload = null; }; }, [url]);
  useEffect(() => { const el = stageRef.current; if (!el) return; const ro = new ResizeObserver(() => setStage({ w: el.clientWidth - 24, h: el.clientHeight - 24 })); ro.observe(el); return () => ro.disconnect(); }, []);

  const RW = img ? (turns % 2 ? img.naturalHeight : img.naturalWidth) : 1, RH = img ? (turns % 2 ? img.naturalWidth : img.naturalHeight) : 1;
  const shown = tab === 'crop' ? FULL_BOX : crop;
  const ar = (shown.w * RW) / (shown.h * RH);
  const dw = Math.max(0, Math.min(stage.w, stage.h * ar)), dh = ar > 0 ? dw / ar : 0;
  useEffect(() => { if (img && canvasRef.current) paint(canvasRef.current, img, turns, shown, 1280); }, [img, turns, shown.x, shown.y, shown.w, shown.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = turns !== 0 || crop.w < 1 || crop.h < 1 || bright !== 100 || contrast !== 100 || mono || stickers.length > 0;
  const reset = () => { setTurns(0); setCrop(FULL_BOX); setBright(100); setContrast(100); setMono(false); setStickers([]); setSel(null); };

  useImperativeHandle(ref, () => ({ exportFile: async () => {
    if (!dirty) return null;
    if (!img) throw new Error('Foto belum siap');
    const c = document.createElement('canvas'); const ctx = paint(c, img, turns, crop, 1600);
    if (!ctx) throw new Error('Editor tidak tersedia');
    if (mono || bright !== 100 || contrast !== 100) { const d = ctx.getImageData(0, 0, c.width, c.height); tonePixels(d.data, bright / 100, contrast / 100, mono); ctx.putImageData(d, 0, 0); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const s of stickers) { ctx.font = `${Math.round(s.s * c.width)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; ctx.fillText(s.ch, s.x * c.width, s.y * c.height); }
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('Gagal menyimpan hasil edit');
    return new File([blob], 'foto-edit.jpg', { type: 'image/jpeg' });
  } }), [dirty, img, turns, crop, bright, contrast, mono, stickers]);

  const cropDown = (mode: string) => (e: RPointerEvent<HTMLElement>) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { mode, px: e.clientX, py: e.clientY, box: crop }; };
  const cropMove = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d || !dw || !dh) return;
    const dx = (e.clientX - d.px) / dw, dy = (e.clientY - d.py) / dh, MIN = 0.12; const b = d.box;
    if (d.mode === 'move') { setCrop({ ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) }); return; }
    let l = b.x, t = b.y, r = b.x + b.w, m = b.y + b.h;
    if (d.mode.includes('w')) l = clamp(l + dx, 0, r - MIN); if (d.mode.includes('e')) r = clamp(r + dx, l + MIN, 1);
    if (d.mode.includes('n')) t = clamp(t + dy, 0, m - MIN); if (d.mode.includes('s')) m = clamp(m + dy, t + MIN, 1);
    setCrop({ x: l, y: t, w: r - l, h: m - t });
  };
  const dragEnd = () => { drag.current = null; };
  const stickDown = (s: Sticker) => (e: RPointerEvent<HTMLElement>) => { e.currentTarget.setPointerCapture(e.pointerId); setSel(s.id); setTab('icon'); drag.current = { mode: `s${s.id}`, px: e.clientX, py: e.clientY, box: { x: s.x, y: s.y, w: 0, h: 0 } }; };
  const stickMove = (s: Sticker) => (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d || d.mode !== `s${s.id}` || !dw || !dh) return;
    const x = clamp(d.box.x + (e.clientX - d.px) / dw, 0, 1), y = clamp(d.box.y + (e.clientY - d.py) / dh, 0, 1);
    setStickers(l => l.map(k => (k.id === s.id ? { ...k, x, y } : k)));
  };
  const addIcon = (ch: string) => { const id = nextId.current++; setStickers(l => [...l, { id, ch, x: 0.5, y: 0.5, s: 0.18 }]); setSel(id); };
  const resize = (by: number) => setStickers(l => l.map(k => (k.id === sel ? { ...k, s: clamp(k.s + by, 0.06, 0.6) } : k)));
  const pct = (v: number) => `${v * 100}%`;

  return <>
    <div ref={stageRef} className="bx-grp-draft-img bx-pe-stage" onPointerDown={() => setSel(null)}>
      <div className="bx-pe-frame" style={{ width: dw, height: dh }}>
        <canvas ref={canvasRef} role="img" aria-label="Pratinjau foto yang akan dikirim" style={{ filter: `${mono ? 'grayscale(1) ' : ''}brightness(${bright}%) contrast(${contrast}%)` }}/>
        {tab === 'crop' ? <div className="bx-pe-crop" style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }} onPointerDown={cropDown('move')} onPointerMove={cropMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}>
          {(['nw', 'ne', 'sw', 'se'] as const).map(m => <i key={m} className={`is-${m}`} onPointerDown={cropDown(m)} onPointerMove={cropMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}/>)}
        </div> : stickers.map(s => <span key={s.id} className={`bx-pe-stk${sel === s.id ? ' is-on' : ''}`} style={{ left: pct(s.x), top: pct(s.y), fontSize: s.s * dw }} onPointerDown={e => { e.stopPropagation(); stickDown(s)(e); }} onPointerMove={stickMove(s)} onPointerUp={dragEnd} onPointerCancel={dragEnd}>{s.ch}</span>)}
      </div>
    </div>
    <div className="bx-pe-tools">
      {tab === 'crop' && <div className="bx-pe-panel">{RATIOS.map(([label, r]) => <button key={label} type="button" disabled={disabled} onClick={() => setCrop(r ? ratioBox(r, RW, RH) : FULL_BOX)}>{label}</button>)}</div>}
      {tab === 'light' && <div className="bx-pe-panel is-col">
        <div className="bx-pe-row">{LOOKS.map(([label, b, c, m]) => <button key={label} type="button" disabled={disabled} className={bright === b && contrast === c && mono === m ? 'is-on' : ''} onClick={() => { setBright(b); setContrast(c); setMono(m); }}>{label}</button>)}</div>
        <label>Cerah<input type="range" min={50} max={160} value={bright} disabled={disabled} aria-label="Kecerahan" onChange={e => setBright(Number(e.target.value))}/></label>
        <label>Kontras<input type="range" min={50} max={160} value={contrast} disabled={disabled} aria-label="Kontras" onChange={e => setContrast(Number(e.target.value))}/></label>
      </div>}
      {tab === 'icon' && <div className="bx-pe-panel is-col">
        {sel !== null && <div className="bx-pe-row"><button type="button" aria-label="Perkecil ikon" onClick={() => resize(-0.04)}><Minus size={16}/></button><button type="button" aria-label="Perbesar ikon" onClick={() => resize(0.04)}><Plus size={16}/></button><button type="button" aria-label="Hapus ikon" onClick={() => { setStickers(l => l.filter(k => k.id !== sel)); setSel(null); }}><Trash2 size={16}/> Hapus</button></div>}
        <div className="bx-pe-icons">{ICONS.map(ch => <button key={ch} type="button" disabled={disabled} aria-label={`Tempel ikon ${ch}`} onClick={() => addIcon(ch)}>{ch}</button>)}</div>
      </div>}
      <div className="bx-pe-bar">
        <button type="button" disabled={disabled} className={tab === 'crop' ? 'is-on' : ''} onClick={() => setTab(t => (t === 'crop' ? null : 'crop'))}><Crop size={18}/>Potong</button>
        <button type="button" disabled={disabled} onClick={() => { setTurns(t => (t + 1) % 4); setCrop(FULL_BOX); }}><RotateCw size={18}/>Putar</button>
        <button type="button" disabled={disabled} className={tab === 'light' ? 'is-on' : ''} onClick={() => setTab(t => (t === 'light' ? null : 'light'))}><Sun size={18}/>Cerahkan</button>
        <button type="button" disabled={disabled} className={tab === 'icon' ? 'is-on' : ''} onClick={() => setTab(t => (t === 'icon' ? null : 'icon'))}><Smile size={18}/>Ikon</button>
        <button type="button" disabled={disabled || !dirty} onClick={reset}><Undo2 size={18}/>Reset</button>
      </div>
    </div>
  </>;
}
