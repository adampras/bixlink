import { GenesisReveal } from '@/components/GenesisReveal';
import './lux-polish.css';
import { BixZoomButton } from '@/components/BixZoom';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { getMyWallet } from '@/lib/bixlink.functions';
import { Home, Wallet, Layers, Zap, User, Network, LogIn, ShieldCheck, Lock, BadgeCheck, Bell, CheckCheck, ChevronDown, TrendingUp, ClipboardCheck, Crown } from 'lucide-react';
import { useMember, usePublicConfig, useReviewerAccess } from '@/lib/useMember';
import { usePresaleStatus, presaleOpen } from '@/components/PresaleEntry';
import headerLogo from '@/assets/bixlink-logo-gold.webp';
const headerMark = { url: headerLogo };
import { FLAG_CODE, LANGUAGES, type Language, useI18n } from '@/lib/i18n';
import { getMyTransferFeed } from '@/lib/notifications.functions';
import { latestNoticeTime, memberNotices, unreadNotices } from '@/lib/member-notifications';
import { resolvePresentationTheme } from '@/lib/presentation-theme';
import { isBlockedByMaintenance, maintenanceMessage } from '@/lib/site-control';
import { TxFeedbackHost } from '@/components/TxFeedback';
import { LuxPolishFx } from '@/components/LuxPolishFx';
import { BixCallGate } from '@/components/BixCallGate';
import { MarketTicker } from '@/components/TradingFlair';
import { createPortal } from 'react-dom';
import { LayoutGrid, Sun, Moon, MessageCircle, Phone, Users, Settings, CircleDot, GraduationCap } from 'lucide-react';
import { SiteSearch } from '@/components/SiteSearch';
import { SitePopup } from '@/components/SitePopup';
import { MemberWelcome } from '@/components/MemberWelcome';
import { DockHub } from '@/components/DockHub';
import { useMatrix } from '@/lib/dock-hub';
import { useDesignAccess, lockedEcosystem } from '@/lib/design-release';
import { useAixAccess } from '@/lib/aix-design';
import { AdminDepositBadge, AdminWithdrawBadge } from '@/components/AdminWithdrawAlerts';

const NAV = [
  { to: '/', label: 'HOME', icon: Home },
  { to: '/stake', label: 'STAKE', icon: Layers },
  { to: '/wallet', label: 'WALLET', icon: Wallet },
  { to: '/profit', label: 'PROFIT', icon: TrendingUp },
  { to: '/boost', label: 'BOOST APY', icon: Zap },
  { to: '/network', label: 'NETWORK', icon: Network },
] as const;

