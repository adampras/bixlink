import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Crown, Landmark, UserPlus, LayoutGrid, Wallet, Trophy, Search, X } from 'lucide-react';
import { ChallengeReview } from '@/components/ChallengeReview';
import { WdMatchingPanel } from '@/components/WdMatchingPanel';
import { LoanProfitSwitch } from '@/components/LoanProfitSwitch';
import { BixShell } from '@/components/BixShell';
import { MemberGate } from '@/components/MemberGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useMember, usePublicConfig } from '@/lib/useMember';
import { getAdminLeaders, getLeaderCandidates, reviewLeader, setLeaderAccess, extendLeader30d, updateDockHub } from '@/lib/bixlink.functions';
import { getLoanPackages, saveLoanPackages } from '@/lib/loan-packages.functions';
import { type LoanConfig } from '@/lib/loan-packages';
import { HUB_ITEMS, hubVisible } from '@/lib/dock-hub';
import { AdminHubMenu } from '@/components/AdminHubMenu';
import { matchesLeaderSearch } from '@/lib/leader-search';
import { laneOf, rosterState, rosterSummary, type Lane, type RosterState } from '@/lib/leader-roster';

export const Route = createFileRoute('/leader-control')({
  head: () => ({ meta: [
    { title: 'Leader & Loan Control — BIXLINK' },
    { name: 'description', content: 'Owner 1 control for sponsored leaders (3× personal) and loan accounts (5× team).' },
    { property: 'og:title', content: 'Leader & Loan Control — BIXLINK' },
    { property: 'og:description', content: 'Owner 1 leader and loan account control.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: Page,
});

const usd = (n: number) => `$${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

function Page() {
  const { user, ready } = useMember();
  const owner1 = useQuery({ queryKey: ['is-owner1', user?.id], enabled: !!user, queryFn: async () => { const { data } = await supabase.rpc('bix_is_owner1' as never); return data === true; } });
  return <BixShell><MemberGate ready={ready} signedIn={!!user} title="Leader & Loan control">
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <Link to="/profile" className="inline-flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft size={14}/> Profile</Link>
      <h1 className="font-display text-xl font-black text-primary">Kontrol Leader & Loan</h1>
      {owner1.isLoading ? <p className="text-sm text-muted-foreground">Memeriksa akses…</p>
        : !owner1.data ? <p className="rounded-xl border border-border p-4 text-sm">This page is exclusively for Owner 1.</p>
        : <Control/>}
    </div>
  </MemberGate></BixShell>;
}

type Tab = 'leader' | 'loan' | 'none' | 'packages' | 'hub' | 'withdraw' | 'challenge' | 'wdm';

function Control() {
  const [tab, setTab] = useState<Tab>('leader');
  const tabs: { id: Tab; label: string; Icon: typeof Crown }[] = [
    { id: 'leader', label: 'Leader 3×', Icon: Crown }, { id: 'loan', label: 'Loan 5×', Icon: Landmark },
    { id: 'none', label: 'Not claimed yet', Icon: UserPlus }, { id: 'packages', label: 'Paket loan', Icon: Landmark }, { id: 'hub', label: 'Menu HUB', Icon: LayoutGrid }, { id: 'withdraw', label: 'Withdraw virtual USDT', Icon: Wallet }, { id: 'challenge', label: 'Challenge 1000', Icon: Trophy }, { id: 'wdm', label: 'WD Matching', Icon: Wallet },
  ];
  return <>
    <div className="flex gap-2 overflow-x-auto pb-1">{tabs.map(t => <button key={t.id} onClick={() => setTab(t.id)} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${tab === t.id ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`}><t.Icon size={13}/>{t.label}</button>)}</div>
    {(tab === 'leader' || tab === 'loan') && <LoanProfitSwitch/>}
    {(tab === 'leader' || tab === 'loan') && <Roster kind={tab}/>}
    {tab === 'none' && <Candidates/>}
    {tab === 'packages' && <Packages/>}
    {tab === 'hub' && <AdminHubMenu/>}
    {tab === 'withdraw' && <VusdtWithdraw/>}
    {tab === 'challenge' && <ChallengeReview/>}
    {tab === 'wdm' && <WdMatchingPanel/>}
  </>;
}

