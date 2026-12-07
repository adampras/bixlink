import { useEffect, useRef, type ReactNode } from 'react';
import './lux-fx.css';

/** Titanium foil tilt: the card leans a few degrees and a light beam follows the finger, cursor or phone tilt.
    Presentation only. The transform is applied only while tilting, so idle cards keep their normal layout. */
export function LuxTilt({ className = '', max = 7, children }: { className?: string; max?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0; let visible = false; let base: { b: number; g: number } | null = null; let held = false;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const apply = (x: number, y: number) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.dataset['tilt'] = 'on';
        el.style.setProperty('--lx-ry', `${(x * max).toFixed(2)}deg`);
        el.style.setProperty('--lx-rx', `${(-y * max).toFixed(2)}deg`);
        el.style.setProperty('--lx-gx', `${((x + 1) * 50).toFixed(1)}%`);
        el.style.setProperty('--lx-gy', `${((y + 1) * 50).toFixed(1)}%`);
      });
    };
    const rest = () => { cancelAnimationFrame(raf); delete el.dataset['tilt']; held = false; };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && !held) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      apply(clamp(((e.clientX - r.left) / r.width) * 2 - 1), clamp(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const down = (e: PointerEvent) => { held = true; move(e); };
    el.addEventListener('pointerdown', down, { passive: true });
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerup', rest); el.addEventListener('pointerleave', rest); el.addEventListener('pointercancel', rest);
    // Phones that report tilt without a permission prompt: follow the hand while the card is on screen.
    const DO = (window as { DeviceOrientationEvent?: { requestPermission?: unknown } }).DeviceOrientationEvent;
    const gyro = !!DO && typeof DO.requestPermission !== 'function' && window.matchMedia('(pointer: coarse)').matches;
    const orient = (e: DeviceOrientationEvent) => {
      if (!visible || held || e.beta === null || e.gamma === null) return;
      base ??= { b: e.beta, g: e.gamma };
      apply(clamp((e.gamma - base.g) / 25), clamp((e.beta - base.b) / 25));
    };
    const io = new IntersectionObserver(entries => { visible = entries.some(en => en.isIntersecting); if (!visible) { base = null; rest(); } });
    if (gyro) { io.observe(el); window.addEventListener('deviceorientation', orient, { passive: true }); }
    return () => {
      cancelAnimationFrame(raf); io.disconnect();
      window.removeEventListener('deviceorientation', orient);
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', rest); el.removeEventListener('pointerleave', rest); el.removeEventListener('pointercancel', rest);
    };
  }, [max]);
  return <div ref={ref} className={`lux-tilt ${className}`}>{children}<i className="lux-tilt-glare" aria-hidden/></div>;
}
