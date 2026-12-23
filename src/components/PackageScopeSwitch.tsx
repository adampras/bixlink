import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { dateTime } from '@/lib/bixlink';

type State = { open: boolean; updated_at: string; packages: { id: string; price_usd: number }[] };

/**
 * Packages scoped to the Admin 1 network (packages.network_scope = 'owner1'): Buka also offers them to the Admin 2 network.
 * Only Owner 1 gets a state (bix_package_scope_state); visibility (RLS) and the stake trigger enforce it, so this renders nothing otherwise.
 */
export function PackageScopeSwitch() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['package-scope-switch'], retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_package_scope_state'); if (error) throw error; return data as unknown as State | null; },
  });
  const s = q.data;
  if (!s) return null;
  const flip = async (on: boolean) => {
    if (busy) return;
    if (!window.confirm(on ? 'Buka paket ini untuk Admin 2 dan jaringannya?' : 'Tutup paket ini untuk Admin 2 dan jaringannya? Staking yang sudah berjalan tidak berubah.')) return;
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('bix_package_scope_set', { p_open: on });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    qc.setQueryData(['package-scope-switch'], data as unknown as State);
    setMsg('Tersimpan.');
  };
  return <section data-testid="package-scope-switch" aria-label="Saklar paket baru untuk jaringan Admin 2" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Layers size={13} className="shrink-0"/> PAKET BARU · JARINGAN ADMIN 2</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">{s.packages.map(p => `${p.id} $${Number(p.price_usd)}`).join(' · ')}</span>
      <span data-testid="package-scope-state" className={`text-[11px] font-black ${s.open ? 'text-chart-2' : 'text-chart-3'}`}>{s.open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.open} disabled={busy} onCheckedChange={flip} aria-label="Paket baru untuk jaringan Admin 2"/>
    </label>
    <p className="text-[11px] leading-4 text-muted-foreground">Admin 1 dan jaringannya selalu bisa memakai paket ini. Tutup: Admin 2 dan jaringannya tidak melihat dan tidak bisa staking di paket ini.</p>
    <p className="mt-1 text-[11px] text-muted-foreground">Terakhir diubah {dateTime(s.updated_at)}</p>
    {msg && <p role="status" className="mt-1 text-xs text-chart-2">{msg}</p>}
  </section>;
}
