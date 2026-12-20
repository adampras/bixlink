import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { ladder, parseCustomPrices, type PricePlanConfig } from '@/lib/price-plan';

type Cfg = PricePlanConfig & { enabled: boolean; start_at: string; owner2_open: boolean };
type Wl = { user_id: string; code: string | null; name: string | null };
type Admin = { config: Cfg; state: { stage: number; last_stage: number; price: number; next_price: number | null; next_at: string | null }; base: number; whitelist: Wl[] };

/** Owner 1: scheduled monthly BIX reference price, Admin 2 network switch and chosen accounts. */
export function AdminPricePlan({ onMessage }: { onMessage: (m: string) => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Admin | null>(null);
  const [f, setF] = useState({ enabled: true, mode: 'step' as 'step' | 'custom', start: '0.5', step: '0.1', target: '1.7', custom: '', owner2: false });
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false);
  const apply = (x: unknown) => { const a = x as Admin; setD(a); const c = a.config; setF({ enabled: c.enabled, mode: c.mode, start: String(c.start_price), step: String(c.step_usd), target: String(c.target_usd), custom: (c.custom_prices ?? []).join(', '), owner2: c.owner2_open }); };
  useEffect(() => { supabase.rpc('bix_price_plan_admin' as never).then(({ data, error }) => error ? onMessage(error.message) : apply(data)); }, []);
  const custom = parseCustomPrices(f.custom);
  const draft: PricePlanConfig = { mode: f.mode, start_price: Number(f.start), step_usd: Number(f.step), target_usd: Number(f.target), custom_prices: custom ?? [] };
  const valid = f.mode === 'custom' ? !!custom : draft.start_price >= 0.01 && draft.step_usd >= 0.01 && draft.target_usd >= draft.start_price;
  const steps = valid ? ladder(draft) : [];
  const save = async (restart: boolean) => {
    if (!valid) return onMessage('Periksa kembali angka pola harga.');
    setBusy(true);
    const { data, error } = await supabase.rpc('bix_price_plan_save' as never, { p_enabled: f.enabled, p_mode: f.mode, p_start_price: draft.start_price, p_step: draft.step_usd, p_target: draft.target_usd, p_custom: custom ?? [], p_owner2_open: f.owner2, p_restart: restart } as never);
    setBusy(false); if (error) return onMessage(error.message);
    apply(data); qc.invalidateQueries({ queryKey: ['bix-price-me'] }); qc.invalidateQueries({ queryKey: ['bix-public-config'] });
    onMessage(restart ? 'Jadwal harga dimulai ulang dari Tahap 1 hari ini.' : 'Jadwal harga BIX tersimpan.');
  };
  const setId = async (v: string, on: boolean) => {
    if (!v.trim()) return; setBusy(true);
    const { data, error } = await supabase.rpc('bix_price_plan_id_set' as never, { p_query: v, p_on: on } as never);
    setBusy(false); if (error) return onMessage(error.message); apply(data); setQ(''); onMessage(on ? 'Akun dan jaringannya kini mengikuti jadwal harga.' : 'Akun dicabut dari jadwal harga.');
  };
  const pill = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-bold ${on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`;
  const date = (s: string | null) => s ? new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Makassar' }) : '—';

  return <div className="space-y-5 text-sm">
    <div>
      <h3 className="font-display text-lg font-bold">Jadwal kenaikan harga BIX</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Harga acuan internal naik sekali sebulan. Jadwal saat ini: $0.50 + $0.10 per bulan selama 12 bulan hingga $1.70. Harga $5 saat DEX hanya wacana opsional pengembang, bukan janji harga atau listing. Berlaku untuk Admin 1 dan jaringannya. Dipakai saat nilai dolar diubah menjadi BIX: bagian BIX dari profit staking, pembayaran BIX paket hybrid, dan bagian BIX dari bonus jaringan. Swap, tarik profit booster ke USDT dan buyback tetap memakai harga dasar. Ini acuan buku besar, bukan harga pasar.</p>
    </div>
    {d && <div className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 text-xs sm:grid-cols-4">
      <div><span className="block text-muted-foreground">Tahap sekarang</span><b>{d.state.stage + 1} dari {d.state.last_stage + 1}</b></div>
      <div><span className="block text-muted-foreground">Harga sekarang</span><b>${Number(d.state.price).toFixed(2)}</b></div>
      <div><span className="block text-muted-foreground">Naik berikutnya</span><b>{d.state.next_price ? `$${Number(d.state.next_price).toFixed(2)} · ${date(d.state.next_at)}` : 'Tahap akhir'}</b></div>
      <div><span className="block text-muted-foreground">Harga dasar (di luar jadwal)</span><b>${Number(d.base).toFixed(2)}</b></div>
    </div>}
    <label className="flex items-center gap-2"><input type="checkbox" checked={f.enabled} onChange={e => setF({ ...f, enabled: e.target.checked })}/><span><b>Jadwal harga aktif</b> — bila dimatikan, semua akun kembali ke harga dasar.</span></label>
    <p className="rounded-lg border border-border p-3 text-xs leading-5 text-muted-foreground"><b className="text-foreground">Admin 2 dan jaringannya</b> memakai harga yang diatur Admin 2 di panelnya sendiri (tab Market). Jadwal ini dan daftar akun pilihan di bawah tidak berlaku untuk akun di jaringan Admin 2.</p>
    <div>
      <p className="mb-2 text-xs font-bold text-muted-foreground">POLA KENAIKAN</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={pill(f.mode === 'step')} onClick={() => setF({ ...f, mode: 'step' })}>Naik tetap per bulan</button><button type="button" className={pill(f.mode === 'custom')} onClick={() => setF({ ...f, mode: 'custom' })}>Pola nominal sendiri</button></div>
      {f.mode === 'step' ? <div className="mt-3 grid grid-cols-3 gap-2">
        {([['Harga awal ($)', 'start'], ['Naik per bulan ($)', 'step'], ['Target ($)', 'target']] as const).map(([label, key]) => <label key={key} className="text-xs text-muted-foreground">{label}<input className="form-input mt-1 w-full" type="number" min="0.01" step="0.01" value={f[key]} onChange={e => setF({ ...f, [key]: e.target.value })}/></label>)}
      </div> : <label className="mt-3 block text-xs text-muted-foreground">Harga tiap bulan, urut dari Tahap 1, dipisah koma
        <textarea className="form-input mt-1 w-full" rows={3} placeholder="0.5, 0.65, 0.85, 1.2, 1.75, 2.5, 3.5, 5" value={f.custom} onChange={e => setF({ ...f, custom: e.target.value })}/></label>}
      {valid ? <p className="mt-2 text-xs text-muted-foreground">{steps.length} tahap · mencapai ${steps[steps.length - 1]?.toFixed(2)} setelah {steps.length - 1} bulan · {steps.slice(0, 8).map(p => `$${p.toFixed(2)}`).join(' → ')}{steps.length > 8 ? ' → …' : ''}</p> : <p role="alert" className="mt-2 text-xs text-destructive">Angka pola belum benar (tiap harga 0.01–1000).</p>}
    </div>
    <div className="flex flex-wrap gap-2"><Button disabled={busy || !valid} onClick={() => void save(false)}>Simpan jadwal</Button><Button variant="outline" disabled={busy || !valid} onClick={() => { if (window.confirm('Mulai ulang dari Tahap 1 hari ini? Harga kembali ke harga awal pola.')) void save(true); }}>Simpan & mulai ulang dari hari ini</Button></div>
    <div className="border-t border-border pt-4">
      <p className="text-xs font-bold text-muted-foreground">AKUN PILIHAN (BESERTA JARINGANNYA)</p>
      <p className="mt-1 text-xs text-muted-foreground">Untuk akun di jaringan Admin 2 yang tetap Anda ikutkan walau saklar di atas tertutup.</p>
      <div className="mt-2 flex gap-2"><input className="form-input min-w-0 flex-1" aria-label="ID atau username akun pilihan" placeholder="BIX-123456 atau username" value={q} onChange={e => setQ(e.target.value)}/><Button disabled={busy || !q.trim()} onClick={() => void setId(q, true)}>Tambah</Button></div>
      <ul className="mt-3 space-y-2">{(d?.whitelist ?? []).map(w => <li key={w.user_id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"><span className="min-w-0 truncate"><b>{w.code ?? 'ID'}</b> · {w.name ?? '—'}</span><Button size="sm" variant="outline" disabled={busy} onClick={() => void setId(w.user_id, false)}>Cabut</Button></li>)}{d && !d.whitelist.length && <li className="text-xs text-muted-foreground">Belum ada akun pilihan.</li>}</ul>
    </div>
  </div>;
}
