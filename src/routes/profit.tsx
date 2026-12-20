import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowDownToLine, ArrowUpRight, BadgeCheck, ChevronDown, Coins, Clock3, HandCoins, Lock, ShieldCheck, TrendingUp, WalletCards } from 'lucide-react';
import { BixShell } from '@/components/BixShell';
import { MemberGate } from '@/components/MemberGate';
import { Button } from '@/components/ui/button';
import { money, number } from '@/lib/bixlink';
import { useMember, usePublicConfig } from '@/lib/useMember';
import { getMyLeader } from '@/lib/bixlink.functions';
import { supabase } from '@/integrations/supabase/client';
import '@/components/page-tidy.css';
import { profitGate, profitSourceOf, showsAssistance, type ProfitSource } from '@/lib/profit-source';
import { CapStatusCard } from '@/components/CapStatusCard';
import { PassiveProfitPanel } from '@/components/PassiveProfitPanel';
import { earningMs } from '@/lib/cap-status';
import { useProfitOverview } from '@/lib/use-profit-overview';
import { ProfitBoxes } from '@/components/ProfitBoxes';
import { weeklyReward, type WeeklyNode } from '@/lib/profit-boxes';
import { BonusClaimCard, useBonusVault } from '@/components/BonusClaimCard';

export const Route = createFileRoute('/profit')({
  head: () => ({ meta: [
    { title: 'Staking Profit — BIXLINK' },
    { name: 'description', content: 'Track active BIXLINK staking profit projections in USDT and BIX, refreshed every minute.' },
    { property: 'og:title', content: 'Staking Profit — BIXLINK' },
    { property: 'og:description', content: 'A live one-minute view of active staking profit allocations in USDT and BIX.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: ProfitPage,
});

const PROFIT_GROUPS = [
  { source: 'real', icon: BadgeCheck, title: 'ACTIVE PROFIT', hint: 'Ready to claim', action: 'Claim to main wallet' },
  { source: 'bantuan', icon: HandCoins, title: 'MILESTONE PROFIT', hint: 'Opens at your team turnover target', action: 'Claim to main wallet' },
] as const;
const MINUTE = 60_000;
const YEAR = 365 * 24 * 60 * MINUTE;

function ProfitPage() {
  const { user, ready, data } = useMember();
  const { data: cfg } = usePublicConfig();
  const qc = useQueryClient();
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState<ProfitSource | null>(null);
  const [msg, setMsg] = useState<{ source: ProfitSource; text: string } | null>(null);
  const [showPositions, setShowPositions] = useState(false);
  const leaderFn = useServerFn(getMyLeader);
  const { data: leader } = useQuery({ queryKey: ['my-leader', user?.id], queryFn: () => leaderFn(), enabled: !!user });
  const { overview, fetchedAt: overviewAt } = useProfitOverview(user?.id);

  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const splitUsdt = Number(cfg?.referrals.splitUsdt ?? 70) / 100;
  const splitBix = Number(cfg?.referrals.splitBix ?? 30) / 100;
  const bixPrice = Math.max(Number(cfg?.bixMarket.priceUsd ?? 0.84291), 0.000001);
  const boosterActive = cfg?.booster.enabled !== false;
  const active = useMemo(() => boosterActive ? (data?.stakes ?? []).filter(stake => stake.status === 'active' && stake.activated_at) : [], [boosterActive, data?.stakes]);
  const rows = useMemo(() => active.map(stake => {
    const started = new Date(stake.activated_at ?? stake.created_at).getTime();
    const info = overview?.get(stake.id);
    const paused = info?.paused === true;
    const elapsed = now === null ? 0 : earningMs({ now, started, lockMs: Number(stake.lock_days) * 24 * 60 * MINUTE, pausedSec: info?.pausedSec ?? 0, paused, fetchedAt: overviewAt || now });
    const annual = Number(stake.amount_usd) * Number(stake.apy) / 100;
    const accrued = Math.max(0, annual * elapsed / YEAR - (info?.claimed ?? 0));
    const daily = paused ? 0 : annual / 365;
    return {
      ...stake,
      paused,
      source: profitSourceOf(info?.source, stake.funded_vusdt),
      accrued,
      usdt: accrued * splitUsdt,
      bix: accrued * splitBix / bixPrice,
      daily,
      minute: daily / 1440,
    };
  }), [active, bixPrice, now, splitBix, splitUsdt, overview, overviewAt]);
  const sum = (list: typeof rows) => list.reduce((acc, row) => ({ accrued: acc.accrued + row.accrued, usdt: acc.usdt + row.usdt, bix: acc.bix + row.bix, daily: acc.daily + row.daily, minute: acc.minute + row.minute }), { accrued: 0, usdt: 0, bix: 0, daily: 0, minute: 0 });
  const totals = sum(rows);
  const groups = PROFIT_GROUPS.map(group => { const list = rows.filter(row => row.source === group.source); return { ...group, count: list.length, paused: list.some(row => row.paused), totals: sum(list) }; }).filter(group => group.source === 'real' || showsAssistance(group.count, leader));
  const withdraw = async (source: ProfitSource) => {
    setBusy(source); setMsg(null);
    const { data: r, error } = await supabase.rpc('bix_claim_stake_profit_src', { p_source: source });
    setBusy(null);
    if (error) { setMsg({ source, text: error.message }); return; }
    const res = r as { usdt: number; bix: number };
    setMsg({ source, text: `Moved to main wallet: ${number(res.usdt, { maximumFractionDigits: 4 })} USDT + ${number(res.bix, { maximumFractionDigits: 4 })} BIX.` });
    await Promise.all([qc.invalidateQueries({ queryKey: ['profit-claimed'] }), qc.invalidateQueries({ queryKey: ['my-bixlink'] }), qc.invalidateQueries({ queryKey: ['cap-status'] }), qc.invalidateQueries({ queryKey: ['passive-history'] })]);
  };
  const realGroup = groups.find(group => group.source === 'real')?.totals;
  const milestoneGroup = groups.find(group => group.source === 'bantuan')?.totals;
  const weeklyMin = cfg?.referrals.minimumDirect ?? 3;
  const directNodes = ((data?.tree ?? []) as (WeeklyNode & { parent_id: string | null; user_id: string; member_code?: string | null; username?: string | null; full_name?: string | null })[]).filter(node => node.parent_id === user?.id);
  const weekly = weeklyReward(directNodes, weeklyMin, cfg?.referrals.rewardPlus ?? 5);
  const vault = useBonusVault(user?.id);
  const nextRefresh = now === null ? 60 : 60 - Math.floor((now % MINUTE) / 1000);

  return <BixShell><main className="profit-page profit-refined profit-minimal mx-auto max-w-7xl px-5 py-6 md:px-8 md:py-10">
    <MemberGate ready={ready} signedIn={!!user} title="PROFIT">
      <div className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 whitespace-nowrap font-display text-lg font-extrabold leading-tight sm:text-3xl lg:text-4xl"><span className="text-chart-3">PROFIT</span></h1>
        <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-1.5 text-[9px] font-bold sm:px-3 sm:text-xs ${boosterActive ? 'border-chart-2/40 bg-chart-2/10 text-chart-2' : 'border-border bg-muted text-muted-foreground'}`}><i className={`h-1.5 w-1.5 rounded-full ${boosterActive ? 'animate-pulse bg-chart-2' : 'bg-muted-foreground'}`}/> {boosterActive ? `BOOSTER LIVE · ${nextRefresh}s` : 'BOOSTER PAUSED'}</span>
      </div>

      <section aria-label="Claim profit" className="profit-source-grid mt-5" data-single={(groups.length === 1 && !vault) || undefined}>
        {groups.map(group => {
          const gate = profitGate(group.source, leader);
          const Icon = group.icon;
          return <article key={group.source} data-testid={`profit-${group.source}`} className={`profit-withdraw profit-withdraw--${group.source}`}>
            <div className="profit-withdraw__info">
              <div className="profit-withdraw__head"><span className="eyebrow"><Icon size={14}/> {group.title}</span><small className="numeric profit-withdraw__meta">{group.count} active · +{money(group.totals.daily)} / day</small></div>
              <p className="profit-withdraw__hint">{group.hint}</p>
              {group.paused && <p data-testid="profit-paused" className="mt-1 inline-block rounded-full border border-border px-2 py-0.5 text-[10px] font-bold text-muted-foreground">Paused by admin</p>}
              <strong className="numeric profit-withdraw__total">{money(group.totals.accrued)}</strong>
              <div className="profit-withdraw__amounts"><div><small>USDT</small><b className="numeric">{number(group.totals.usdt, { minimumFractionDigits: 4, maximumFractionDigits: 4 })}</b></div><div><small>BIX</small><b className="numeric">{number(group.totals.bix, { minimumFractionDigits: 4, maximumFractionDigits: 4 })}</b></div></div>
            </div>
            {gate === 'closed'
              ? <div className="profit-withdraw__lock"><Lock size={16}/><div><b>Account closed by Owner 1</b><small>Claims are frozen for this account.</small></div></div>
              : gate === 'target'
                ? <div className="profit-withdraw__lock"><Lock size={16}/><div><b>Opens at team target</b><small className="numeric">Team turnover {money(leader?.turnover ?? 0)} / {money(leader?.target ?? 0)} target</small></div></div>
                : <button type="button" className="profit-withdraw__btn" aria-label={group.action} title={group.action} disabled={busy !== null || group.totals.accrued < 0.01} onClick={() => withdraw(group.source)}><ArrowDownToLine size={18}/>{busy === group.source ? 'Processing…' : 'Claim'}</button>}
            {msg?.source === group.source && <p className="profit-withdraw__msg">{msg.text}</p>}
          </article>;
        })}
        {vault && <BonusClaimCard vault={vault}/>}
      </section>
      <PassiveProfitPanel userId={user?.id} ready={groups.reduce((total, group) => total + group.totals.accrued, 0)}/>

      <ProfitBoxes userId={user?.id} passive={{ usd: realGroup?.accrued ?? 0, usdt: realGroup?.usdt ?? 0, bix: realGroup?.bix ?? 0 }} daily={realGroup?.daily ?? 0} milestone={milestoneGroup ? { usd: milestoneGroup.accrued, usdt: milestoneGroup.usdt, bix: milestoneGroup.bix } : undefined} weekly={{ reward: weekly.reward, active: weekly.active, minimum: weeklyMin, qualified: weekly.qualified }}
        stakes={rows.map(row => ({ id: row.id, pkg: row.package_id, amount: Number(row.amount_usd), apy: Number(row.apy), accrued: row.accrued, daily: row.daily, source: row.source }))}
        directs={directNodes.map(node => ({ code: node.member_code ?? node.user_id.slice(0, 8), name: node.username || node.full_name || node.member_code || node.user_id.slice(0, 8), weekly: Number(node.weekly_stake_usd ?? 0) }))}
        plan={{ direct: Number(cfg?.referrals.direct ?? 10), levels: cfg?.referrals.levels ?? [12, 6, 3, 2, 1], splitUsdt: Math.round(splitUsdt * 100), splitBix: Math.round(splitBix * 100), rewardPlus: Number(cfg?.referrals.rewardPlus ?? 5) }}/>
      <CapStatusCard userId={user?.id}/>
       <section aria-label="Profit summary" className="profit-summary mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="profit-metric profit-metric--total"><TrendingUp/><span>Total active profit</span><strong className="numeric">{money(totals.accrued)}</strong><small>Projected accrued yield</small></div>
        <div className="profit-metric profit-metric--usdt"><WalletCards/><span>USDT profit · {Math.round(splitUsdt * 100)}%</span><strong className="numeric">{number(totals.usdt, { minimumFractionDigits: 8, maximumFractionDigits: 8 })}</strong><small>Virtual USDT allocation</small></div>
        <div className="profit-metric profit-metric--bix"><Coins/><span>BIX profit · {Math.round(splitBix * 100)}%</span><strong className="numeric">{number(totals.bix, { minimumFractionDigits: 8, maximumFractionDigits: 8 })}</strong><small>At ${bixPrice.toFixed(6)} reference</small></div>
        <div className="profit-metric profit-metric--daily"><Clock3/><span>Daily profit</span><strong className="numeric">{money(totals.daily)}</strong><small>+{money(totals.minute)} each minute</small></div>
      </section>

      <h2 className="mt-6"><Button variant="ghost" className="h-auto w-full justify-between gap-3 px-0 py-3 hover:bg-transparent" aria-expanded={showPositions} aria-controls="profit-positions" onClick={() => setShowPositions(value => !value)}><span className="font-display text-sm font-bold sm:text-lg">PROFIT PER STAKE</span><span className="flex items-center gap-2"><span className="numeric text-xs text-muted-foreground">{rows.length} active</span><ChevronDown size={16} className={`transition-transform motion-reduce:transition-none ${showPositions ? 'rotate-180' : ''}`}/></span></Button></h2>
      <section id="profit-positions" aria-label="Profit per stake" hidden={!showPositions} className="mt-2 space-y-3">
        {rows.map(row => <article key={row.id} className={`profit-position profit-position--${row.source}`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><span className="flex items-center gap-2"><span className="text-[10px] font-extrabold uppercase text-chart-2">Yield active</span>{row.source !== 'real' && <span className={`profit-tag profit-tag--${row.source}`}>Milestone</span>}</span><h3 className="mt-1 font-display text-lg font-black">{row.package_id}</h3><p className="numeric text-xs text-muted-foreground">{money(Number(row.amount_usd))} · {row.apy}% APY</p></div><div className="text-right"><span className="text-[10px] uppercase text-muted-foreground">Accrued total</span><strong className="tdy-pos-total numeric block text-xl text-chart-3">{number(row.accrued, { minimumFractionDigits: 8, maximumFractionDigits: 8 })} USD</strong></div></div>
          <div className="tdy-pos-grid mt-4 grid grid-cols-3 gap-2 border-t border-border pt-4 text-xs"><div><span className="text-muted-foreground">USDT</span><b className="numeric mt-1 block text-chart-2">{number(row.usdt, { minimumFractionDigits: 8, maximumFractionDigits: 8 })}</b></div><div><span className="text-muted-foreground">BIX</span><b className="numeric mt-1 block text-primary">{number(row.bix, { minimumFractionDigits: 8, maximumFractionDigits: 8 })}</b></div><div><span className="text-muted-foreground">Per minute</span><b className="numeric mt-1 block">{money(row.minute)}</b></div></div>
        </article>)}
        {!rows.length && <div className="profit-empty"><ShieldCheck/><h3>No active staking profit yet</h3><p>Activate a staking package to start the one-minute profit projection.</p><Button asChild className="mt-5 rounded-full"><Link to="/stake">Choose a package <ArrowUpRight/></Link></Button></div>}
      </section>
      <p className="mt-6 flex items-start gap-2 text-xs leading-5 text-muted-foreground"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-chart-3"/>Profit values are live internal projections, not paid or withdrawable balances. They stop increasing when a stake ends or is unstaked.</p>
    </MemberGate>
  </main></BixShell>;
}