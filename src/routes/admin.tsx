import { AdminBixtokIsolation } from '@/components/AdminBixtokIsolation';
import { AdminBixComm } from '@/components/AdminBixComm';
import type { DepositWallet } from '@/lib/deposit.functions';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { bootstrapOwner, getAdminData, updateStake, updateSetting, addIncomeSource, manageMember } from '@/lib/bixlink.functions';
import { money } from '@/lib/bixlink';
import { BixShell } from '@/components/BixShell';
import { useMember, useReviewerAccess } from '@/lib/useMember';
import { Button } from '@/components/ui/button';
import { Check, X, Search } from 'lucide-react';
import { AdminWallet } from '@/components/AdminWallet';
import { AdminBixPay } from '@/components/AdminBixPay';
import { AdminClones } from '@/components/AdminClones';
import { AdminUnstake } from '@/components/AdminUnstake';
import { AdminBoosterVisual, type BoosterVisual } from '@/components/AdminBoosterVisual';
import { AdminBixMarket } from '@/components/AdminBixMarket';
import { AdminLandingContent } from '@/components/AdminLandingContent';
import { AdminPopups } from '@/components/AdminPopups';
import { AdminSurpriseQuiz } from '@/components/AdminSurpriseQuiz';
import { AdminBixVault } from '@/components/AdminBixVault';
import { AdminBixToken } from '@/components/AdminBixToken';
import { AdminHubMenu } from '@/components/AdminHubMenu';
import { AdminDesignRelease } from '@/components/AdminDesignRelease';
import { AdminReadiness } from '@/components/AdminReadiness';
import { AdminNotify } from '@/components/AdminNotify';
import { AdminReviewers, AdminTurnover } from '@/components/AdminReviewers';
import { DepositAudit } from '@/components/DepositAudit';
import { NetworkLeaders } from '@/components/NetworkLeaders';
import { AdminAppearance } from '@/components/AdminAppearance';
import { AdminSplash } from '@/components/AdminSplash';
import { AdminSupportDesk } from '@/components/AdminSupportDesk';
import { AdminReferrals } from '@/components/AdminReferrals';
import { AdminNetworkEditor } from '@/components/AdminNetworkEditor';
import { AdminBixtok } from '@/components/AdminBixtok';
import { AdminBixtrade } from '@/components/AdminBixtrade';
import { AdminBixgo } from '@/components/AdminBixgo';
import { AdminStakingControls } from '@/components/AdminStakingControls';
import { AdminNavigation, AdminFold, type AdminGroup } from '@/components/AdminNavigation';
import { AdminWorkspace } from '@/components/AdminWorkspace';
import { AdminTeams } from '@/components/AdminTeams';
import { AdminCreateAccount } from '@/components/AdminCreateAccount';
import { AdminChangeEmail } from '@/components/AdminChangeEmail';
import { AdminReports } from '@/components/AdminReports';
import { AdminPresale } from '@/components/AdminPresale';
import { AdminShopCatalog } from '@/components/AdminShopCatalog';
import { AdminShopOrders } from '@/components/AdminShopOrders';
import { AdminMiningRigs } from '@/components/AdminMiningRigs';
import { AdminMemberShop, type MemberShopConfig } from '@/components/MemberShop';
import { AdminLeaders } from '@/components/AdminLeaders';
import { AdminBonusQueue } from '@/components/AdminBonusQueue';
import { AdminArena } from '@/components/AdminArena';
import { AdminNft } from '@/components/AdminNft';
import { AdminMining, type MiningSettings } from '@/components/AdminMining';
import type { Readiness } from '@/lib/readiness';
import { AdminModuleSwitches } from '@/components/AdminModuleSwitches';
import { StakeModeSwitch } from '@/components/StakeModeSwitch';
import { PackageScopeSwitch } from '@/components/PackageScopeSwitch';
import { SpinControl } from '@/components/SpinControl';
import { DepositPromoControl } from '@/components/DepositPromoControl';
import { VirtualStakeAccess } from '@/components/VirtualStakeAccess';
import { ReviewerBixSupply } from '@/components/ReviewerBixSupply';
import { CapControlSwitch } from '@/components/CapControlSwitch';
import { BixTransferSwitch } from '@/components/BixTransferSwitch';
import { FiatSelfSwitch } from '@/components/FiatSelfSwitch';
import { UsdtTransferSwitch } from '@/components/UsdtTransferSwitch';
import { ReviewerPassive } from '@/components/ReviewerPassive';
import { AdminSiteControl } from '@/components/AdminSiteControl';
import type { SiteControl } from '@/lib/site-control';
import type { LandingContent } from '@/components/LandingExperience';
import { AdminMarketing } from '@/components/AdminMarketing';
import { AdminBixGold } from '@/components/AdminBixGold';
import { AdminBixcare } from '@/components/AdminBixcare';
import { AdminGrowth } from '@/components/AdminGrowth';
import type { MarketingPlan } from '@/lib/marketing';

