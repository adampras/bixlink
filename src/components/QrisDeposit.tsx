import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { Clock, Copy, ShieldCheck, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SecureReveal } from '@/components/SecureReveal';
import { supabase } from '@/integrations/supabase/client';
import qrisAsset from '@/assets/qris-bixlink-go.png.asset.json';
import { createQrisDeposit, getQrisPay, getQrisRate, submitQrisProof } from '@/lib/qris-deposit.functions';
import { QRIS_PROOF_MAX_BYTES, QRIS_PROOF_TYPES, QRIS_STATUS_LABEL, qrisUsdt, rupiah, type QrisMe } from '@/lib/qris-deposit';

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const TONE: Record<string, string> = { approved: 'text-chart-2', pending: 'text-chart-3', rejected: 'text-destructive', awaiting_proof: 'text-muted-foreground', expired: 'text-muted-foreground' };

/** The member's own company-QRIS state; undefined while loading. Only the network the server names is eligible. */
export function useQrisMe(userId?: string | undefined) {
  return useQuery({ queryKey: ['qris-me', userId], enabled: !!userId, refetchInterval: () => (document.hidden ? false : 20_000), queryFn: async (): Promise<QrisMe | null> => {
    const { data, error } = await supabase.rpc('bix_qris_me');
    if (error) throw error;
    return (data as unknown as QrisMe | null) ?? null;
  } }).data ?? undefined;
}

/** Wallet note for money that is still being checked: shown, never spendable. */
export function QrisPendingStrip({ userId }: { userId?: string | undefined }) {
  const me = useQrisMe(userId);
  if (!me || !(Number(me.pending_usdt) > 0)) return null;
  return <p role="status" data-testid="qris-pending" className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-2xl border border-chart-3/50 bg-chart-3/10 p-3 text-xs">
    <Clock size={14} className="mt-0.5 text-chart-3"/><span><b className="numeric">{Number(me.pending_usdt).toFixed(2)} USDT</b> dari deposit QRIS sedang menunggu verifikasi. Belum bisa dipakai sampai disetujui.</span>
  </p>;
}

