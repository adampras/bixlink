import { useEffect, useRef, useState, type UIEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { LayoutGrid, Home, CandlestickChart, Rocket, Cpu, ArrowLeftRight, Gem, Swords, Gamepad2, Clapperboard, HandCoins, Landmark, Store, Send, Search, Coins, Wrench, UserRound, Settings2, Bot, CarFront, WalletCards, PhoneCall, ShieldCheck, ArrowRight, FerrisWheel, type LucideIcon } from 'lucide-react';
import artGo from '@/assets/hub/v2-bixgo.jpg';
import artMall from '@/assets/hub/v2-mall.jpg';
import artCall from '@/assets/hub/v2-call.jpg';
import artTok from '@/assets/hub/v2-bixtok.jpg';
import artGold from '@/assets/hub/v2-gold.jpg';
import artMining from '@/assets/hub/mining.jpg';
import artArena from '@/assets/hub/arena.jpg';
import artGame from '@/assets/game/hero.jpg';
import artCare from '@/assets/hub/v2-care.jpg';
import artTrade from '@/assets/hub/v2-trade.jpg';
import artBot from '@/assets/hub/bixtrade.jpg';
import artPresale from '@/assets/hub/presale.jpg';
import artBoost from '@/assets/hub/boost.jpg';
import artBuyback from '@/assets/hub/buyback.jpg';
import artExchange from '@/assets/hub/v2-exchange.jpg';
import artOnchain from '@/assets/hub/onchain.jpg';
import artPay from '@/assets/hub/v2-pay.jpg';
import artVault from '@/assets/hub/vault.jpg';
import artHome from '@/assets/hub/home.jpg';
import artProfile from '@/assets/hub/profile.jpg';
import artSettings from '@/assets/hub/settings.jpg';
import { EcoLogo, ECO_LOGOS } from '@/components/EcoLogo';
import { SovereignHubHello } from '@/components/SovereignLux';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { SupportCommandCenter } from '@/components/SupportCommandCenter';
import { openCallGate } from '@/components/BixCallGate';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { readEntry, GATEWAY, ENTRY_SEEN, takeHubAfterLogin, type Entry } from '@/lib/hub-entry';
import { HUB_ITEMS, PILLARS, hubVisible, hubOrdered, pillarOf, hubCobaltPreview, hubCsVisible } from '@/lib/dock-hub';
import { useSession } from '@/lib/useMember';
import { HubFlagshipPreview } from '@/components/HubFlagshipPreview';

const ICONS: Record<string, LucideIcon> = { home: Home, trade: CandlestickChart, bixtrade: Bot, bixgo: CarFront, boost: Rocket, mining: Cpu, exchange: ArrowLeftRight, presale: Gem, arena: Swords, bixtok: Clapperboard, buyback: HandCoins, vault: Landmark, nft: Store, pay: Send, profile: UserRound, onchain: WalletCards, call: PhoneCall, settings: Settings2, gold: Coins, care: ShieldCheck, game: Gamepad2, spin: FerrisWheel };
const ART: Record<string, string> = { bixgo: artGo, nft: artMall, call: artCall, bixtok: artTok, gold: artGold, mining: artMining, arena: artArena, game: artGame, care: artCare, trade: artTrade, bixtrade: artBot, presale: artPresale, boost: artBoost, buyback: artBuyback, exchange: artExchange, onchain: artOnchain, pay: artPay, vault: artVault, home: artHome, profile: artProfile, settings: artSettings };
/** Small decorative labels only; they never imply live status or rewards. */
const BADGES: Record<string, string> = { bixtok: 'NEW', bixtrade: 'PRO', presale: 'HOT', call: 'NEW', game: 'NEW' };
const RECENT_KEY = 'bix-hub-recent';

function SwipeRow({ children, count }: { children: React.ReactNode; count: number }) {
  const pages = Math.ceil(count / 3);
  const [page, setPage] = useState(0);
  const onScroll = (e: UIEvent<HTMLDivElement>) => { const el = e.currentTarget; setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); };
  return <>
    <div className="hub-swipe" onScroll={onScroll}>{children}</div>
    {pages > 1 && <div className="hub-dots" aria-hidden>{Array.from({ length: pages }, (_, i) => <i key={i} className={i === page ? 'on' : ''}/>)}</div>}
  </>;
}

