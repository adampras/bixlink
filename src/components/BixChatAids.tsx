import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { arrivedSince } from '@/lib/bix-group-chat';
import { enterSends, wrapSelection } from '@/lib/bix-chat-format';

/** Keeps a chat feed on the newest message only while the reader is at the bottom; otherwise counts what arrived. */
export function useJumpLatest(feed: RefObject<HTMLElement | null>, end: RefObject<HTMLElement | null>, ids: string[], lastMine: boolean) {
  const pinned = useRef(true); const prev = useRef<string | undefined>(undefined);
  const [away, setAway] = useState(false); const [fresh, setFresh] = useState(0);
  const last = ids[ids.length - 1];
  const jump = useCallback(() => { pinned.current = true; setAway(false); setFresh(0); end.current?.scrollIntoView({ block: 'end' }); }, [end]);
  const onScroll = useCallback(() => {
    const el = feed.current; if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    pinned.current = near; setAway(!near); if (near) setFresh(0);
  }, [feed]);
  useEffect(() => {
    if (!last || last === prev.current) return;
    const before = prev.current; prev.current = last;
    if (!before || pinned.current || lastMine) { jump(); return; }
    setFresh(f => f + arrivedSince(ids, before));
  }, [last]); // eslint-disable-line react-hooks/exhaustive-deps
  return { away, fresh, onScroll, jump, pinned };
}

export function JumpLatest({ away, fresh, onJump }: { away: boolean; fresh: number; onJump: () => void }) {
  if (!away) return null;
  return <div className="bx-jump"><button type="button" aria-label={fresh > 0 ? `${fresh} pesan baru, ke pesan terbaru` : 'Ke pesan terbaru'} onClick={e => { e.stopPropagation(); onJump(); }}><ChevronDown size={20}/>{fresh > 0 && <b>{fresh > 99 ? '99+' : fresh}</b>}</button></div>;
}

/** Renders long member lists a batch at a time; the returned ref goes on a row placed after the visible batch. */
export function useBatch(resetKey: string, step = 50) {
  const [n, setN] = useState(step);
  useEffect(() => { setN(step); }, [resetKey, step]);
  const more = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setN(v => v + step); }, { rootMargin: '300px' });
    io.observe(el); return () => io.disconnect();
  }, [step]);
  return { n, more };
}

const draftKey = (key: string) => `bc-draft-${key}`;
/** Unsent text kept on this device for one chat ('p-<member>' or 'g-<group>'). */
export function readDraft(key: string): string { try { return localStorage.getItem(draftKey(key)) ?? ''; } catch { return ''; } }

/** Restores the unsent text of a chat when it opens and keeps it as the member types; paused while a sent message is being edited. */
export function useChatDraft(key: string, text: string, setText: (v: string) => void, paused: boolean) {
  const ready = useRef(''); const was = useRef(false);
  // Declared before the restore below, so the first pass cannot wipe a stored draft with the still-empty box.
  useEffect(() => {
    if (ready.current !== key) return;
    if (paused) { was.current = true; return; }
    if (was.current) { was.current = false; if (!text) { const v = readDraft(key); if (v) { setText(v); return; } } }
    try { if (text.trim()) localStorage.setItem(draftKey(key), text.slice(0, 4000)); else localStorage.removeItem(draftKey(key)); } catch { /* optional */ }
  }, [key, text, paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = readDraft(key); if (v) setText(v); ready.current = key; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

const FMT = [['*', 'B', 'Tebal', 'is-b'], ['_', 'I', 'Miring', 'is-i'], ['~', 'S', 'Coret', 'is-s'], ['`', '</>', 'Kode', 'is-c']] as const;

/** Message box shared by private and group chat: grows with the text, keeps pasted paragraphs, Enter is a new line on phones; selecting text shows quick format buttons. */
export function ChatBox({ value, onChange, placeholder, label, maxLength, disabled = false, boxRef }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; maxLength: number; disabled?: boolean; boxRef?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null); const ref = boxRef ?? own;
  const [sel, setSel] = useState(false); const hide = useRef<number | undefined>(undefined);
  useEffect(() => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; }, [value, ref]);
  useEffect(() => () => window.clearTimeout(hide.current), []);
  const track = (el: HTMLTextAreaElement) => { window.clearTimeout(hide.current); setSel(el.selectionEnd > el.selectionStart); };
  const mark = (m: string) => {
    const el = ref.current; if (!el) return;
    const r = wrapSelection(value, el.selectionStart, el.selectionEnd, m);
    if (r.text === value || r.text.length > maxLength) return;
    onChange(r.text); window.clearTimeout(hide.current);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.start, r.end); setSel(true); });
  };
  return <span className="bc-boxwrap">
    {sel && !disabled && <span className="bc-fmt" role="toolbar" aria-label="Format teks">{FMT.map(([m, t, l, c]) => <button key={m} type="button" className={c} aria-label={l} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => mark(m)}>{t}</button>)}</span>}
    <textarea ref={ref} className="bc-box" rows={1} value={value} maxLength={maxLength} placeholder={placeholder} aria-label={label} disabled={disabled} enterKeyHint="enter"
      onChange={e => onChange(e.target.value)} onSelect={e => track(e.currentTarget)}
      onBlur={() => { hide.current = window.setTimeout(() => setSel(false), 220); }}
      onKeyDown={e => { if (enterSends(e.key, e.shiftKey, e.nativeEvent.isComposing, window.matchMedia('(hover: hover) and (pointer: fine)').matches)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}/>
  </span>;
}
