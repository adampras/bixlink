import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { FIAT_QR_COUNTRIES, fiatCountryOpen, fiatCurrency, readFiatClosed, toggleFiatClosed } from '@/lib/fiat-gateway';

type State = { open: boolean; closed: string[] };

/** Each admin panel opens or closes Deposit & WD Fiat QR for the network it manages; the server decides which network that is. */
export function FiatSelfSwitch() {
  const { user } = useMember();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['fiat-self-switch', user?.id], enabled: !!user, retry: false,
    queryFn: async (): Promise<State | null> => {
      const { data, error } = await supabase.rpc('bix_fiat_self_state' as never);
      if (error) throw error;
      if (!data) return null;
      return { open: (data as { open?: boolean }).open !== false, closed: readFiatClosed(data) };
    },
  });
  const s = q.data;
  if (q.isError) return <section className="mt-3 rounded-2xl border border-border bg-card p-3"><p role="alert" className="text-sm">Saklar Deposit & WD Fiat QR belum dapat dimuat.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void q.refetch()}>Coba lagi</Button></section>;
  if (!s) return null;
  const save = async (next: State) => {
    if (busy) return;
    setBusy(true); setMsg('');
    try {
      const { error } = await supabase.rpc('bix_fiat_self_set' as never, { p_open: next.open, p_closed: next.closed } as never);
      if (error) throw error;
      await Promise.all([qc.invalidateQueries({ queryKey: ['fiat-self-switch'] }), qc.invalidateQueries({ queryKey: ['fiat-gateway'] }), qc.invalidateQueries({ queryKey: ['fiat-gateway-admin'] })]);
      setMsg('Saklar tersimpan.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Saklar gagal disimpan.'); }
    finally { setBusy(false); }
  };
  return <section data-testid="fiat-self-switch" aria-label="Saklar Deposit dan WD Fiat QR" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><QrCode size={13}/> DEPOSIT & WD FIAT QR</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Deposit & WD fiat untuk member yang Anda kelola</span>
      <span data-testid="fiat-self-state" className={`text-[11px] font-black ${s.open ? 'text-chart-2' : 'text-chart-3'}`}>{s.open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.open} disabled={busy} onCheckedChange={on => void save({ ...s, open: on })} aria-label="Deposit dan WD fiat"/>
    </label>
    <div className="grid gap-1 border-t border-border pt-2">
      {FIAT_QR_COUNTRIES.map(c => { const on = fiatCountryOpen(s.closed, c.code); return <label key={c.code} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-1 text-xs">
        <span className="min-w-0 truncate"><span aria-hidden="true">{c.flag}</span> {c.country} · {c.code} · {fiatCurrency(c.code).qr}</span>
        <span className={`text-[10px] font-black ${on ? 'text-chart-2' : 'text-chart-3'}`}>{on ? 'BUKA' : 'TUTUP'}</span>
        <Switch checked={on} disabled={busy || !s.open} onCheckedChange={() => void save({ ...s, closed: toggleFiatClosed(s.closed, c.code) })} aria-label={`${c.country} ${c.code}`}/>
      </label>; })}
    </div>
    <p className="mt-2 text-[11px] text-muted-foreground">Tutup: tidak ada pesanan baru. Pesanan yang sedang berjalan tetap bisa diselesaikan.</p>
    {msg && <p role="status" className="mt-1 text-xs">{msg}</p>}
  </section>;
}
