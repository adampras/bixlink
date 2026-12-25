import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Crown, History, Lock, Sparkles, Timer } from 'lucide-react';
import { BixShell } from '@/components/BixShell';
import { MemberGate } from '@/components/MemberGate';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { dateTime } from '@/lib/bixlink';
import { tactile } from '@/lib/bix-tactile';
import { spinAction, spinAngle, tierIndex, type OpenSpin, type SpinResult, type SpinSegment, type SpinState } from '@/lib/spin';
import '@/components/spin-wheel.css';

export const Route = createFileRoute('/spin')({
  head: () => ({ meta: [{ title: 'BIX SPIN — BIXLINK' }, { name: 'description', content: 'Daily BIXLINK prize wheel for members: free daily spins by staking tier and extra spins with BIXP.' }, { property: 'og:title', content: 'BIX SPIN — BIXLINK' }, { property: 'og:description', content: 'Daily prize wheel for BIXLINK members.' }] }),
  component: SpinPage,
});

const SPIN_MS = 4700;
const fmt = (n: number) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const tone = (s: SpinSegment, i: number) => s.bix <= 0 ? 'zero' : s.bix >= 1000 ? 'grand' : s.bix >= 100 ? 'gold' : i % 2 ? 'b' : 'a';
const point = (deg: number, r: number) => { const a = (deg - 90) * Math.PI / 180; return `${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`; };

function Wheel({ segments, angle }: { segments: SpinSegment[]; angle: number }) {
  const step = 360 / segments.length;
  return <div className="spw-rotor" style={{ transform: `rotate(${angle}deg)` }} data-testid="spin-rotor">
    <svg viewBox="-100 -100 200 200" role="img" aria-label={`Prize wheel: ${segments.map(s => `${fmt(s.bix)} BIX`).join(', ')}`}>
      {segments.map((s, i) => { const t = tone(s, i); const mid = (i + 0.5) * step; return <g key={i}>
        <path className={`spw-seg spw-seg-${t}`} d={`M0 0 L${point(i * step, 100)} A100 100 0 0 1 ${point((i + 1) * step, 100)} Z`}/>
        <g transform={`rotate(${mid.toFixed(3)})`}><text className={`spw-label${t === 'grand' ? ' spw-label-grand' : ''}`} x="0" y="-72">{fmt(s.bix)}</text><text className={`spw-unit${t === 'grand' ? ' spw-unit-grand' : ''}`} x="0" y="-58">BIX</text></g>
      </g>; })}
    </svg>
  </div>;
}

function useCountdown(to: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);
  if (!to) return '';
  const ms = Math.max(0, new Date(to).getTime() - now);
  return `${Math.floor(ms / 3_600_000)}h ${Math.floor(ms % 3_600_000 / 60_000)}m`;
}

