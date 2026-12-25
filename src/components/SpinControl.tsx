import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FerrisWheel, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateTime } from '@/lib/bixlink';
import { expectedPrize } from '@/lib/spin';

type State = { enabled: boolean; owner2_open: boolean; budget_bix: number; used_bix: number; vbix_cost: number; vbix_daily_max: number; segments: { bix: number; w: number }[]; tiers: { min: number; spins: number }[]; updated_at: string; plays: number; plays_today: number; vbix_spent: number };
type Row = { a: string; b: string };
const KEY = ['spin-control'];
const num = (v: string) => Number(v.replace(',', '.'));

/** BIX SPIN owner controls. Only Owner 1 gets a state (bix_spin_admin_state); bix_spin_admin_set validates and enforces everything, so this renders nothing otherwise. */
export function SpinControl() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [budget, setBudget] = useState(''); const [cost, setCost] = useState(''); const [max, setMax] = useState('');
  const [segs, setSegs] = useState<Row[]>([]); const [tiers, setTiers] = useState<Row[]>([]);
  const q = useQuery({ queryKey: KEY, retry: false, queryFn: async () => { const { data, error } = await supabase.rpc('bix_spin_admin_state'); if (error) throw error; return data as unknown as State | null; } });
  const s = q.data;
  useEffect(() => {
    if (!s) return;
    setBudget(String(s.budget_bix)); setCost(String(s.vbix_cost)); setMax(String(s.vbix_daily_max));
    setSegs(s.segments.map(x => ({ a: String(x.bix), b: String(x.w) }))); setTiers(s.tiers.map(x => ({ a: String(x.min), b: String(x.spins) })));
  }, [s]);
  if (!s) return null;
  const send = async (p: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true); setMsg(''); setErr('');
    const { data, error } = await supabase.rpc('bix_spin_admin_set', { p: p as Json });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    qc.setQueryData(KEY, data as unknown as State); setMsg('Tersimpan.');
  };
  const flip = (field: 'enabled' | 'owner2_open', on: boolean) => {
    const text = field === 'enabled' ? (on ? 'Buka BIX SPIN? Hadiah BIX mulai dibagikan dari kuota.' : 'Tutup BIX SPIN untuk semua member?') : (on ? 'Buka BIX SPIN untuk Admin 2 dan jaringannya?' : 'Tutup BIX SPIN untuk Admin 2 dan jaringannya?');
    if (window.confirm(text)) void send({ [field]: on });
  };
  const rows = segs.map(r => ({ bix: num(r.a), w: num(r.b) }));
  const valid = rows.every(r => Number.isFinite(r.bix) && Number.isFinite(r.w) && r.bix >= 0 && r.bix <= 1000 && r.w >= 0);
  const total = rows.reduce((a, r) => a + (Number.isFinite(r.w) ? r.w : 0), 0);
  const save = () => void send({ budget_bix: num(budget), vbix_cost: num(cost), vbix_daily_max: Math.trunc(num(max)), segments: rows, tiers: tiers.map(r => ({ min: num(r.a), spins: Math.trunc(num(r.b)) })) });
  const edit = (set: typeof setSegs, i: number, k: 'a' | 'b', v: string) => set(list => list.map((r, n) => n === i ? { ...r, [k]: v } : r));
  const left = Math.max(0, s.budget_bix - s.used_bix);
  return <section data-testid="spin-control" aria-label="Pengaturan BIX SPIN" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><FerrisWheel size={13} className="shrink-0"/> BIX SPIN</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">BIX SPIN · Admin 1 dan jaringannya</span>
      <span data-testid="spin-enabled-state" className={`text-[11px] font-black ${s.enabled ? 'text-chart-2' : 'text-chart-3'}`}>{s.enabled ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.enabled} disabled={busy} onCheckedChange={on => flip('enabled', on)} aria-label="Buka atau tutup BIX SPIN"/>
    </label>
    <label className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-border py-2 text-sm">
      <span className="min-w-0 font-bold">Akses Admin 2 dan jaringannya</span>
      <span data-testid="spin-owner2-state" className={`text-[11px] font-black ${s.owner2_open ? 'text-chart-2' : 'text-chart-3'}`}>{s.owner2_open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.owner2_open} disabled={busy} onCheckedChange={on => flip('owner2_open', on)} aria-label="BIX SPIN untuk jaringan Admin 2"/>
    </label>
    <dl className="grid grid-cols-2 gap-2 border-t border-border py-2 text-xs sm:grid-cols-4">
      <div><dt className="text-muted-foreground">Sisa kuota</dt><dd className="font-black tabular-nums">{left.toLocaleString('id-ID')} BIX</dd></div>
      <div><dt className="text-muted-foreground">Hadiah keluar</dt><dd className="font-black tabular-nums">{Number(s.used_bix).toLocaleString('id-ID')} BIX</dd></div>
      <div><dt className="text-muted-foreground">Putaran hari ini / total</dt><dd className="font-black tabular-nums">{s.plays_today} / {s.plays}</dd></div>
      <div><dt className="text-muted-foreground">BIXP terpakai</dt><dd className="font-black tabular-nums">{Number(s.vbix_spent).toLocaleString('id-ID')}</dd></div>
    </dl>
    <div className="grid grid-cols-1 gap-2 border-t border-border pt-3 sm:grid-cols-3">
      <label className="text-xs font-bold">Kuota total hadiah (BIX)<Input className="mt-1" inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value)}/></label>
      <label className="text-xs font-bold">Biaya 1 putaran (BIXP)<Input className="mt-1" inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)}/></label>
      <label className="text-xs font-bold">Batas putaran BIXP / hari<Input className="mt-1" inputMode="numeric" value={max} onChange={e => setMax(e.target.value)}/></label>
    </div>
    <div className="mt-3 grid gap-4 sm:grid-cols-2">
      <fieldset><legend className="text-xs font-black">Hadiah roda (BIX · bobot peluang)</legend>
        {segs.map((r, i) => <div key={i} className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem_auto] items-center gap-1.5">
          <Input aria-label={`Hadiah ${i + 1} BIX`} inputMode="decimal" value={r.a} onChange={e => edit(setSegs, i, 'a', e.target.value)}/>
          <Input aria-label={`Bobot hadiah ${i + 1}`} inputMode="numeric" value={r.b} onChange={e => edit(setSegs, i, 'b', e.target.value)}/>
          <span className="text-right text-[11px] tabular-nums text-muted-foreground">{total > 0 && Number.isFinite(num(r.b)) ? (num(r.b) * 100 / total).toFixed(2) : '0'}%</span>
          <button type="button" aria-label={`Hapus hadiah ${i + 1}`} disabled={segs.length <= 4} className="p-1 text-muted-foreground disabled:opacity-30" onClick={() => setSegs(l => l.filter((_, n) => n !== i))}><Trash2 size={14}/></button>
        </div>)}
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={segs.length >= 12} onClick={() => setSegs(l => [...l, { a: '0', b: '0' }])}><Plus size={13}/> Hadiah</Button>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Rata-rata hadiah per putaran: <b className="text-foreground">{valid ? expectedPrize(rows).toFixed(2) : '-'} BIX</b>. Hadiah 0–1000 BIX, 4–12 kotak.</p>
      </fieldset>
      <fieldset><legend className="text-xs font-black">Jatah gratis (staking aktif dari $ · putaran/hari)</legend>
        {tiers.map((r, i) => <div key={i} className="mt-1.5 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
          <Input aria-label={`Tingkat ${i + 1} minimal staking`} inputMode="decimal" value={r.a} onChange={e => edit(setTiers, i, 'a', e.target.value)}/>
          <Input aria-label={`Tingkat ${i + 1} putaran per hari`} inputMode="numeric" value={r.b} onChange={e => edit(setTiers, i, 'b', e.target.value)}/>
          <button type="button" aria-label={`Hapus tingkat ${i + 1}`} disabled={tiers.length <= 1} className="p-1 text-muted-foreground disabled:opacity-30" onClick={() => setTiers(l => l.filter((_, n) => n !== i))}><Trash2 size={14}/></button>
        </div>)}
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={tiers.length >= 10} onClick={() => setTiers(l => [...l, { a: '0', b: '1' }])}><Plus size={13}/> Tingkat</Button>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Baris $0 adalah member free. Jatah reset setiap 00.00 UTC+8.</p>
      </fieldset>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3"><Button type="button" disabled={busy || !valid} onClick={save}>Simpan pengaturan SPIN</Button><span className="text-[11px] text-muted-foreground">Terakhir diubah {dateTime(s.updated_at)}</span></div>
    {msg && <p role="status" className="mt-1 text-xs text-chart-2">{msg}</p>}
    {err && <p role="alert" className="mt-1 text-xs text-destructive">{err}</p>}
  </section>;
}
