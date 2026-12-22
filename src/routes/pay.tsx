import { useBixTransferOpen } from '@/lib/use-bix-transfer-open';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { ChronoBadge } from '@/components/ChronoWatch';
import { BixShell } from '@/components/BixShell';
import { MemberGate } from '@/components/MemberGate';
import { Button } from '@/components/ui/button';
import { useMember } from '@/lib/useMember';
import { getBixPay, lookupBixPay, sendBixPay } from '@/lib/bixlink.functions';
import { ScanLine, QrCode, Lock, ArrowUpRight, ArrowDownLeft, Copy, ShieldCheck, ArrowLeft, ChevronRight, UserRound, PenLine, Zap, Clock } from 'lucide-react';
import { dateTime, number } from '@/lib/bixlink';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import { QrScanner as Scanner } from '@/components/QrScanner';
import { ecosystemHead } from '@/lib/ecosystem-seo';

export const Route = createFileRoute('/pay')({
  head: () => ecosystemHead('/pay', 'BIX PAY — Transfer BIX Antaranggota | BIXLINK', 'BIX PAY menyediakan transfer BIX antaranggota melalui QR dalam ledger internal ketika layanan aktif. Bukan jaringan pembayaran bank atau kartu.'),
  component: PayPage,
});

type Payload = { code: string; amount?: number | undefined; note?: string | undefined };
const parse = (raw: string): Payload | null => {
  const text = raw.trim();
  if (/^BIX-\d{6}$/i.test(text)) return { code: text.toUpperCase() };
  try {
    const url = new URL(text);
    const code = url.searchParams.get('to') ?? '';
    if (!/^BIX-\d{6}$/i.test(code)) return null;
    const amount = Number(url.searchParams.get('amount')) || undefined;
    return { code: code.toUpperCase(), amount, note: url.searchParams.get('note') ?? undefined };
  } catch { return null; }
};

