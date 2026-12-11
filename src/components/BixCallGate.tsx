import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BixCallMark } from '@/components/BixCallMark';
import './lux-fx.css';

const EVT = 'bix-call-gate';
/** Shows the BIX CALL opener over the page while the route loads underneath; presentation only. */
export function openCallGate() { if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVT)); }

/** Mounted once by BixShell so the opener survives the HUB → /call navigation; portalled to body because the shell's transforms would trap a fixed layer under the header and dock. */
export function BixCallGate() {
  const [phase, setPhase] = useState<'off' | 'on' | 'out'>('off');
  useEffect(() => {
    let a = 0; let b = 0;
    const show = () => {
      window.clearTimeout(a); window.clearTimeout(b);
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setPhase('on');
      a = window.setTimeout(() => setPhase('out'), calm ? 500 : 1250);
      b = window.setTimeout(() => setPhase('off'), calm ? 700 : 1700);
    };
    window.addEventListener(EVT, show);
    return () => { window.removeEventListener(EVT, show); window.clearTimeout(a); window.clearTimeout(b); };
  }, []);
  if (phase === 'off') return null;
  return createPortal(<div className={`bcg${phase === 'out' ? ' is-out' : ''}`} role="status" aria-label="Membuka BIX CALL" data-no-translate>
    <div className="bcg-core"><i className="bcg-ring" aria-hidden/><i className="bcg-ring is-2" aria-hidden/><span className="bcg-mark"><BixCallMark size={76} skin="obsidian"/></span></div>
    <b className="bcg-name">BIX <span>CALL</span></b>
    <small className="bcg-sub">Secure channel</small>
    <span className="bcg-bar" aria-hidden><i/></span>
  </div>, document.body);
}