/** Wallet → Deposit → QRIS: amount and live estimate, pay to the official QR, upload the receipt, wait for the admin. */
export function QrisDepositPanel({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const me = useQrisMe(userId);
  const rateFn = useServerFn(getQrisRate), createFn = useServerFn(createQrisDeposit), proofFn = useServerFn(submitQrisProof);
  const rate = useQuery({ queryKey: ['qris-rate'], queryFn: () => rateFn(), refetchInterval: 60_000, retry: 1 }).data?.rate;
  const payFn = useServerFn(getQrisPay);
  const pay = useQuery({ queryKey: ['qris-pay', JSON.stringify(me?.pay ?? null)], enabled: !!me?.open, queryFn: () => payFn(), staleTime: 20 * 60_000 }).data;
  const [idr, setIdr] = useState('');
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['qris-me'] }), qc.invalidateQueries({ queryKey: ['my-wallet'] })]);
  const onError = (e: unknown) => setMsg(e instanceof Error && e.message ? e.message : 'Gagal. Coba lagi.');
  const create = useMutation({ mutationFn: (v: number) => createFn({ data: { idr: v } }), onSuccess: async () => { setMsg(''); setIdr(''); await refresh(); }, onError });
  const active = me?.rows.find(r => r.status === 'awaiting_proof');
  const upload = useMutation({ mutationFn: async (f: File) => {
    if (!active) throw new Error('Buat deposit QRIS dulu.');
    const ext = EXT[f.type];
    if (!ext || !(QRIS_PROOF_TYPES as readonly string[]).includes(f.type) || f.size > QRIS_PROOF_MAX_BYTES) throw new Error('Gunakan foto JPG, PNG atau WebP maksimal 5 MB');
    const path = `${userId}/${active.id}.${ext}`;
    const { error } = await supabase.storage.from('bix-qris-proofs').upload(path, f, { contentType: f.type });
    if (error && !/exists/i.test(error.message)) throw new Error('Bukti gagal diunggah. Coba lagi.');
    return proofFn({ data: { id: active.id, path } });
  }, onSuccess: async () => { setMsg('Bukti diterima dan sudah dibaca otomatis. Saldo masuk setelah admin mencocokkan mutasi.'); await refresh(); }, onError });
  const cancel = useMutation({ mutationFn: async () => { if (active) { const { error } = await supabase.rpc('bix_qris_cancel', { p_id: active.id }); if (error) throw error; } }, onSuccess: async () => { setMsg(''); await refresh(); }, onError });

  if (!me) return <p className="mt-4 text-sm text-muted-foreground">Memuat…</p>;
  const n = Math.floor(Number(idr) || 0);
  const est = rate ? qrisUsdt(n, rate) : 0;
  const okAmount = n >= me.min_idr && n <= me.max_idr;
  const busy = create.isPending || upload.isPending || cancel.isPending;
  const lastApproved = me.rows.find(r => r.status === 'approved');
  return <div className="mt-4 grid gap-3" data-testid="qris-deposit">
    {!me.open ? <p role="status" className="rounded-xl border border-chart-3/40 bg-chart-3/10 p-2 text-xs">Deposit QRIS sedang ditutup.</p> : active ? <>
      <div className="rounded-2xl border border-chart-2 bg-chart-2/10 p-3 text-center">
        <div className="text-xs text-muted-foreground">Bayar TEPAT nominal ini ke QRIS atau rekening resmi</div>
        <div className="numeric mt-1 text-2xl font-black text-chart-2">{rupiah(active.amount_idr)}</div>
        <div className="mt-1 text-xs">Anda menerima <b className="numeric">{Number(active.amount_usdt).toFixed(2)} USDT</b> · kurs {rupiah(active.rate_idr)}</div>
      </div>
      {!pay ? <p className="text-center text-xs text-muted-foreground">Memuat QRIS…</p> : <>
        <div className="flex flex-col items-center gap-1">
          {pay.custom && !pay.qrUrl ? <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-xs">Gambar QRIS belum dapat dimuat. Tutup lalu buka lagi halaman ini.</p>
            : <SecureReveal className="rounded-2xl" hint="Tahan untuk melihat QRIS"><img src={pay.custom && pay.qrUrl ? pay.qrUrl : qrisAsset.url} alt={`QRIS resmi ${pay.merchant}`} width={227} height={252} className="h-[252px] w-[227px] rounded-2xl bg-white object-contain"/></SecureReveal>}
          <b className="text-sm">{pay.merchant}</b>{pay.nmid && <span className="text-[11px] text-muted-foreground">NMID {pay.nmid}</span>}
        </div>
        {pay.bankName && pay.bankAccount && <div className="rounded-2xl border border-border p-3 text-xs" data-testid="qris-bank">
          <div className="text-muted-foreground">Atau transfer bank ke rekening resmi</div>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <SecureReveal className="rounded-xl" hint="Tahan untuk melihat rekening"><span className="block p-2"><b className="block">{pay.bankName}</b><b className="numeric block text-base">{pay.bankAccount}</b><span className="block">a.n. {pay.bankHolder}</span></span></SecureReveal>
            <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => { const n = pay.bankAccount; if (n) void navigator.clipboard?.writeText(n).then(() => setMsg('Nomor rekening disalin.'), () => setMsg('Gagal menyalin.')); }}><Copy/> Salin</Button>
          </div>
        </div>}
        <p className="text-xs text-muted-foreground">Pastikan nama penerima <b>{pay.merchant}</b>{pay.bankHolder ? <> atau <b>{pay.bankHolder}</b></> : null}. Setelah bayar, unggah tangkapan layar bukti berhasil dalam 30 menit.</p>
      </>}
      <input ref={fileRef} type="file" accept={QRIS_PROOF_TYPES.join(',')} className="sr-only" aria-label="Bukti transfer" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload.mutate(f); }}/>
      <Button className="w-full rounded-full" disabled={busy} onClick={() => fileRef.current?.click()}><Upload/> {upload.isPending ? 'Membaca bukti…' : 'Unggah bukti transfer'}</Button>
      <Button variant="ghost" size="sm" className="rounded-full" disabled={busy} onClick={() => cancel.mutate()}>Batalkan</Button>
    </> : <>
      <p className="text-sm font-bold">Deposit rupiah lewat QRIS resmi</p>
      <label className="text-xs text-muted-foreground">Nominal rupiah ({rupiah(me.min_idr)} – {rupiah(me.max_idr)})
        <input className="form-input mt-1 w-full" type="number" inputMode="numeric" min={me.min_idr} max={me.max_idr} step="1000" placeholder="contoh 160000" value={idr} onChange={e => setIdr(e.target.value)}/></label>
      <div className="rounded-2xl border border-border p-3 text-xs"><div className="flex justify-between gap-2"><span>Kurs saat ini</span><b className="numeric">{rate ? `${rupiah(rate)} / USDT` : 'memuat…'}</b></div><div className="mt-1 flex justify-between gap-2 border-t border-border pt-1 font-bold"><span>Perkiraan diterima</span><span className="numeric text-chart-2">{est.toFixed(2)} USDT</span></div></div>
      <p className="flex items-start gap-2 rounded-xl border border-chart-2/40 bg-chart-2/10 p-2 text-xs"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-chart-2"/>Kurs dikunci saat deposit dibuat. Bukti dibaca otomatis, lalu saldo masuk setelah admin mencocokkan mutasi. Bukti yang tidak benar ditolak dan tidak menambah saldo.</p>
      <Button className="w-full rounded-full" disabled={busy || !okAmount || !rate || est < 1} onClick={() => create.mutate(n)}>{create.isPending ? 'Menyiapkan…' : 'Lanjut ke QRIS'}</Button>
    </>}
    {msg && <p role="status" className="text-xs text-chart-3">{msg}</p>}
    {lastApproved && <Button asChild variant="outline" className="w-full rounded-full border-chart-3 text-chart-3"><Link to="/stake" search={{ pay: 'bix' }}>Beli BIX lalu staking</Link></Button>}
    {me.rows.length > 0 && <ul className="grid gap-1.5" aria-label="Riwayat deposit QRIS">{me.rows.map(r => <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border p-2 text-xs">
      <span className="min-w-0"><b className="numeric block truncate">{rupiah(r.amount_idr)} → {Number(r.amount_usdt).toFixed(2)} USDT</b><small className="text-muted-foreground">{new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</small></span>
      <b className={`text-[11px] ${TONE[r.status]}`}>{QRIS_STATUS_LABEL[r.status]}</b>
    </li>)}</ul>}
  </div>;
}
