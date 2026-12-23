import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Search, X, Pause, Play } from 'lucide-react';
import { PILLARS, pillarOf, type HUB_ITEMS } from '@/lib/dock-hub';
import bixtokArt from '@/assets/hub/lux-preview/bixtok.webp.asset.json';
import callArt from '@/assets/hub/lux-preview/call.webp.asset.json';
import bixgoArt from '@/assets/hub/lux-preview/bixgo.webp.asset.json';
import careArt from '@/assets/hub/lux-preview/care.webp.asset.json';
import nftArt from '@/assets/hub/lux-preview/nft.webp.asset.json';
import arenaArt from '@/assets/hub/lux-preview/arena.webp.asset.json';
import gameArt from '@/assets/hub/lux-preview/game.webp.asset.json';
import tradeArt from '@/assets/hub/lux-preview/trade.webp.asset.json';
import bixtradeArt from '@/assets/hub/lux-preview/bixtrade.webp.asset.json';
import presaleArt from '@/assets/hub/lux-preview/presale.webp.asset.json';
import exchangeArt from '@/assets/hub/lux-preview/exchange.webp.asset.json';
import boostArt from '@/assets/hub/lux-preview/boost.webp.asset.json';
import buybackArt from '@/assets/hub/lux-preview/buyback.webp.asset.json';
import payArt from '@/assets/hub/lux-preview/pay.webp.asset.json';
import onchainArt from '@/assets/hub/lux-preview/onchain.webp.asset.json';
import vaultArt from '@/assets/hub/lux-preview/vault.webp.asset.json';
import goldArt from '@/assets/hub/lux-preview/gold.webp.asset.json';
import miningArt from '@/assets/hub/lux-preview/mining.webp.asset.json';
import homeArt from '@/assets/hub/lux-preview/home.webp.asset.json';
import profileArt from '@/assets/hub/lux-preview/profile.webp.asset.json';
import settingsArt from '@/assets/hub/lux-preview/settings.webp.asset.json';
const ART: Record<string, { url: string }> = { bixtok: bixtokArt, call: callArt, bixgo: bixgoArt, care: careArt, nft: nftArt, arena: arenaArt, game: gameArt, trade: tradeArt, bixtrade: bixtradeArt, presale: presaleArt, exchange: exchangeArt, boost: boostArt, buyback: buybackArt, pay: payArt, onchain: onchainArt, vault: vaultArt, gold: goldArt, mining: miningArt, home: homeArt, profile: profileArt, settings: settingsArt };

type Item = typeof HUB_ITEMS[number];
const FEATURED = ['bixtok', 'call', 'bixgo'];
/** Owner-only presentation, using the same visible catalog and navigation callback as the released HUB. */
export function HubFlagshipPreview({ items, path, onPick }: { items: Item[]; path: string; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [motion, setMotion] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  // Sapphire sheen follows how the phone is held (or the mouse on desktop): one variable on the root, one paint per frame.
  useEffect(() => {
    const el = root.current;
    if (!el || !motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, base: number | null = null, next = 0;
    const paint = () => { raf = 0; el.style.setProperty('--hfp-tilt', next.toFixed(3)); el.dataset['tilt'] = 'on'; };
    const queue = (v: number) => { next = Math.max(-1, Math.min(1, v)); if (!raf) raf = requestAnimationFrame(paint); };
    const onTilt = (e: DeviceOrientationEvent) => { if (e.gamma == null || document.hidden) return; base ??= e.gamma; queue((e.gamma - base) / 25); };
    const onMove = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const r = el.getBoundingClientRect(); if (r.width) queue(((e.clientX - r.left) / r.width) * 2 - 1); };
    window.addEventListener('deviceorientation', onTilt);
    el.addEventListener('pointermove', onMove);
    return () => { window.removeEventListener('deviceorientation', onTilt); el.removeEventListener('pointermove', onMove); if (raf) cancelAnimationFrame(raf); el.style.removeProperty('--hfp-tilt'); delete el.dataset['tilt']; };
  }, [motion]);
  const toggleMotion = () => {
    // iPhone only reports tilt after the person allows it from a tap.
    const ask = (window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)?.requestPermission;
    if (!motion && ask) void ask().catch(() => undefined);
    setMotion(v => !v);
  };
  const q = query.trim().toLowerCase();
  const tile = (item: Item, featured = false) => {
    const art = ART[item.id];
    const body = <><span className="hfp-emblem"><span className="hfp-aura" aria-hidden/>{art && <img src={art.url} alt="" width={256} height={256} loading={featured ? 'eager' : 'lazy'} fetchPriority={item.id === 'bixtok' ? 'high' : 'auto'} decoding="async" draggable={false}/>}<span className="hfp-glint" aria-hidden><span className="hfp-gyro"/></span></span><span className="hfp-name">{item.label}</span></>;
    const cls = `hfp-tile${featured ? ' hfp-featured' : ''}${path === item.to ? ' is-active' : ''}`;
    return item.id === 'onchain' ? <a key={item.id} href={item.to} aria-label={item.label} data-service={item.id} className={cls} onClick={() => onPick(item.id)}>{body}</a> : <Link key={item.id} to={item.to} aria-label={item.label} data-service={item.id} className={cls} onClick={() => onPick(item.id)}>{body}</Link>;
  };
  const featured = FEATURED.flatMap(id => items.filter(i => i.id === id));
  return <div ref={root} className="hfp" data-testid="hub-flagship-preview" data-motion={motion ? 'on' : 'off'}>
    <span className="hfp-sweep" aria-hidden/>
    <div className="hfp-tools"><span className="hfp-preview-label">ADMIN PREVIEW</span><button type="button" className="hfp-motion" aria-label={motion ? 'Pause icon effects' : 'Play icon effects'} onClick={toggleMotion}>{motion ? <Pause size={13}/> : <Play size={13}/>}<span>{motion ? 'Pause effects' : 'Play effects'}</span></button></div>
    <div className="hfp-search"><Search size={17}/><input aria-label="Search preview services" placeholder="Search BIXLINK services" value={query} onChange={e => setQuery(e.target.value)}/>{query && <button type="button" aria-label="Clear service search" onClick={() => setQuery('')}><X size={16}/></button>}</div>
    {q ? <section className="hfp-section" aria-label="Search results"><h3>Search results</h3><div className="hfp-grid">{items.filter(i => `${i.label} ${i.note}`.toLowerCase().includes(q)).map(i => tile(i))}</div>{!items.some(i => `${i.label} ${i.note}`.toLowerCase().includes(q)) && <p className="hfp-empty">No services found.</p>}</section> : <>
      {featured.length > 0 && <section className="hfp-section hfp-main" aria-label="Main services"><h3>Main services <span>BIXLINK ECOSYSTEM</span></h3><div className="hfp-feature-grid">{featured.map(i => tile(i, true))}</div></section>}
      {PILLARS.map(p => { const list = items.filter(i => pillarOf(i.id) === p.id && !FEATURED.includes(i.id)); if (!list.length) return null; return <section key={p.id} className="hfp-section" data-category={p.id} aria-label={p.label}><h3>{p.label}</h3><div className={`hfp-grid${p.id === 'account' ? ' hfp-account-grid' : ''}`}>{list.map(i => tile(i))}</div></section>; })}
    </>}
  </div>;
}
