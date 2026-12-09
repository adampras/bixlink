import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { getSovereignVirtual, sendSovereignVirtual } from '@/lib/sovereign-account.functions';
import { getUsdtTransfers, checkUsdtRecipient, sendUsdtTransfer } from '@/lib/usdt-transfer.functions';
import { useQuery } from '@tanstack/react-query';
import { BixShell } from '@/components/BixShell';
import { MemberGate } from '@/components/MemberGate';
import { Button } from '@/components/ui/button';
import { confirmPin, txFeedback } from '@/components/TxFeedback';
import { useMember, usePublicConfig } from '@/lib/useMember';
import { dateTime, money } from '@/lib/bixlink';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, Lock, PenLine, Send, ShieldCheck, TrendingUp, UserRound, Users, Wallet } from 'lucide-react';

export const Route = createFileRoute('/transfer')({ head: () => ({ meta: [{ title: 'Transfer — BIXLINK' }, { name: 'description', content: 'Send USDT to other BIXLINK members: deposit USDT to anyone, staking profit within your leader team.' }, { property: 'og:title', content: 'Transfer — BIXLINK' }, { property: 'og:description', content: 'USDT member transfers inside BIXLINK.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] }), component: TransferPage });

function TransferPage() {
  const { user, ready, data: mine } = useMember(); const { data: cfg } = usePublicConfig();
  const fetchVirtual = useServerFn(getSovereignVirtual); const sendVirtual = useServerFn(sendSovereignVirtual);
  const [code, setCode] = useState(''); const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['vusdt-transfers', user?.id], enabled: !!user, queryFn: () => fetchVirtual() });
  const open = !!cfg?.usdtTransfer.enabled && q.data?.canSend === true;
  const myCode = mine?.referral?.code;
  async function send(e: React.FormEvent) {
    e.preventDefault(); if (!open || busy || !(await confirmPin())) return; setBusy(true); setMsg('');
    try {
      await sendVirtual({ data: { code: code.trim().toUpperCase(), amount: Number(amount), note } });
      txFeedback.success('Transfer sent', `${money(Number(amount))} vUSDT to ${code.toUpperCase()}`);
      setMsg(`Sent ${money(Number(amount))} vUSDT to ${code.toUpperCase()}.`); setAmount(''); setNote(''); await q.refetch();
    } catch (e) { const message = e instanceof Error ? e.message : 'Transfer failed'; txFeedback.fail('Transfer failed', message); setMsg(message); }
    finally { setBusy(false); }
  }
  return <BixShell><main className="mx-auto max-w-3xl px-5 pt-3 pb-10 md:px-8 md:pt-6"><MemberGate ready={ready} signedIn={!!user} title="TRANSFER">
    <RealUsdtTransfer userId={user?.id} enabled={!!cfg?.usdtTransfer.enabled} myCode={myCode}/>
    {q.data?.canSend && <>
    <div className="mt-12"/>{mine?.isAdmin && <div className="eyebrow">VIRTUAL USDT · TESTING</div>}<h2 className="section-title">VIRTUAL <span>USDT</span></h2>
    <div className="hubx-hero mt-5"><span className="hubx-hero__label">VIRTUAL USDT BALANCE</span><div className="hubx-hero__num numeric"><b>{money(q.data?.balance ?? 0)}</b><em>vUSDT</em></div><span className="hubx-chip numeric">{myCode ?? '—'}</span><p className="mt-2 text-[10.5px] text-muted-foreground">Test balance only — separate from your real wallet and cannot be withdrawn.</p></div>
    {!open ? <div className="mt-6 flex items-center gap-3 rounded-[20px] border border-chart-3 bg-chart-3/10 p-5 text-sm font-bold text-chart-3"><Lock size={18}/> {q.isPending ? 'Checking transfer access…' : 'Transfers are currently closed.'}</div> :
    <form onSubmit={send} className="register-panel mt-6 space-y-4">
      <label className="block text-xs font-bold text-muted-foreground">RECIPIENT CODE<input required value={code} onChange={e => setCode(e.target.value.toUpperCase())} className="form-input numeric mt-2 uppercase" placeholder="BIX-123456"/></label>
      <label className="block text-xs font-bold text-muted-foreground">AMOUNT (USDT)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="form-input mt-2"/></label>
      <label className="block text-xs font-bold text-muted-foreground">NOTE (OPTIONAL)<input maxLength={120} value={note} onChange={e => setNote(e.target.value)} className="form-input mt-2"/></label>
      <Button disabled={busy} className="h-12 w-full rounded-full bg-chart-3 font-bold text-background">{busy ? 'Sending…' : 'Send transfer'} <Send/></Button>
    </form>}
    {msg && <p role="status" className="mt-4 text-sm text-chart-2">{msg}</p>}
    <h2 className="mt-10 font-display text-2xl font-black">History</h2>
    <div className="mt-4 space-y-2">{(q.data?.list ?? []).map(t => { const out = t.sender_id === user?.id; return <div key={t.id} className="flex items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4 text-xs"><div className="flex items-center gap-3">{out ? <ArrowUpRight className="text-destructive"/> : <ArrowDownLeft className="text-chart-2"/>}<div><b className="text-sm">{out ? `To ${t.recipient_code}` : `From ${t.sender_code}`}</b><div className="text-muted-foreground">{dateTime(t.created_at)}{t.note ? ` · ${t.note}` : ''}</div></div></div><b className={`numeric text-sm ${out ? 'text-destructive' : 'text-chart-2'}`}>{out ? '-' : '+'}{money(Number(t.amount_usd))}</b></div>; })}{!q.data?.list?.length && <p className="text-sm text-muted-foreground">No transfers yet.</p>}</div>
    </>}
    <Link to="/wallet" className="mt-8 block text-center text-xs text-muted-foreground">← Back to WALLET</Link>
  </MemberGate></main></BixShell>;
}

function RealUsdtTransfer({ userId, enabled, myCode }: { userId: string | undefined; enabled: boolean; myCode: string | undefined }) {
  const fetchQ = useServerFn(getUsdtTransfers); const check = useServerFn(checkUsdtRecipient); const send = useServerFn(sendUsdtTransfer);
  const q = useQuery({ queryKey: ['usdt-member-transfers', userId], enabled: !!userId, queryFn: () => fetchQ() });
  const [bucket, setBucket] = useState<'deposit' | 'profit'>('deposit');
  const [code, setCode] = useState(''); const [amount, setAmount] = useState(''); const [note, setNote] = useState('');
  const [who, setWho] = useState<{ found: boolean; self?: boolean; name?: string; team?: boolean } | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const avail = bucket === 'profit' ? q.data?.profit ?? 0 : q.data?.deposit ?? 0;
  async function lookup(c: string) { setWho(null); if (!/^BIX-\d{6}$/.test(c)) return; try { setWho(await check({ data: { code: c } })); } catch { setWho(null); } }
  const blocked = bucket === 'profit' && who?.found && !who.self && !who.team;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!enabled || busy || blocked || !(await confirmPin())) return; setBusy(true); setMsg('');
    try { await send({ data: { code, amount: Number(amount), bucket, note } }); txFeedback.success('Transfer sent', `${money(Number(amount))} USDT to ${code}`); setMsg(`Sent ${money(Number(amount))} USDT to ${code}.`); setAmount(''); setNote(''); await q.refetch(); }
    catch (err) { const m = err instanceof Error ? err.message : 'Transfer failed'; txFeedback.fail('Transfer failed', m); setMsg(m); }
    finally { setBusy(false); }
  }
  return <section>
    <div className="hubx-hero pay-hero"><div className="pay-hero__top"><Link to="/wallet" aria-label="Back to Wallet" className="pay-hero__back"><ArrowLeft size={15}/></Link><h1 className="pay-hero__title font-display">TRANSFER <span>USDT</span></h1>{enabled ? <span className="pay-hero__tag"><Users size={11}/> MEMBER</span> : <span className="pay-hero__soon"><Lock size={11}/> Closed</span>}</div>
      <span className="hubx-hero__label">{bucket === 'profit' ? 'STAKING PROFIT · AVAILABLE' : 'DEPOSIT USDT · AVAILABLE'}</span>
      <div className="hubx-hero__num numeric"><b>{money(avail)}</b><em>USDT</em></div>
      {myCode && <span className="hubx-chip numeric">{myCode}</span>}
    </div>
    <div className="lxp-srcs mt-3" role="radiogroup" aria-label="USDT source">
      {(['deposit', 'profit'] as const).map(b => <button type="button" key={b} role="radio" aria-checked={bucket === b} onClick={() => setBucket(b)} className={`lxp-src${bucket === b ? ' is-on' : ''}`}>
        <span className="lxp-src__top"><i>{b === 'deposit' ? <Wallet size={15}/> : <TrendingUp size={15}/>}</i>{bucket === b && <Check size={14} className="lxp-src__tick"/>}</span>
        <span className="lxp-src__label">{b === 'deposit' ? 'Deposit USDT' : 'Staking profit'}</span>
        <b className="numeric">{money(b === 'deposit' ? q.data?.deposit ?? 0 : q.data?.profit ?? 0)}</b>
        <small>{b === 'deposit' ? 'To all members' : 'Within leader team'}</small>
      </button>)}
    </div>
    {!enabled ? <div className="mt-4 flex items-center gap-3 rounded-[20px] border border-chart-3 bg-chart-3/10 p-5 text-sm font-bold text-chart-3"><Lock size={18}/> USDT transfers are currently closed by Admin 1.</div> :
    <form onSubmit={submit} className="lxp-panel mt-4 rounded-[20px] border border-border bg-card p-4">
      <label className="lxp-field" style={{ marginTop: 0 }}><span>RECIPIENT CODE</span><div className="lxp-input"><UserRound size={15}/><input required value={code} onChange={e => { const c = e.target.value.toUpperCase(); setCode(c); void lookup(c); }} className="numeric uppercase" placeholder="BIX-123456" autoCapitalize="characters" autoComplete="off"/></div></label>
      {who && (!who.found ? <p className="lxp-who is-bad">Member not found.</p> : who.self ? <p className="lxp-who is-bad">You cannot send to yourself.</p> :
        <div className={`lxp-who ${who.team ? 'is-team' : 'is-out'}`}><span className="lxp-who__av">{(who.name ?? '?').slice(0, 1).toUpperCase()}</span><div className="min-w-0"><b>{who.name}</b><small>{who.team ? 'Same leader team — profit and deposit USDT allowed' : 'Outside your leader team — only deposit USDT allowed'}</small></div><ShieldCheck size={16}/></div>)}
      <label className="lxp-field"><span>AMOUNT (USDT) <i>available {money(avail)}</i></span><div className="lxp-input lxp-input--amount"><input required className="numeric" type="number" inputMode="decimal" min="1" step="0.01" max={avail || undefined} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00"/><em>USDT</em></div></label>
      <div className="lxp-quick" role="group" aria-label="Quick amount">{([['25%', 0.25], ['50%', 0.5], ['MAX', 1]] as const).map(([l, f]) => <button type="button" key={l} disabled={!(avail >= 1)} onClick={() => setAmount(String(Math.floor(avail * f * 100) / 100))}>{l}</button>)}</div>
      <label className="lxp-field"><span>NOTE (OPTIONAL)</span><div className="lxp-input"><PenLine size={15}/><input maxLength={120} value={note} onChange={e => setNote(e.target.value)}/></div></label>
      <Button disabled={busy || !!blocked || Number(amount) > avail} className="lxp-cta mt-5 h-12 w-full rounded-full bg-chart-3 font-bold text-background">{busy ? 'Sending…' : 'Send USDT'} <Send/></Button>
      <p className="tx-hint">Nothing is sent until you confirm with your PIN.</p>
    </form>}
    {msg && <p role="status" className="mt-4 text-sm text-chart-2">{msg}</p>}
    <div className="lxp-headline"><h2 className="font-display">History</h2><span>{(q.data?.list ?? []).length} records</span></div>
    <div className="mt-3 space-y-2">{(q.data?.list ?? []).map(t => { const out = t.sender_id === userId; return <div key={t.id} className={`lxp-row ${out ? 'is-out' : 'is-in'}`}><span className="lxp-row__ico">{out ? <ArrowUpRight size={16}/> : <ArrowDownLeft size={16}/>}</span><div className="lxp-row__main"><b>{out ? `To ${t.recipient_code}` : `From ${t.sender_code}`}</b><small>{dateTime(t.created_at)} · {t.bucket === 'profit' ? 'Staking profit' : 'Deposit'}{t.note ? ` · ${t.note}` : ''}</small></div><div className="lxp-row__amt"><b className="numeric">{out ? '−' : '+'}{money(Number(t.amount_usd))}</b><i>USDT</i></div></div>; })}{!q.data?.list?.length && <div className="lxp-empty"><Send size={22}/><p>No USDT transfers yet.</p></div>}</div>
  </section>;
}
