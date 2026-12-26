import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Power } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { LoanProfitAccounts } from '@/components/LoanProfitAccounts';

type State = { role: 'owner1' | 'owner2'; owner1_on?: boolean; owner2_on: boolean; owner2_delegated: boolean };
type Target = 'owner1' | 'owner2' | 'delegate';

/**
 * Passive profit of loan/assistance packages, per admin network. The database decides who may flip which switch
 * (bix_loan_profit_set); for Admin 2 this renders nothing until Admin 1 opens the delegation.
 */
export function LoanProfitSwitch() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<Target | null>(null); const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['loan-profit-switch'], retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_loan_profit_state'); if (error) throw error; return data as unknown as State; },
  });
  const s = q.data;
  if (!s || (s.role === 'owner2' && !s.owner2_delegated)) return null;
  const set = async (target: Target, on: boolean, label: string) => {
    if (busy) return;
    if (target !== 'delegate' && !on && !confirm(`Matikan ${label}? Paket dari modal loan/bantuan berhenti menambah profit pasif sampai dihidupkan lagi.`)) return;
    setBusy(target); setMsg('');
    try {
      const { data, error } = await supabase.rpc('bix_loan_profit_set', { p_target: target, p_on: on });
      if (error) throw new Error(error.message);
      qc.setQueryData(['loan-profit-switch'], data as unknown as State);
      setMsg('Tersimpan.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal menyimpan'); await qc.invalidateQueries({ queryKey: ['loan-profit-switch'] }); }
    finally { setBusy(null); }
  };
  const rows: { target: Target; label: string; on: boolean; onText: string; offText: string }[] = s.role === 'owner1'
    ? [
      { target: 'owner1', label: 'Profit pasif loan · Jaringan Admin 1', on: s.owner1_on !== false, onText: 'ON', offText: 'OFF' },
      { target: 'owner2', label: 'Profit pasif loan · Jaringan Admin 2', on: s.owner2_on, onText: 'ON', offText: 'OFF' },
      { target: 'delegate', label: 'Admin 2 boleh mengatur jaringannya sendiri', on: s.owner2_delegated, onText: 'Buka', offText: 'Tutup' },
    ]
    : [{ target: 'owner2', label: 'Profit pasif akun bantuan', on: s.owner2_on, onText: 'Buka', offText: 'Tutup' }];
  return <section data-testid="loan-profit-switch" aria-label="Saklar profit pasif akun loan" className="rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Power size={13} className="shrink-0"/> SAKLAR PROFIT PASIF AKUN BANTUAN</p>
    <div className="mt-2 divide-y divide-border/60">{rows.map(r => <label key={r.target} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">{r.label}</span>
      <span className={`text-[11px] font-black ${r.on ? 'text-chart-2' : 'text-muted-foreground'}`}>{r.on ? r.onText : r.offText}</span>
      <Switch checked={r.on} disabled={busy !== null} onCheckedChange={v => set(r.target, v, r.label)} aria-label={r.label}/>
    </label>)}</div>
    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Saat ditutup, paket dari modal bantuan/loan berhenti menambah profit pasif. Saat dibuka lagi, profit lanjut dari angka terakhir. Staking dari deposit riil tidak terpengaruh. Akun yang diatur sendiri di bawah tidak ikut saklar jaringan.</p>
    {msg && <p role="status" className="mt-1 text-xs text-primary">{msg}</p>}
    <LoanProfitAccounts/>
  </section>;
}
