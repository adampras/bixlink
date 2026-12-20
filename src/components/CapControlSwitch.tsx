import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { dateTime } from '@/lib/bixlink';

type State = { role: 'owner1' | 'owner2'; owner2_capped: boolean; updated_at: string; by_owner2: boolean };

/**
 * Capping jaringan Admin 2: Dengan Capping menghentikan klaim di batas paket, Tanpa Capping membebaskannya.
 * Database yang memutuskan siapa boleh mengubah (bix_cap_control_set): Admin 1 atau akun Admin 2 sendiri dengan izin Wallet.
 */
export function CapControlSwitch() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['cap-control'], retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_cap_control_state'); if (error) throw error; return data as unknown as State | null; },
  });
  const s = q.data;
  if (!s) return null;
  const flip = async (on: boolean) => {
    if (busy) return;
    const ask = on
      ? 'Nyalakan capping? Klaim profit pasif dan bonus anggota jaringan Admin 2 akan berhenti di batas paket aktif sampai mereka reinvest.'
      : 'Matikan capping? Anggota jaringan Admin 2 bisa mengklaim profit dan bonus tanpa batas paket.';
    if (!window.confirm(ask)) return;
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('bix_cap_control_set', { p_capped: on });
    setBusy(false);
    if (error) { setMsg(error.message); await qc.invalidateQueries({ queryKey: ['cap-control'] }); return; }
    qc.setQueryData(['cap-control'], data as unknown as State);
    await Promise.all([qc.invalidateQueries({ queryKey: ['cap-status'] }), qc.invalidateQueries({ queryKey: ['reviewer-passive'] })]);
    setMsg('Tersimpan.');
  };
  return <section data-testid="cap-control-switch" aria-label="Saklar capping jaringan Admin 2" className="mt-6 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Gauge size={13} className="shrink-0"/> SAKLAR CAPPING · {s.role === 'owner1' ? 'JARINGAN ADMIN 2' : 'JARINGAN ANDA'}</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Capping profit & bonus<span className="block text-[11px] font-normal text-muted-foreground">Batas 300% / 350% / 400% dari paket aktif</span></span>
      <span data-testid="cap-control-state" className={`text-[11px] font-black ${s.owner2_capped ? 'text-chart-3' : 'text-chart-2'}`}>{s.owner2_capped ? 'DENGAN CAPPING' : 'TANPA CAPPING'}</span>
      <Switch checked={s.owner2_capped} disabled={busy} onCheckedChange={flip} aria-label="Capping jaringan Admin 2"/>
    </label>
    <p className="text-[11px] leading-4 text-muted-foreground">Dengan Capping: klaim profit pasif dan pemindahan bonus berhenti saat total yang diterima mencapai batas paket aktif; sisanya tertahan (tidak hangus) sampai anggota reinvest. Tanpa Capping: tidak dibatasi. Anggota tanpa paket aktif tidak terpengaruh.{s.role === 'owner1' && ' Jaringan Admin 1 tidak ikut saklar ini.'}</p>
    <p className="mt-1 text-[11px] text-muted-foreground">Terakhir diubah {dateTime(s.updated_at)}{s.by_owner2 ? ' oleh Admin 2' : ''}</p>
    {msg && <p role="status" className="mt-1 text-xs text-chart-2">{msg}</p>}
  </section>;
}