export function BixShell({ children }: { children: React.ReactNode }) {
  const { user, data: memberData } = useMember();
  const { data: publicConfig } = usePublicConfig();
  const presentationTheme = resolvePresentationTheme(publicConfig?.readiness.presentationTheme);
  useEffect(() => {
    document.documentElement.dataset['presentationTheme'] = presentationTheme; if (publicConfig) localStorage.setItem('bixlink-theme', presentationTheme);
  }, [presentationTheme]);
  const rd = publicConfig?.readiness as { animGlow?: boolean; animShimmer?: boolean; animFloat?: boolean } | undefined;
  useEffect(() => {
    const ds = document.documentElement.dataset;
    ds['animGlow'] = rd?.animGlow ? 'on' : 'off';
    ds['animShimmer'] = rd?.animShimmer ? 'on' : 'off';
    ds['animFloat'] = rd?.animFloat ? 'on' : 'off';
  }, [rd?.animGlow, rd?.animShimmer, rd?.animFloat]);
  const design = useDesignAccess(user?.id);
  const aix = useAixAccess(user?.id).data?.on === true;
  useEffect(() => { document.documentElement.dataset['aix'] = aix ? 'on' : 'off'; }, [aix]);
  const stakeClassic = useRouterState({ select: s => s.location.pathname === '/stake' });
  // STAKE uses the classic (Admin 2 network) layout for every network; other pages keep the released design.
  useEffect(() => { document.documentElement.dataset['design'] = design.data?.next_gen && !stakeClassic ? 'v2' : 'classic'; }, [design.data?.next_gen, stakeClassic]);
  useEffect(() => { document.documentElement.dataset['chrono'] = design.data?.chrono && !stakeClassic ? 'on' : 'off'; }, [design.data?.chrono, stakeClassic]);
  useEffect(() => { document.documentElement.dataset['chronoCard'] = design.data?.card ?? 'obsidian'; }, [design.data?.card]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const path = useRouterState({ select: s => s.location.pathname });
  const callTab = useRouterState({ select: s => (s.location.search as { tab?: string }).tab });
  const navLoading = useRouterState({ select: s => s.status === 'pending' });
  const { language, setLanguage, t } = useI18n();
  const marketEnabled = publicConfig?.readiness.marketEnabled === true;
  const reviewerRole = useReviewerAccess(user?.id);
  const presale = usePresaleStatus(user?.id);
  const presaleOn = Boolean(user) && presaleOpen(presale.data);
  const myWallet = useQuery({ queryKey: ['my-wallet', user?.id], queryFn: () => getMyWallet(), enabled: Boolean(user), staleTime: 15_000, refetchInterval: 30_000 });
  // Bell: only the member's own deposits, staking, BIX/USDT transfers and withdrawals — no announcements or BIXTOK LIVE.
  const fetchFeed = useServerFn(getMyTransferFeed);
  const feed = useQuery({ queryKey: ['my-transfer-feed', user?.id], queryFn: () => fetchFeed(), enabled: Boolean(user), staleTime: 60_000, refetchInterval: 120_000 });
  const noticesReady = Boolean(user && memberData && myWallet.data && feed.data);
  const visibleUpdates = useMemo(() => user ? memberNotices({ userId: user.id, lang: language === 'id' ? 'id' : 'en', stakes: memberData?.stakes ?? [], wallet: myWallet.data?.transactions ?? [], bix: feed.data?.bix ?? [], usdt: feed.data?.usdt ?? [] }) : [], [user, language, memberData?.stakes, myWallet.data?.transactions, feed.data]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [seen, setSeen] = useState<number | null>(null);
  const seenKey = user ? `bixlink-notif-seen:${user.id}` : null;
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const notificationRef = useRef<HTMLDivElement>(null);
  const languageRef = useRef<HTMLDivElement>(null);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const [colorMode, setColorMode] = useState<'dark' | 'light'>('dark');
  useEffect(() => { setColorMode(localStorage.getItem('bixlink-color-mode') === 'light' ? 'light' : 'dark'); }, []);
  useEffect(() => { document.documentElement.dataset['colorMode'] = colorMode; }, [colorMode]);
  const toggleMode = () => setColorMode(m => { const next = m === 'dark' ? 'light' : 'dark'; localStorage.setItem('bixlink-color-mode', next); return next; });

  useEffect(() => {
    const syncPreferences = () => {
      setNotificationsEnabled(window.localStorage.getItem('bixlink-notifications') !== 'off');
    };
    syncPreferences();
    window.addEventListener('bixlink-preferences', syncPreferences);
    return () => window.removeEventListener('bixlink-preferences', syncPreferences);
  }, []);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!notificationRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
      if (!languageRef.current?.contains(event.target as Node) && !languageMenuRef.current?.contains(event.target as Node)) setLanguagesOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  // Read mark is kept per account on this device. A first visit (new account or new device) starts with everything already seen.
  useEffect(() => {
    if (!seenKey) { setSeen(null); return; }
    const stored = Number(window.localStorage.getItem(seenKey));
    if (stored > 0) { setSeen(stored); return; }
    if (!noticesReady) return;
    const first = latestNoticeTime(visibleUpdates);
    window.localStorage.setItem(seenKey, String(first)); setSeen(first);
  }, [seenKey, noticesReady, visibleUpdates]);
  const unread = useMemo(() => notificationsEnabled && noticesReady ? unreadNotices(visibleUpdates, seen) : 0, [notificationsEnabled, noticesReady, seen, visibleUpdates]);
  const markAllRead = () => {
    if (!seenKey || !noticesReady) return;
    const next = latestNoticeTime(visibleUpdates);
    setSeen(next); window.localStorage.setItem(seenKey, String(next));
  };
  const bellWasOpen = useRef(false);
  useEffect(() => { if (bellWasOpen.current && !notificationsOpen) markAllRead(); bellWasOpen.current = notificationsOpen; }, [notificationsOpen]);
  const selectedLanguage = LANGUAGES.find(item => item.code === language) ?? LANGUAGES[0];

  const archived = useQuery({ queryKey: ['archived-me', user?.id], enabled: Boolean(user), staleTime: 300_000, queryFn: async () => { const { data, error } = await supabase.rpc('bix_archived_me'); if (error) throw error; return data === true; } });
  if (user && archived.data === true) return <main data-no-translate className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-background px-5 text-center text-foreground"><Lock size={40} className="text-chart-3"/><h1 className="mt-4 font-display text-xl font-black">Akun dinonaktifkan</h1><p className="mt-2 text-sm text-muted-foreground">Akun ini dinonaktifkan oleh admin. Hubungi admin atau sponsor Anda untuk mengaktifkannya kembali.</p><Button className="mt-6 rounded-full" onClick={() => void supabase.auth.signOut()}>Keluar</Button></main>;
  const mall = path === '/nft-marketplace';
  return <div data-presentation-theme={presentationTheme} style={{ ["--brand-watermark" as string]: `url(${headerMark.url})` }} className={`site-shell ${path === '/admin' ? 'admin1-shell ' : ''}min-h-screen bg-background pb-24 text-foreground xl:pb-0`}>
    {navLoading && <div className="route-progress" aria-hidden/>}<div className="sticky-top-bar"><header hidden={path === '/call' || mall} className="site-header" data-no-translate><div className="mx-auto grid grid-cols-[auto_minmax(0,1fr)] max-w-7xl items-center gap-2 px-5 py-3 xl:flex xl:justify-between md:px-8">
      <Link to={"/"} className="header-brand"><img src={headerMark.url} width={42} height={42} alt="BIXLINK fox emblem" className="rounded-full object-cover"/><span className="brand-mark" aria-label="BIXLINK GLOBAL"><i>BIX</i><i>LI</i><i>NK</i></span><em className="brand-global">GLOBAL</em></Link>
      {user && <nav className="hidden items-center gap-2 xl:flex">
        {NAV.map(n => <Link key={n.to} to={n.to} className={`nav-link ${path === n.to ? 'active' : ''}`}><n.icon size={15}/>{n.to === '/profit' ? 'PROFIT' : t(n.to === '/' ? 'home' : n.to === '/wallet' ? 'wallet' : n.to === '/stake' ? 'stake' : n.to === '/boost' ? 'boost' : 'network')}</Link>)}
        {presaleOn && <Link to="/presale" className={`nav-link ${path === '/presale' ? 'active' : ''}`}><Crown size={15}/>PRESALE</Link>}
        <Link to="/trade" className={`nav-link ${path === '/trade' ? 'active' : ''}`}><TrendingUp size={15}/>TRADE</Link>
      </nav>}
      <div className="header-tools">
        {user && <AdminDepositBadge userId={user.id} enabled={Boolean(publicConfig?.isAdmin || reviewerRole.data)}/>}{user && <AdminWithdrawBadge userId={user.id} enabled={Boolean(publicConfig?.isAdmin || reviewerRole.data)}/>}
        {user && reviewerRole.data && <Button asChild title="ADMIN PANEL BIX" variant="outline" size="sm" className="header-reviewer"><Link to="/review" aria-label="ADMIN PANEL BIX"><ClipboardCheck/><span>ADMIN PANEL BIX</span></Link></Button>}
        {user && marketEnabled && <Button asChild title="Market & Updates" variant="ghost" size="icon" className="header-icon"><Link to="/market" aria-label="Market & Updates"><TrendingUp/></Link></Button>}
        <div className="header-search-slot hidden md:contents"><SiteSearch member={Boolean(user)}/></div>
        {user && <ViewSwitch/>}
        <div className="header-island"><Button type="button" variant="ghost" size="icon" className="mode-toggle" aria-label={colorMode === 'dark' ? 'Switch to day mode' : 'Switch to night mode'} onClick={toggleMode}>{colorMode === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</Button><div className="language-control" ref={languageRef}><Button type="button" variant="ghost" className="language-trigger" aria-label={t('language')} aria-haspopup="menu" aria-expanded={languagesOpen} onClick={() => setLanguagesOpen(value => !value)}><span className={`flag-symbol flag-${selectedLanguage.flag}`} aria-hidden/><b className="flag-code">{FLAG_CODE[selectedLanguage.flag]}</b><ChevronDown/></Button>{languagesOpen && typeof document !== 'undefined' && createPortal(<div ref={languageMenuRef} data-no-translate className="language-menu language-menu--portal" role="menu" aria-label={t('language')}>{LANGUAGES.map(item => <Button key={item.code} type="button" variant="ghost" role="menuitemradio" aria-checked={language === item.code} title={item.label} className={language === item.code ? 'is-active' : ''} onClick={() => { setLanguage(item.code as Language); setLanguagesOpen(false); }}><span className={`flag-symbol flag-${item.flag}`} aria-hidden/><b className="flag-code">{FLAG_CODE[item.flag]}</b><span className="sr-only">{item.label}</span></Button>)}</div>, document.body)}</div></div>
        {user ? <><div className="notification-control" ref={notificationRef}><Button title={t('notifications')} variant="ghost" size="icon" className="header-icon" aria-label={t('notifications')} aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(value => !value)}><Bell/>{unread > 0 && <span className="notification-count">{unread}</span>}</Button>{notificationsOpen && <div className="notification-menu"><div className="notification-menu-head"><div><span>{t('latestUpdates')}</span><b>{t('notifications')}</b></div>{unread > 0 && <Button size="icon" variant="ghost" title={t('markRead')} onClick={markAllRead}><CheckCheck/></Button>}</div>{notificationsEnabled ? <div className="notification-list">{!visibleUpdates.length && <p className="notification-empty">{t('noUpdates')}</p>}{visibleUpdates.map(item => <article key={item.id} className={seen === null || item.time <= seen ? 'is-read' : ''}><i/><div><b>{item.title}</b><p>{item.body}</p></div></article>)}{marketEnabled && <Link to="/market" className="block px-4 py-3 text-xs font-bold text-chart-3" onClick={() => setNotificationsOpen(false)}>Market &amp; Updates →</Link>}</div> : <p className="notification-empty">{t('noUpdates')}</p>}</div>}</div><Button asChild title={t('profile')} variant={path === '/profile' || path === '/settings' ? 'default' : 'ghost'} size="icon" className="header-icon"><Link to="/profile" aria-label={t('profile')}><User/></Link></Button></> : <Button asChild size="sm" className="header-signin max-[480px]:w-auto! max-[480px]:px-3!"><Link to="/auth" aria-label="LAUNCH APP"><LogIn/> <span className="max-[480px]:inline!">LAUNCH APP</span></Link></Button>}
      </div>
    </div></header></div>
    {path !== '/stake' && path !== '/call' && !mall && <MarketTicker/>}
    {publicConfig?.maintenanceAccess?.isOperator && (publicConfig.siteControl.maintenance || publicConfig.siteControl.maintenanceAdmin1 || publicConfig.siteControl.maintenanceAdmin2 || publicConfig.siteControl.staging) && <div role="status" className="border-b border-chart-3 bg-card px-5 py-2 text-center text-[11px] font-bold text-chart-3">{[publicConfig.siteControl.maintenance && 'MAINTENANCE GLOBAL', publicConfig.siteControl.maintenanceAdmin1 && 'MAINTENANCE JARINGAN ADMIN 1', publicConfig.siteControl.maintenanceAdmin2 && 'MAINTENANCE JARINGAN ADMIN 2', publicConfig.siteControl.staging && 'PRATINJAU ADMIN AKTIF'].filter(Boolean).join(' · ')}</div>}
    {publicConfig && isBlockedByMaintenance(publicConfig.siteControl, publicConfig.maintenanceAccess?.isOperator ?? publicConfig.isAdmin, path, publicConfig.maintenanceAccess?.network) ? <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-5 py-16 text-center"><img src={headerMark.url} width={72} height={72} alt="" className="rounded-full"/><div className="eyebrow mt-6">SYSTEM MAINTENANCE</div><h1 className="section-title mt-3">BIXLINK <span>MAINTENANCE</span></h1><p className="mt-4 text-sm leading-6 text-muted-foreground">{maintenanceMessage(publicConfig.siteControl, publicConfig.maintenanceAccess?.network)}</p></main> : lockedEcosystem(path, design.data?.locked ?? []) ? <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-5 py-16 text-center"><Lock size={40} className="text-primary"/><h1 className="section-title mt-4">{lockedEcosystem(path, design.data?.locked ?? [])?.label} <span>SEGERA HADIR</span></h1><p className="mt-3 text-sm text-muted-foreground">Layanan ini belum dibuka untuk jaringan Anda.</p><Link to="/" className="mt-6 underline">Kembali ke Home</Link></main> : (() => { const tone = ({ '/wallet': 'emerald', '/stake': 'gold', '/network': 'violet', '/profit': 'gold', '/profile': 'silver', '/bixtrade': 'gold', '/bixgo': 'emerald', '/bixtok': 'violet', '/pay': 'emerald', '/presale': 'gold', '/transfer': 'emerald', '/call': 'violet' } as Record<string, string>)[path]; return tone ? <div data-page={path.slice(1)} className={`lux-page hub-tone-${tone}${path === '/bixtok' ? ' lux-media' : ''}`}>{children}</div> : children; })()}
    <TxFeedbackHost/>
    <LuxPolishFx path={path}/><BixCallGate/>
    <SitePopup path={path} popups={publicConfig?.landingContent.popups} signedIn={!!user}/>
    {user && !path.startsWith('/admin') && <MemberWelcome userId={user.id}/>}
    {user && path === '/wallet' && <GenesisReveal userId={user.id}/>}
    <footer hidden={path === '/call' || path === '/auth' || path === '/register'} className="border-t border-border py-4"><SocialLinks links={publicConfig?.readiness.socials} signedIn={!!user}/><p className="mx-auto max-w-7xl px-5 text-center text-[10px] text-muted-foreground md:px-8">No guarantee of profit. APY and rewards are projections.</p></footer>
    {user && path === '/call' ? <nav aria-label="BIX CALL" data-no-translate className="glass-dock comm-dock fixed inset-x-3 bottom-3 z-40 mx-auto grid max-w-xl grid-cols-5 rounded-2xl border border-border bg-card/80 backdrop-blur-xl xl:hidden">
      <DockHub path={path} cfg={publicConfig?.isAdmin ? undefined : { ...(publicConfig?.readiness.dockHub ?? {}), ...Object.fromEntries((design.data?.locked ?? []).map(id => [id, false])) }} order={publicConfig?.readiness.dockOrder} matrix={useMatrix(publicConfig?.readiness.dockModel, !!publicConfig?.isAdmin)}/>
      {COMM_NAV.map(n => { const on = (callTab ?? 'chat') === n.tab; return <Link key={n.tab} to="/call" search={{ tab: n.tab }} aria-current={on ? 'page' : undefined} className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11px] font-extrabold ${on ? 'mobile-nav-on' : 'text-muted-foreground'}`}><n.icon size={23} className="shrink-0"/><span className="max-w-full truncate">{n.label}</span></Link>; })}
    </nav> : null}
    {user && path === '/call' && <nav aria-label="BIX CALL lux" data-no-translate className="bcl-dock xl:hidden">
      <Link to="/call" search={{ tab: 'chat' }} className={(callTab ?? 'chat') === 'chat' ? 'is-on' : ''} aria-label="Chat"><MessageCircle size={21}/><span className="bcl-dock-lbl">Chats</span></Link><Link to="/call" search={{ tab: 'updates' }} className={callTab === 'updates' ? 'is-on' : ''} aria-label="Pembaruan"><CircleDot size={21}/><span className="bcl-dock-lbl">Pembaruan</span></Link>
      <button type="button" className="bcl-hub" aria-label="Pusat HUB — kembali ke BIX HUB" title="Pusat HUB — kembali ke BIX HUB" onClick={() => window.dispatchEvent(new Event('bix-hub-open'))}><LayoutGrid size={21}/><span className="bcl-dock-lbl">HUB</span></button>
      <Link to="/call" search={{ tab: 'group' }} className={callTab === 'group' ? 'is-on' : ''} aria-label="Groups"><Users size={21}/><span className="bcl-dock-lbl">Groups</span></Link>
      <Link to="/call" search={{ tab: 'call' }} className={callTab === 'call' ? 'is-on' : ''} aria-label="Panggilan"><Phone size={21}/><span className="bcl-dock-lbl">Panggilan</span></Link>
    </nav>}
    {user && path !== '/call' && !mall && <nav aria-label="Main" data-no-translate className={`glass-dock fixed inset-x-3 bottom-3 z-40 mx-auto grid max-w-xl grid-cols-5 rounded-2xl border border-border bg-card/80 backdrop-blur-xl xl:hidden`}>
      <DockHub path={path} cfg={publicConfig?.isAdmin ? undefined : { ...(publicConfig?.readiness.dockHub ?? {}), ...Object.fromEntries((design.data?.locked ?? []).map(id => [id, false])) }} order={publicConfig?.readiness.dockOrder} matrix={useMatrix(publicConfig?.readiness.dockModel, !!publicConfig?.isAdmin)}/>
      {NAV.filter(n => n.to !== '/boost' && n.to !== '/').map(n => n as typeof NAV[number]).map(n => { const on = path === n.to; return <Link key={n.to} to={n.to} data-nav={n.to.slice(1)} title={n.to === '/profit' ? 'PROFIT' : t(n.to === '/' ? 'home' : n.to === '/wallet' ? 'wallet' : n.to === '/stake' ? 'stake' : 'network')} className={`${n.to === '/wallet' ? 'dock-wallet ' : ''}flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11.5px] font-extrabold tracking-wide ${on ? 'mobile-nav-on' : 'dock-item'}`}><n.icon size={24} strokeWidth={on ? 2.4 : 2} className="shrink-0"/><span className="max-w-full truncate">{n.to === '/profit' ? 'PROFIT' : t(n.to === '/' ? 'home' : n.to === '/wallet' ? 'wallet' : n.to === '/stake' ? 'stake' : 'network')}</span></Link>; })}
    </nav>}
    {!user && path !== '/auth' && path !== '/register' && !mall && <nav aria-label="Guest" data-no-translate className="glass-dock fixed inset-x-3 bottom-3 z-40 mx-auto grid max-w-xl grid-cols-3 rounded-2xl border border-border bg-card/80 backdrop-blur-xl xl:hidden">
      {([['/', 'HOME', Home], ['/ecosystem', 'EKOSISTEM', Layers], ['/auth', 'MASUK', LogIn]] as const).map(([to, label, I]) => <Link key={to} to={to} className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11.5px] font-extrabold tracking-wide ${path === to ? 'mobile-nav-on' : 'dock-item'}`}><I size={24} className="shrink-0"/><span className="max-w-full truncate">{label}</span></Link>)}
    </nav>}
  </div>;
}

