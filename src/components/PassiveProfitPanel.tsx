import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { money, number } from '@/lib/bixlink';
import { capMode, type PassiveClaim } from '@/lib/cap-status';
import { useCapStatus } from '@/lib/use-cap-status';

const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;
const usdt = (v: number) => `${number(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** /profit: passive profit at a glance — ready to claim, claimed so far, room left — and the member's own claim history. Display only. */
export function PassiveProfitPanel({ userId, ready }: { userId?: string | undefined; ready: number }) {
  const { data } = useCapStatus(userId);
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ['passive-history', userId],
    enabled: !!userId && open,
    queryFn: async () => {
      const { data: rows, error } = await supabase.rpc('bix_my_passive_history');
      if (error) throw error;
      return (rows ?? []) as unknown as PassiveClaim[];
    },
  });
  if (!data) return null;
  const mode = capMode(data);
  const hasCap = mode !== 'none' && Number(data.cap_usd) > 0;
  return <section data-testid="passive-summary" aria-label="Passive profit summary" className="mt-3 rounded-2xl border border-border bg-card p-3">
    <dl className="grid grid-cols-3 items-end gap-2 text-center">
      <div className="min-w-0"><dt className="text-[9px] font-bold leading-3 tracking-wider text-muted-foreground">READY TO CLAIM</dt><dd className="numeric truncate text-sm font-extrabold text-chart-2">{money(ready)}</dd></div>
      <div className="min-w-0 border-x border-border/60 px-1"><dt className="text-[9px] font-bold leading-3 tracking-wider text-muted-foreground">CLAIMED SO FAR</dt><dd data-testid="passive-claimed" className="numeric truncate text-sm font-extrabold">{money(Number(data.claimed_usd ?? 0))}</dd></div>
      <div className="min-w-0"><dt className="text-[9px] font-bold leading-3 tracking-wider text-muted-foreground">LEFT TO CAP</dt><dd data-testid="passive-left" className="numeric truncate text-sm font-extrabold text-chart-3">{hasCap ? money(Number(data.remaining_usd)) : mode === 'none' ? <span>No cap</span> : '—'}</dd></div>
    </dl>
    <p className="numeric mt-2 truncate text-center text-[10px] text-muted-foreground">{usdt(Number(data.claimed_usdt ?? 0))} + {bix(Number(data.claimed_bix ?? 0))}</p>
    <details className="mt-2 border-t border-border/60 pt-2" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-semibold text-muted-foreground"><span>Passive profit history</span> · {Number(data.claims ?? 0)} <span>claims</span></summary>
      {history.isPending && open && <p className="mt-2 text-xs text-muted-foreground">Loading…</p>}
      {history.isError && <p role="alert" className="mt-2 text-xs text-destructive">History could not load.</p>}
      {history.data && (history.data.length
        ? <ul data-testid="passive-history" className="mt-2 max-h-72 divide-y divide-border/60 overflow-y-auto text-xs">{history.data.map(c => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
            <div className="min-w-0"><b className="block truncate">{c.pkg ?? '—'}{c.stakeUsd != null && <> · {money(Number(c.stakeUsd))}</>}</b><small className="block truncate text-muted-foreground">{when(c.at)}</small></div>
            <div className="numeric text-right"><b className="block text-chart-2">+{money(Number(c.usd))}</b><small className="block text-muted-foreground">{usdt(c.usdt)} + {bix(c.bix)}</small></div>
          </li>)}</ul>
        : <p className="mt-2 text-xs text-muted-foreground">No passive profit claimed yet.</p>)}
      {history.data && Number(data.claims ?? 0) > history.data.length && <p className="mt-2 text-[10px] text-muted-foreground">Showing the latest 50 claims</p>}
    </details>
  </section>;
}