function PayPage() {
  const { user, ready } = useMember();
  const availability = useBixTransferOpen(user?.id);
  const enabled = availability.data === true;
  const fetchPay = useServerFn(getBixPay); const lookup = useServerFn(lookupBixPay); const send = useServerFn(sendBixPay);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['bix-pay', user?.id], queryFn: () => fetchPay(), enabled: !!user });
  const [tab, setTab] = useState<'pay' | 'receive'>('pay');
  const [scan, setScan] = useState(false);
  const [code, setCode] = useState(''); const [amount, setAmount] = useState(''); const [note, setNote] = useState('');
  const [reqAmount, setReqAmount] = useState(''); const [reqNote, setReqNote] = useState('');
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');

  const bal = Number(data?.bixBalance ?? 0);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const qrUrl = data?.code ? `${origin}/pay?to=${data.code}${Number(reqAmount) > 0 ? `&amount=${Number(reqAmount)}` : ''}${reqNote ? `&note=${encodeURIComponent(reqNote.slice(0, 120))}` : ''}` : '';

  useEffect(() => { const held = sessionStorage.getItem('bixgo_scan'); sessionStorage.removeItem('bixgo_scan'); const p = parse(held || window.location.href); if (p) { setCode(p.code); if (p.amount) setAmount(String(p.amount)); if (p.note) setNote(p.note); } else if (new URLSearchParams(window.location.search).get('scan') === '1') setScan(true); }, []);

  const gate = () => { if (!enabled) { setMsg('BIX transfers are currently closed for this account.'); return false; } return true; };
  const review = async () => {
    if (!gate()) return;
    setBusy(true); setMsg('');
    try { const r = await lookup({ data: { code } }); if (!r.valid) setMsg('Recipient not found, or that is your own code.'); else setConfirm(true); }
    catch { setMsg('Enter a valid member code like BIX-123456.'); }
    setBusy(false);
  };
  const pay = async () => {
    if (!(await confirmPin())) return;
    setBusy(true);
    try { await send({ data: { code, amount: Number(amount), note } }); txFeedback.success('Payment sent', `${number(Number(amount), { maximumFractionDigits: 8 })} BIX to ${code.toUpperCase()}`); setMsg(`Paid ${number(Number(amount), { maximumFractionDigits: 8 })} BIX to ${code.toUpperCase()}.`); setConfirm(false); setAmount(''); setNote(''); await qc.invalidateQueries({ queryKey: ['bix-pay'] }); await qc.invalidateQueries({ queryKey: ['my-wallet'] }); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Payment failed.'); txFeedback.fail('Payment failed', e); setConfirm(false); }
    setBusy(false);
  };

  return <BixShell><main className="mx-auto max-w-3xl px-5 pt-3 pb-10 md:px-8 md:pt-6">
    <MemberGate ready={ready} signedIn={!!user} title="BIX PAY">
      {(() => { const [whole, frac] = number(Number(data?.bixBalance ?? 0), { maximumFractionDigits: 8 }).split('.'); return <div className="hubx-hero pay-hero"><div className="pay-hero__top"><Link to="/wallet" aria-label="Back to Wallet" className="pay-hero__back"><ArrowLeft size={15}/></Link><b className="pay-hero__title font-display">BIX <span>PAY</span></b>{!enabled ? <span className="pay-hero__soon"><Lock size={11}/> Soon</span> : <span className="pay-hero__tag"><ScanLine size={11}/> UTILITY</span>}</div><ChronoBadge tone="#e11d48" label="SETTLEMENT"/><span className="hubx-hero__label">BIX BALANCE</span><div className="hubx-hero__num numeric"><b>{whole}</b>{frac && <small>.{frac}</small>}<em>BIX</em></div><button type="button" className="hubx-chip numeric" onClick={() => { if (data?.code) { navigator.clipboard.writeText(data.code); setMsg('Member code copied.'); } }}>{data?.code ?? '—'}<Copy size={11}/></button></div>; })()}

      {!enabled && <p role="status" className="mt-3 text-sm text-chart-3">{availability.isPending ? 'Checking BIX transfer availability…' : availability.isError ? 'Unable to check BIX transfer availability. Please refresh.' : 'BIX transfers are currently closed for this account.'}</p>}
      <div className="hubx-tabs lxp-tabs mt-3">{(['pay', 'receive'] as const).map(t => <button key={t} onClick={() => setTab(t)} className={tab === t ? 'is-on' : ''}>{t === 'pay' ? <><ArrowUpRight size={14}/> Pay</> : <><ArrowDownLeft size={14}/> Receive</>}</button>)}</div>

      {tab === 'pay' ? <section className="rm-pay-panel lxp-panel mt-4 rounded-[20px] border border-primary bg-card p-4">
        <button type="button" className="lxp-scan" onClick={() => gate() && setScan(true)}>
          <span className="lxp-scan__ring">{enabled ? <ScanLine size={22}/> : <Lock size={20}/>}</span>
          <span className="lxp-scan__txt"><b>{enabled ? 'Scan QR code' : 'Scan QR · Coming soon'}</b><small>Opens the camera or a gallery image to read a member's BIX PAY QR.</small></span>
          <ChevronRight size={16} className="lxp-scan__go"/>
        </button>
        <div className="lxp-or"><span>or enter manually</span></div>
        <label className="lxp-field"><span>RECIPIENT CODE</span><div className="lxp-input"><UserRound size={15}/><input className="numeric uppercase" placeholder="BIX-123456" value={code} onChange={e => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off"/></div></label>
        <label className="lxp-field"><span>AMOUNT (BIX)</span><div className="lxp-input lxp-input--amount"><input className="numeric" type="number" inputMode="decimal" min="0.0001" step="any" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00"/><em>BIX</em></div></label>
        <div className="lxp-quick" role="group" aria-label="Quick amount">{([['25%', 0.25], ['50%', 0.5], ['MAX', 1]] as const).map(([l, f]) => <button type="button" key={l} disabled={!(bal > 0)} onClick={() => setAmount(String(Math.floor(Math.min(bal * f, 100000) * 1e8) / 1e8))}>{l}</button>)}</div>
        <label className="lxp-field"><span>NOTE (OPTIONAL)</span><div className="lxp-input"><PenLine size={15}/><input maxLength={120} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Order #12"/></div></label>
        <Button disabled={busy || !enabled || !code || !(Number(amount) > 0)} className="lxp-cta mt-5 h-12 w-full rounded-full bg-primary" onClick={review}>{enabled ? <>Review payment <ArrowUpRight size={16}/></> : <><Lock size={16}/> Pay · Coming soon</>}</Button>
        <p className="tx-hint">Checks the recipient first; nothing is sent until you confirm with your PIN.</p>
        <ul className="lxp-facts"><li><Zap size={13}/><b>Instant</b><span>Internal ledger</span></li><li><ShieldCheck size={13}/><b className="numeric">100,000</b><span>Max BIX per payment</span></li><li><Clock size={13}/><b className="numeric">500,000</b><span>Max BIX per 24 hours</span></li></ul>
        <p className="tx-hint">The owner can reverse suspicious payments.</p>
      </section> : <section className="rm-pay-panel mt-5 rounded-[20px] border border-chart-2 bg-card p-5 text-center">
        {data?.code ? <><div className="pay-qr-card">
            <div className="pay-qr-card__head"><span className="inline-flex items-center gap-1"><QrCode size={13}/> BIX PAY</span><span>{Number(reqAmount) > 0 ? `${number(Number(reqAmount), { maximumFractionDigits: 8 })} BIX` : 'ANY AMOUNT'}</span></div>
            <div className="pay-qr-plate"><QRCodeSVG value={qrUrl} size={220} level="M" marginSize={0}/></div>
            <button type="button" className="pay-qr-code numeric w-full" onClick={() => { navigator.clipboard.writeText(data.code ?? ''); setMsg('Member code copied.'); }} aria-label="Copy member code">{data.code}<Copy size={13}/></button>
            {reqNote && <p className="mt-2 truncate text-[11px] text-muted-foreground">{reqNote}</p>}
          </div>
          <p className="tx-hint">Show this QR to another member. They scan it to send BIX to your code.</p>
          <div className="mt-4 grid gap-3 text-left sm:grid-cols-2"><label className="text-xs text-muted-foreground">REQUEST AMOUNT (OPTIONAL)<input className="form-input mt-2" type="number" min="0" step="any" value={reqAmount} onChange={e => setReqAmount(e.target.value)} placeholder="Any amount"/></label><label className="text-xs text-muted-foreground">NOTE (OPTIONAL)<input className="form-input mt-2" maxLength={120} value={reqNote} onChange={e => setReqNote(e.target.value)}/></label></div>
          <Button variant="outline" className="mt-4 rounded-full" onClick={() => { navigator.clipboard.writeText(qrUrl); setMsg('Payment link copied.'); }}><Copy/> Copy payment link</Button>
          <p className="tx-hint">Share the link in chat — it opens BIX PAY with your code and amount filled in.</p></>
          : <p className="text-sm text-muted-foreground">Your member code is being prepared.</p>}
        {!enabled && <p className="mt-4 text-xs text-chart-3">Sending BIX is closed for this account. You can still receive from eligible senders.</p>}
      </section>}

      {msg && <p role="status" className="mt-4 text-sm text-chart-2">{msg}</p>}

      <div className="lxp-headline"><h2 className="font-display">BIX PAY history</h2><span>{(data?.transfers ?? []).length} records</span></div>
      <div className="rm-pay-history mt-3 space-y-2">{(data?.transfers ?? []).length ? data?.transfers.map(t => <div key={t.id} className={`lxp-row ${t.outgoing ? 'is-out' : 'is-in'}`}><span className="lxp-row__ico">{t.outgoing ? <ArrowUpRight size={16}/> : <ArrowDownLeft size={16}/>}</span><div className="lxp-row__main"><b>{t.outgoing ? `To ${t.recipient_code}` : `From ${t.sender_code}`}</b><small>{dateTime(t.created_at)}{t.note ? ` · ${t.note}` : ''}</small></div><div className="lxp-row__amt"><b className="numeric">{t.outgoing ? '−' : '+'}{number(Number(t.amount_bix), { maximumFractionDigits: 8 })} BIX</b><i className={t.status === 'reversed' ? 'is-bad' : ''}>{t.status}</i></div></div>)
        : <div className="lxp-empty"><QrCode size={22}/><p>No BIX PAY transactions yet.</p></div>}</div>

      {scan && <Scanner onClose={() => setScan(false)} onResult={raw => { setScan(false); const p = parse(raw); if (!p) { setMsg('That QR is not a BIX PAY code.'); return; } setCode(p.code); if (p.amount) setAmount(String(p.amount)); if (p.note) setNote(p.note); }}/>}
      {confirm && <div className="fixed inset-0 z-50 grid place-items-center bg-background/90 p-4 backdrop-blur"><div className="rm-pay-confirm lxp-receipt w-full max-w-sm rounded-[24px] border border-chart-3 bg-card p-5 text-center">
        <span className="lxp-receipt__seal"><ShieldCheck size={24}/></span><h3 className="mt-3 font-display text-lg font-black">Confirm payment</h3>
        <strong className="numeric lxp-receipt__amt">{number(Number(amount), { maximumFractionDigits: 8 })} <small>BIX</small></strong>
        <dl className="lxp-receipt__rows"><div><dt>To</dt><dd className="numeric">{code.toUpperCase()}</dd></div>{note && <div><dt>Note</dt><dd>{note}</dd></div>}<div><dt>Settlement</dt><dd>Instant · internal ledger</dd></div></dl>
        <div className="mt-5 grid grid-cols-2 gap-3"><Button variant="outline" className="h-11 rounded-full" onClick={() => setConfirm(false)}>Cancel</Button><Button disabled={busy} className="lxp-cta h-11 rounded-full bg-chart-2 text-background" onClick={pay}>Pay now</Button></div>
      </div></div>}
    </MemberGate>
  </main></BixShell>;
}
