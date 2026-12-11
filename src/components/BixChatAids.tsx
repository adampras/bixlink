import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { arrivedSince } from '@/lib/bix-group-chat';
import { enterSends } from '@/lib/bix-chat-format';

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

/** Message box shared by private and group chat: grows with the text, keeps pasted paragraphs, Enter is a new line on phones. */
export function ChatBox({ value, onChange, placeholder, label, maxLength, disabled = false, boxRef }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; maxLength: number; disabled?: boolean; boxRef?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null); const ref = boxRef ?? own;
  useEffect(() => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; }, [value, ref]);
  return <textarea ref={ref} className="bc-box" rows={1} value={value} maxLength={maxLength} placeholder={placeholder} aria-label={label} disabled={disabled} enterKeyHint="enter"
    onChange={e => onChange(e.target.value)}
    onKeyDown={e => { if (enterSends(e.key, e.shiftKey, e.nativeEvent.isComposing, window.matchMedia('(hover: hover) and (pointer: fine)').matches)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}/>;
}
