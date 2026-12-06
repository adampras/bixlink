import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Save } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { readStakePromo, type StakePromoAdmin } from '@/lib/stake-promo';

function PromoEditor({ config, onMessage }: { config: StakePromoAdmin; onMessage: (message: string) => void }) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [amounts, setAmounts] = useState(config.amounts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const qc = useQueryClient();
  return <form className="mt-6 space-y-5" onSubmit={async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await supabase.rpc('bix_stake_promo_save', { p_enabled: enabled, p_amounts: amounts, p_expected: config.updatedAt });
      if (response.error) throw response.error;
      const canonical = response.data as unknown as StakePromoAdmin;
      qc.setQueryData(['stake-promo-admin'], canonical);
      await qc.invalidateQueries({ queryKey: ['stake-promo'] });
      onMessage(`Promo staking ${canonical.enabled ? 'dibuka' : 'ditutup'} — nilai hadiah disimpan.`);
    } catch (e) { setError(e instanceof Error ? e.message : (e as { message?: string }).message ?? 'Promo gagal disimpan.'); }
    finally { setBusy(false); }
  }}>
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div><h2 className="flex items-center gap-2 font-display text-xl font-bold"><Gift className="text-chart-3" size={21}/>Promo Join Staking</h2><p className="mt-1 text-xs text-muted-foreground">Khusus jaringan Admin 1 · Dana riil · Setiap staking baru yang sukses</p></div>
      <label className="flex items-center gap-3 text-sm font-bold"><Switch checked={enabled} onCheckedChange={setEnabled} disabled={busy} aria-label="Buka promo staking"/>{enabled ? 'BUKA' : 'TUTUP'}</label>
    </div>
    <div className="divide-y divide-border">
      {config.packages.map(pkg => <div key={pkg.id} className="grid grid-cols-[minmax(0,1fr)_minmax(100px,140px)] items-center gap-3 py-3">
        <div className="min-w-0"><b className="break-words text-sm">{pkg.id}</b><p className="numeric mt-1 text-xs text-muted-foreground">${pkg.price.toLocaleString('en-US')} {!pkg.enabled && '· Paket ditutup'}</p></div>
        <label className="text-xs font-semibold">Hadiah BIX<input className="form-input mt-1 w-full" aria-label={`Promo BIX ${pkg.id}`} type="number" inputMode="decimal" required min="0" step="0.000001" value={amounts[pkg.id] ?? 0} disabled={busy} onChange={e => setAmounts(current => ({ ...current, [pkg.id]: Number(e.target.value) }))}/></label>
      </div>)}
    </div>
    <p className="text-xs text-muted-foreground">0 BIX = tanpa hadiah. Bonus tier lama sudah dihentikan; hadiah yang pernah diterima tetap utuh. Perubahan tidak berlaku surut.</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" disabled={busy} className="w-full sm:w-auto"><Save size={16}/>{busy ? 'Menyimpan…' : 'Simpan promo'}</Button>
  </form>;
}

export function AdminStakePromo({ onMessage }: { onMessage: (message: string) => void }) {
  const query = useQuery({ queryKey: ['stake-promo-admin'], retry: false, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_stake_promo_admin');
    if (error) throw error;
    const config = data as unknown as StakePromoAdmin;
    return { ...config, ...readStakePromo(data) };
  } });
  if (query.isPending) return <p role="status" className="py-6 text-sm text-muted-foreground">Memuat promo…</p>;
  if (query.isError) return <div role="alert" className="py-6 text-sm text-destructive">Promo tidak dapat dimuat.<Button variant="outline" className="ml-3" onClick={() => void query.refetch()}>Coba lagi</Button></div>;
  return <PromoEditor key={query.data.updatedAt} config={query.data} onMessage={onMessage}/>;
}
