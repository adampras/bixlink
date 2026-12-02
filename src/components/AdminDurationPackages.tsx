import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { getEditablePackages, saveDurationPackage } from '@/lib/packages.functions';
import { PACKAGE_DURATIONS } from '@/lib/package-options';
import { apysToDailyMap, cleanDaily, DAILY_MAX, DAILY_MIN, DAILY_STEP, dailyMapToApys } from '@/lib/yield-preset';
import { txFeedback } from '@/components/TxFeedback';

type Row = Awaited<ReturnType<typeof getEditablePackages>>[number];
function Editor({ pkg, index, onSave }: { pkg: Row; index: number; onSave: (m: string) => void }) {
  const [price, setPrice] = useState(Number(pkg.price_usd));
  const [daily, setDaily] = useState(() => apysToDailyMap(pkg.duration_apys));
  const [enabled, setEnabled] = useState(pkg.enabled);
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveDurationPackage);
  const qc = useQueryClient();
  return <form className={`duration-package tier-tone-${index % 8}`} onSubmit={async e => {
    e.preventDefault(); setBusy(true);
    try {
      await save({ data: { id: pkg.id, price, apys: dailyMapToApys(daily), enabled } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['duration-package-editor'] }), qc.invalidateQueries({ queryKey: ['bix-public-config'] }), qc.invalidateQueries({ queryKey: ['bix-public-packages'] })]);
      onSave(`${pkg.id} disimpan — ${enabled ? 'OPEN' : 'CLOSED'}.`); txFeedback.success('Paket disimpan', `${pkg.id} profit harian diperbarui.`);
    } catch (error) { onSave(error instanceof Error ? error.message : 'Could not save package.'); txFeedback.fail('Failed to save package', error); }
    finally { setBusy(false); }
  }}>
    <header className="duration-package-head"><h3 className="text-xl font-bold">{pkg.id}</h3><label className="flex items-center gap-2 text-xs font-bold"><Switch aria-label={`${pkg.id} availability`} checked={enabled} onCheckedChange={setEnabled} disabled={busy}/>{enabled ? 'OPEN' : 'CLOSED'}</label></header>
    <div className="duration-package-body space-y-4">
      <label className="block text-xs font-bold">Package value (USDT)<input aria-label={`${pkg.id} amount`} className="form-input mt-2" type="number" required min="0.01" max="10000000" step="0.01" value={price} onChange={e => setPrice(Number(e.target.value))}/></label>
      <div className="grid grid-cols-2 gap-3">{PACKAGE_DURATIONS.map(d => { const v = daily[String(d)] ?? DAILY_MIN; return <label key={d} className="text-xs font-bold"><span className="flex items-center justify-between gap-1"><span>{d} hari · % / hari</span><em className={`shrink-0 rounded-full border px-1.5 text-[10px] not-italic ${cleanDaily(v) > 0 ? 'border-chart-2 text-chart-2' : 'border-destructive text-destructive'}`}>{cleanDaily(v) > 0 ? 'BUKA' : 'TUTUP'}</em></span><input aria-label={`${pkg.id} ${d}D daily profit`} className="form-input mt-1" type="number" min={DAILY_MIN} max={DAILY_MAX} step={DAILY_STEP} required value={v} onChange={e => setDaily(c => ({ ...c, [String(d)]: Number(e.target.value) }))} onBlur={() => setDaily(c => ({ ...c, [String(d)]: cleanDaily(v) }))}/><span className="mt-1 block font-normal text-muted-foreground">{cleanDaily(v) > 0 ? `≈ $${(price * cleanDaily(v) / 100).toFixed(2)} / hari` : 'Durasi ditutup'}</span></label>; })}</div>
      <Button className="duration-stake w-full" type="submit" disabled={busy}><Save size={16}/>{busy ? 'Saving…' : 'Save package'}</Button>
    </div>
  </form>;
}
export function AdminDurationPackages({ onMessage }: { onMessage: (m: string) => void }) {
  const load = useServerFn(getEditablePackages);
  const query = useQuery({ queryKey: ['duration-package-editor'], queryFn: () => load() });
  return <section className="mt-8"><h2 className="font-display text-2xl font-bold">Paket staking</h2><p className="mt-2 text-sm text-muted-foreground">Isi profit harian flat per durasi: 0%–1,2% per hari (kelipatan 0,05%). Isi 0 untuk menutup durasi itu — member tidak bisa memilihnya untuk staking baru. Member melihat angka yang sama. Perubahan hanya berlaku untuk staking baru.</p>
    {query.isPending ? <p className="mt-6">Loading packages…</p> : query.isError ? <div role="alert" className="mt-6 text-destructive">Could not load packages.<Button variant="outline" className="ml-3" onClick={() => query.refetch()}>Retry</Button></div> : <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{query.data.map((pkg, i) => <Editor key={`${pkg.id}:${JSON.stringify(pkg.duration_apys)}:${pkg.enabled}:${pkg.price_usd}`} pkg={pkg} index={i} onSave={onMessage}/>)}</div>}
  </section>;
}