import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, QrCode, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { listQrisQueue } from '@/lib/qris-deposit.functions';
import { QRIS_VERDICT_LABEL, rupiah, type QrisPay } from '@/lib/qris-deposit';
import { QrisPayEditor } from '@/components/QrisPayEditor';

type State = { open: boolean; pending: number; wd_open?: boolean; wd_pending?: number; pay?: QrisPay | null };
type Filter = 'pending' | 'approved' | 'rejected';
const BADGE = { match: 'border-chart-2 text-chart-2', check: 'border-chart-3 text-chart-3', duplicate: 'border-destructive text-destructive' } as const;

/** Admin panel: open/close the company QRIS deposit and decide each receipt after checking the bank statement. The database checks the admin role. */
export function QrisDepositAdmin() {
  const { user } = useMember();
  const qc = useQueryClient();
  const queueFn = useServerFn(listQrisQueue);
  const [filter, setFilter] = useState<Filter>('pending');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const state = useQuery({ queryKey: ['qris-admin', user?.id], enabled: !!user, retry: false, queryFn: async (): Promise<State | null> => {
    const { data, error } = await supabase.rpc('bix_qris_admin_state');
    if (error) throw error;
    return (data as unknown as State | null) ?? null;
  } });
  const queue = useQuery({ queryKey: ['qris-queue', user?.id, filter], enabled: !!state.data, refetchInterval: () => (document.hidden ? false : 20_000), queryFn: () => queueFn({ data: { status: filter } }) });
  const s = state.data;
  if (state.isError) return <section className="rounded-2xl border border-border bg-card p-3"><p role="alert" className="text-sm">Deposit QRIS belum dapat dimuat.</p><Button variant="outline" size="sm" className="mt-2" onClick={() => void state.refetch()}>Coba lagi</Button></section>;
  if (!s) return null;
  const run = async (key: string, work: () => PromiseLike<{ error: { message: string } | null }>, done: string) => {
    if (busy) return;
    setBusy(key); setMsg('');
    try { const { error } = await work(); if (error) throw new Error(error.message); setMsg(done); await Promise.all([qc.invalidateQueries({ queryKey: ['qris-admin'] }), qc.invalidateQueries({ queryKey: ['qris-queue'] }), qc.invalidateQueries({ queryKey: ['admin-pending-deposits'] })]); }
    catch (e) { setMsg(e instanceof Error && e.message ? e.message : 'Gagal disimpan.'); }
    finally { setBusy(''); }
  };
  const rows = queue.data ?? [];
  return <section data-testid="qris-admin" aria-label="Deposit QRIS" className="rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><QrCode size={13}/> DEPOSIT QRIS · {s.pay?.merchant ?? 'bixlink go'}</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Deposit rupiah lewat QRIS resmi</span>
      <span data-testid="qris-admin-state" className={`text-[11px] font-black ${s.open ? 'text-chart-2' : 'text-chart-3'}`}>{s.open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.open} disabled={!!busy} onCheckedChange={on => void run('switch', () => supabase.rpc('bix_qris_admin_set', { p_open: on }), 'Saklar tersimpan.')} aria-label="Deposit QRIS"/>
    </label>
    <label className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-border py-2 text-sm">
      <span className="min-w-0 font-bold">WD rupiah ke rekening member{s.wd_pending ? ` · ${s.wd_pending} menunggu` : ''}</span>
      <span data-testid="idr-wd-state" className={`text-[11px] font-black ${s.wd_open ? 'text-chart-2' : 'text-chart-3'}`}>{s.wd_open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.wd_open === true} disabled={!!busy} onCheckedChange={on => void run('wd-switch', () => supabase.rpc('bix_qris_admin_set_wd', { p_open: on }), 'Saklar tersimpan.')} aria-label="WD rupiah"/>
    </label>
    <p className="mb-2 text-[11px] text-muted-foreground">Pengajuan WD rupiah muncul di Persetujuan Transaksi bertanda IDR-BANK. Transfer dulu ke rekening member, lalu tekan Selesai transfer.</p>
    {s.pay && <QrisPayEditor key={JSON.stringify(s.pay)} pay={s.pay}/>}
    <p className="mt-3 text-[11px] text-muted-foreground">Cocokkan setiap bukti dengan mutasi rekening sebelum menyetujui. Setujui = USDT langsung masuk saldo member. Tolak = tidak ada saldo yang masuk.</p>
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Status">{(['pending', 'approved', 'rejected'] as const).map(f => <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} className="rounded-full" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'pending' ? `Menunggu (${s.pending})` : f === 'approved' ? 'Disetujui' : 'Ditolak'}</Button>)}</div>
    {msg && <p role="status" className="mt-2 text-xs">{msg}</p>}
    <ul className="mt-3 grid gap-2">{rows.map(r => <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl border border-border bg-card p-3 text-xs">
      {r.proof_url ? <a href={r.proof_url} target="_blank" rel="noreferrer" aria-label="Buka bukti transfer"><img src={r.proof_url} alt="Bukti transfer" loading="lazy" className="h-24 w-16 rounded-lg border border-border object-cover"/></a> : <span className="grid h-24 w-16 place-items-center rounded-lg border border-border text-[10px] text-muted-foreground">Tanpa bukti</span>}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><b className="truncate">{r.username ?? '—'} · {r.code ?? ''}</b>{r.ai_verdict && <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${BADGE[r.ai_verdict]}`}>{QRIS_VERDICT_LABEL[r.ai_verdict]}</span>}</div>
        <div className="numeric mt-1 text-sm font-black">{rupiah(r.amount_idr)} → {Number(r.amount_usdt).toFixed(2)} USDT</div>
        <div className="text-muted-foreground">Kurs {rupiah(r.rate_idr)} · {new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</div>
        <div className="mt-1 break-words text-muted-foreground">Terbaca: {r.ai_data?.amount_idr ? rupiah(r.ai_data.amount_idr) : 'nominal tidak terbaca'} · {r.ai_data?.merchant ?? 'penerima tidak terbaca'} · Ref {r.reference ?? '—'}{r.ai_data?.paid_at ? ` · ${r.ai_data.paid_at}` : ''}</div>
        {r.status === 'pending' && <div className="mt-2 grid grid-cols-2 gap-2">
          <Button size="sm" className="rounded-full" disabled={!!busy} onClick={() => void run(r.id, () => supabase.rpc('bix_qris_decide', { p_id: r.id, p_approve: true }), 'Disetujui. USDT masuk ke saldo member.')}><Check/> Setujui</Button>
          <Button size="sm" variant="outline" className="rounded-full" disabled={!!busy} onClick={() => void run(r.id, () => supabase.rpc('bix_qris_decide', { p_id: r.id, p_approve: false }), 'Ditolak. Tidak ada saldo yang masuk.')}><X/> Tolak</Button>
        </div>}
      </div>
    </li>)}{!rows.length && !queue.isLoading && <li className="text-sm text-muted-foreground">Tidak ada deposit QRIS.</li>}</ul>
  </section>;
}
