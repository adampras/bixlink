import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { dateTime } from '@/lib/bixlink';

type State = { role: 'owner1' | 'owner2'; open: boolean; updated_at: string };

/**
 * Member USDT transfers of the Admin 2 network: Buka lets its members send deposit USDT to each other, Tutup refuses every send.
 * The database decides who may flip it (bix_usdt_transfer_set) and the send RPC enforces it; this renders nothing without access.
 */
export function UsdtTransferSwitch() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['usdt-transfer-switch'], retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_usdt_transfer_state'); if (error) throw error; return data as unknown as State | null; },
  });
  const s = q.data;
  if (!s) return null;
  const flip = async (on: boolean) => {
    if (busy) return;
    if (!window.confirm(on ? 'Buka transfer USDT? Member bisa saling mengirim USDT deposit.' : 'Tutup transfer USDT? Member tidak bisa saling mengirim USDT sampai dibuka lagi.')) return;
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('bix_usdt_transfer_set', { p_open: on });
    setBusy(false);
    if (error) { setMsg(error.message); await qc.invalidateQueries({ queryKey: ['usdt-transfer-switch'] }); return; }
    qc.setQueryData(['usdt-transfer-switch'], data as unknown as State);
    await qc.invalidateQueries({ queryKey: ['usdt-transfer-open'] });
    setMsg('Tersimpan.');
  };
  return <section data-testid="usdt-transfer-switch" aria-label="Saklar transfer USDT antar member" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Send size={13} className="shrink-0"/> SAKLAR TRANSFER USDT{s.role === 'owner1' ? ' · JARINGAN ADMIN 2' : ''}</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Transfer USDT antar member</span>
      <span data-testid="usdt-transfer-state" className={`text-[11px] font-black ${s.open ? 'text-chart-2' : 'text-chart-3'}`}>{s.open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.open} disabled={busy} onCheckedChange={flip} aria-label="Transfer USDT antar member"/>
    </label>
    <p className="text-[11px] leading-4 text-muted-foreground">Saat ditutup, member tidak bisa saling mengirim USDT. Saldo, deposit dan penarikan tidak terpengaruh.</p>
    <p className="mt-1 text-[11px] text-muted-foreground">Terakhir diubah {dateTime(s.updated_at)}</p>
    {msg && <p role="status" className="mt-1 text-xs text-chart-2">{msg}</p>}
  </section>;
}
