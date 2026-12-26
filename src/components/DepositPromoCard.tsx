import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { promoBlock, type DepositPromoPackage, type DepositPromoState } from '@/lib/deposit-promo';

/**
 * Promo Deposit 50% on the staking page. bix_deposit_promo_state returns null unless the promo is open for this member's network,
 * and bix_deposit_promo_stake re-checks everything, so this card is only a view of the server's decision.
 */
export function DepositPromoCard({ userId, onDone }: { userId: string | undefined; onDone: () => void | Promise<unknown> }) {
  const qc = useQueryClient();
  const key = ['deposit-promo', userId];
  const q = useQuery({
    queryKey: key, enabled: !!userId, retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_deposit_promo_state'); if (error) throw error; return data as unknown as DepositPromoState | null; },
  });
  const [pick, setPick] = useState<DepositPromoPackage | null>(null);
  const [days, setDays] = useState(360);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [done, setDone] = useState(false);
  const s = q.data;
  if (!s || (s.used && !done) || !s.packages.length) return null;
  const choose = (p: DepositPromoPackage) => { setMsg(''); setPick(p); setDays(p.days.includes(360) ? 360 : p.days[p.days.length - 1] ?? 360); };
  const confirm = async () => {
    if (!pick || busy) return;
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('bix_deposit_promo_stake', { p_package: pick.id, p_days: days });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setDone(true); setPick(null); setMsg(`Paket ${pick.id} $${pick.price_usd} aktif. Anda membayar $${pick.pay_usd}.`);
    await Promise.allSettled([qc.invalidateQueries({ queryKey: key }), Promise.resolve(onDone())]);
  };
  return <section data-testid="deposit-promo" aria-label="Promo Deposit 50%" className="mb-5 rounded-2xl border border-chart-3/40 bg-card/70 p-3">
    <h2 className="flex items-center gap-2 text-sm font-bold text-chart-3"><Gift size={15} className="shrink-0"/> PROMO DEPOSIT 50%</h2>
    {!done && <>
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Bayar setengah harga, paket langsung aktif penuh. Berlaku 1 kali per akun.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">{s.packages.map(p => {
        const block = promoBlock(s, p);
        return <button key={p.id} type="button" disabled={!!block || busy} onClick={() => choose(p)} aria-pressed={pick?.id === p.id}
          className={`rounded-xl border p-2 text-left text-xs disabled:opacity-60 ${pick?.id === p.id ? 'border-chart-3 bg-chart-3/10' : 'border-border'}`}>
          <span className="block font-black">{p.id} ${p.price_usd}</span>
          <span className="numeric block text-chart-2">Bayar ${p.pay_usd}</span>
          {block && <span className="mt-1 block text-[10px] leading-3 text-muted-foreground">{block}</span>}
        </button>;
      })}</div>
      {pick && <div className="mt-3 border-t border-border pt-3 text-xs">
        <p className="font-bold">Paket {pick.id} ${pick.price_usd}: bayar ${pick.pay_usd} + promo ${pick.price_usd - pick.pay_usd}</p>
        <label className="mt-2 flex items-center gap-2">Durasi
          <select value={days} onChange={e => setDays(Number(e.target.value))} className="rounded-lg border border-border bg-background px-2 py-1">{pick.days.map(d => <option key={d} value={d}>{d} hari</option>)}</select>
        </label>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Jika paket dibatalkan sebelum selesai, yang kembali hanya bagian setoran Anda setelah penalti; nilai promo tidak bisa dicairkan.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => setPick(null)} className="rounded-xl border border-border py-2 font-bold">Batal</button>
          <button type="button" disabled={busy} onClick={confirm} className="rounded-xl bg-primary py-2 font-black text-primary-foreground disabled:opacity-60">{busy ? 'Memproses…' : `Bayar $${pick.pay_usd} & Staking`}</button>
        </div>
      </div>}
    </>}
    {msg && <p role="status" className={`mt-2 text-xs ${done ? 'text-chart-2' : 'text-destructive'}`}>{msg}</p>}
  </section>;
}
