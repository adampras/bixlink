import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { money, number } from '@/lib/bixlink';
import { BonusLanes } from '@/components/BonusLanes';
import { LeaderChallenge } from '@/components/LeaderChallenge';
import { VipRewardPlus } from '@/components/VipRewardPlus';
import type { BoxKind, BoxPlan, BoxSources, DirectRow, StakeRow } from '@/lib/profit-boxes';

const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;
const usdt = (v: number) => `${number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const RECORDED = ['sponsor', 'matching', 'wd', 'vip'] as const;
type Recorded = (typeof RECORDED)[number];
const isRecorded = (kind: BoxKind): kind is Recorded => (RECORDED as readonly string[]).includes(kind);

function Row({ name, meta, main, sub }: { name: ReactNode; meta: ReactNode; main: ReactNode; sub?: ReactNode }) {
  return <li className="pbx-row"><div className="min-w-0"><b className="block truncate">{name}</b><small>{meta}</small></div><div className="pbx-row__amt numeric"><b>{main}</b>{sub && <small>{sub}</small>}</div></li>;
}
const Empty = ({ children }: { children: ReactNode }) => <p className="pbx-empty">{children}</p>;

/**
 * Opens when a bonus box on /profit is pressed and shows where that income came from. Recorded bonuses are read per member
 * from the server (own rows only); staking profit and the weekly projection come from the page. Display only.
 */
export function ProfitBoxSources({ kind, onClose, userId, icon: Icon, title, total, stakes, directs, plan, weekly }: {
  kind: BoxKind; onClose: () => void; userId: string; icon: LucideIcon; title: string; total: ReactNode;
  stakes: StakeRow[]; directs: DirectRow[]; plan: BoxPlan; weekly: { active: number; minimum: number; qualified: boolean };
}) {
  const recorded = isRecorded(kind);
  const { data, isPending, isError } = useQuery({
    queryKey: ['profit-box-sources', userId, kind],
    enabled: recorded,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_profit_box_sources', { p_kind: kind });
      if (error) throw error;
      return data as unknown as BoxSources;
    },
  });
  const rows = data?.rows ?? [];
  const split = `${plan.splitUsdt}% USDT / ${plan.splitBix}% BIX`;
  const rule: Record<BoxKind, ReactNode> = {
    passive: <>Daily yield of your own active staking packages, split {split}.</>,
    milestone: <>Yield of packages that open at your team turnover target.</>,
    sponsor: <>{plan.direct}% <span>of each USDT stake made by a member you invited directly, paid once per stake.</span></>,
    matching: <>{plan.levels.join(' / ')}% <span>of your team's daily staking yield, by generation.</span></>,
    wd: <>A share of each withdrawal made by members of your team.</>,
    weekly: <>{plan.rewardPlus}% <span>of this week's USDT staking by your direct members, once enough of them stake. Resets every Monday.</span></>,
    vip: <>One-time BIX reward when your team turnover reaches a VIP rank.</>,
  };
  const mine = kind === 'passive' ? stakes.filter(s => s.source === 'real') : stakes.filter(s => s.source !== 'real');
  const staked = directs.filter(d => d.weekly > 0).sort((a, b) => b.weekly - a.weekly);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent data-testid={`pbx-sheet-${kind}`} className={`pbx-sheet pbx-sheet--${kind}`}>
      <DialogHeader className="pbx-sheet__head">
        <DialogTitle className="pbx-sheet__title"><Icon aria-hidden="true"/><span>{title}</span></DialogTitle>
        <b className="pbx-sheet__total numeric">{total}</b>
        <DialogDescription className="pbx-sheet__rule">{rule[kind]}</DialogDescription>
      </DialogHeader>
      <h3 className="pbx-sheet__label">WHERE IT COMES FROM</h3>
      {recorded && isPending && <Empty>Loading…</Empty>}
      {recorded && isError && <p role="alert" className="pbx-empty">Sources could not load. Please close and try again.</p>}
      {kind === 'matching' && data && data.levels.length > 0 && <div className="pbx-levels">{data.levels.map(l => <div key={l.level}><b>L{l.level} · {plan.levels[l.level - 1] ?? 0}%</b><span className="numeric">{money(Number(l.usd))}</span><small>{l.members} <span>members</span></small></div>)}</div>}
      {recorded && data && (rows.length
        ? <ul className="pbx-rows">{rows.map((r, i) => kind === 'vip'
          ? <Row key={i} name={r.name} meta={<><span>Team turnover target</span> {money(Number(r.base))} · {day(r.last_at)}</>} main={bix(r.bix)}/>
          : <Row key={i} name={r.name} meta={<>{r.code}{kind === 'matching' && ` · L${r.level}`} · {r.n} <span>records</span> · {day(r.last_at)}</>}
              main={money(Number(r.usd))} sub={kind === 'wd' ? <><span>from</span> {money(Number(r.base))} <span>withdrawn</span></> : <>{usdt(r.usdt)} + {bix(r.bix)}</>}/>)}</ul>
        : <Empty>{kind === 'vip' ? 'No VIP reward received yet.' : 'No bonus recorded from your team yet.'}</Empty>)}
      {recorded && data && data.members > rows.length && <p className="pbx-note">Showing the top {rows.length} <span>of</span> {data.members} <span>members</span></p>}
      {(kind === 'passive' || kind === 'milestone') && (mine.length
        ? <ul className="pbx-rows">{mine.map(s => <Row key={s.id} name={s.pkg} meta={<>{money(s.amount)} · {s.apy}% APY · +{money(s.daily)} <span>per day</span></>} main={money(s.accrued)} sub={<span>ready to claim</span>}/>)}</ul>
        : <Empty>No active staking package in this group yet.</Empty>)}
      {kind === 'weekly' && <>
        <div className="pbx-progress"><div><span>Direct members staking this week</span><b className="numeric">{Math.min(weekly.active, weekly.minimum)}/{weekly.minimum}</b></div><progress className="allocation-progress" max={weekly.minimum} value={Math.min(weekly.active, weekly.minimum)}/></div>
        {staked.length
          ? <ul className="pbx-rows">{staked.map(d => <Row key={d.code} name={d.name} meta={<>{d.code} · <span>staked this week</span></>} main={money(d.weekly)} sub={<>+{money(weekly.qualified ? d.weekly * plan.rewardPlus / 100 : 0)} <span>projection</span></>}/>)}</ul>
          : <Empty>None of your direct members has staked this week yet.</Empty>}
        <LeaderChallenge userId={userId}/>
      </>}
      {(kind === 'sponsor' || kind === 'matching') && <div className="mt-1"><BonusLanes userId={userId}/></div>}
      {kind === 'vip' && <VipRewardPlus/>}
    </DialogContent>
  </Dialog>;
}
