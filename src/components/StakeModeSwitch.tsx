import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { number } from '@/lib/bixlink';
import { MODE_LABEL, STAKE_MODES, type StakeMode } from '@/lib/stake-modes';

type Net = Record<StakeMode, boolean>;
type State = { role: 'owner1' | 'owner2'; owner1?: Net; owner2: Net; owner2_delegated: boolean; supply: number; sold: number };
type Target = 'owner1' | 'owner2' | 'delegate';

/**
 * The three staking methods per admin network. The database decides who may flip which switch (bix_stake_modes_set):
 * Admin 1 switches both networks and the delegation; Admin 2 sees its own three switches only after Admin 1 opens it.
 */
export function StakeModeSwitch() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [supply, setSupply] = useState('');
  const q = useQuery({
    queryKey: ['stake-mode-switch'], retry: false,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_stake_modes_state'); if (error) throw error; return data as unknown as State; },
  });
  const s = q.data;
  useEffect(() => { if (s) setSupply(String(Number(s.supply))); }, [s]);
  if (!s || (s.role === 'owner2' && !s.owner2_delegated)) return null;
  const done = async (data: unknown) => { qc.setQueryData(['stake-mode-switch'], data as State); await qc.invalidateQueries({ queryKey: ['stake-modes'] }); setMsg('Tersimpan.'); };
  const run = async (task: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setMsg('');
    try { await done(await task()); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal menyimpan'); await qc.invalidateQueries({ queryKey: ['stake-mode-switch'] }); }
    finally { setBusy(false); }
  };
  const flip = (target: Target, mode: StakeMode, on: boolean) => run(async () => {
    const { data, error } = await supabase.rpc('bix_stake_modes_set', { p_target: target, p_mode: mode, p_on: on });
    if (error) throw new Error(error.message);
    return data;
  });
  const group = (target: 'owner1' | 'owner2', title: string, net: Net) => <div key={target} className="py-2">
    <p className="text-xs font-black text-foreground">{title}</p>
    {STAKE_MODES.map(m => <label key={m} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-1.5 text-sm">
      <span className="min-w-0">{MODE_LABEL[m]}{m === 'bix' && <span className="block text-[11px] text-muted-foreground">Beli BIX dengan USDT lalu staking BIX</span>}</span>
      <span className={`text-[11px] font-black ${net[m] ? 'text-chart-2' : 'text-muted-foreground'}`}>{net[m] ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={net[m]} disabled={busy} onCheckedChange={v => flip(target, m, v)} aria-label={`${title} · ${MODE_LABEL[m]}`}/>
    </label>)}
  </div>;
  const left = Math.max(0, Number(s.supply) - Number(s.sold));
  return <section data-testid="stake-mode-switch" aria-label="Saklar metode staking" className="rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Layers size={13} className="shrink-0"/> SAKLAR METODE STAKING</p>
    <div className="mt-1 divide-y divide-border/60">
      {s.role === 'owner1' && s.owner1 && group('owner1', 'Jaringan Admin 1', s.owner1)}
      {group('owner2', s.role === 'owner1' ? 'Jaringan Admin 2' : 'Jaringan Anda', s.owner2)}
      {s.role === 'owner1' && <label className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
        <span className="min-w-0 font-bold">Admin 2 boleh mengatur jaringannya sendiri</span>
        <span className={`text-[11px] font-black ${s.owner2_delegated ? 'text-chart-2' : 'text-muted-foreground'}`}>{s.owner2_delegated ? 'Buka' : 'Tutup'}</span>
        <Switch checked={s.owner2_delegated} disabled={busy} onCheckedChange={v => flip('delegate', 'usdt', v)} aria-label="Admin 2 boleh mengatur metode staking jaringannya sendiri"/>
      </label>}
      {s.role === 'owner1' && <div className="py-2 text-sm">
        <p className="font-bold">Suplai BIX jaringan Admin 2</p>
        <p className="numeric text-[11px] text-muted-foreground">Terjual {number(Number(s.sold), { maximumFractionDigits: 2 })} BIX · sisa {number(left, { maximumFractionDigits: 2 })} BIX</p>
        {s.role === 'owner1' ? <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <input className="form-input numeric w-full" type="number" min="0" max="21000000" step="1" value={supply} disabled={busy} onChange={e => setSupply(e.target.value)} aria-label="Suplai BIX jaringan Admin 2"/>
          <Button size="sm" variant="outline" className="shrink-0 rounded-full" disabled={busy || !(Number(supply) >= 0) || Number(supply) === Number(s.supply)} onClick={() => run(async () => {
            const { data, error } = await supabase.rpc('bix_stake_supply_set', { p_bix: Number(supply) });
            if (error) throw new Error(error.message);
            return data;
          })}>Simpan</Button>
        </div> : <p className="numeric text-[11px] text-muted-foreground">Suplai {number(Number(s.supply), { maximumFractionDigits: 2 })} BIX · diatur Admin 1</p>}
      </div>}
    </div>
    {s.role === 'owner1' && <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Metode yang ditutup tidak tampil di menu Staking dan ditolak server. Staking yang sudah berjalan tidak terpengaruh. 100% BIX: member membeli BIX dengan USDT riil di harga acuan, lalu men-staking BIX itu; nilai paket, omzet, bonus dan pembagian profit tetap mengikuti aturan staking.</p>}
    {msg && <p role="status" className="mt-1 text-xs text-primary">{msg}</p>}
  </section>;
}
