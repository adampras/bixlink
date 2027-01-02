import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { concealOnKey, REVEAL_MAX_MS, watermarkLabel } from '@/lib/secure-reveal';
import { usePublicConfig } from '@/lib/useMember';

type Mine = { referral?: { code?: string | null } | null } | undefined;

/**
 * Hold-to-reveal shield for official wallet addresses and QR codes.
 * The content is not painted at all until the member presses and holds; it closes on release,
 * when the page loses focus or goes to the background, on any other key press and after a time limit.
 * While open, the member's own code and the time are stamped across it.
 */
export function SecureReveal({ children, className = '', hint = 'Hold to reveal' }: { children: ReactNode; className?: string; hint?: string }) {
  const qc = useQueryClient();
  const { data: config } = usePublicConfig();
  // Reuse the authenticated server decision, including selected Admin 1 trees.
  // Unknown networks stay shielded; this changes presentation, not access.
  const alwaysVisible = config?.maintenanceAccess?.network === 'admin2';
  const [mark, setMark] = useState<string | null>(null);
  const byKey = useRef(false);
  const timer = useRef<number | null>(null);
  const open = mark !== null;

  const conceal = useCallback(() => {
    byKey.current = false;
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    setMark(null);
  }, []);

  const reveal = useCallback((keyboard: boolean) => {
    if (document.hidden || !document.hasFocus()) return;
    const mine = qc.getQueriesData<Mine>({ queryKey: ['my-bixlink'] }).map(([, d]) => d?.referral?.code).find(Boolean);
    byKey.current = keyboard;
    setMark(watermarkLabel(mine, new Date()));
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(conceal, REVEAL_MAX_MS);
  }, [qc, conceal]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (concealOnKey(e.key, byKey.current)) conceal(); };
    const onVis = () => { if (document.hidden) conceal(); };
    window.addEventListener('blur', conceal);
    window.addEventListener('pagehide', conceal);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('blur', conceal);
      window.removeEventListener('pagehide', conceal);
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [open, conceal]);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  if (alwaysVisible) return <div className={className}>{children}</div>;

  return <div className={`secure-reveal ${className}`} data-open={open ? 'true' : 'false'} onContextMenu={e => e.preventDefault()} onCopy={e => e.preventDefault()} onDragStart={e => e.preventDefault()}>
    <div className="secure-reveal__body" aria-hidden={!open}>{children}</div>
    {open && <div className="secure-reveal__mark" aria-hidden data-no-translate>{Array.from({ length: 6 }, (_, i) => <span key={i}>{mark}</span>)}</div>}
    <button type="button" className="secure-reveal__veil" aria-pressed={open} aria-label={hint}
      onPointerDown={e => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } reveal(false); }}
      onPointerUp={conceal} onPointerCancel={conceal} onLostPointerCapture={conceal}
      onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); reveal(true); } }}
      onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') conceal(); }}
      onBlur={conceal}>
      <Lock size={14} aria-hidden/><span>{hint}</span>
    </button>
  </div>;
}