function Roster({ kind }: { kind: 'leader' | 'loan' }) {
  const list = useServerFn(getAdminLeaders); const review = useServerFn(reviewLeader); const extend = useServerFn(extendLeader30d); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['owner-leaders'], queryFn: () => list() });
  const [edit, setEdit] = useState<Record<string, string>>({}); const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');
  const accounts = (q.data?.leaders ?? []).filter(l => kind === 'loan' ? (l.support_kind === 'loan' || !!l.loan_package_id) : !(l.support_kind === 'loan' || !!l.loan_package_id));
  const lanesQ = useQuery({ queryKey: ['owner-leader-lanes'], queryFn: async () => { const { data, error } = await supabase.rpc('bix_leader_lanes' as never); if (error) throw error; return (data ?? {}) as unknown as Record<string, string>; } });
  const lanes = lanesQ.data;
  const [lane, setLane] = useState<'all' | Lane>('all'); const [state, setState] = useState<'all' | RosterState>('all'); const [busy, setBusy] = useState(false);
  const sum = rosterSummary(accounts, lanes);
  const inLane = accounts.filter(l => lane === 'all' || laneOf(lanes, l.user_id) === lane);
  const count = (s: RosterState) => inLane.filter(l => rosterState(l) === s).length;
  const rows = inLane.filter(l => matchesLeaderSearch(l, search) && (state === 'all' || rosterState(l) === state));
  const expiredShown = rows.filter(l => rosterState(l) === 'expired');
  const restoreAll = async () => {
    const n = expiredShown.length;
    if (!n || !confirm(`Pulihkan ${n} akun yang hangus? Masa 30 hari dimulai ulang, paket aktif lagi dan profit pinjaman mulai dari 0.`)) return;
    setMsg(''); setBusy(true);
    try {
      const { data, error } = await supabase.rpc('bix_leader_restore_expired' as never, { p_users: expiredShown.map(l => l.user_id) } as never);
      if (error) throw new Error(error.message);
      setMsg(`${(data as unknown as { restored?: number } | null)?.restored ?? 0} akun dipulihkan.`);
      qc.invalidateQueries({ queryKey: ['owner-leaders'] }); qc.invalidateQueries({ queryKey: ['leader-30d'] });
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal memulihkan'); } finally { setBusy(false); }
  };
  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold ${on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`;
  const LANES: { id: 'all' | Lane; label: string }[] = [{ id: 'all', label: 'Semua jalur' }, { id: 'owner1', label: 'Jalur Admin 1' }, { id: 'owner2', label: 'Jalur Admin 2' }];
  const STATES: { id: 'all' | RosterState; label: string }[] = [{ id: 'all', label: `Semua (${inLane.length})` }, { id: 'active', label: `Aktif (${count('active')})` }, { id: 'expired', label: `Perlu pemulihan (${count('expired')})` }, { id: 'qualified', label: `Qualified (${count('qualified')})` }];
  const act = async (id: string, status: 'approved' | 'rejected', cur: number, req: boolean) => {
    setMsg('');
    try { await review({ data: { userId: id, status, virtualUsd: Number(edit[id] ?? cur), requireTurnover: req } }); setMsg('Saved.'); qc.invalidateQueries({ queryKey: ['owner-leaders'] }); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Failed to save'); }
  };
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">{kind === 'leader' ? 'Target 3× of personal real staking turnover.' : 'Target 5× of L1 team real staking turnover.'} Kunci 360 hari. Hangus otomatis bila dalam 30 hari omset riil kurang dari 10% nilai paket. Akun virtual, clone dan loan lain tidak dihitung.</p>
    <div className="grid grid-cols-2 gap-2">{(['owner1', 'owner2'] as const).map(k => <div key={k} className="rounded-2xl border border-border bg-card/70 p-3">
      <div className="text-[10px] font-black tracking-widest text-muted-foreground">{k === 'owner1' ? 'JALUR ADMIN 1' : 'JALUR ADMIN 2'}</div>
      <div className="mt-1 text-lg font-black text-primary">{usd(sum[k].capital)}</div>
      <div className="text-[11px] text-muted-foreground">Modal berjalan</div>
      <div className="mt-1.5 text-[11px]"><span className="text-foreground">{sum[k].active + sum[k].qualified} aktif</span> · <span className={sum[k].expired ? 'text-destructive' : 'text-muted-foreground'}>{sum[k].expired} perlu pemulihan</span></div>
    </div>)}</div>
    {lanesQ.error && <p className="text-xs text-destructive">Jalur admin belum terbaca: {(lanesQ.error as Error).message}</p>}
    <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter jalur">{LANES.map(o => <button key={o.id} type="button" aria-pressed={lane === o.id} onClick={() => setLane(o.id)} className={chip(lane === o.id)}>{o.label}</button>)}</div>
    <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter status">{STATES.map(o => <button key={o.id} type="button" aria-pressed={state === o.id} onClick={() => setState(o.id)} className={chip(state === o.id)}>{o.label}</button>)}</div>
    {state === 'expired' && expiredShown.length > 0 && <Button size="sm" variant="secondary" disabled={busy} onClick={restoreAll}>{busy ? 'Memulihkan…' : `Pulihkan semua yang tampil (${expiredShown.length})`}</Button>}
    <div className="relative">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/>
      <Input type="search" aria-label="Cari ID BIX atau username" placeholder="Cari ID BIX / username…" value={search} onChange={e => setSearch(e.target.value)} className="h-11 pl-9 pr-11"/>
      {search && <Button type="button" size="icon" variant="ghost" aria-label="Hapus pencarian" title="Hapus pencarian" className="absolute right-1 top-1/2 size-9 -translate-y-1/2" onClick={() => setSearch('')}><X size={16}/></Button>}
    </div>
    <p className="text-xs text-muted-foreground" role="status">{rows.length} dari {accounts.length} akun</p>
    {msg && <p className="text-xs text-primary">{msg}</p>}
    {rows.length === 0 && <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">{search.trim() ? 'ID atau username tidak ditemukan di tab ini.' : 'No accounts yet.'}</p>}
    {rows.map(l => {
      const s = l.stats; const base = Number(s?.base ?? l.virtual_usd); const mult = kind === 'leader' ? 3 : 5;
      const done = kind === 'leader' ? Number(s?.own_stake ?? 0) : Number(s?.turnover ?? 0); const target = base * mult;
      const pct = target > 0 ? Math.min(100, (done / target) * 100) : 0;
      const st = rosterState(l); const ln = laneOf(lanes, l.user_id);
      return <div key={l.user_id} className="rounded-2xl border border-border bg-card/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0"><div className="truncate text-sm font-bold">{l.username || l.full_name || l.user_id.slice(0, 8)}</div>{l.code && <div className="text-[11px] text-muted-foreground">{l.code}</div>}{lanes && <div className={`mt-0.5 inline-block rounded-full border px-1.5 py-px text-[9px] font-black tracking-wider ${ln === 'owner2' ? 'border-chart-2/50 text-chart-2' : 'border-primary/50 text-primary'}`}>{ln === 'owner2' ? 'JALUR ADMIN 2' : 'JALUR ADMIN 1'}</div>}<div className="text-[11px] text-muted-foreground">Paket {usd(base)}{l.loan_package_id ? ` · ${l.loan_package_id}` : ''}</div></div>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${st === 'expired' ? 'bg-destructive/15 text-destructive' : s?.qualified ? 'bg-chart-2/15 text-chart-2' : l.status === 'approved' ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>{l.cancel_reason === 'wrong_package' ? 'NORMAL · SALAH PAKET' : st === 'expired' ? 'HANGUS' : s?.qualified ? 'QUALIFIED' : l.status.toUpperCase()}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${pct}%` }}/></div>
        <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{usd(done)} / {usd(target)} ({mult}×)</span><span>{pct.toFixed(0)}%</span></div>
        {l.status === 'approved' && l.require_turnover && <Expiry30 userId={l.user_id}/>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input className="h-8 w-28 text-xs" inputMode="decimal" value={edit[l.user_id] ?? String(l.virtual_usd)} onChange={e => setEdit(v => ({ ...v, [l.user_id]: e.target.value }))} aria-label="Package value USD"/>
          <Button size="sm" onClick={() => act(l.user_id, 'approved', l.virtual_usd, l.require_turnover)}>Save / Approve</Button>
          <Button size="sm" variant="outline" onClick={() => act(l.user_id, 'rejected', l.virtual_usd, l.require_turnover)}>Reject</Button>
          {l.require_turnover && <Button size="sm" variant="secondary" onClick={async () => { setMsg(''); try { await extend({ data: { userId: l.user_id } }); setMsg('Diperpanjang 30 hari.'); qc.invalidateQueries({ queryKey: ['owner-leaders'] }); qc.invalidateQueries({ queryKey: ['leader-30d'] }); } catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal memperpanjang'); } }}>Perpanjang 30 Hari</Button>}
        </div>
        <AccessSwitch userId={l.user_id} value={(l as { owner_access?: string }).owner_access ?? 'normal'} onDone={m => { setMsg(m); qc.invalidateQueries({ queryKey: ['owner-leaders'] }); }}/>
      </div>;
    })}
  </div>;
}

