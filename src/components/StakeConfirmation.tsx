import { useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, Clock3, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { money, number, type Package } from '@/lib/bixlink';
import { confirmPin } from '@/components/TxFeedback';
import { allowanceCheck, spendableUsdt } from '@/lib/loan-allowance';
import { BixStakeBuy } from '@/components/BixStakeBuy';
import { DEFAULT_MODES, MODE_LABEL, bixForStake, buyShortfallUsd, openModes, type StakeMode, type StakeModes } from '@/lib/stake-modes';

/** Receipt presentation only: values and status are supplied by the existing staking result. */
export function StakeReceiptContent({ pkg, receipt, mode }: { pkg: Package; receipt: { id: string; status: string; at?: number }; mode: StakeMode }) {
  const price = Number(pkg.price_usd);
  return <div role="status" className="stake-receipt lux-plaque">
    <div className="stake-rx-head">
      <div className="lux-seal stake-rx-seal">{receipt.status === 'active' || receipt.status === 'completed' ? <CheckCircle2 size={30}/> : <Clock3 size={30}/>}</div>
      <span className="lux-eyebrow mt-3 block">OFFICIAL STAKING RECEIPT</span>
      <strong className="stake-rx-status lux-gold-text">{receipt.status}</strong>
      <p className="stake-rx-pkg">{money(price)} · {pkg.id}</p>
    </div>
    <dl className="stake-rx-list">{[
      ['Date & time', new Date(receipt.at ?? Date.now()).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })],
      ['Payment', MODE_LABEL[mode]],
      ['Lock period', `${pkg.lock_days} days`],
      ['Ends (est.)', new Date((receipt.at ?? Date.now()) + pkg.lock_days * 864e5).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })],
      ['Daily projection', money(price * pkg.apy / 100 / 365)],
    ].map(([k, v]) => <div key={k} className="stake-rx-row"><dt>{k}</dt><dd className="numeric">{v}</dd></div>)}</dl>
    <div className="stake-rx-ref"><span>Reference ID</span><code>{receipt.id}</code></div>
  </div>;
}