/** One UI-style paged launcher: swipe sideways, pages fade and scale as they leave. */
function OrbitPages({ pages, render }: { pages: { id: string; g: string; list: (typeof HUB_ITEMS)[number][] }[]; render: (i: typeof HUB_ITEMS[number], n: number) => React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(0);
  const last = useRef(0);
  const onScroll = () => { const el = ref.current; if (!el) return; const p = el.scrollLeft / Math.max(1, el.clientWidth); setPos(p); const r = Math.round(p); if (r !== last.current) { last.current = r; try { navigator.vibrate?.(6); } catch { /* unsupported */ } } };
  return <>
    <div ref={ref} className="orb-pages" onScroll={onScroll}>
      {pages.map(({ id, g, list }, pi) => { const d = Math.min(1, Math.abs(pos - pi)); return <section key={g} data-hub-category={id} className="orb-page" style={{ opacity: 1 - d * 0.75, transform: `scale(${1 - d * 0.06})` }}><h3>{g}</h3><div className="orb-grid">{list.map((i, n) => render(i, n))}</div></section>; })}
    </div>
    {pages.length > 1 && <div className="orb-dots" aria-hidden>{pages.map((p, i) => <i key={p.g} className={Math.round(pos) === i ? 'on' : ''}/>)}</div>}
  </>;
}

function FloatGrid({ items, path, onPick }: { items: (typeof HUB_ITEMS)[number][]; path: string; onPick: (id: string) => void }) {
  return <div className="flt-grid">
    {items.map((i, n) => { const row = Math.floor(n / 4); const body = <><span className="flt-icon">{ART[i.id] ? <img src={ART[i.id]} alt="" loading="eager" decoding="sync" fetchPriority="high" draggable={false}/> : <LayoutGrid size={22}/>}{BADGES[i.id] && <b>{BADGES[i.id]}</b>}</span><span className="flt-label">{i.label}</span></>;
      const cls = `flt-tile ${path === i.to ? 'is-active' : ''}${i.id === 'presale' ? ' is-hot' : ''}`; const st = { ['--r' as string]: row, animationDelay: `${n * 30}ms` } as React.CSSProperties;
      return i.id === 'onchain' ? <a key={i.id} href={i.to} onClick={() => onPick(i.id)} className={cls} style={st}>{body}</a> : <Link key={i.id} to={i.to} onClick={() => onPick(i.id)} className={cls} style={st}>{body}</Link>; })}
  </div>;
}

/** Mobile dock HUB (replaces HOME): opens owner-selected shortcuts. */
export function DockHub({ path, cfg, order, matrix = false }: { path: string; cfg?: Record<string, boolean> | undefined; order?: string[] | undefined; matrix?: boolean }) {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const tiltTarget = useRef<HTMLElement | null>(null);
  const tiltFrame = useRef(0);
  const endTilt = () => {
    cancelAnimationFrame(tiltFrame.current);
    const el = tiltTarget.current;
    el?.classList.remove('hub-is-tilted');
    el?.style.removeProperty('--hub-tilt-x');
    el?.style.removeProperty('--hub-tilt-y');
    tiltTarget.current = null;
  };
  const moveTilt = (e: React.PointerEvent) => {
    const el = tiltTarget.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clamp = (v: number) => Math.max(-18, Math.min(18, v));
    const x = clamp((0.5 - (e.clientY - rect.top) / Math.max(1, rect.height)) * 36);
    const y = clamp(((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 36);
    cancelAnimationFrame(tiltFrame.current);
    tiltFrame.current = requestAnimationFrame(() => {
      el.style.setProperty('--hub-tilt-x', `${x}deg`);
      el.style.setProperty('--hub-tilt-y', `${y}deg`);
    });
  };
  const beginTilt = (e: React.PointerEvent) => {
    endTilt();
    if (!(e.target instanceof Element) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tile = e.target.closest('.flt-tile, .hub-tile, .orb-tile, .hfp-tile');
    const el = tile?.querySelector<HTMLElement>('.flt-icon, .orb-ring, .hub-emblem, .hfp-emblem, img');
    if (!el) return;
    tiltTarget.current = el;
    el.classList.add('hub-tilt-target', 'hub-is-tilted');
    moveTilt(e);
  };
  useEffect(() => { if (!open) endTilt(); }, [open]);
  useEffect(() => {
    window.addEventListener('pointerup', endTilt);
    window.addEventListener('pointercancel', endTilt);
    window.addEventListener('blur', endTilt);
    return () => {
      window.removeEventListener('pointerup', endTilt);
      window.removeEventListener('pointercancel', endTilt);
      window.removeEventListener('blur', endTilt);
      cancelAnimationFrame(tiltFrame.current);
    };
  }, []);
  useEffect(() => { const h = () => setOpen(true); window.addEventListener('bix-hub-open', h); return () => window.removeEventListener('bix-hub-open', h); }, []);
  const owner1 = useQuery({ queryKey: ['hub-flagship', user?.id], staleTime: 300_000, enabled: open && !!user, queryFn: async () => { const { data, error } = await supabase.rpc('bix_hub_flagship_access' as never); return !error && data === true; } });
  const cobalt = hubCobaltPreview(user?.id, owner1.data);
  const csOwner = useQuery({ queryKey: ['is-owner1', user?.id], staleTime: 300_000, enabled: open && !!user, queryFn: async () => { const { data, error } = await supabase.rpc('bix_is_owner1'); return !error && data === true; } });
  const orbit = useQuery({ queryKey: ['bix-hub-orbit'], staleTime: 60_000, queryFn: async () => Boolean(((await supabase.rpc('bix_hub_orbit_access' as never)).data as { on?: boolean } | null)?.on) });
  const float = useQuery({ queryKey: ['bix-hub-float'], staleTime: 60_000, queryFn: async () => Boolean(((await supabase.rpc('bix_hub_float_access' as never)).data as { on?: boolean } | null)?.on) });
  const [csOpen, setCsOpen] = useState(false);
  const [entry, setEntry] = useState<Entry | undefined>();
  useEffect(() => { if (path === '/' && takeHubAfterLogin()) setOpen(true); }, [path]);
  useEffect(() => { const e = readEntry(); setEntry(e); try { if (e && !localStorage.getItem(ENTRY_SEEN)) { localStorage.setItem(ENTRY_SEEN, '1'); setOpen(true); } } catch { /* blocked */ } }, []);
  const [q, setQ] = useState('');
  useEffect(() => { if (!open) setQ(''); }, [open]);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => { if (open) { try { setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')); } catch { setRecent([]); } } }, [open]);
  const items = hubOrdered(HUB_ITEMS, order).filter(i => hubVisible(cfg, i.id));
  const on = open || items.some(i => i.to === path && !['/stake', '/wallet', '/profit', '/network'].includes(i.to));
  const pick = (id: string) => {
    try { navigator.vibrate?.(8); } catch { /* unsupported */ }
    try { const next = [id, ...recent.filter(r => r !== id)].slice(0, 3); localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    if (id === 'call' && path !== '/call') openCallGate();
    setOpen(false);
  };
  const tile = (i: typeof items[number], n: number, compact = false) => {
    if (orbit.data) {
      const OIcon = ICONS[i.id] ?? LayoutGrid;
      const ob = <><span className="orb-ring" style={{ animationDelay: `${n * 45}ms` }}>{BADGES[i.id] && <b className="orb-badge">{BADGES[i.id]}</b>}<span className="orb-core"><OIcon size={22} strokeWidth={1.6}/></span></span><span className="orb-label">{i.label}</span></>;
      const oc = `orb-tile ${path === i.to ? 'is-active' : ''}`;
      return i.id === 'onchain' ? <a key={i.id} href={i.to} onClick={() => pick(i.id)} className={oc}>{ob}</a> : <Link key={i.id} to={i.to} onClick={() => pick(i.id)} className={`${oc}${i.id === 'presale' ? ' is-hot' : ''}`}>{ob}</Link>;
    }
    const Icon = ICONS[i.id] ?? LayoutGrid;
    const cls = `hub-tile hub-press rounded-2xl border px-2 py-3 text-center ${path === i.to ? 'is-active' : ''} ${compact ? 'hub-recent-tile' : ''}`;
    const art = !compact ? ART[i.id] : undefined;
    if (art) {
      const pbody = <>{BADGES[i.id] && <b className={`hub-badge hub-badge-${(BADGES[i.id] ?? '').toLowerCase()}`}>{BADGES[i.id]}</b>}<img src={art} alt="" loading="eager" decoding="sync" draggable={false} width={320} height={320}/><span className="hub-photo-text">{ECO_LOGOS[i.id] ? <EcoLogo id={i.id} size={16}/> : <div className="hub-photo-name">{i.label}</div>}<div className="hub-photo-note">{i.note}</div></span></>;
      if (i.id === 'onchain') return <a key={i.id} href={i.to} onClick={() => pick(i.id)} className={`${cls} hub-photo`}>{pbody}</a>;
      return <Link key={i.id} to={i.to} onClick={() => pick(i.id)} className={`${cls} hub-photo${i.id === 'presale' ? ' is-hot' : ''}`}>{pbody}</Link>;
    }
    const body = <>{!compact && BADGES[i.id] && <b className={`hub-badge hub-badge-${(BADGES[i.id] ?? '').toLowerCase()}`}>{BADGES[i.id]}</b>}<span className="hub-emblem" style={{ animationDelay: `${(n % 4) * -0.9}s` }}><Icon size={20} strokeWidth={1.7}/></span><div className="text-xs font-black">{i.label}</div>{!compact && <div className="mt-0.5 text-[10px] text-muted-foreground">{i.note}</div>}</>;
    return i.id === 'onchain' ? <a key={i.id} href={i.to} onClick={() => pick(i.id)} className={cls}>{body}</a> : <Link key={i.id} to={i.to} onClick={() => pick(i.id)} className={`${cls}${i.id === 'presale' ? ' is-hot' : ''}`}>{body}</Link>;
  };
  // Sheet follows the finger and parks where released; it only sinks once pulled past ~60% of its height (or a hard flick).
  const [drag, setDrag] = useState(0);
  const [moving, setMoving] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; t: number; base: number; lastY: number; lastT: number } | null>(null);
  const onDown = (e: React.PointerEvent) => { const now = Date.now(); start.current = { y: e.clientY, t: now, base: drag, lastY: e.clientY, lastT: now }; setMoving(true); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { const s = start.current; if (!s) return; const raw = s.base + e.clientY - s.y; setDrag(raw < 0 ? -Math.sqrt(-raw) * 3 : raw); s.lastY = e.clientY; s.lastT = Date.now(); };
  const onUp = (e: React.PointerEvent) => {
    const s0 = start.current; start.current = null; setMoving(false); if (!s0) return;
    const h = sheetRef.current?.offsetHeight ?? 600; const pos = s0.base + e.clientY - s0.y;
    const v = (e.clientY - s0.lastY) / Math.max(1, Date.now() - s0.lastT + 16);
    if (pos > h * 0.3 || (v > 0.9 && pos > 40)) { try { navigator.vibrate?.(12); } catch { /* unsupported */ } setDrag(h); setTimeout(() => setOpen(false), 220); return; }
    setDrag(0);
  };
  useEffect(() => { if (!open) setDrag(0); }, [open]);
  // Full-body pull: when the list is at the top, dragging down anywhere stretches the sheet like a spring.
  const tStart = useRef<{ y: number; t: number; lastY: number; lastT: number; armed: boolean; buzzed: boolean } | null>(null);
  const onTStart = (e: React.TouchEvent) => { const y = e.touches[0]?.clientY ?? 0; const now = Date.now(); tStart.current = { y, t: now, lastY: y, lastT: now, armed: (sheetRef.current?.scrollTop ?? 0) <= 0, buzzed: false }; };
  const onTMove = (e: React.TouchEvent) => { const s = tStart.current; if (!s || !s.armed) return; const y = e.touches[0]?.clientY ?? 0; const dy = y - s.y; if (dy <= 0 || (sheetRef.current?.scrollTop ?? 0) > 0) { if (drag) setDrag(0); return; } setMoving(true); const damped = 140 * Math.log1p(dy / 320); setDrag(damped); if (!s.buzzed && damped > 110) { s.buzzed = true; try { navigator.vibrate?.(10); } catch { /* unsupported */ } } s.lastY = y; s.lastT = Date.now(); };
  const onTEnd = () => { const s = tStart.current; tStart.current = null; if (!s || !s.armed) return; setMoving(false); const v = (s.lastY - s.y) / Math.max(1, s.lastT - s.t); if (drag > 110 || (v > 0.8 && drag > 30)) { try { navigator.vibrate?.(12); } catch { /* unsupported */ } setDrag(sheetRef.current?.offsetHeight ?? 600); setTimeout(() => setOpen(false), 240); return; } setDrag(0); };
  return <>
    <button type="button" onClick={() => { try { navigator.vibrate?.(6); } catch { /* unsupported */ } setOpen(true); }} aria-label="Open BIX HUB" data-nav="hub" data-status={on ? 'active' : undefined} className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2 text-[11.5px] font-extrabold tracking-wide ${on ? 'mobile-nav-on' : 'dock-item'}`}>
      <LayoutGrid size={24} strokeWidth={on ? 2.4 : 2} className="shrink-0"/><span>HUB</span>
    </button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" ref={sheetRef} data-hub-preview={cobalt ? 'flagship' : undefined} onPointerDownCapture={beginTilt} onPointerMoveCapture={moveTilt} onPointerUpCapture={endTilt} onPointerCancelCapture={endTilt} onScrollCapture={endTilt} onTouchStart={onTStart} onTouchMove={onTMove} onTouchEnd={onTEnd} onTouchCancel={onTEnd} className={`hub-midnight hub-spring hub-lux hub-refined hub-aurum ${float.data ? 'hub-float' : orbit.data ? 'hub-orbit' : ''} max-h-[80vh] overflow-y-auto overscroll-contain rounded-t-3xl pb-8`} style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: moving ? 'none' : 'transform .55s cubic-bezier(.16,1.18,.3,1), opacity .3s ease', opacity: drag > 0 ? Math.max(0.55, 1 - drag / 1400) : 1 }}>
        <div className="hub-handle touch-none -mt-6 cursor-grab px-6 pt-6 pb-1" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-label="Swipe down to close HUB">
        <div className="hub-grabber" aria-hidden/>
        <SheetHeader><SheetTitle className="hub-title font-display tracking-widest" data-text="BIX HUB">BIX HUB</SheetTitle><p className="hub-gate" aria-hidden><i/>GATEWAY ONLINE</p></SheetHeader>
        <SovereignHubHello open={open}/>
        </div>
        {hubCsVisible(user?.id, csOwner.data) && <section className="hub-group hub-tone-gold mt-3"><button type="button" className="hub-group-head w-full" onClick={() => setCsOpen(v => !v)} aria-expanded={csOpen}><span>CS 1 · CS 2 · CS 3 control</span><em>{csOpen ? 'Close' : 'Open'}</em></button>{csOpen && <div className="mt-2"><SupportCommandCenter/></div>}</section>}
        {!cobalt && entry && entry !== 'call' && !q.trim() && (() => { const g = GATEWAY[entry]; const it = items.find(i => i.id === g.id); return <Link to={g.to} onClick={() => pick(g.id)} className="sbg-hero mt-3">
          {it && ART[g.id] && <img src={ART[g.id]} alt="" className="sbg-art" draggable={false}/>}
          <span className="sbg-kicker"><i/>{g.kicker}</span>
          <span className="sbg-title">{g.title}</span>
          <span className="sbg-wave" aria-hidden>{Array.from({ length: 18 }, (_, k) => <i key={k} style={{ animationDelay: `${k * 70}ms` }}/>)}</span>
          <span className="sbg-line">{g.line}</span>
          <span className="sbg-cta">{g.cta}<ArrowRight size={15}/></span>
        </Link>; })()}
        {cobalt && <HubFlagshipPreview items={items} path={path} onPick={pick}/>}
        {!cobalt && float.data && PILLARS.map(p => { const list = items.filter(i => pillarOf(i.id) === p.id); if (!list.length) return null;
          return <section key={p.id} data-hub-category={p.id} className="hub-group hub-float-category mt-3" aria-label={p.label}>
            <h3 className="hub-group-head"><span>{p.label}</span></h3>
            <FloatGrid items={list} path={path} onPick={pick}/>
          </section>;
        })}
        {!cobalt && !float.data && orbit.data && <>
          <label className="orb-search"><Search size={15}/><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search BIXLINK services" aria-label="Search services"/></label>
          {q.trim() ? <section className="orb-group"><h3>Results</h3><div className="orb-grid">{items.filter(i => (i.label + ' ' + i.note).toLowerCase().includes(q.trim().toLowerCase())).map((i, n) => tile(i, n))}</div></section>
            : <OrbitPages pages={PILLARS.map(p => ({ id: p.id, g: p.label, list: items.filter(i => pillarOf(i.id) === p.id) })).filter(x => x.list.length)} render={tile}/>}
        </>}
        {!cobalt && !float.data && !orbit.data && <>
        {PILLARS.map(p => { const list = items.filter(i => pillarOf(i.id) === p.id); if (!list.length) return null;
          return <section key={p.id} data-hub-category={p.id} className="hub-group mt-3">
          <h3 className="hub-group-head"><span>{p.label}</span></h3>
          {matrix && list.length > 5 ? <SwipeRow count={list.length}>{list.map((i, n) => tile(i, n))}</SwipeRow> : <div className="grid grid-cols-3 gap-2">{list.map((i, n) => tile(i, n))}</div>}
          </section>; })}
        </>}
      </SheetContent>
    </Sheet>
  </>;
}