const ACCESS = [
  { v: 'normal', label: 'Normal', hint: 'Aturan target berlaku' },
  { v: 'active_bonus', label: 'Buka Bonus Aktif', hint: 'Bonus real USDT saja; profit bantuan tetap terkunci' },
  { v: 'open', label: 'Open', hint: 'Exempt from all requirements' },
  { v: 'closed', label: 'Close', hint: 'Bekukan WD & transfer' },
] as const;

function AccessSwitch({ userId, value, onDone }: { userId: string; value: string; onDone: (m: string) => void }) {
  const save = useServerFn(setLeaderAccess); const [busy, setBusy] = useState(false);
  return <div className="mt-2 rounded-xl border border-border p-2">
    <div className="text-[10px] font-black tracking-widest text-muted-foreground">SPONSORED ACCOUNT ACCESS · OWNER 1</div>
    <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Sponsored account access">{ACCESS.map(a => <Button key={a.v} type="button" variant="outline" role="radio" aria-checked={value === a.v} disabled={busy}
      onClick={async () => { if (value === a.v) return; if (a.v !== 'normal' && !confirm(`${a.label} this account? ${a.hint}.`)) return; setBusy(true); try { await save({ data: { userId, access: a.v } }); onDone(`Access changed to ${a.label}.`); } catch (e) { onDone(e instanceof Error ? e.message : 'Failed to change access.'); } finally { setBusy(false); } }}
      className={`h-auto min-w-0 flex-col items-start whitespace-normal rounded-lg border px-2 py-1.5 text-left text-[11px] font-bold ${value === a.v ? (a.v === 'closed' ? 'border-destructive bg-destructive/15 text-destructive' : a.v === 'open' ? 'border-chart-2 bg-chart-2/15 text-chart-2' : 'border-primary bg-primary/15 text-primary') : 'border-border text-muted-foreground'}`}>
      {a.label}<span className="block text-[9px] font-medium opacity-80">{a.hint}</span></Button>)}</div>
  </div>;
}