const COMM_NAV = [{ tab: 'chat', label: 'CHAT', icon: MessageCircle }, { tab: 'group', label: 'GROUP', icon: GraduationCap }, { tab: 'updates', label: 'UPDATES', icon: CircleDot }, { tab: 'call', label: 'CALLS', icon: Phone }] as const;

const SOCIAL_ICONS: Record<string, string> = {
  telegram: 'M21.9 4.3 18.7 19.6c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.3 13.3l-4.8-1.5c-1-.3-1.1-1 .2-1.5L20.5 3c.9-.3 1.6.2 1.4 1.3Z',
  x: 'M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z',
  youtube: 'M23 7.2s-.2-1.6-.9-2.3c-.9-.9-1.9-.9-2.3-1C16.5 3.6 12 3.6 12 3.6s-4.5 0-7.8.3c-.5.1-1.5.1-2.3 1C1.2 5.6 1 7.2 1 7.2S.8 9.1.8 11v1.8c0 1.9.2 3.8.2 3.8s.2 1.6.9 2.3c.9.9 2 .9 2.5 1 1.8.2 7.6.2 7.6.2s4.5 0 7.8-.3c.5-.1 1.5-.1 2.3-1 .7-.7.9-2.3.9-2.3s.2-1.9.2-3.8V11c0-1.9-.2-3.8-.2-3.8ZM9.7 15.1V8.6l6.1 3.3-6.1 3.2Z',
  instagram: 'M12 2.2c3.2 0 3.6 0 4.8.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.8.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 3.9 3.9 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2Zm0 4.9a4.9 4.9 0 1 0 0 9.8 4.9 4.9 0 0 0 0-9.8Zm0 8.1a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4Zm5.1-9.4a1.2 1.2 0 1 0 0 2.3 1.2 1.2 0 0 0 0-2.3Z',
};
const SOCIAL_LABELS: Record<string, string> = { telegram: 'Telegram', x: 'X', youtube: 'YouTube', instagram: 'Instagram' };
function SocialLinks({ links, signedIn }: { links?: Partial<Record<string, string>> | undefined; signedIn: boolean }) {
  return <nav aria-label="Official social media" className="social-row">{Object.keys(SOCIAL_ICONS).flatMap((k, idx) => { const url = links?.[k]; const icon = <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden><path d={SOCIAL_ICONS[k]}/></svg>; return url?.startsWith('https://') ? <a key={k} href={url} target="_blank" rel="noopener noreferrer" aria-label={`BIXLINK on ${SOCIAL_LABELS[k]}`} title={SOCIAL_LABELS[k]} className="social-orb">{icon}</a> : <span key={k} aria-label={`${SOCIAL_LABELS[k]} coming soon`} title={`${SOCIAL_LABELS[k]} · coming soon`} className="social-orb opacity-60">{icon}</span>; }).flatMap((el, idx) => idx === 2 ? [<BixZoomButton key="zoom" signedIn={signedIn}/>, el] : [el])}</nav>;
}

function ViewSwitch() {
  const [view, setView] = useState<'pro' | 'zen'>('pro');
  useEffect(() => { const v = localStorage.getItem('bixlink-view') === 'zen' ? 'zen' : 'pro'; setView(v); document.documentElement.dataset['view'] = v; }, []);
  const toggle = () => { const next = view === 'pro' ? 'zen' : 'pro'; setView(next); localStorage.setItem('bixlink-view', next); document.documentElement.dataset['view'] = next; };
  return <button type="button" className="view-switch" onClick={toggle} aria-label={view === 'pro' ? 'Switch to Zen mode' : 'Switch to Pro terminal'} title={view === 'pro' ? 'Pro terminal · tap for Zen' : 'Zen mode · tap for Pro'}>{view === 'pro' ? 'PRO' : 'ZEN'}</button>;
}