function SpinPage() {
  const { user, ready } = useMember();
  const qc = useQueryClient();
  const key = ['bix-spin', user?.id];
  const q = useQuery({ queryKey: key, enabled: Boolean(user), staleTime: 0, queryFn: async () => { const { data, error } = await supabase.rpc('bix_spin_state'); if (error) throw error; return data as unknown as SpinState; } });
  const [angle, setAngle] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [won, setWon] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const s = q.data;
  const left = useCountdown(s?.open ? s.resetAt : undefined);

  const play = async (st: OpenSpin) => {
    const source = spinAction(st);
    if (busy || source === 'none') return;
    setBusy(true); setMsg(''); setWon(null); tactile.toggle();
    const { data, error } = await supabase.rpc('bix_spin_play', { p_source: source });
    if (error) { setBusy(false); setMsg(error.message); tactile.error(); void q.refetch(); return; }
    const r = data as unknown as SpinResult;
    setAngle(a => spinAngle(a, r.segment, st.segments.length));
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    timer.current = window.setTimeout(() => {
      setWon(r.prize); setBusy(false); qc.setQueryData(key, r.state);
      if (r.prize > 0) tactile.success(); else tactile.tick();
    }, still ? 0 : SPIN_MS);
  };

  return <BixShell><MemberGate ready={ready} signedIn={!!user} title="BIX SPIN"><main className="spw mx-auto max-w-xl px-5 pt-6 pb-28" data-page="spin">
    <header className="text-center">
      <p className="inline-flex items-center gap-1.5 text-[10px] font-black tracking-[.22em] text-muted-foreground"><Sparkles size={12}/> DAILY PRIZE WHEEL</p>
      <h1 className="font-display mt-1 text-3xl font-black tracking-wide">BIX SPIN</h1>
    </header>
    {q.isError ? <div role="alert" className="mt-8 text-center"><p className="text-sm text-destructive">Could not load BIX SPIN.</p><Button variant="outline" className="mt-3" onClick={() => q.refetch()}>Try again</Button></div>
    : q.isLoading || !s ? <div className="mx-auto mt-8 aspect-square w-full max-w-[22rem] animate-pulse rounded-full bg-muted"/>
    : !s.open ? <div className="mt-10 rounded-2xl border border-border bg-card p-6 text-center" data-testid="spin-closed"><Lock size={22} className="mx-auto text-muted-foreground"/><p className="mt-3 font-bold">BIX SPIN is not open yet.</p><p className="mt-1 text-sm text-muted-foreground">Please check again later.</p><Button asChild variant="outline" className="mt-4"><Link to="/">Back to Home</Link></Button></div>
    : (() => { const action = spinAction(s); const ti = tierIndex(s.tiers, s.stakeUsd); const freeLeft = Math.max(0, s.quota - s.freeUsed);
      const label = busy ? 'Spinning…' : action === 'free' ? `Spin free · ${freeLeft} left` : action === 'bixp' ? `Spin with ${fmt(s.vbixCost)} BIXP` : !s.poolOpen ? 'Prize quota is being refilled' : `Next free spin in ${left}`;
      return <>
      <section className="mt-4 grid grid-cols-3 gap-2 text-center" aria-label="Your spin status">
        <div className="spw-chip rounded-xl bg-card px-2 py-2"><p className="text-[9px] font-black tracking-widest text-muted-foreground">FREE TODAY</p><p className="mt-0.5 text-base font-black tabular-nums" data-testid="spin-free">{freeLeft}/{s.quota}</p></div>
        <div className="spw-chip rounded-xl bg-card px-2 py-2"><p className="text-[9px] font-black tracking-widest text-muted-foreground">BIXP</p><p className="mt-0.5 text-base font-black tabular-nums">{fmt(s.vbixBalance)}</p></div>
        <div className="spw-chip rounded-xl bg-card px-2 py-2"><p className="inline-flex items-center gap-1 text-[9px] font-black tracking-widest text-muted-foreground"><Timer size={10}/> RESET</p><p className="mt-0.5 text-base font-black tabular-nums">{left}</p></div>
      </section>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><Crown size={13}/>{s.stakeUsd > 0 ? `Active staking $${fmt(s.stakeUsd)} · ${s.quota} free spins a day` : `Free member · ${s.quota} free spin a day`}</p>

      <div className="spw-stage mt-5">
        <div className="spw-rim"/>
        <Wheel segments={s.segments} angle={angle}/>
        <span className="spw-pointer" aria-hidden="true"/>
        <button type="button" className="spw-hub" disabled={busy || action === 'none'} onClick={() => play(s)} aria-label={label}>SPIN</button>
      </div>

      <Button className="mt-5 h-12 w-full rounded-full text-sm font-black" disabled={busy || action === 'none'} onClick={() => play(s)} data-testid="spin-action">{label}</Button>
      {action === 'none' && s.poolOpen && s.bixpUsed < s.vbixDailyMax && <p className="mt-2 text-center text-xs text-muted-foreground">Extra spins cost {fmt(s.vbixCost)} BIXP each (up to {s.vbixDailyMax} a day). You have {fmt(s.vbixBalance)} BIXP.</p>}
      <div role="status" aria-live="polite" className="mt-3 min-h-6 text-center">
        {won !== null && <p className="spw-win rounded-xl border bg-card px-3 py-3 text-sm" data-testid="spin-result">{won > 0 ? <>You won <b className="text-lg font-black">{fmt(won)} BIX</b>. It has been added to your BIX balance.</> : 'So close! No prize this time. Try your next spin.'}</p>}
        {msg && <p className="text-sm text-destructive">{msg}</p>}
      </div>

      <details className="mt-5 rounded-2xl border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-bold">Prizes and chances</summary>
        <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">{s.segments.map((g, i) => <li key={i} className="flex justify-between gap-2 tabular-nums"><span className="font-bold">{fmt(g.bix)} BIX</span><span className="text-muted-foreground">{g.pct}%</span></li>)}</ul>
      </details>
      <details className="mt-3 rounded-2xl border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-bold">Free spins by active staking</summary>
        <ul className="mt-3 space-y-1.5 text-xs">{s.tiers.map((t, i) => <li key={i} className={`flex justify-between gap-2 tabular-nums ${i === ti ? 'font-black text-foreground' : 'text-muted-foreground'}`}><span>{t.min <= 0 ? 'Free member' : `From $${fmt(Math.floor(t.min) === t.min ? t.min : Math.floor(t.min))}${Math.floor(t.min) === t.min ? '' : '+'}`}{i === ti ? ' · you' : ''}</span><span>{t.spins}× a day</span></li>)}</ul>
        <p className="mt-3 text-[11px] leading-4 text-muted-foreground">After your free spins, each extra spin costs {fmt(s.vbixCost)} BIXP, up to {s.vbixDailyMax} a day.</p>
      </details>
      <section className="mt-3 rounded-2xl border border-border bg-card p-4" aria-label="My spin history">
        <h2 className="flex items-center gap-2 text-sm font-bold"><History size={15}/> My spins</h2>
        {s.history.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">No spins yet.</p> : <ul className="mt-2 divide-y divide-border text-xs">{s.history.map(h => <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2"><span className="min-w-0 truncate text-muted-foreground">{dateTime(h.at)} · {h.source === 'free' ? 'Free' : 'BIXP'}</span><b className="tabular-nums">{h.prize > 0 ? `+${fmt(h.prize)} BIX` : '0 BIX'}</b></li>)}</ul>}
      </section>
      <p className="mt-4 text-center text-[11px] leading-4 text-muted-foreground">Prizes are promotional and depend on chance and the available prize quota. No prize is guaranteed.</p>
      </>; })()}
  </main></MemberGate></BixShell>;
}
