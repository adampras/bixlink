import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpFromLine, BadgeCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { getMyBalanceLedger } from '@/lib/bixlink.functions';
import { money, number } from '@/lib/bixlink';
import type { BonusLanes as Lanes } from '@/lib/bonus-lanes';

/** Real (on-chain backed) sponsor and matching bonuses, read from the server lanes and ledger. They are already part of the main wallet — this card only shows them and opens the normal withdrawal. */
export function ActiveBonusCard({ userId, hidden, onWithdraw }: { userId?: string | undefined; hidden?: boolean; onWithdraw: () => void }) {
  const fetchLedger = useServerFn(getMyBalanceLedger);
  const { data: lanes } = useQuery({
    queryKey: ['bonus-lanes', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_bonus_lanes');
      if (error) throw error;
      return data as unknown as Lanes | null;
    },
  });
  const { data: led } = useQuery({ queryKey: ['my-wallet', 'ledger'], queryFn: () => fetchLedger(), staleTime: 30_000 });
  if (!lanes || lanes.real.n === 0) return null;
  const m = (v: number) => (hidden ? '••••' : money(Number(v)));
  const b = (v: number) => (hidden ? '••••' : `${number(Number(v), { maximumFractionDigits: 2 })} BIX`);
  const rows = (led?.recent ?? []).filter(r => r.real).slice(0, 5);
  const locked = lanes.real.locked;
  return <section data-testid="active-bonus-card" aria-label="Bonus aktif" className="mt-4 rounded-2xl border border-chart-2/50 bg-chart-2/10 p-4 text-sm">
    <p className="flex items-center gap-2 font-bold text-chart-2"><BadgeCheck size={16} className="shrink-0"/> <span className="min-w-0">BONUS AKTIF · SPONSOR & MATCHING</span> <em className="ml-auto shrink-0 text-[11px] not-italic">{locked ? 'Menunggu target' : 'Di Dompet Utama'}</em></p>
    <b className="numeric mt-1 block text-xl">{m(lanes.real.usdt)} <span className="text-sm font-semibold text-muted-foreground">+ {b(lanes.real.bix)}</span></b>
    <p className="mt-1 text-xs text-muted-foreground">{lanes.real.n} bonus dari staking deposit on-chain terverifikasi. {locked ? 'Sudah tercatat di Dompet Utama; penarikan terbuka setelah target leader tercapai atau dibuka Owner 1.' : 'Otomatis masuk Dompet Utama saat staking downline aktif — tanpa perlu klaim.'}</p>
    {rows.length > 0 && <ul className="mt-3 divide-y divide-border/60 text-xs">{rows.map((r, i) => <li key={`${r.at}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
      <span className="min-w-0 truncate"><b>{r.member}</b> · {r.kind} L{r.level} · {new Date(r.at).toLocaleDateString()}</span>
      <span className="numeric text-right font-semibold">{m(r.usdt)} + {b(r.bix)}</span>
    </li>)}</ul>}
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <span className="min-w-0 text-xs text-muted-foreground">Saldo USDT siap ditarik: <b className="numeric text-foreground">{led ? m(led.withdrawable_usdt) : '…'}</b></span>
      <Button size="sm" className="rounded-full" disabled={locked} onClick={onWithdraw}><ArrowUpFromLine size={14}/> Tarik ke wallet eksternal</Button>
    </div>
  </section>;
}
