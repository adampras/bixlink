import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { getReviewerQueue, getReviewerSettings, reviewerDecide, getReviewerPermissions, type ReviewerPermissions } from '@/lib/reviewer.functions';
import { BixShell } from '@/components/BixShell';
import { Button } from '@/components/ui/button';
import { Check, X, Percent, Wallet, TrendingUp, Users, Crown, Contact } from 'lucide-react';
import { dateTime, money } from '@/lib/bixlink';
import { AdminStakingControls } from '@/components/AdminStakingControls';
import { AdminBixMarket } from '@/components/AdminBixMarket';
import { AdminReferrals } from '@/components/AdminReferrals';
import { NetworkLeaders } from '@/components/NetworkLeaders';
import { OwnerRevenueTable } from '@/components/OwnerRevenueTable';
import { ReviewerDepositWallet } from '@/components/ReviewerDepositWallet';
import { ReviewerMultiWallets } from '@/components/ReviewerMultiWallets';
import { AdminCreateAccount } from '@/components/AdminCreateAccount';
import { AdminChangeEmail } from '@/components/AdminChangeEmail';
import { DepositAudit } from '@/components/DepositAudit';
import { DepositRecovery } from '@/components/DepositRecovery';
import { ReviewerSponsoredLeader } from '@/components/ReviewerSponsoredLeader';
import { useMember } from '@/lib/useMember';
import { useWithdrawAlerts } from '@/lib/use-withdraw-alerts';
import { WdIdentityCard, useWdIdentities } from '@/components/WdIdentity';
import { ReviewerFinance } from '@/components/ReviewerFinance';
import { ReviewerMembers } from '@/components/ReviewerMembers';
import { useQueryClient } from '@tanstack/react-query';

export const Route = createFileRoute('/review')({
  head: () => ({ meta: [{ title: 'ADMIN PANEL BIX — BIXLINK' }, { name: 'description', content: 'Limited BIXLINK review console.' }, { property: 'og:title', content: 'ADMIN PANEL BIX — BIXLINK' }, { property: 'og:description', content: 'Limited review console.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex' }] }),
  component: Review,
});

type Item = Awaited<ReturnType<typeof getReviewerQueue>>['items'][number];

