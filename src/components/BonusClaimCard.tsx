import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, Gift, Lock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { money, number } from '@/lib/bixlink';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import type { BonusVault } from '@/lib/bonus-vault';

/** Real active bonuses (sponsor, matching profit, matching WD) still waiting to be moved into the main balance. */
export function useBonusVault(userId: string | undefined) {
  const { data } = useQuery({
    queryKey: ['bonus-vault', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_bonus_vault');
      if (error) throw error;
      return data as unknown as BonusVault | null;
    },
  });
  return data && (data.n > 0 || data.locked) ? data : null;
}

/** /profit: the only place members move waiting bonuses into the main balance. The server decides the amounts, the lock and the transfer; the PIN is confirmed first. */
export function BonusClaimCard({ vault }: { vault: BonusVault }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const move = async () => {
    if (busy || !(await confirmPin())) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('bix_bonus_vault_claim');
      if (error) throw new Error(error.message);
      const r = data as unknown as { usdt: number; bix: number };
      txFeedback.success('Bonus dipindahkan ke Saldo Utama', `${money(Number(r.usdt))} + ${number(Number(r.bix), { maximumFractionDigits: 2 })} BIX`);
      await Promise.all(['bonus-vault', 'my-wallet', 'bonus-lanes', 'cap-status', 'profit-boxes'].map(key => qc.invalidateQueries({ queryKey: [key] })));
    } catch (e) { txFeedback.fail('Bonus gagal dipindahkan', e); }
    setBusy(false);
  };
  return <article data-testid="profit-bonus" className="profit-withdraw profit-withdraw--bonus">
    <div className="profit-withdraw__info">
      <div className="profit-withdraw__head"><span className="eyebrow"><Gift size={14}/> ACTIVE BONUS</span><small className="numeric profit-withdraw__meta">{vault.n} <span>records waiting</span></small></div>
      <p className="profit-withdraw__hint">Sponsor, matching profit and matching WD</p>
      <strong className="numeric profit-withdraw__total">{money(Number(vault.usdt))}</strong>
      <div className="profit-withdraw__amounts"><div><small>USDT</small><b className="numeric">{number(Number(vault.usdt), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></div><div><small>BIX</small><b className="numeric">{number(Number(vault.bix), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></div></div>
    </div>
    {vault.locked
      ? <div className="profit-withdraw__lock"><Lock size={16}/><div><b>Opens at team target</b></div></div>
      : <button type="button" className="profit-withdraw__btn" aria-label="Move bonus to main wallet" title="Move bonus to main wallet" disabled={busy || vault.n === 0} onClick={move}><ArrowDownToLine size={18}/>{busy ? 'Processing…' : 'Claim'}</button>}
  </article>;
}
