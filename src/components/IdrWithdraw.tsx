import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import { idrPayout } from '@/lib/admin-operations';
import { getQrisRate, requestIdrWithdraw } from '@/lib/qris-deposit.functions';
import { rupiah } from '@/lib/qris-deposit';
import { money } from '@/lib/bixlink';

/** Wallet → Withdraw → Rupiah: the request follows every existing withdrawal rule; the admin transfers the rupiah by hand. */
export function IdrWithdrawPanel({ available, onDone }: { available: number; onDone: () => void }) {
  const rateFn = useServerFn(getQrisRate), send = useServerFn(requestIdrWithdraw);
  const rate = useQuery({ queryKey: ['qris-rate'], queryFn: () => rateFn(), refetchInterval: 60_000, retry: 1 }).data?.rate;
  const [amount, setAmount] = useState(''); const [bank, setBank] = useState(''); const [account, setAccount] = useState(''); const [holder, setHolder] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const amt = Number(amount) || 0;
  const ready = amt >= 10 && amt <= 10000 && bank.trim().length >= 2 && /^[0-9]{5,25}$/.test(account.replace(/[\s.-]/g, '')) && holder.trim().length >= 3;
  const submit = async () => {
    if (busy || !ready) return;
    setBusy(true); setMsg('');
    try {
      if (!(await confirmPin())) return;
      const result = await send({ data: { amount: amt, bank, account, holder } });
      txFeedback.success('WD rupiah diajukan', `${rupiah(result.idr)} ditransfer ke rekening Anda setelah diperiksa admin.`);
      onDone();
    } catch (e) { setMsg(e instanceof Error && e.message ? e.message : 'Pengajuan gagal.'); txFeedback.fail('WD rupiah gagal', e); }
    finally { setBusy(false); }
  };
  return <div className="mt-4 grid gap-2" data-testid="idr-withdraw">
    <p className="text-sm">Bisa ditarik: <b className="text-chart-3">{money(available)}</b></p>
    <input className="form-input" type="number" inputMode="decimal" min="10" max="10000" aria-label="Jumlah USDT" placeholder="Jumlah USDT (min 10)" value={amount} onChange={e => setAmount(e.target.value)}/>
    <input className="form-input" aria-label="Bank atau e-wallet" placeholder="Bank atau e-wallet (BCA, BRI, DANA…)" maxLength={40} value={bank} onChange={e => setBank(e.target.value)}/>
    <input className="form-input" inputMode="numeric" aria-label="Nomor rekening" placeholder="Nomor rekening / nomor e-wallet" maxLength={30} value={account} onChange={e => setAccount(e.target.value)}/>
    <input className="form-input" aria-label="Nama pemilik rekening" placeholder="Nama pemilik rekening" maxLength={60} value={holder} onChange={e => setHolder(e.target.value)}/>
    <div className="rounded-2xl border border-border p-3 text-xs"><div className="flex justify-between gap-2"><span>Kurs saat ini</span><b className="numeric">{rate ? `${rupiah(rate)} / USDT` : 'memuat…'}</b></div><div className="mt-1 flex justify-between gap-2 border-t border-border pt-1 font-bold"><span>Perkiraan sebelum biaya penarikan</span><span className="numeric text-chart-2">{rate ? rupiah(idrPayout(amt, rate)) : '—'}</span></div></div>
    <p className="flex items-start gap-2 rounded-xl border border-chart-3/50 bg-chart-3/10 p-2 text-xs text-chart-3"><Clock size={14} className="mt-0.5 shrink-0"/>USDT ditahan sampai admin memutuskan. Nominal rupiah akhir dihitung dari jumlah bersih setelah biaya penarikan pada kurs saat pengajuan. Jika ditolak, USDT kembali ke saldo.</p>
    {msg && <p role="alert" className="text-xs text-destructive">{msg}</p>}
    <Button className="w-full rounded-full bg-chart-3 text-background" disabled={busy || !ready || !rate} onClick={() => void submit()}>{busy ? 'Mengirim…' : 'Ajukan WD rupiah'}</Button>
  </div>;
}
