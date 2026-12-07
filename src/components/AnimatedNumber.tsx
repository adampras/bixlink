import { useEffect, useRef, useState } from 'react';
import { number } from '@/lib/bixlink';
import './lux-fx.css';

/** Mechanical rolling-digit register. Display only — never changes the underlying value.
    Reels are drawn with CSS so the element's text stays the plain formatted number. */
export function AnimatedNumber({ value, digits = 2, format }: { value: number; digits?: number; duration?: number; format?: (value: number) => string }) {
  const text = format ? format(value) : number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const chars = Array.from(text);
  return <span className="odo">
    <span className="sr-only">{text}</span>
    <span className="odo-row" aria-hidden>{chars.map((c, i) => {
      const pos = chars.length - i;
      return /\d/.test(c)
        ? <span key={`d${pos}`} className="odo-col"><span className="odo-reel" style={{ '--odo-d': Number(c), '--odo-i': Math.min(pos, 12) } as React.CSSProperties}/></span>
        : <span key={`s${pos}`} className="odo-sep" data-c={c}/>;
    })}</span>
  </span>;
}

/** Smooth count-up for gradient-clipped headings, where clipped reels would not paint. Display only. */
export function CountUpNumber({ value, digits = 2, duration = 900 }: { value: number; digits?: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); from.current = value; return; }
    const start = from.current; const t0 = performance.now(); let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration); const e = 1 - Math.pow(1 - p, 3);
      setShown(start + (value - start) * e);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{number(shown, { minimumFractionDigits: digits, maximumFractionDigits: digits })}</>;
}
