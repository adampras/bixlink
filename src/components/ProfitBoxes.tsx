import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownToLine, CalendarClock, ChevronRight, Crown, GitBranch, HandCoins, TrendingUp, UserPlus, type LucideIcon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { money, number } from '@/lib/bixlink';
import type { BoxKind, BoxPlan, DirectRow, ProfitBoxes as Boxes, StakeRow } from '@/lib/profit-boxes';
import { ProfitBoxSources } from '@/components/ProfitBoxSources';
import './profit-boxes.css';

type Split = { usd: number; usdt: number; bix: number };
type Weekly = { reward: number; active: number; minimum: number; qualified: boolean };
const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;
const usdt = (v: number) => `${number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;

function Box({ kind, icon: Icon, title, source, main, sub, foot, onOpen }: { kind: BoxKind; icon: LucideIcon; title: string; source: string; main: ReactNode; sub?: ReactNode; foot?: ReactNode; onOpen: (kind: BoxKind) => void }) {
  return <button type="button" data-testid={`pbx-${kind}`} className={`pbx pbx--${kind}`} aria-haspopup="dialog" onClick={() => onOpen(kind)}>
    <span className="pbx__head"><Icon aria-hidden="true"/><span>{title}</span><ChevronRight aria-hidden="true" className="pbx__go"/></span>
    <span className="pbx__src">{source}</span>
    <b className="pbx__main">{main}</b>
    {sub && <span className="pbx__sub">{sub}</span>}
    {foot && <span className="pbx__foot">{foot}</span>}
  </button>;
}

/**
 * /profit: one solid-colour box per income source; pressing a box opens where that income came from. The server decides the
 * audience (Admin 1 network always, Admin 2 network only while Admin 1 opens it) and the recorded bonus totals; passive profit
 * and the weekly projection come from the page.
 */
export function ProfitBoxes({ userId, passive, daily, milestone, weekly, stakes, directs, plan }: { userId?: string | undefined; passive: Split; daily: number; milestone?: Split | undefined; weekly: Weekly; stakes: StakeRow[]; directs: DirectRow[]; plan: BoxPlan }) {
  const [open, setOpen] = useState<BoxKind | null>(null);
  const { data } = useQuery({
    queryKey: ['profit-boxes', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_profit_boxes');
      if (error) throw error;
      return data as unknown as Boxes | null;
    },
  });
  if (!data?.show) return null;
  const s = data.sponsor ?? { usdt: 0, bix: 0, usd: 0, n: 0 };
  const m = data.matching ?? { usdt: 0, bix: 0, usd: 0, n: 0, day_usd: 0 };
  const w = data.wd ?? { usdt: 0, n: 0 };
  const v = data.vip ?? { bix: 0, level: 0, n: 0 };
  const boxes = <section data-testid="profit-boxes" aria-label="Income by source" className="profit-boxes mt-5">
    <Box onOpen={setOpen} kind="passive" icon={TrendingUp} title="PASSIVE STAKING PROFIT" source="From your own active staking packages"
      main={money(passive.usd)} sub={<>{usdt(passive.usdt)} + {bix(passive.bix)}</>} foot={<>+{money(daily)} <span>per day</span></>}/>
    <Box onOpen={setOpen} kind="sponsor" icon={UserPlus} title="SPONSOR BONUS" source="From staking by members you invited directly"
      main={money(Number(s.usd))} sub={<>{usdt(s.usdt)} + {bix(s.bix)}</>} foot={<>{s.n} <span>records</span></>}/>
    <Box onOpen={setOpen} kind="matching" icon={GitBranch} title="MATCHING PROFIT" source="From your team's daily staking yield"
      main={money(Number(m.usd))} sub={<>{usdt(m.usdt)} + {bix(m.bix)}</>} foot={<><span>Last 24 hours</span> {money(Number(m.day_usd))}</>}/>
    <Box onOpen={setOpen} kind="wd" icon={ArrowDownToLine} title="MATCHING WD" source="From withdrawals made by your team"
      main={money(Number(w.usdt))} sub={usdt(w.usdt)} foot={<>{w.n} <span>records</span></>}/>
    <Box onOpen={setOpen} kind="weekly" icon={CalendarClock} title="WEEKLY CHALLENGE" source="RewardPlus from this week's direct staking"
      main={money(weekly.reward)} sub={<>{Math.min(weekly.active, weekly.minimum)}/{weekly.minimum} <span>direct this week</span></>}
      foot={<><span>Projection</span><em className="pbx__badge not-italic">{weekly.qualified ? 'Qualified' : 'Not yet qualified'}</em></>}/>
    <Box onOpen={setOpen} kind="vip" icon={Crown} title="VIP RANK REWARD" source="One-time reward for your team turnover rank"
      main={bix(v.bix)} sub={v.level > 0 ? `VIP ${v.level}` : <span>No rank yet</span>} foot={<>{v.n} <span>rewards received</span></>}/>
    {milestone && <Box onOpen={setOpen} kind="milestone" icon={HandCoins} title="MILESTONE PROFIT" source="Opens at your team turnover target"
      main={money(milestone.usd)} sub={<>{usdt(milestone.usdt)} + {bix(milestone.bix)}</>}/>}
  </section>;
  const meta: Record<BoxKind, [LucideIcon, string, ReactNode]> = {
    passive: [TrendingUp, 'PASSIVE STAKING PROFIT', money(passive.usd)],
    sponsor: [UserPlus, 'SPONSOR BONUS', money(Number(s.usd))],
    matching: [GitBranch, 'MATCHING PROFIT', money(Number(m.usd))],
    wd: [ArrowDownToLine, 'MATCHING WD', money(Number(w.usdt))],
    weekly: [CalendarClock, 'WEEKLY CHALLENGE', money(weekly.reward)],
    vip: [Crown, 'VIP RANK REWARD', bix(v.bix)],
    milestone: [HandCoins, 'MILESTONE PROFIT', money(milestone?.usd ?? 0)],
  };
  return <>{boxes}{open && userId && <ProfitBoxSources kind={open} onClose={() => setOpen(null)} userId={userId} icon={meta[open][0]} title={meta[open][1]} total={meta[open][2]} stakes={stakes} directs={directs} plan={plan} weekly={weekly}/>}</>;
}
