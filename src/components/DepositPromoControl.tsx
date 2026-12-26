import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { dateTime } from '@/lib/bixlink';

type Row = { code: string; package: string; paid: number; subsidy: number; at: string; status: string | null };
type State = { enabled: boolean; budget_usd: number; used_usd: number; paid_usd: number; count: number; prices: number[]; updated_at: string; recent: Row[] };

/** Owner 1 control for Promo Deposit 50%. bix_deposit_promo_admin_state returns null for everyone else, so this renders nothing for them. */
export function DepositPromoControl() {
  const qc = useQueryClient();
  const key = ['deposit-promo-admin'];
  const q = useQuery({ queryKey: key, retry: false, queryFn: async () => { const { data, error } = await supabase.rpc('bix_deposit_promo_admin_state'); if (error) throw error; return data as unknown as State | null; } });
  const s = q.data;
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  useEffect(() => { if (s) setBudget(String(Number(s.budget_usd))); }, [s?.budget_usd]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const save = async (enabled: boolean) => {
    if (busy) return;
    const b = Number(budget);
    if (!Number.isFinite(b) || b < 0) { setMsg('Isi kuota dengan angka.'); return; }
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('bix_deposit_promo_admin_set', { p_enabled: enabled, p_budget: b });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    qc.setQueryData(key, data as unknown as State); setMsg('Tersimpan.');
  };
  return <section data-testid="deposit-promo-control" aria-label="Promo Deposit 50%" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Gift size={13} className="shrink-0"/> PROMO DEPOSIT 50% · JARINGAN ADMIN 1</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Paket {s.prices.map(p => `$${Number(p)}`).join(' · ')}: bayar setengah</span>
      <span data-testid="deposit-promo-state" className={`text-[11px] font-black ${s.enabled ? 'text-chart-2' : 'text-chart-3'}`}>{s.enabled ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.enabled} disabled={busy} onCheckedChange={save} aria-label="Promo Deposit 50%"/>
    </label>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className="min-w-0 text-[11px] text-muted-foreground">Kuota total subsidi (USDT)
        <input inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground"/>
      </label>
      <button type="button" disabled={busy} onClick={() => save(s.enabled)} className="rounded-lg bg-primary px-3 py-2 text-xs font-black text-primary-foreground disabled:opacity-60">Simpan</button>
    </div>
    <p className="numeric mt-2 text-[11px] text-muted-foreground">Terpakai ${Number(s.used_usd)} dari ${Number(s.budget_usd)} · {s.count} akun · setoran asli ${Number(s.paid_usd)}</p>
    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Satu akun satu kali. Omzet akun pinjaman hanya menghitung setoran asli. Admin 2 dan jaringannya tidak melihat promo ini. Promo berhenti sendiri saat kuota habis.</p>
    {s.recent.length > 0 && <ul className="mt-2 divide-y divide-border text-[11px]">{s.recent.map(r => <li key={r.code + r.at} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1">
      <span className="min-w-0 truncate">{r.code} · {r.package} · {r.status ?? '-'}</span>
      <span className="numeric">asli ${Number(r.paid)} + promo ${Number(r.subsidy)} · {dateTime(r.at)}</span>
    </li>)}</ul>}
    {msg && <p role="status" className="mt-1 text-xs text-chart-2">{msg}</p>}
  </section>;
}
