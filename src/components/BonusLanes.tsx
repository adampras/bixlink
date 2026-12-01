import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Lock, Unlock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { money, number } from '@/lib/bixlink';
import { holdNote, showsConditionalLane, targetProgress, type BonusLanes as Lanes } from '@/lib/bonus-lanes';

const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;

/** Two bonus lanes from the server: real (on-chain backed) and conditional assistance. Plain members only see the real lane. */
export function BonusLanes({ userId }: { userId?: string | undefined }) {
  const { data: d } = useQuery({
    queryKey: ['bonus-lanes', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_bonus_lanes');
      if (error) throw error;
      return data as unknown as Lanes | null;
    },
  });
  if (!d) return null;
  const conditional = showsConditionalLane(d);
  const pct = targetProgress(d);
  const open = d.reason === null;
  return <section aria-label="Bonus jaringan" className={`grid gap-3 ${conditional ? 'md:grid-cols-2' : ''}`}>
    <article data-testid="bonus-lane-real" className="rounded-xl border border-chart-2/50 bg-chart-2/10 p-3 text-sm">
      <p className="flex items-center gap-2 font-bold text-chart-2"><BadgeCheck size={16}/> BONUS RIIL <em className="ml-auto text-[11px] not-italic">{d.real.locked ? 'Menunggu target' : 'Sudah masuk saldo'}</em></p>
      <b className="numeric mt-1 block text-xl">{money(d.real.usdt)} <span className="text-sm font-semibold text-muted-foreground">+ {bix(d.real.bix)}</span></b>
      <p className="mt-1 text-xs text-muted-foreground">{d.real.n} bonus dari staking deposit on-chain terverifikasi. {d.real.locked ? 'Sudah tercatat di saldo; penarikan mengikuti target leader Anda.' : 'Langsung masuk saldo tanpa menunggu.'}</p>
    </article>
    {conditional && <article data-testid="bonus-lane-conditional" className="rounded-xl border border-chart-3/50 bg-chart-3/10 p-3 text-sm">
      <p className="flex items-center gap-2 font-bold text-chart-3">{open ? <Unlock size={16}/> : <Lock size={16}/>} BONUS BANTUAN BERSYARAT <em className="ml-auto text-[11px] not-italic">{open ? 'Terbuka' : 'Terkunci'}</em></p>
      <b className="numeric mt-1 block text-xl">{money(d.assist.usdt + d.held.usdt)} <span className="text-sm font-semibold text-muted-foreground">+ {bix(d.assist.bix + d.held.bix)}</span></b>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-muted-foreground">Tercatat · {d.assist.n}</dt><dd className="numeric font-bold">{money(d.assist.usdt)} + {bix(d.assist.bix)}</dd></div>
        <div><dt className="text-muted-foreground">Tertahan · {d.held.n}</dt><dd className="numeric font-bold">{money(d.held.usdt)} + {bix(d.held.bix)}</dd></div>
      </dl>
      {d.reason === 'target' && <div className="mt-3"><div className="flex justify-between gap-2 text-xs"><span>Omzet riil tim</span><b className="numeric">{money(d.turnover)} / {money(d.target)} ({pct}%)</b></div><progress className="allocation-progress mt-2" max={100} value={pct} aria-label="Progres target omzet"/></div>}
      <p className="mt-2 text-xs text-muted-foreground">{holdNote(d.reason)}</p>
    </article>}
  </section>;
}
