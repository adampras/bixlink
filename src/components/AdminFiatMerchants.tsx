import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { MERCHANT_STATUS, merchantHoldsCollateral, readFiatRules } from '@/lib/fiat-gateway';

type Merchant = { user_id: string; status: string; collateral_bix: number; note: string | null; created_at: string; code: string };
const ACTIONS: Record<string, [action: string, label: string][]> = {
  pending: [['approve', 'Setujui'], ['reject', 'Tolak']],
  active: [['suspend', 'Bekukan'], ['release', 'Lepas & kembalikan agunan']],
  suspended: [['resume', 'Aktifkan lagi'], ['release', 'Lepas & kembalikan agunan']],
};

/** Admin 1 only (checked on the server): Official Merchant rules and review. Other consoles get no data and see nothing. */
export function AdminFiatMerchants() {
  const qc = useQueryClient();
  const rulesQ = useQuery({ queryKey: ['fiat-gateway-admin', 'rules'], retry: false, queryFn: async () => { const { data, error } = await supabase.rpc('bix_fiat_gateway_admin'); if (error) throw error; return readFiatRules(data); } });
  const listQ = useQuery({ queryKey: ['fiat-merchants-admin'], enabled: rulesQ.isSuccess, refetchInterval: () => (document.hidden ? false : 30_000), queryFn: async (): Promise<Merchant[]> => {
    const { data, error } = await supabase.from('bix_fiat_merchants').select('user_id, status, collateral_bix, note, created_at').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    const ids = (data ?? []).map(m => m.user_id);
    const codes = ids.length ? (await supabase.from('referral_codes').select('user_id, code').in('user_id', ids)).data ?? [] : [];
    return (data ?? []).map(m => ({ ...m, collateral_bix: Number(m.collateral_bix), code: codes.find(c => c.user_id === m.user_id)?.code ?? m.user_id.slice(0, 8) }));
  } });
  const [min, setMin] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (rulesQ.data) setMin(String(rulesQ.data.minCollateral)); }, [rulesQ.data]);
  if (!rulesQ.data) return null;
  const rules = rulesQ.data;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['fiat-gateway-admin'] }); void qc.invalidateQueries({ queryKey: ['fiat-merchants-admin'] }); void qc.invalidateQueries({ queryKey: ['fiat-gateway'] }); };
  const saveRules = async (merchantOnly: boolean, minCollateral: number) => {
    setBusy(true);
    const { error } = await supabase.rpc('bix_fiat_rules_set', { p_merchant_only: merchantOnly, p_min_collateral: minCollateral });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success('Aturan merchant tersimpan'); refresh(); }
  };
  const review = async (m: Merchant, action: string, label: string) => {
    const note = action === 'approve' || action === 'resume' ? '' : prompt(`${label} · ${m.code}\nCatatan untuk member (boleh kosong):`);
    if (note === null) return;
    setBusy(true);
    const { error } = await supabase.rpc('bix_fiat_merchant_review', { p_user: m.user_id, p_action: action, p_note: note });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success(`${label} · ${m.code}`); refresh(); }
  };
  const rows = listQ.data ?? [];
  const held = rows.filter(m => merchantHoldsCollateral(m.status)).reduce((s, m) => s + m.collateral_bix, 0);
  return <section className="grid gap-3 rounded-2xl border border-border bg-card p-4">
    <b className="flex items-center gap-2"><BadgeCheck size={16} className="text-chart-2" />Merchant Resmi · Bank/QRIS</b>
    <p className="text-xs text-muted-foreground">Merchant mengunci agunan BIX selama bertugas. Agunan kembali ke merchant saat dilepas atau ditolak; membekukan menahan agunan dan menutup semua iklannya.</p>
    <div className="grid gap-2 md:grid-cols-2">
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border px-4 py-3">
        <div className="min-w-0"><b className="text-sm">Hanya Merchant Resmi yang pasang iklan</b><p className="text-xs text-muted-foreground">ON: member biasa hanya bisa membeli dari atau menjual ke Merchant Resmi.</p></div>
        <Button size="sm" variant={rules.merchantOnly ? 'default' : 'outline'} aria-pressed={rules.merchantOnly} disabled={busy} className="w-16 shrink-0 rounded-full" onClick={() => saveRules(!rules.merchantOnly, rules.minCollateral)}>{rules.merchantOnly ? 'ON' : 'OFF'}</Button>
      </div>
      <div className="flex items-end justify-between gap-3 rounded-[14px] border border-border px-4 py-3">
        <label className="min-w-0 flex-1 text-xs"><b className="text-sm">Agunan minimal (BIX)</b><input inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label>
        <Button size="sm" disabled={busy || !(Number(min) >= 1) || Number(min) === rules.minCollateral} className="shrink-0 rounded-full" onClick={() => saveRules(rules.merchantOnly, Number(min))}>Simpan</Button>
      </div>
    </div>
    <p className="text-xs">Total agunan terkunci <b className="text-primary">{held.toLocaleString('id-ID')} BIX</b> · {rows.filter(m => m.status === 'active').length} merchant aktif · {rows.filter(m => m.status === 'pending').length} menunggu</p>
    {rows.length === 0 && <p className="text-xs text-muted-foreground">Belum ada pengajuan merchant.</p>}
    {[...rows].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')).map(m => <div key={m.user_id} className="grid gap-1 rounded-lg border border-border p-2 text-xs">
      <span className="flex justify-between gap-2"><b>{m.code} · {m.collateral_bix.toLocaleString('id-ID')} BIX</b><span>{MERCHANT_STATUS[m.status] ?? m.status}</span></span>
      {m.note && <span className="text-muted-foreground">{m.note}</span>}
      <span className="flex flex-wrap gap-2">{(ACTIONS[m.status] ?? []).map(([action, label]) => <button key={action} disabled={busy} className="rounded border border-border px-2 py-0.5 disabled:opacity-50" onClick={() => review(m, action, label)}>{label}</button>)}</span>
    </div>)}
  </section>;
}
