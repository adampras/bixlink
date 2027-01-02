import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { getReviewerQueue, getReviewerSettings, reviewerDecide, getReviewerPermissions, type ReviewerPermissions } from '@/lib/reviewer.functions';
import { BixShell } from '@/components/BixShell';
import { Button } from '@/components/ui/button';
import { ClipboardCheck, Coins, Contact, Crown, LayoutDashboard, Percent, Settings, type LucideIcon } from 'lucide-react';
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
import { useWdIdentities } from '@/components/WdIdentity';
import { ReviewerQueueCard } from '@/components/ReviewerQueueCard';
import { ReviewerFinance } from '@/components/ReviewerFinance';
import { ReviewerMembers } from '@/components/ReviewerMembers';
import { LoanProfitSwitch } from '@/components/LoanProfitSwitch';
import { StakeModeSwitch } from '@/components/StakeModeSwitch';
import { ReviewerBixSupply } from '@/components/ReviewerBixSupply';
import { CapControlSwitch } from '@/components/CapControlSwitch';
import { BixTransferSwitch } from '@/components/BixTransferSwitch';
import { FiatSelfSwitch } from '@/components/FiatSelfSwitch';
import { QrisDepositAdmin } from '@/components/QrisDepositAdmin';
import { UsdtTransferSwitch } from '@/components/UsdtTransferSwitch';
import { ReviewerPassive } from '@/components/ReviewerPassive';
import { AdminFold, AdminNavigation, type AdminGroup } from '@/components/AdminNavigation';
import { AdminWorkspace } from '@/components/AdminWorkspace';
import { useQueryClient } from '@tanstack/react-query';

export const Route = createFileRoute('/review')({
  validateSearch: z.object({ tab: z.string().default('Ringkasan').catch('Ringkasan') }),
  head: () => ({ meta: [{ title: 'ADMIN PANEL BIX — BIXLINK' }, { name: 'description', content: 'Panel admin BIXLINK untuk meninjau transaksi dan mengelola jaringan.' }, { property: 'og:title', content: 'ADMIN PANEL BIX — BIXLINK' }, { property: 'og:description', content: 'Tinjau transaksi dan kelola jaringan BIXLINK.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex' }] }),
  component: Review,
});

type Item = Awaited<ReturnType<typeof getReviewerQueue>>['items'][number];
type ReviewerTab = 'Ringkasan' | 'Transaksi' | 'Member' | 'Staking' | 'BIX & Harga' | 'Bonus & Leader' | 'Pengaturan';
type ReviewerGroup = Omit<AdminGroup, 'tabs'> & { tabs: [ReviewerTab, string][] };

const REVIEW_GROUPS: ReviewerGroup[] = [
  { title: '1 · Operasional', tone: 'cyan', hint: 'Ringkasan, transaksi dan member', tabs: [
    ['Ringkasan', 'dashboard utama pintasan keuangan omzet'],
    ['Transaksi', 'wallet deposit withdraw wd penarikan persetujuan menunggu recovery audit laporan pendapatan'],
    ['Member', 'akun jaringan daftar profit pasif bantuan loan klaim capping cap pencarian id user'],
  ] },
  { title: '2 · Staking & BIX', tone: 'emerald', hint: 'Paket, suplai, harga dan chart', tabs: [
    ['Staking', 'apy yield profit harian paket durasi metode usdt bix desain'],
    ['BIX & Harga', 'market suplai pembelian riwayat referensi price chart grafik pergerakan'],
  ] },
  { title: '3 · Tim & Akun', tone: 'gold', hint: 'Bonus, leader dan pengaturan', tabs: [
    ['Bonus & Leader', 'referral komisi sponsor leader loan profit pasif'],
    ['Pengaturan', 'setting wallet alamat penerimaan deposit buat akun ubah email member'],
  ] },
];
const ALL_TABS = REVIEW_GROUPS.flatMap(group => group.tabs.map(([name]) => name));
const TAB_DETAILS: Record<ReviewerTab, { icon: LucideIcon; description: string }> = {
  Ringkasan: { icon: LayoutDashboard, description: 'Keuangan dan pintasan pekerjaan' },
  Transaksi: { icon: ClipboardCheck, description: 'Deposit, penarikan, pemulihan dan laporan' },
  Member: { icon: Contact, description: 'Daftar member, profit pasif dan capping' },
  Staking: { icon: Percent, description: 'Metode, profit harian dan paket' },
  'BIX & Harga': { icon: Coins, description: 'Suplai, riwayat, harga dan grafik' },
  'Bonus & Leader': { icon: Crown, description: 'Referral, leader dan profit pinjaman' },
  Pengaturan: { icon: Settings, description: 'Wallet penerimaan dan akun member' },
};

