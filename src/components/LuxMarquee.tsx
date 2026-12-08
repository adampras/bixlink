import { useState, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import './lux-fx.css';

/** Continuous running strip. The copy is duplicated for a seamless loop; the button stops it,
 *  and with reduced motion it stays a still, finger-scrollable row. */
export function LuxMarquee({ children, label, seconds = 28, className = '' }: { children: ReactNode; label: string; seconds?: number; className?: string }) {
  const [paused, setPaused] = useState(false);
  return <div className={`lxm ${className}`} data-paused={paused ? '' : undefined}>
    <div className="lxm-view no-scrollbar">
      <div className="lxm-track" style={{ animationDuration: `${seconds}s` }}>
        <div className="lxm-set">{children}</div>
        <div className="lxm-set lxm-copy" aria-hidden="true">{children}</div>
      </div>
    </div>
    <button type="button" className="lxm-btn" aria-label={`${paused ? 'Play' : 'Pause'} ${label}`} onClick={() => setPaused(p => !p)}>{paused ? <Play/> : <Pause/>}</button>
  </div>;
}