function Candidates() {
  const load = useServerFn(getLeaderCandidates); const [f, setF] = useState('');
  const q = useQuery({ queryKey: ['owner-leader-candidates'], queryFn: () => load() });
  const rows = (q.data?.members ?? []).filter(m => !f || `${m.username} ${m.full_name}`.toLowerCase().includes(f.toLowerCase()));
  return <div className="space-y-2">
    <Input placeholder="Search username…" value={f} onChange={e => setF(e.target.value)}/>
    <p className="text-xs text-muted-foreground">{rows.length} member belum mengambil paket leader maupun loan. Tambahkan lewat Admin panel → Leader.</p>
    {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
    <div className="divide-y divide-border rounded-2xl border border-border">{rows.slice(0, 100).map(m => <div key={m.user_id} className="flex justify-between px-3 py-2 text-sm"><span className="truncate">{m.username || m.user_id.slice(0, 8)}</span><span className="truncate text-xs text-muted-foreground">{m.full_name}</span></div>)}</div>
  </div>;
}

function Packages() {
  const load = useServerFn(getLoanPackages); const save = useServerFn(saveLoanPackages); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['loan-packages'], queryFn: () => load() });
  const [cfg, setCfg] = useState<LoanConfig | null>(null); const [msg, setMsg] = useState('');
  useEffect(() => { if (q.data) setCfg(q.data); }, [q.data]);
  if (!cfg) return <p className="text-sm text-muted-foreground">{q.error ? (q.error as Error).message : 'Loading…'}</p>;
  const set = (i: number, p: Partial<LoanConfig['packages'][number]>) => setCfg({ packages: cfg.packages.map((r, j) => j === i ? { ...r, ...p } : r) });
  const remove = (i: number) => { if (cfg.packages.length > 1 && confirm(`Delete package ${cfg.packages[i]?.id}?`)) setCfg({ packages: cfg.packages.filter((_, j) => j !== i) }); };
  const add = () => setCfg({ packages: [...cfg.packages, { id: `PAKET${cfg.packages.length + 1}`, usd: 100, enabled: true, quota: 10 }] });
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">All packages: 360 days · 5× target · member popups immediately reflect changes after saving. Packages already claimed by members remain active.</p>
    {cfg.packages.map((p, i) => <div key={i} className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-card/70 p-3">
      <label className="text-[10px] text-muted-foreground">Nama<Input className="h-8 w-32 uppercase" value={p.id} onChange={e => set(i, { id: e.target.value.toUpperCase() })}/></label>
      <label className="text-[10px] text-muted-foreground">USD value<Input className="h-8 w-28" inputMode="decimal" value={p.usd} onChange={e => set(i, { usd: Number(e.target.value) || 0 })}/></label>
      <label className="text-[10px] text-muted-foreground">Kuota sponsor<Input className="h-8 w-20" inputMode="numeric" value={p.quota} onChange={e => set(i, { quota: Number(e.target.value) || 1 })}/></label>
      <label className="flex h-8 items-center gap-2 text-xs"><Switch checked={p.enabled} onCheckedChange={v => set(i, { enabled: v })}/>{p.enabled ? 'Open' : 'Close'}</label>
      <Button size="sm" variant="outline" className="h-8 text-destructive" disabled={cfg.packages.length <= 1} onClick={() => remove(i)}>Delete</Button>
    </div>)}
    <Button variant="outline" onClick={add} disabled={cfg.packages.length >= 20}>+ Add package</Button>
    {msg && <p className="text-xs text-primary">{msg}</p>}
    <Button onClick={async () => { setMsg(''); try { const r = await save({ data: cfg }); setCfg(r); qc.invalidateQueries({ queryKey: ['loan-packages'] }); qc.invalidateQueries({ queryKey: ['loan-packages-member'] }); setMsg('Paket loan tersimpan.'); } catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal'); } }}>Save loan package</Button>
  </div>;
}

type Recipient = { user_id: string; username: string | null; code: string | null; received: number; transfer_balance: number; leader_virtual: number; wallet_balance: number; kind: string | null };

function VusdtWithdraw() {
  const qc = useQueryClient(); const [f, setF] = useState(''); const [amt, setAmt] = useState<Record<string, string>>({}); const [msg, setMsg] = useState('');
  const q = useQuery({ queryKey: ['vusdt-recipients'], queryFn: async () => { const { data, error } = await supabase.rpc('bix_vusdt_recipients' as never); if (error) throw error; return (data ?? []) as unknown as Recipient[]; } });
  const rows = (q.data ?? []).filter(r => !f || `${r.username} ${r.code}`.toLowerCase().includes(f.toLowerCase()));
  const pull = async (r: Recipient, max: number, full: boolean) => {
    const v = full ? max : Number(amt[r.user_id]);
    if (!v || v <= 0) return setMsg('Enter withdrawal amount.');
    if (!confirm(`Withdraw ${usd(v)} virtual USDT from ${r.username || r.code}?`)) return;
    setMsg('');
    const { error } = await supabase.rpc('bix_vusdt_clawback' as never, { p_user: r.user_id, p_amount: Math.round(v * 100) / 100, p_note: 'Owner 1' } as never);
    if (error) return setMsg(error.message);
    setMsg(`Successfully withdrew ${usd(v)}.`); setAmt(a => ({ ...a, [r.user_id]: '' })); qc.invalidateQueries({ queryKey: ['vusdt-recipients'] }); qc.invalidateQueries({ queryKey: ['owner-leaders'] });
  };
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">Withdraw virtual USDT balance from members/leaders who received Owner 1 transfers. Any amount up to the remaining virtual balance not used for staking.</p>
    <Input placeholder="Search username / code…" value={f} onChange={e => setF(e.target.value)}/>
    {msg && <p className="text-xs text-primary">{msg}</p>}
    {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
    {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
    {rows.length === 0 && !q.isLoading && <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">No recipients yet.</p>}
    {rows.map(r => { const max = Math.max(0, Math.min(Number(r.transfer_balance) + Number(r.leader_virtual), Number(r.wallet_balance)));
      return <div key={r.user_id} className="rounded-2xl border border-border bg-card/70 p-3">
        <div className="flex justify-between gap-2"><div className="min-w-0"><div className="truncate text-sm font-bold">{r.username || r.code || r.user_id.slice(0, 8)}</div><div className="text-[11px] text-muted-foreground">{r.code}{r.kind ? ` · ${r.kind === 'loan' ? 'Loan' : 'Leader'}` : ''} · diterima {usd(r.received)}</div></div>
          <div className="text-right"><div className="text-sm font-black text-primary">{usd(max)}</div><div className="text-[10px] text-muted-foreground">withdrawable</div></div></div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Input className="h-8 w-28 text-xs" inputMode="decimal" placeholder="Amount" value={amt[r.user_id] ?? ''} onChange={e => setAmt(a => ({ ...a, [r.user_id]: e.target.value }))}/>
          <Button size="sm" disabled={max <= 0} onClick={() => pull(r, max, false)}>Withdraw</Button>
          <Button size="sm" variant="outline" disabled={max <= 0} onClick={() => pull(r, max, true)}>Withdraw all</Button>
        </div>
      </div>; })}
  </div>;
}

function Expiry30({ userId }: { userId: string }) {
  const q = useQuery({ queryKey: ['leader-30d', userId], queryFn: async () => { const { data } = await supabase.rpc('bix_leader_30d_progress' as never, { p_user: userId } as never); return data as unknown as { deadline: string; required: number; achieved: number; expired_at: string | null } | null; } });
  const d = q.data; if (!d) return null;
  const met = Number(d.achieved) >= Number(d.required);
  const days = Math.ceil((new Date(d.deadline).getTime() - Date.now()) / 86400000);
  const label = d.expired_at ? 'HANGUS' : met ? 'Syarat 10% tercapai' : days > 0 ? `${days} days left` : 'Awaiting expiration process';
  return <div className={`mt-2 rounded-lg border px-2 py-1 text-[11px] ${d.expired_at || (!met && days <= 0) ? 'border-destructive/50 text-destructive' : met ? 'border-chart-2/40 text-chart-2' : 'border-border text-muted-foreground'}`}>
    Batas 30 hari: omset {usd(d.achieved)} / min {usd(d.required)} (10%) · <b>{label}</b>
  </div>;
}