function isReviewerTab(value: string): value is ReviewerTab {
  return (ALL_TABS as string[]).includes(value);
}

function canOpenTab(tab: ReviewerTab, perms: ReviewerPermissions | null): boolean {
  if (tab === 'Ringkasan' || tab === 'Pengaturan') return true;
  if (!perms) return false;
  if (tab === 'Transaksi' || tab === 'Member') return perms.wallet;
  if (tab === 'Staking') return perms.apy;
  if (tab === 'BIX & Harga') return perms.wallet || perms.market;
  return perms.referral || perms.leaders;
}

function Review() {
  const { user } = useMember();
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const requestedTab = Route.useSearch().tab;
  const tab: ReviewerTab = isReviewerTab(requestedTab) ? requestedTab : 'Ringkasan';
  const [leaderVersion, setLeaderVersion] = useState(0);
  const withdraws = useWithdrawAlerts(user?.id, Boolean(user));
  const load = useServerFn(getReviewerQueue);
  const decide = useServerFn(reviewerDecide);
  const loadSettings = useServerFn(getReviewerSettings);
  const loadPerms = useServerFn(getReviewerPermissions);
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getReviewerSettings>> | null>(null);
  const [perms, setPerms] = useState<ReviewerPermissions | null>(null);
  const [state, setState] = useState<'loading' | 'signin' | 'denied' | 'ready'>('loading');
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState('pending');
  const [msg, setMsg] = useState('');
  const [search, setSearch] = useState('');
  const [deciding, setDeciding] = useState<string | null>(null);

  const refreshSettings = async () => { setSettings(await loadSettings()); };
  const refresh = async () => {
    const result = await load();
    if (!result.reviewer) { setState('denied'); return; }
    setItems(result.items);
    setPerms(await loadPerms());
    await refreshSettings();
    setState('ready');
  };
  const selectTab = (next: ReviewerTab) => {
    setMsg('');
    void navigate({ search: previous => ({ ...previous, tab: next }) });
  };

  useEffect(() => { supabase.auth.getUser().then(({ data }) => { if (!data.user) setState('signin'); else refresh().catch(() => setState('denied')); }); }, []);
  useEffect(() => {
    if (state !== 'ready' || !perms?.wallet) return;
    let alive = true;
    void load().then(result => { if (alive) setItems(result.items); }).catch(() => {});
    return () => { alive = false; };
  }, [withdraws.dataUpdatedAt, state, perms?.wallet]);
  useEffect(() => {
    if (state === 'ready' && perms && !canOpenTab(tab, perms)) selectTab('Ringkasan');
  }, [state, perms, tab]);
  useEffect(() => {
    const openWallet = () => {
      if (perms?.wallet && sessionStorage.getItem('bix-review-wallet-tab') === 'yes') {
        sessionStorage.removeItem('bix-review-wallet-tab');
        setFilter('pending');
        selectTab('Transaksi');
      }
    };
    openWallet();
    window.addEventListener('bix-review-open-wallet', openWallet);
    return () => window.removeEventListener('bix-review-open-wallet', openWallet);
  }, [perms?.wallet]);

  const byStatus = items.filter(item => filter === 'all' || item.status === filter);
  const who = useWdIdentities(byStatus.map(item => item.id));
  const needle = search.trim().toLowerCase();
  const list = needle ? byStatus.filter(item => {
    const identity = who.data?.[item.id];
    return [item.tx_hash, item.address, identity?.username, identity?.fullName, identity?.code, identity?.whatsapp].some(value => value?.toLowerCase().includes(needle));
  }) : byStatus;
  const pending = items.filter(item => item.status === 'pending');
  const pendingDeposits = pending.filter(item => item.type === 'deposit').length;
  const pendingWithdraws = pending.filter(item => item.type === 'withdraw').length;
  const groups = REVIEW_GROUPS.map(group => ({ ...group, tabs: group.tabs.filter(([name]) => canOpenTab(name, perms)) })).filter(group => group.tabs.length > 0);
  const visibleTabs = ALL_TABS.filter(name => canOpenTab(name, perms));
  const hasGrantedSection = perms ? Object.values(perms).some(Boolean) : false;

  return <BixShell><main className="mx-auto min-h-[75vh] max-w-7xl px-5 py-8 md:px-8">
    <div className="eyebrow">BIXLINK</div><h1 className="mt-2 font-display text-3xl font-bold">ADMIN PANEL</h1>
    {state === 'loading' ? <p className="mt-8 text-muted-foreground">Memeriksa akses…</p>
      : state === 'signin' ? <Button asChild className="mt-8 rounded-full"><Link to="/auth">Masuk</Link></Button>
      : state === 'denied' ? <p className="mt-8 text-destructive">Akun ini tidak memiliki akses panel admin.</p>
      : <>
        <AdminNavigation language="id" groups={groups} tab={tab} onSelect={next => { if (isReviewerTab(next)) selectTab(next); }}/>
        <div id="admin-content"/>
        {perms && !hasGrantedSection && <p className="mt-6 text-sm text-muted-foreground">Belum ada izin pengelolaan yang dibuka untuk akun ini.</p>}
        {msg && <p role="status" className="mt-4 text-sm text-chart-2">{msg}</p>}

        {tab === 'Ringkasan' && <section aria-label="Ringkasan Admin" className="mt-6">
          <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><LayoutDashboard size={20}/></span><div className="min-w-0"><h2 className="font-display text-xl font-black">Ringkasan Admin</h2><p className="mt-1 text-sm text-muted-foreground">Pantau pekerjaan yang menunggu, lalu buka menu yang diperlukan.</p></div></div>
          {perms?.wallet && <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              ['Transaksi menunggu', pending.length, 'Deposit dan penarikan', 'border-primary/40 hover:border-primary', 'text-primary'],
              ['Deposit menunggu', pendingDeposits, 'Perlu pemeriksaan deposit', 'border-chart-2/40 hover:border-chart-2', 'text-chart-2'],
              ['Penarikan menunggu', pendingWithdraws, 'Perlu persetujuan penarikan', 'border-destructive/40 hover:border-destructive', 'text-destructive'],
            ].map(([label, count, note, edge, ink]) => <button key={String(label)} type="button" onClick={() => { setFilter('pending'); selectTab('Transaksi'); }} className={`min-w-0 rounded-[18px] border bg-card p-4 text-left transition-colors ${edge}`}>
              <span className="block text-xs text-muted-foreground">{label}</span><b className={`numeric mt-1 block text-2xl ${ink}`}>{count}</b><span className="mt-1 block text-[11px] text-muted-foreground">{note}</span>
            </button>)}
          </div>}
          {perms?.wallet ? <ReviewerFinance/> : <p className="mt-5 rounded-[18px] border border-border bg-card p-4 text-sm text-muted-foreground">Ringkasan keuangan tersedia saat izin Wallet dibuka.</p>}
          <div className="mt-8"><h3 className="font-display text-lg font-bold">Pintasan Pekerjaan</h3><div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{visibleTabs.filter(name => name !== 'Ringkasan').map(name => {
            const detail = TAB_DETAILS[name]; const Icon = detail.icon;
            return <button key={name} type="button" onClick={() => selectTab(name)} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-[18px] border border-border bg-card p-4 text-left transition-colors hover:border-primary/60">
              <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><Icon size={19}/></span><span className="min-w-0"><b className="block text-sm">{name}{name === 'Transaksi' && pending.length > 0 && <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-[11px] text-destructive-foreground">{pending.length}</span>}</b><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{detail.description}</span></span>
            </button>;
          })}</div></div>
        </section>}

        {tab === 'Transaksi' && perms?.wallet && <AdminWorkspace label="Transaksi" panels={[
          { title: 'Persetujuan Transaksi', content: <section className="mt-6" aria-label="Persetujuan deposit dan penarikan">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3"><div className="min-w-0"><h2 className="font-display text-lg font-bold">Tinjau Deposit & Penarikan</h2><p className="mt-1 text-xs text-muted-foreground">Dahulukan transaksi berstatus menunggu.</p></div>{Number(withdraws.data?.count) > 0 && <span className="shrink-0 rounded-full bg-destructive px-2.5 py-1 text-xs font-bold text-destructive-foreground">{withdraws.data?.count} WD</span>}</div>
            <div className="mt-4 flex flex-wrap gap-2">{([['pending', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak'], ['all', 'Semua']] as const).map(([status, label]) => <Button key={status} size="sm" variant={filter === status ? 'default' : 'outline'} className="rounded-full" onClick={() => setFilter(status)}>{label}</Button>)}</div>
            <input aria-label="Cari transaksi" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari username, kode BIX, WhatsApp, TxID atau alamat wallet" className="mt-3 h-10 w-full rounded-full border border-border bg-background px-4 text-sm"/>
            <div className="mt-5 space-y-2">{list.map(item => <ReviewerQueueCard key={item.id} item={item} who={who.data?.[item.id]} busy={deciding === item.id} onDecide={async status => {
              if (deciding) return;
              setDeciding(item.id);
              try {
                await decide({ data: { id: item.id, status } });
                await refresh();
                await qc.invalidateQueries({ queryKey: ['admin-pending-withdraws'] }); await qc.invalidateQueries({ queryKey: ['admin-pending-deposits'] });
                setMsg(status === 'approved' ? 'Disetujui.' : 'Ditolak.');
              } catch (error) { setMsg(error instanceof Error && error.message ? error.message : 'Perubahan belum dapat disimpan.'); }
              finally { setDeciding(null); }
            }}/>)}{!list.length && <p className="text-sm text-muted-foreground">Tidak ada transaksi.</p>}</div>
          </section> },
          { title: 'Deposit QRIS', content: <div className="mt-6"><QrisDepositAdmin/></div> },
          { title: 'Pemulihan & Laporan', content: <div className="mt-6"><DepositRecovery onMessage={message => { setMsg(message); void refresh(); }}/><OwnerRevenueTable/><DepositAudit onMessage={setMsg}/></div> },
        ]}/>}

        {tab === 'Member' && perms?.wallet && <>
          <AdminFold title="Saklar Jaringan" tone="cyan" language="id"><LoanProfitSwitch/><UsdtTransferSwitch/><BixTransferSwitch/><FiatSelfSwitch/></AdminFold>
          <AdminWorkspace label="Member" panels={[
            { title: 'Daftar Member', content: <ReviewerMembers/> },
            { title: 'Profit Pasif', content: <ReviewerPassive/> },
            { title: 'Kontrol Capping', content: <CapControlSwitch/> },
          ]}/>
        </>}

        {tab === 'Staking' && perms?.apy && <><div className="mt-6"><StakeModeSwitch/></div><AdminStakingControls onMessage={setMsg}/></>}

        {tab === 'BIX & Harga' && (perms?.wallet || perms?.market) && <AdminWorkspace label="BIX dan Harga" panels={[
          ...(perms?.wallet ? [{ title: 'Suplai & Riwayat BIX', content: <ReviewerBixSupply/> }] : []),
          ...(perms?.market ? [{ title: 'Harga & Grafik', content: <AdminBixMarket initialPrice={Number(settings?.market?.priceUsd ?? 0.84291)} initialMovement={settings?.market?.movement} ownNetwork={settings?.ownMarket === true} onMessage={setMsg} onSaved={refreshSettings}/> }] : []),
        ]}/>}

        {tab === 'Bonus & Leader' && (perms?.referral || perms?.leaders) && <AdminWorkspace label="Bonus dan Leader" panels={[
          ...(perms?.referral ? [{ title: 'Bonus Referral', content: <AdminReferrals key={JSON.stringify(settings?.referrals)} initial={settings?.referrals} onMessage={setMsg} onSaved={refreshSettings} settingsOnly/> }] : []),
          ...(perms?.leaders ? [{ title: 'Leader & Profit Pinjaman', content: <div className="mt-6">{!perms?.wallet && <LoanProfitSwitch/>}<ReviewerSponsoredLeader onSaved={() => setLeaderVersion(value => value + 1)}/><NetworkLeaders key={leaderVersion} onMessage={setMsg}/></div> }] : []),
        ]}/>}

        {tab === 'Pengaturan' && <AdminWorkspace label="Pengaturan" panels={[
          ...(perms?.wallet ? [{ title: 'Wallet Penerimaan', content: <div className="mt-6"><ReviewerDepositWallet wallet={settings?.wallet ?? null} title="WALLET A · NOMINAL BEBAS (TxID)" onSaved={refreshSettings} onMessage={setMsg}/><ReviewerDepositWallet wallet={settings?.uniqueWallet ?? null} title="WALLET B · KODE UNIK (3 digit)" onSaved={refreshSettings} onMessage={setMsg}/><ReviewerMultiWallets onMessage={setMsg}/></div> }] : []),
          { title: 'Akun Member', content: <div className="mt-2"><AdminCreateAccount onMessage={setMsg} title="Buat akun member dalam jaringan Anda"/><AdminChangeEmail onMessage={setMsg}/></div> },
        ]}/>}
      </>}
  </main></BixShell>;
}
