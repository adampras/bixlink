import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { BadgeCheck } from 'lucide-react';
import foxMark from '@/assets/bixlink-logo-gold.webp';
import { usePolish } from '@/lib/polish-preview';
import { PULL_TRIGGER, dayPart, entranceAllowed, greeting, pullAllowed, pullProgress, type DayPart } from '@/lib/polish-fx';
import { tactile } from '@/lib/bix-tactile';
import { useI18n } from '@/lib/i18n';

/** Cards that catch the light under a finger or cursor. */
const GLEAM = '.hubx-hero, .wallet-face, .auric-card, .terminal-balance, .lxp-scan, .lq-id, .lq-hello';
/** The owner wants no gold touch light on the Wallet page. */
const NO_GLEAM = '[data-page="wallet"]';
/** Touches that start here never count as a pull: they scroll, drag or type on their own. */
const NO_PULL = '[role="dialog"], .leaflet-container, input, textarea, select, [contenteditable="true"], [data-no-pull]';

/**
 * Owner 1 polish preview effects mounted once by BixShell: opening sweep, glass bars that react to scroll,
 * light that follows touch on cards and pull-to-refresh. Presentation only; refreshing re-reads data members already see.
 */
export function LuxPolishFx({ path }: { path: string }) {
  const on = usePolish();
  const router = useRouter();
  const queryClient = useQueryClient();
  const gleam = useRef<HTMLDivElement>(null);
  const pull = useRef<HTMLDivElement>(null);
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);

  // Opening animation and scroll-aware bars are plain attributes so the stylesheet does the work.
  useEffect(() => {
    const ds = document.documentElement.dataset;
    ds['lqEnter'] = on && entranceAllowed(path) ? 'on' : 'off';
    ds['lqPull'] = on && pullAllowed(path) ? 'on' : 'off';
    return () => { ds['lqEnter'] = 'off'; ds['lqPull'] = 'off'; };
  }, [on, path]);

  useEffect(() => {
    if (!on) return;
    const ds = document.documentElement.dataset;
    let raf = 0;
    const sync = () => { raf = 0; const y = window.scrollY; if (y > 24) ds['lqScrolled'] = 'on'; else if (y < 4) ds['lqScrolled'] = 'off'; };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(sync); };
    sync();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); ds['lqScrolled'] = 'off'; };
  }, [on]);

  // Light follows the finger or cursor: one overlay is laid over the touched card, so no card markup changes.
  useEffect(() => {
    const el = gleam.current;
    if (!on || !el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0; let held = false;
    const hide = () => { cancelAnimationFrame(raf); el.dataset['on'] = 'false'; };
    const show = (e: PointerEvent) => {
      const card = e.target instanceof Element ? e.target.closest(GLEAM) : null;
      if (!card || card.closest(NO_GLEAM)) { hide(); return; }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = card.getBoundingClientRect();
        if (!r.width || !r.height) return;
        el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.style.width = `${r.width}px`; el.style.height = `${r.height}px`;
        el.style.borderRadius = getComputedStyle(card).borderRadius;
        el.style.setProperty('--lq-gx', `${e.clientX - r.left}px`);
        el.style.setProperty('--lq-gy', `${e.clientY - r.top}px`);
        el.dataset['on'] = 'true';
      });
    };
    const down = (e: PointerEvent) => { held = true; show(e); };
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse' || held) show(e); };
    const up = (e: PointerEvent) => { held = false; if (e.pointerType !== 'mouse') hide(); };
    document.addEventListener('pointerdown', down, { passive: true });
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', up, { passive: true });
    document.addEventListener('pointercancel', up, { passive: true });
    window.addEventListener('scroll', hide, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      window.removeEventListener('scroll', hide); hide();
    };
  }, [on]);

  // Pull down at the top of a page to re-read its data.
  const canPull = on && pullAllowed(path);
  useEffect(() => {
    const el = pull.current;
    if (!canPull || !el) return;
    let startY = 0; let active = false; let dist = 0;
    const paint = (p: number) => { el.style.setProperty('--lq-pull', p.toFixed(3)); el.dataset['ready'] = p >= 1 ? 'true' : 'false'; };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length !== 1 || busy.current || window.scrollY > 0) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest(NO_PULL)) return;
      for (let n: Element | null = target; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return;
      startY = t.clientY; active = true; dist = 0;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!active || !t) return;
      if (window.scrollY > 0) { active = false; paint(0); return; }
      dist = t.clientY - startY;
      paint(pullProgress(dist));
    };
    const end = () => {
      if (!active) return;
      active = false;
      if (dist < PULL_TRIGGER) { paint(0); return; }
      busy.current = true; setRefreshing(true); paint(1); tactile.toggle();
      const wait = new Promise(resolve => setTimeout(resolve, 700));
      void Promise.allSettled([queryClient.invalidateQueries(), router.invalidate(), wait]).then(() => {
        busy.current = false; setRefreshing(false); paint(0);
      });
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    window.addEventListener('touchcancel', end, { passive: true });
    return () => {
      window.removeEventListener('touchstart', start); window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end); window.removeEventListener('touchcancel', end);
    };
  }, [canPull, queryClient, router]);

  if (!on) return null;
  return <>
    {entranceAllowed(path) && <i key={path} className="lq-sweep" aria-hidden/>}
    <div ref={gleam} className="lq-gleam" data-on="false" aria-hidden/>
    {canPull && <div ref={pull} className="lq-pull" data-ready="false" data-busy={refreshing ? 'true' : 'false'} role="status" aria-live="polite">
      <span className="lq-pull-ring"><img src={foxMark} width={30} height={30} alt=""/></span>
      <span className="sr-only">{refreshing ? 'Refreshing' : ''}</span>
    </div>}
  </>;
}

/** HOME greeting for the Owner 1 preview: name, standing and a glow that follows the member's local time. */
export function HomeGreeting({ name, code, activeStakes }: { name: string; code?: string | undefined; activeStakes: number }) {
  const on = usePolish();
  const { language } = useI18n();
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => { setHour(new Date().getHours()); }, []);
  if (!on || hour === null) return null;
  const part: DayPart = dayPart(hour);
  const id = language === 'id';
  return <section className="lq-hello" data-part={part} data-no-translate aria-label="Greeting">
    <span className="lq-hello-orb" aria-hidden/>
    <p className="lq-hello-hi">{greeting(hour, language)},</p>
    <span className="lq-hello-tier"><BadgeCheck size={13}/>{activeStakes > 0 ? (id ? 'STAKER AKTIF' : 'ACTIVE STAKER') : 'MEMBER'}</span>
    <h2 className="lq-hello-name">{name}</h2>
    {code && <span className="lq-hello-code numeric">{code}</span>}
  </section>;
}
