import { useEffect, useRef, useState } from 'react';
import { Coins } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import { money, number } from '@/lib/bixlink';
import type { StakeModes } from '@/lib/stake-modes';

/**
 * Step 1 of 100% BIX staking: buy BIX with USDT at the member's reference price. The database decides (bix_stake_buy_bix):
 * method open, withdrawable USDT only, network supply; this form only collects the amount.
 */
export function BixStakeBuy({ modes, usdt, presetUsd, onBought }: { modes: StakeModes; usdt: number; presetUsd?: number; onBought: () => Promise<unknown> | void }) {
  const [amount, setAmount] = useState(presetUsd && presetUsd > 0 ? String(presetUsd) : '');
  useEffect(() => { if (presetUsd && presetUsd > 0) setAmount(String(presetUsd)); }, [presetUsd]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState('');
  const sending = useRef(false);
  const usd = Number(amount); const valid = Number.isFinite(usd) && usd >= 1;
  const receive = valid && modes.price > 0 ? usd / modes.price : 0;
  const buy = async () => {
    if (sending.current || !valid) return;
    sending.current = true; setBusy(true); setError(''); setDone('');
    try {
      if (!(await confirmPin())) { setError('Confirmation cancelled. Nothing was bought.'); return; }
      const { data, error: e } = await supabase.rpc('bix_stake_buy_bix', { p_usd: usd });
      if (e) throw new Error(e.message);
      const r = data as unknown as { bix?: number; usd?: number } | null;
      setDone(`${number(Number(r?.bix ?? 0), { maximumFractionDigits: 6 })} BIX`);
      txFeedback.success('BIX purchased', `${money(Number(r?.usd ?? usd))} → ${number(Number(r?.bix ?? 0), { maximumFractionDigits: 6 })} BIX`);
      setAmount('');
      await onBought();
    } catch (e) { setError(e instanceof Error ? e.message : 'Purchase failed. Please retry.'); }
    finally { sending.current = false; setBusy(false); }
  };
  return <section data-testid="bix-stake-buy" aria-label="Buy BIX for staking" className="rounded-2xl border border-chart-3/40 bg-card/70 p-3 text-left">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-chart-3"><Coins size={13} className="shrink-0"/> BUY BIX FOR STAKING</p>
    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
      <div className="min-w-0"><dt className="text-muted-foreground">Ready to stake</dt><dd className="numeric truncate text-base font-bold">{number(modes.stakableBix, { maximumFractionDigits: 2 })} BIX</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">Reference price</dt><dd className="numeric truncate text-base font-bold">1 BIX = ${number(modes.price, { maximumFractionDigits: 6 })}</dd></div>
    </dl>
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className="min-w-0 text-xs text-muted-foreground">Amount (USDT)
        <input className="form-input numeric mt-1 w-full" type="number" inputMode="decimal" min="1" step="0.01" value={amount} disabled={busy} onChange={e => setAmount(e.target.value)} placeholder="0.00"/>
      </label>
      <Button className="h-10 shrink-0 rounded-full" disabled={busy || !valid} onClick={buy}>{busy ? 'Buying…' : 'Buy BIX'}</Button>
    </div>
    <p className="numeric mt-1 text-[11px] text-muted-foreground">You receive ≈ {number(receive, { maximumFractionDigits: 6 })} BIX · USDT balance {money(usdt)}</p>
    {modes.supplyLeft !== null && <p className="numeric text-[11px] text-muted-foreground">Network supply left: {number(modes.supplyLeft, { maximumFractionDigits: 2 })} BIX</p>}
    {done && <p role="status" className="mt-1 text-xs font-bold text-chart-2">Purchased: {done}</p>}
    {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Paid with withdrawable USDT only. The BIX goes to your BIX balance and can then be staked with the 100% BIX method. Internal ledger, not a blockchain payment.</p>
  </section>;
}