export const Route = createFileRoute('/admin')({ head: () => ({ meta: [{ title: 'Owner Panel — BIXLINK' }, { name: 'description', content: 'Private BIXLINK owner operations.' }, { property: 'og:title', content: 'Owner Panel — BIXLINK' }, { property: 'og:description', content: 'BIXLINK owner operations.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex' }] }), component: Admin });
type AdminData = Awaited<ReturnType<typeof getAdminData>>;
const ADMIN_GROUPS: AdminGroup[] = [
  { title: '1 · Pusat Kontrol', tone: 'gold', hint: 'Saklar sentral, vault, maintenance', tabs: [['Overview','saklar sentral maintenance vault brankas ringkasan p2p arena register bixtrade bot arbitrase'],['Growth & Safety','radar aktivitas flash event circuit breaker freeze withdraw telegram']] },
  { title: '2 · Cash & Wallets', tone: 'cyan', hint: 'Deposit, withdraw, BIX PAY, laporan', tabs: [['Wallet','wallet deposit link wallet bix pay transfer swap telegram notifications recovery deposit onchain approve txid'],['Reports','laporan transfer']] },
  { title: '3 · Staking & Yield', tone: 'emerald', hint: 'APY, paket, permintaan stake', tabs: [['Staking','apy profit yield paket durasi'],['Stakes','unstake approve request history']] },
  { title: '4 · Members & Network', tone: 'rose', hint: 'User, audit deposit, leader, loan, kuota', tabs: [['Users','member ban owner 2 omset audit real deposit loan kuota'],['Referrals','bonus komisi sponsor'],['Leadership & Team','team leader vip clones create loan account']] },
  { title: '5 · Market & Presale', tone: 'violet', hint: 'BIX price, presale, materials', tabs: [['Presale','price stage strategy'],['Market','bix market price'],['Marketing','pdf video materi']] },
  { title: '6 · Ekosistem BIXLINK', tone: 'gold', hint: 'BIXCARE, BIXGO, BIX GOLD, BIXTOK, BIX CALL, Marketplace', tabs: [['BIXCARE','bengkel cuci laundry rental mitra outlet approve setujui tolak akun disetujui'],['BIXGO','driver merchant warung tarif kota franchise ppob jastip'],['BIX GOLD','emas gold gram marketing plan bonus sponsor level yield cetak rank'],['BIXTOK','video live saweran gift isolasi'],['BIX CALL','komunikasi comm tier telepon chat'],['Marketplace','shop katalog toko']] },
  { title: '7 · Tampilan & Arsip', tone: 'slate', hint: 'Tema, landing, game, NFT, arsip', tabs: [['Desain & Tampilan','theme wallet splash popup banner booster visuals announcements customer service'],['Landing','konten hero sponsor sosial'],['Arena','fox game quest bixp'],['Mining','vbix'],['NFT','sertifikat kartu'],['Token','bep20 kontrak smart contract arsip'],['RWA','income source sumber arsip']] },
];
let adminVerified = false;
function Admin() {
  const { user } = useMember();
  const reviewer = useReviewerAccess(user?.id);
  const [state,setState] = useState<'loading'|'signin'|'denied'|'ready'>(adminVerified ? 'ready' : 'loading'); const [data,setData] = useState<AdminData | null>(null); const [message,setMessage] = useState(''); const [search,setSearch] = useState(''); const [tab,setTab] = useState('Overview');
   const boot = useServerFn(bootstrapOwner); const fetchData = useServerFn(getAdminData); const changeStake = useServerFn(updateStake); const saveSetting = useServerFn(updateSetting); const createSource = useServerFn(addIncomeSource); const changeMember = useServerFn(manageMember);
  async function refresh() { const result = await fetchData(); setData(result); }
  useEffect(() => { supabase.auth.getUser().then(async ({data:auth}) => { if (!auth.user) {setState('signin');return;} try { const result = await boot(); if (!result.owner) {setState('denied');return;} adminVerified = true; setState('ready'); await refresh(); } catch {setState('denied');} }); }, []);
   const stakes = data?.stakes ?? []; const active = stakes.filter(s => s.status === 'active'); const total = active.reduce((n,s) => n + Number(s.amount_usd),0);
  if (reviewer.data) return <BixShell><main className="mx-auto min-h-[75vh] max-w-4xl px-5 py-12"><div className="eyebrow">ADMIN PANEL BIX</div><h1 className="section-title">REVIEW <span>CONSOLE</span></h1><Button asChild className="mt-8"><Link to="/review">Open Owner 2 panel</Link></Button></main></BixShell>;
  return <BixShell><main className="mx-auto min-h-[75vh] max-w-7xl px-5 py-12 md:px-8"><div className="admin1-title"><div className="eyebrow">PRIVATE ACCESS</div><h1 className="section-title">OWNER <span>CONSOLE</span></h1></div>{state === 'loading' ? <p className="mt-10 text-muted-foreground">Checking access…</p> : state === 'signin' ? <div className="mt-10"><p className="text-muted-foreground">Sign in with the verified owner account to continue.</p><Button asChild className="mt-5 rounded-full"><Link to="/auth">Sign in</Link></Button></div> : state === 'denied' ? <div className="mt-10">{reviewer.data ? <Button asChild><Link to="/review">Open Owner 2 panel</Link></Button> : <p className="text-destructive">Owner access is unavailable for this account. Sign in with the verified owner email.</p>}</div> : <>
    <AdminNavigation groups={ADMIN_GROUPS} tab={tab} onSelect={next => { setTab(next); setMessage(''); }}/>
    <div id="admin-content"/>
    {tab === 'Growth & Safety' && <AdminGrowth onMessage={setMessage}/>}
    {message && <p role="status" className="mt-5 text-sm text-chart-2">{message}</p>}
    {tab === 'Overview' && <><AdminModuleSwitches readiness={data?.settings.find(s => s.key === 'readiness')?.value as Readiness | undefined} simple={{ swap: Boolean((data?.settings.find(s=>s.key==='swap')?.value as {enabled?: boolean} | undefined)?.enabled), bix_pay: Boolean((data?.settings.find(s=>s.key==='bix_pay')?.value as {enabled?: boolean} | undefined)?.enabled), usdt_transfer: Boolean((data?.settings.find(s=>s.key==='usdt_transfer')?.value as {enabled?: boolean} | undefined)?.enabled) }} onMessage={setMessage} onSaved={refresh}/><div className="mt-4"><StakeModeSwitch/><PackageScopeSwitch/><VirtualStakeAccess/><SpinControl/><DepositPromoControl/><FiatSelfSwitch/></div><AdminSiteControl initial={data?.settings.find(s => s.key === 'site_control')?.value as SiteControl | undefined} onMessage={setMessage} onSaved={refresh}/><AdminBixtrade initial={data?.settings.find(s => s.key === 'bixtrade')?.value} onMessage={setMessage} onSaved={refresh}/><div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[['Total Users',String(data?.members.length ?? 0)],['Active staking value',money(total)],['Active positions',String(active.length)],['USDT max / month','30%']].map(([label,value],i) => <div className={`stat-card accent-${i%3}`} key={label}><span className="text-xs text-muted-foreground">{label}</span><strong className="mt-4 block text-2xl">{value}</strong></div>)}</div><AdminBixVault onMessage={setMessage}/></>}
     {tab === 'Users' && <AdminWorkspace label="Users" panels={[
       { title: 'Daftar Member & Akses', content: <div className="mt-6">
       <div className="flex max-w-md items-center gap-2 rounded-full border border-border bg-card px-4"><Search size={16}/><input className="w-full bg-transparent py-3 text-sm outline-none" placeholder="Search email or member ID" value={search} onChange={e => setSearch(e.target.value)}/></div>
       <div className="mt-4 flex flex-wrap gap-2 text-xs">{(['active','inactive','banned'] as const).map(k => <span key={k} className={`member-chip member-chip--${k}`}>{k === 'active' ? 'Active' : k === 'inactive' ? 'Inactive' : 'Ban'}: <b>{data?.members.filter(m => m.access === k).length ?? 0}</b></span>)}</div>
       <AdminFold title="Member list" tone="rose" defaultOpen badge={data?.members.length ?? 0}><div className="mt-4 grid gap-2">{data?.members.filter(member => member.id.includes(search) || member.email.toLowerCase().includes(search.toLowerCase())).map(member => {
         const label = { active: 'Active', inactive: 'Inactive', banned: 'Ban' } as const;
         const tone = member.access === 'active' ? 'border-chart-2 text-chart-2' : member.access === 'inactive' ? 'border-chart-3 text-chart-3' : 'border-destructive text-destructive';
         const run = async (action: 'unban' | 'deactivate' | 'ban', next: keyof typeof label) => { if (member.access === next) return; if (!window.confirm(`Change ${member.email} to ${label[next]}?`)) return; try { await changeMember({ data: { id: member.id, action } }); await refresh(); setMessage(`${member.email} → ${label[next]}.`); } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not update member.'); } };
         return <div key={member.id} className={`member-card grid gap-3 p-4 text-xs sm:grid-cols-[1fr_auto] sm:items-center ${member.access === 'banned' ? 'member-card--banned' : member.access === 'inactive' ? 'member-card--inactive' : ''}`}>
           <div className="flex min-w-0 items-center gap-3"><span className="member-avatar" aria-hidden>{member.email.slice(0, 2).toUpperCase()}</span><div className="min-w-0"><div className="flex items-center gap-2"><strong className="truncate text-sm">{member.email}</strong><span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{label[member.access]}</span></div><span className="mt-1 block truncate font-mono text-muted-foreground">{member.id.slice(0, 8)}… · {stakes.filter(s => s.user_id === member.id).length} requests</span></div></div>
           <div role="group" aria-label={`Status ${member.email}`} className="member-actions grid grid-cols-3 gap-1 rounded-full p-1">
             <Button size="sm" variant={member.access === 'active' ? 'default' : 'ghost'} className="h-8 rounded-full px-3" onClick={() => run('unban', 'active')}>Active</Button>
             <Button size="sm" variant={member.access === 'inactive' ? 'secondary' : 'ghost'} className="h-8 rounded-full px-3" onClick={() => run('deactivate', 'inactive')}>Inactive</Button>
             <Button size="sm" variant="ghost" className={`member-ban h-8 rounded-full px-3 ${member.access === 'banned' ? 'is-on' : ''}`} onClick={() => run('ban', 'banned')}>Ban</Button>
           </div>
         </div>; })}</div></AdminFold>
       <p className="mt-6 text-xs text-muted-foreground">Inactive and Ban both block login; Active restores access. Stake and referral data remain saved.</p></div> },
       { title: 'Audit Omzet & Deposit Riil', content: <><AdminFold title="Omset member" tone="emerald" defaultOpen><AdminTurnover members={data?.members ?? []}/></AdminFold><AdminFold title="Audit deposit · real vs support · saklar omset" tone="cyan"><DepositAudit onMessage={setMessage}/></AdminFold><AdminFold title="Network leader" tone="gold"><NetworkLeaders onMessage={setMessage}/></AdminFold></> },
       { title: 'Reviewer Admin 2', content: <div className="mt-6"><AdminReviewers members={data?.members ?? []} onMessage={setMessage}/><CapControlSwitch/><UsdtTransferSwitch/><BixTransferSwitch/><ReviewerBixSupply/></div> },
       { title: 'Profit Pasif Member', content: <ReviewerPassive/> },
     ]}/>}
    {tab === 'Stakes' && <AdminUnstake initial={(data?.settings.find(s=>s.key==='unstake')?.value as {tiers?: {days:number;pct:number}[]} | undefined)?.tiers} onMessage={setMessage}/>}
    {tab === 'Stakes' && <AdminFold title="Stake request history" tone="emerald" badge={stakes.length} defaultOpen={stakes.some(s => s.status === 'pending')}><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="text-xs uppercase text-muted-foreground"><tr>{['Member','Package','Amount','Status','Action'].map(x => <th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{stakes.map(s => <tr key={s.id} className="border-t border-border"><td className="p-3 font-mono text-xs">{s.user_id.slice(0,8)}…</td><td className="p-3">{s.package_id}</td><td className="p-3 text-chart-3">{money(Number(s.amount_usd))}</td><td className="p-3 capitalize">{s.status}</td><td className="flex gap-2 p-3">{s.status === 'pending' && <><Button title="Approve request" size="icon" className="rounded-full" onClick={async () => {try {await changeStake({data:{id:s.id,status:'active'}});await refresh();} catch {setMessage('Could not approve request.');}}}><Check/></Button><Button title="Reject request" size="icon" variant="destructive" className="rounded-full" onClick={async () => {try {await changeStake({data:{id:s.id,status:'rejected'}});await refresh();} catch {setMessage('Could not reject request.');}}}><X/></Button></>}</td></tr>)}</tbody></table>{!stakes.length && <p className="py-10 text-muted-foreground">No stake requests yet.</p>}</div></AdminFold>}
    {tab === 'Token' && <AdminBixToken saved={data?.settings.find(s=>s.key==='bix_token')?.value as { chainId?: number; address?: string; supply?: number } | undefined} onMessage={setMessage}/>}
    {tab === 'Wallet' && (() => { const members = data?.members ?? []; const wallets = (data?.settings.find(s=>s.key==='deposit_wallets')?.value as {wallets?: DepositWallet[]} | undefined)?.wallets; return <AdminWorkspace label="Wallet" panels={[
      { title: 'Persetujuan Transaksi & Swap', content: <AdminWallet view="review" members={members} depositWallets={wallets} onMessage={setMessage}/> },
      { title: 'Alamat Deposit & Recovery', content: <AdminWallet view="addresses" members={members} depositWallets={wallets} onMessage={setMessage}/> },
      { title: 'P2P & Pendapatan', content: <AdminWallet view="p2p" members={members} depositWallets={wallets} onMessage={setMessage}/> },
      { title: 'Transaksi BIX PAY', content: <AdminBixPay onMessage={setMessage}/> },
      { title: 'Notifikasi', content: <div className="mt-6"><AdminNotify/></div> },
    ]}/>; })()}
    {tab === 'Leadership & Team' && <AdminWorkspace label="Leadership & Team" panels={[
      { title: 'Team & VIP', content: <><AdminCreateAccount onMessage={setMessage}/><AdminChangeEmail onMessage={setMessage}/><AdminTeams onMessage={setMessage}/></> },
      { title: 'Leader bersponsor', content: <><AdminBonusQueue onMessage={setMessage}/><AdminLeaders onMessage={setMessage}/></> },
      { title: 'Clones', content: <AdminClones onMessage={setMessage}/> },
    ]}/>}
    {tab === 'Desain & Tampilan' && <AdminWorkspace label="Desain & Tampilan" panels={[
      { title: 'Tema & Wallet', content: <AdminAppearance initialReadiness={data?.settings.find(s => s.key === 'readiness')?.value as Readiness | undefined} initialTheme={(data?.settings.find(s => s.key === 'readiness')?.value as Readiness | undefined)?.presentationTheme} onMessage={setMessage} onSaved={refresh}/> },
      { title: 'Visibilitas & Updates', content: <AdminReadiness initial={data?.settings.find(s => s.key === 'readiness')?.value as Readiness | undefined} onMessage={setMessage} onSaved={refresh}/> },
      { title: 'Rilis Desain & Isolasi Admin 2', content: <AdminDesignRelease onMessage={setMessage}/> },
      { title: 'Menu HUB', content: <AdminHubMenu/> },
      { title: 'Splash', content: <AdminSplash onMessage={setMessage}/> },
      { title: 'Customer Service 24/7', content: <AdminSupportDesk onMessage={setMessage}/> },
      { title: 'Kuis Kejutan FREE BIX', content: <AdminSurpriseQuiz onMessage={setMessage}/> },
      { title: 'Banner & Pop-up', content: <AdminPopups content={data?.settings.find(s => s.key === 'landing_content')?.value as LandingContent | undefined} onMessage={setMessage} onSaved={refresh}/> },
      { title: 'Booster', content: <AdminBoosterVisual initialVisual={((data?.settings.find(s=>s.key==='booster_visual')?.value as {visual?: BoosterVisual} | undefined)?.visual ?? 'video')} enabled={Boolean((data?.settings.find(s=>s.key==='booster')?.value as {enabled?: boolean})?.enabled)} onMessage={setMessage} onSaved={refresh}/> },
    ]}/>}
    {tab === 'Market' && <AdminBixMarket initialMovement={(data?.settings.find(s=>s.key==='bix_market')?.value as { movement?: unknown } | undefined)?.movement} initialPrice={Number((data?.settings.find(s=>s.key==='bix_market')?.value as {priceUsd?: number} | undefined)?.priceUsd ?? 0.84291)} onMessage={setMessage} onSaved={refresh}/>} 
    {tab === 'Market' && <AdminMiningRigs onMessage={setMessage}/>}
    {tab === 'Staking' && <AdminStakingControls onMessage={setMessage}/>}
     {tab === 'Referrals' && <AdminReferrals initial={data?.settings.find(s => s.key === 'referrals')?.value as Record<string, unknown> | undefined} onSaved={refresh} onMessage={setMessage}/>}
     {tab === 'Referrals' && <AdminNetworkEditor onMessage={setMessage}/>}
     {tab === 'Reports' && <AdminReports onMessage={setMessage}/>}
     {tab === 'BIX GOLD' && <AdminBixGold initial={data?.settings.find(s=>s.key==='bix_gold')?.value} onMessage={setMessage} onSaved={refresh}/>}
     {tab === 'Marketing' && <AdminMarketing initial={data?.settings.find(s=>s.key==='marketing_plan')?.value as unknown as MarketingPlan | undefined} onMessage={setMessage}/>}
     {tab === 'Presale' && <AdminPresale onMessage={setMessage}/>}
     {tab === 'Marketplace' && <AdminWorkspace label="Marketplace" panels={[
       { title: 'Katalog owner', content: <AdminShopCatalog onMessage={setMessage}/> },
       { title: 'Pesanan & resi', content: <AdminShopOrders onMessage={setMessage}/> },
       { title: 'Slot & Moderasi member', content: <AdminMemberShop initial={data?.settings.find(s => s.key === 'member_shop')?.value as MemberShopConfig | undefined} onMessage={setMessage}/> },
     ]}/>}
     {tab === 'Arena' && <AdminArena onMessage={setMessage}/>}
     {tab === 'BIXTOK' && <><AdminBixtok onMessage={setMessage}/><AdminBixtokIsolation onMessage={setMessage}/></>}
     {tab === 'BIXGO' && <AdminBixgo initial={data?.settings.find(s => s.key === 'bixgo')?.value} onMessage={setMessage} onSaved={refresh}/>}
     {tab === 'BIX CALL' && <AdminBixComm onMessage={setMessage}/>}
     {tab === 'BIXCARE' && <AdminBixcare onMessage={setMessage}/>}
     {tab === 'NFT' && <AdminNft onMessage={setMessage}/>}
     {tab === 'Mining' && <AdminMining initial={data?.settings.find(s => s.key === 'mining')?.value as MiningSettings | undefined} onMessage={setMessage} onSaved={refresh}/>}
    {tab === 'RWA' && <div className="mt-8"><form className="grid max-w-2xl gap-3 sm:grid-cols-3" onSubmit={async e => {e.preventDefault();const f=new FormData(e.currentTarget);try {await createSource({data:{category:String(f.get('category')) as 'FOREX'|'CRYPTO'|'RWA'|'ADVERTISING',name:String(f.get('name')),amount_usd:Number(f.get('amount'))}});await refresh();setMessage('Income source added.');e.currentTarget.reset();} catch {setMessage('Could not add source.');}}}><select className="form-input" name="category">{['FOREX','CRYPTO','RWA','ADVERTISING'].map(x=><option key={x}>{x}</option>)}</select><input className="form-input" name="name" placeholder="Source name" required/><input className="form-input" name="amount" type="number" min="0" step="0.01" placeholder="Amount USD" required/><Button className="rounded-full">Add source</Button></form><AdminFold title="Sumber pendapatan" badge={data?.sources.length ?? 0}><div className="mt-4 space-y-2">{data?.sources.map(s => <div key={s.id} className="flex justify-between rounded-[20px] border border-border bg-card p-4 text-sm"><span>{s.category} · {s.name}</span><span className="text-chart-3">{money(Number(s.amount_usd))}</span></div>)}</div></AdminFold></div>}
     {tab === 'Landing' && <AdminLandingContent {...((data?.settings.find(s=>s.key==='landing_content')?.value as LandingContent | undefined) ? { initialContent: data?.settings.find(s=>s.key==='landing_content')?.value as LandingContent } : {})} onMessage={setMessage} onSaved={refresh}/>} 
  </>}</main></BixShell>;
}