function Review() {
  const { user } = useMember(); const qc = useQueryClient();
  const [leaderVersion, setLeaderVersion] = useState(0);
  const withdraws = useWithdrawAlerts(user?.id, Boolean(user));
  const load = useServerFn(getReviewerQueue); const decide = useServerFn(reviewerDecide); const loadSettings = useServerFn(getReviewerSettings);
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getReviewerSettings>> | null>(null);
  const [tab, setTab] = useState('APY'); const loadPerms = useServerFn(getReviewerPermissions); const [perms, setPerms] = useState<ReviewerPermissions | null>(null);
  const refreshSettings = async () => { setSettings(await loadSettings()); };
  const [state, setState] = useState<'loading' | 'signin' | 'denied' | 'ready'>('loading');
  const [items, setItems] = useState<Item[]>([]); const [filter, setFilter] = useState('pending'); const [msg, setMsg] = useState(''); const [search, setSearch] = useState('');
  const refresh = async () => { const r = await load(); if (!r.reviewer) { setState('denied'); return; } setItems(r.items); const p = await loadPerms(); setPerms(p); const first = TABS.find(t => p[t.perm]); const current = TABS.find(t => t.label === tab); if (first && (!current || !p[current.perm])) setTab(first.label); await refreshSettings(); setState('ready'); };
  useEffect(() => { supabase.auth.getUser().then(({ data }) => { if (!data.user) setState('signin'); else refresh().catch(() => setState('denied')); }); }, []);
  useEffect(() => {
    if (state !== 'ready' || !perms?.wallet) return;
    let alive = true;
    void load().then(result => { if (alive) setItems(result.items); }).catch(() => {});
    return () => { alive = false; };
  }, [withdraws.dataUpdatedAt, state, perms?.wallet]);
  useEffect(() => {
    const openWallet = () => { if (perms?.wallet && sessionStorage.getItem('bix-review-wallet-tab') === 'yes') { sessionStorage.removeItem('bix-review-wallet-tab'); setTab('Wallet'); } };
    openWallet(); window.addEventListener('bix-review-open-wallet', openWallet);
    return () => window.removeEventListener('bix-review-open-wallet', openWallet);
  }, [perms?.wallet]);
  const byStatus = items.filter(t => filter === 'all' || t.status === filter);
  const who = useWdIdentities(byStatus.map(t => t.id));
  const needle = search.trim().toLowerCase();
  const list = needle ? byStatus.filter(t => { const p = who.data?.[t.id]; return [t.tx_hash, t.address, p?.username, p?.fullName, p?.code, p?.whatsapp].some(v => v?.toLowerCase().includes(needle)); }) : byStatus;
  return <BixShell><main className="mx-auto min-h-[75vh] max-w-7xl px-5 py-8 md:px-8">
    <div className="eyebrow">BIXLINK</div><h1 className="mt-2 font-display text-3xl font-bold">ADMIIN PANEL</h1>
    {state === 'loading' ? <p className="mt-8 text-muted-foreground">Checking access…</p>
      : state === 'signin' ? <Button asChild className="mt-8 rounded-full"><Link to="/auth">Sign in</Link></Button>
      : state === 'denied' ? <p className="mt-8 text-destructive">This account is not an ADMIN PANEL BIX account.</p>
      : <>
        <nav aria-label="Owner 2 sections" className="mt-6 grid grid-cols-2 gap-2 border-b border-border pb-4 sm:grid-cols-4">{TABS.filter(t => perms?.[t.perm]).map(({ label, icon: Icon }) => <Button key={label} variant={tab === label ? 'default' : 'outline'} aria-pressed={tab === label} className="h-11 min-w-0 gap-2" onClick={() => { setTab(label); setMsg(''); }}><Icon size={16}/>{label}{label === 'Wallet' && Number(withdraws.data?.count) > 0 && <span className="rounded-full bg-destructive px-1.5 text-xs text-destructive-foreground">{withdraws.data?.count}</span>}</Button>)}</nav>
        {perms && !TABS.some(t => perms[t.perm]) && <p className="mt-6 text-sm text-muted-foreground">Owner 1 has not granted access to any sections for this account.</p>}
        {msg && <p role="status" className="mt-4 text-sm text-chart-2">{msg}</p>}
        {tab === 'Wallet' && perms?.wallet && <><ReviewerFinance/><ReviewerDepositWallet wallet={settings?.wallet ?? null} title="WALLET A · ANY AMOUNT (TxID)" onSaved={refreshSettings} onMessage={setMsg}/><ReviewerDepositWallet wallet={settings?.uniqueWallet ?? null} title="WALLET B · UNIQUE CODE (3 digits)" onSaved={refreshSettings} onMessage={setMsg}/><ReviewerMultiWallets onMessage={setMsg}/><DepositRecovery onMessage={(m) => { setMsg(m); void refresh(); }}/><OwnerRevenueTable/><DepositAudit onMessage={setMsg}/><h2 className="mt-10 font-display text-lg font-bold">Tinjau Deposit & Penarikan</h2><div className="mt-4 flex flex-wrap gap-2">{([['pending', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak'], ['all', 'Semua']] as const).map(([s, label]) => <Button key={s} size="sm" variant={filter === s ? 'default' : 'outline'} className="rounded-full" onClick={() => setFilter(s)}>{label}</Button>)}</div>
        <input aria-label="Cari transaksi" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari username, kode BIX, WhatsApp, TxID atau alamat wallet" className="mt-3 h-10 w-full rounded-full border border-border bg-background px-4 text-sm"/>
        <div className="mt-5 space-y-2">{list.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4 text-xs">
          <div className="min-w-0"><b className="text-sm">{t.type === 'withdraw' ? 'Penarikan' : 'Deposit'}</b> · {dateTime(t.created_at)}<div className="break-all font-mono text-muted-foreground">{t.tx_hash ?? t.address}</div>{t.type === 'deposit' && t.status === 'pending' && t.tx_hash && !t.verified_at && <div className="font-bold text-destructive">Blockchain: belum terbukti · tombol setuju akan mengecek blockchain dan ditolak bila dana tidak masuk.</div>}<WdIdentityCard who={who.data?.[t.id]} showNetwork={false}/></div>
          <div className="flex items-center gap-3"><div className="text-right"><div className="text-chart-3">{money(Number(t.amount_usd))}</div>{Number(t.fee_usd) > 0 && <div className="text-muted-foreground">send {money(Number(t.net_usd))}</div>}<div className={t.status === 'approved' ? 'text-chart-2' : t.status === 'rejected' ? 'text-destructive' : 'text-chart-3'}>{t.status === 'approved' ? 'Disetujui' : t.status === 'rejected' ? 'Ditolak' : 'Menunggu'}</div></div>
            {t.status === 'pending' && (['approved', 'rejected'] as const).map(s => <Button key={s} size="icon" variant={s === 'approved' ? 'default' : 'destructive'} className="rounded-full" title={s} onClick={async () => { try { await decide({ data: { id: t.id, status: s } }); await refresh(); await qc.invalidateQueries({ queryKey: ['admin-pending-withdraws'] }); setMsg(`Marked ${s}.`); } catch (e) { setMsg(e instanceof Error && e.message ? e.message : 'Could not update.'); } }}>{s === 'approved' ? <Check /> : <X />}</Button>)}</div>
        </div>)}{!list.length && <p className="text-sm text-muted-foreground">Tidak ada transaksi.</p>}</div></>}
        {tab === 'Member' && perms?.wallet && <ReviewerMembers/>}
        {tab === 'APY' && perms?.apy && <AdminStakingControls onMessage={setMsg}/>}
        {tab === 'Market' && perms?.market && <AdminBixMarket initialPrice={Number(settings?.market?.priceUsd ?? 0.84291)} initialMovement={settings?.market?.movement} onMessage={setMsg} onSaved={refreshSettings}/>}
        {tab === 'Referral' && perms?.referral && <AdminReferrals key={JSON.stringify(settings?.referrals)} initial={settings?.referrals} onMessage={setMsg} onSaved={refreshSettings} settingsOnly/>}
        {tab === 'Leader' && perms?.leaders && <><ReviewerSponsoredLeader onSaved={() => setLeaderVersion(value => value + 1)}/><NetworkLeaders key={leaderVersion} onMessage={setMsg}/></>}
        <AdminCreateAccount onMessage={setMsg} title="Create member account (under your network)"/>
        <AdminChangeEmail onMessage={setMsg}/>
      </>}
  </main></BixShell>;
}

const TABS = [{ label: 'APY', icon: Percent, perm: 'apy' }, { label: 'Wallet', icon: Wallet, perm: 'wallet' }, { label: 'Member', icon: Contact, perm: 'wallet' }, { label: 'Market', icon: TrendingUp, perm: 'market' }, { label: 'Referral', icon: Users, perm: 'referral' }, { label: 'Leader', icon: Crown, perm: 'leaders' }] as const;
