import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ImageUp, Landmark, RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import qrisAsset from '@/assets/qris-bixlink-go.png.asset.json';
import { getQrisPay, saveQrisPay } from '@/lib/qris-deposit.functions';
import { QRIS_PAY_IMAGE_MAX_BYTES, QRIS_PROOF_TYPES, type QrisPay } from '@/lib/qris-deposit';

type Mime = (typeof QRIS_PROOF_TYPES)[number];
type Picked = { mime: Mime; base64: string; preview: string };

/** Admin: swap the QRIS image, merchant and bank account members pay to. The server checks the admin role and every field. */
export function QrisPayEditor({ pay }: { pay: QrisPay }) {
  const qc = useQueryClient();
  const load = useServerFn(getQrisPay), save = useServerFn(saveQrisPay);
  const current = useQuery({ queryKey: ['qris-pay'], queryFn: () => load(), staleTime: 20 * 60_000 }).data;
  const [merchant, setMerchant] = useState(pay.merchant);
  const [nmid, setNmid] = useState(pay.nmid);
  const [bank, setBank] = useState(pay.bank_name ?? '');
  const [account, setAccount] = useState(pay.bank_account ?? '');
  const [holder, setHolder] = useState(pay.bank_holder ?? '');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [reset, setReset] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = (f: File) => {
    if (!(QRIS_PROOF_TYPES as readonly string[]).includes(f.type) || f.size > QRIS_PAY_IMAGE_MAX_BYTES) { setMsg('Gunakan gambar JPG, PNG atau WebP maksimal 2 MB'); return; }
    const reader = new FileReader();
    reader.onload = () => { const url = String(reader.result); setPicked({ mime: f.type as Mime, base64: url.slice(url.indexOf(',') + 1), preview: url }); setReset(false); setMsg(''); };
    reader.readAsDataURL(f);
  };
  const submit = useMutation({
    mutationFn: () => save({ data: { merchant, nmid, bank, account, holder, qr: picked ? 'new' : reset ? 'default' : 'keep', ...(picked ? { image: { mime: picked.mime, base64: picked.base64 } } : {}) } }),
    onSuccess: async () => { setPicked(null); setReset(false); setMsg('Tersimpan. Member langsung melihat data baru.'); await Promise.all([qc.invalidateQueries({ queryKey: ['qris-pay'] }), qc.invalidateQueries({ queryKey: ['qris-admin'] }), qc.invalidateQueries({ queryKey: ['qris-me'] })]); },
    onError: (e: unknown) => setMsg(e instanceof Error && e.message ? e.message : 'Gagal disimpan.'),
  });
  const shown = picked?.preview ?? (reset || !pay.qr_path ? qrisAsset.url : current?.qrUrl ?? null);
  const field = 'form-input mt-1 w-full';
  return <section data-testid="qris-pay-editor" aria-label="QRIS dan rekening bank" className="mt-3 rounded-2xl border border-border bg-card p-3">
    <p className="text-[10px] font-black tracking-widest text-muted-foreground">GANTI QRIS & REKENING BANK</p>
    <p className="mt-1 text-[11px] text-muted-foreground">Data ini yang dilihat member saat deposit. Bisa diganti kapan saja; deposit yang sedang berjalan ikut memakai data terbaru.</p>
    <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-3">
      {shown ? <img src={shown} alt="QRIS yang dipakai" className="h-32 w-28 rounded-xl border border-border bg-white object-contain"/> : <span className="grid h-32 w-28 place-items-center rounded-xl border border-border text-center text-[10px] text-muted-foreground">Memuat gambar…</span>}
      <div className="grid min-w-0 content-start gap-2">
        <input ref={fileRef} type="file" accept={QRIS_PROOF_TYPES.join(',')} className="sr-only" aria-label="Gambar QRIS baru" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }}/>
        <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => fileRef.current?.click()}><ImageUp/> Ganti gambar QRIS</Button>
        {(pay.qr_path || picked) && <Button type="button" size="sm" variant="ghost" className="rounded-full" onClick={() => { setPicked(null); setReset(true); }}><RotateCcw/> Pakai QRIS bawaan</Button>}
        <span className="text-[11px] text-muted-foreground">{picked ? 'Gambar baru siap disimpan.' : reset ? 'Kembali ke QRIS bawaan setelah disimpan.' : pay.qr_path ? 'Memakai gambar yang Anda unggah.' : 'Memakai QRIS bawaan bixlink go.'}</span>
      </div>
    </div>
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <label className="text-xs text-muted-foreground">Nama merchant di QRIS<input className={field} maxLength={40} value={merchant} onChange={e => setMerchant(e.target.value)}/></label>
      <label className="text-xs text-muted-foreground">NMID<input className={field} maxLength={30} value={nmid} onChange={e => setNmid(e.target.value)}/></label>
    </div>
    <p className="mt-4 flex items-center gap-2 text-xs font-bold"><Landmark size={14}/> Rekening bank (boleh dikosongkan)</p>
    <div className="mt-1 grid gap-2 sm:grid-cols-3">
      <label className="text-xs text-muted-foreground">Nama bank<input className={field} maxLength={40} placeholder="contoh BCA" value={bank} onChange={e => setBank(e.target.value)}/></label>
      <label className="text-xs text-muted-foreground">Nomor rekening<input className={field} maxLength={40} inputMode="numeric" value={account} onChange={e => setAccount(e.target.value)}/></label>
      <label className="text-xs text-muted-foreground">Atas nama<input className={field} maxLength={60} value={holder} onChange={e => setHolder(e.target.value)}/></label>
    </div>
    <Button className="mt-3 w-full rounded-full" disabled={submit.isPending} onClick={() => submit.mutate()}><Save/> {submit.isPending ? 'Menyimpan…' : 'Simpan QRIS & rekening'}</Button>
    {msg && <p role="status" className="mt-2 text-xs">{msg}</p>}
  </section>;
}