export function StakeConfirmation({ pkg, usdt, bix, reference, allowance = 0, modes = DEFAULT_MODES, initialMode, onBought, close, submit }: {
  pkg: Package; usdt: number; bix: number; reference: number; allowance?: number; close: () => void;
  /** Methods the admin opened for this member; the server refuses a closed one. */
  modes?: StakeModes; initialMode?: StakeMode | undefined; onBought?: () => Promise<unknown> | void;
  submit: (mode: StakeMode) => Promise<{ id: string; status: string }>;
}) {
  const open = openModes(modes);
  const [picked, setMode] = useState<StakeMode>(initialMode ?? 'usdt');
  // The switches can change while the dialog is open: fall back to the first open method.
  const mode: StakeMode = open.includes(picked) ? picked : open[0] ?? 'usdt';
  const [agree, setAgree] = useState(false);
  const [agreeCancel, setAgreeCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [awaitingPin, setAwaitingPin] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<{ id: string; status: string; at?: number } | null>(null);
  const price = Number(pkg.price_usd);
  const usdtNeed = mode === 'bix' ? 0 : mode === 'hybrid' ? price * .7 : price;
  const bixNeed = mode === 'bix' ? bixForStake(price, reference) : mode === 'hybrid' ? price * .3 / reference : 0;
  // 100% BIX stakes only BIX bought for staking; the assistance package is never involved.
  const bixReady = mode === 'bix' ? Math.min(bix, modes.stakableBix) : bix;
  const buyUsd = mode === 'bix' ? buyShortfallUsd(price, reference, bixReady) : 0;
  const profit = price * pkg.apy / 100 / 365 * pkg.lock_days;
  const check = mode === 'bix' ? 'none' : allowanceCheck(allowance, price, pkg.lock_days, mode);
  const insufficient = open.length === 0 || spendableUsdt(usdt, allowance, check) < usdtNeed || bixReady < bixNeed - 1e-6;
  // A wrong amount may be sent without own USDT: the server then cancels the assistance package and refuses the stake.
  const blocked = !agree || check === 'terms' || (check === 'wrong' ? !agreeCancel : insufficient);
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}><DialogContent className="stake-detail-dialog" data-view={receipt ? 'receipt' : 'confirm'} onEscapeKeyDown={e => { if (busy) e.preventDefault(); }} onInteractOutside={e => { if (busy) e.preventDefault(); }}>
    <div className="stake-rx-top flex items-center gap-2 text-primary"><ShieldCheck size={18}/><span className="text-xs font-bold">BIXLINK · STAKING</span></div>
    <DialogTitle className="stake-rx-title pr-8 font-display text-2xl">{receipt ? 'Request receipt' : pkg.id}</DialogTitle>
    <DialogDescription className="stake-rx-desc">{receipt ? 'Status verified from your recorded staking activity.' : `${pkg.lock_days}-day contract · review before confirming`}</DialogDescription>
    {receipt ? <>
      <StakeReceiptContent pkg={pkg} receipt={receipt} mode={mode}/>
      <p className="text-xs leading-5 text-muted-foreground">Your wallet notifications track recorded status changes. Projected yield is not spendable; completion does not trigger an automatic payout.</p>
      <div className="stake-rx-actions"><Button asChild><Link to="/wallet"><Wallet size={16}/> Open wallet</Link></Button><Button variant="outline" onClick={close}>View staking history</Button></div>
    </> : <>
      <strong className="numeric text-3xl text-foreground">{money(price)}</strong>
      <div className={`grid gap-2 ${open.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="radiogroup" aria-label="Payment method">{open.map(m => <Button key={m} disabled={busy} variant="outline" role="radio" aria-checked={m === mode} className={`h-auto min-h-16 min-w-0 whitespace-normal px-2 py-3 text-left text-xs sm:px-3 sm:text-sm ${m === mode ? 'border-primary bg-primary/10' : ''}`} onClick={() => { setMode(m); setAgree(false); setAgreeCancel(false); }}>{MODE_LABEL[m]}</Button>)}</div>
      {open.length === 0 && <p role="alert" className="text-xs text-destructive">Staking is currently closed by the admin.</p>}
      <dl className="grid grid-cols-2 gap-4 border-y border-border py-4 text-xs"><div><dt className="text-muted-foreground">Daily projection</dt><dd className="mt-1 text-lg font-bold text-primary">{money(price * pkg.apy / 100 / 365)}</dd></div><div><dt className="text-muted-foreground">Profit · {pkg.lock_days} days</dt><dd className="mt-1 text-lg font-bold text-primary">{money(profit)}</dd></div><div><dt className="text-muted-foreground">Principal + projected yield</dt><dd className="mt-1 text-xl font-bold">{money(price + profit)}</dd></div><div><dt className="text-muted-foreground">Annual rate snapshot</dt><dd className="mt-1 text-lg font-bold">{number(pkg.apy)}%</dd></div></dl>
      {mode === 'bix'
        ? <p className="text-xs text-muted-foreground">Required: <b className="numeric text-foreground">{number(bixNeed, { maximumFractionDigits: 6 })} BIX</b> bought for staking, at internal reference {number(reference, { maximumFractionDigits: 6 })}. Ready to stake: <b className="numeric text-foreground">{number(bixReady, { maximumFractionDigits: 6 })} BIX</b>. The package keeps its USD value for profit and bonuses; an early unstake returns BIX after the penalty, not USDT. Internal ledger only, not a blockchain payment.</p>
        : <p className="text-xs text-muted-foreground">Required: {money(usdtNeed)} USDT{bixNeed > 0 ? ` + ${number(bixNeed, { maximumFractionDigits: 2 })} BIX at internal reference ${number(reference, { maximumFractionDigits: 6 })}` : ''}. Available: {money(usdt)} USDT · {number(bix, { maximumFractionDigits: 2 })} BIX. Internal ledger only, not a blockchain payment.</p>}
      {mode === 'bix' && insufficient && <><p role="alert" className="text-xs text-destructive">Buy BIX first: this package needs more BIX than you have ready to stake.</p><BixStakeBuy modes={modes} usdt={usdt} presetUsd={buyUsd} onBought={async () => { await onBought?.(); }}/></>}
      {mode !== 'bix' && insufficient && check !== 'wrong' && open.length > 0 && <p role="alert" className="text-xs text-destructive">Insufficient balance for this payment method.</p>}
      {check === 'match' && <p className="text-xs text-chart-2">This request uses your assistance package.</p>}
      {check === 'terms' && <p role="alert" className="text-xs text-destructive">Your assistance package requires 100% USDT and a 360-day lock.</p>}
      {check === 'wrong' && <div role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs leading-5">
        <p className="font-bold text-destructive"><span>This amount does not match your assistance package</span> <b className="numeric">{money(allowance)}</b></p>
        <p className="mt-1 text-muted-foreground">Continuing cancels the assistance package and your account becomes a regular account. This stake will use only your own USDT.</p>
        {insufficient && <p className="mt-1 font-bold text-destructive">You do not have enough own USDT: this staking will be refused and the assistance package is still cancelled.</p>}
        <label className="mt-2 flex items-start gap-3"><input type="checkbox" checked={agreeCancel} disabled={busy} onChange={e => setAgreeCancel(e.target.checked)} className="mt-1"/>I understand: cancel my assistance package and continue as a regular account.</label>
      </div>}
      <label className="flex items-start gap-3 text-xs leading-5"><input type="checkbox" checked={agree} disabled={busy} onChange={e => setAgree(e.target.checked)} className="mt-1"/>I accept the lock period, estimated yield and early-unstake penalties. At completion, certificate and settlement terms apply; no guaranteed cash return.</label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button disabled={busy || blocked} onClick={async () => {
        if (submitting.current || blocked) return;
        submitting.current = true; setBusy(true); setAwaitingPin(true); setError('');
        try {
          if (!(await confirmPin())) { setError('Confirmation cancelled. No staking request was sent.'); return; }
          setAwaitingPin(false);
          const r = await submit(mode); setReceipt({ ...r, at: Date.now() });
        } catch (e) { setError(e instanceof Error ? e.message : 'Request failed. Please retry.'); }
        finally { submitting.current = false; setAwaitingPin(false); setBusy(false); }
      }}>{busy ? <><Clock3 size={16}/>{awaitingPin ? 'Awaiting PIN…' : 'Submitting request…'}</> : 'Confirm staking request'}</Button>
      <p className="text-[11px] text-muted-foreground">Non-custodial request. APY is a projection, not a guarantee.</p>
    </>}
  </DialogContent></Dialog>;
}