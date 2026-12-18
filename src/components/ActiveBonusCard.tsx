import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, BadgeCheck, Lock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { money, number } from '@/lib/bixlink';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import type { BonusLanes as Lanes } from '@/lib/bonus-lanes';
import type { BonusVault } from '@/lib/bonus-vault';
import { CapStatusLine } from '@/components/CapStatusCard';

/** Shown on /wallet and (with the weekly projection row, always visible) on /network. Real active bonuses (sponsor, matching profit, matching WD) wait here until the member moves them into the main balance; the server decides the amounts, the lock and the transfer. */
export function ActiveBonusCard({ userId, hidden, weekly, always }: { userId?: string | undefined; hidden?: boolean; weekly?: number; always?: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { data: lanes } = useQuery({
    queryKey: ['bonus-lanes', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_bonus_lanes');
      if (error) throw error;
      return data as unknown as Lanes | null;
    },
  });
  const { data: vault } = useQuery({
    queryKey: ['bonus-vault', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_bonus_vault');
      if (error) throw error;
      return data as unknown as BonusVault | null;
    },
  });
  if (!vault || (!always && vault.n === 0 && !(lanes && lanes.real.n > 0))) return null;
  const m = (v: number) => (hidden ? '••••' : money(Number(v)));
  const b = (v: number) => (hidden ? '••••' : `${number(Number(v), { maximumFractionDigits: 2 })} BIX`);
  const rows: [string, number, number | null][] = [
    ['Sponsor', vault.sponsor.usdt, vault.sponsor.bix],
    ['Matching Profit', vault.matching.usdt, vault.matching.bix],
    ['Matching WD', vault.wd.usdt, null],
  ];
  const move = async () => {
    if (!(await confirmPin())) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('bix_bonus_vault_claim');
      if (error) throw new Error(error.message);
      const r = data as unknown as { usdt: number; bix: number };
      txFeedback.success('Bonus dipindahkan ke Saldo Utama', `${money(Number(r.usdt))} + ${number(Number(r.bix), { maximumFractionDigits: 2 })} BIX`);
      await Promise.all([qc.invalidateQueries({ queryKey: ['bonus-vault'] }), qc.invalidateQueries({ queryKey: ['my-wallet'] }), qc.invalidateQueries({ queryKey: ['bonus-lanes'] }), qc.invalidateQueries({ queryKey: ['cap-status'] })]);
    } catch (e) { txFeedback.fail('Bonus gagal dipindahkan', e); }
    setBusy(false);
  };
  return <section data-testid="active-bonus-card" aria-label="Bonus aktif" className="mt-4 rounded-2xl border border-chart-2/50 bg-chart-2/10 p-4 text-sm">
    <p className="flex items-center gap-2 font-bold text-chart-2"><BadgeCheck size={16} className="shrink-0"/> <span className="min-w-0">BONUS AKTIF</span></p>
    <b className="numeric mt-1 block text-xl">{hidden ? '••••' : <AnimatedNumber value={Number(vault.usdt)} format={money}/>} <span className="text-sm font-semibold text-muted-foreground">+ {hidden ? '••••' : <><AnimatedNumber value={Number(vault.bix)}/> BIX</>}</span></b>
    <dl className="mt-3 divide-y divide-border/60 text-xs">{rows.map(([label, usdt, bix]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
      <dt className="min-w-0 truncate text-muted-foreground">{label}</dt>
      <dd className="numeric text-right font-semibold">{m(usdt)}{bix === null ? '' : ` + ${b(bix)}`}</dd>
    </div>)}{weekly !== undefined && <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
      <dt className="min-w-0 truncate text-muted-foreground">Weekly Reward <em className="not-italic opacity-70">· proyeksi</em></dt>
      <dd className="numeric text-right font-semibold">{m(weekly)}</dd>
    </div>}</dl>
    <CapStatusLine userId={userId} hidden={hidden}/>
    <Button disabled={busy || vault.locked || vault.n === 0} className="mt-3 h-10 w-full rounded-full" onClick={move}>
      {vault.locked ? <><Lock size={16}/> Menunggu target</> : <><ArrowDownToLine size={16}/> Pindahkan ke Saldo Utama</>}
    </Button>
  </section>;
}
