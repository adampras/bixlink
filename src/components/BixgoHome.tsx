import { GlobalRegions } from '@/components/GlobalRegions';
import { BIXGO_COUNTRIES } from '@/lib/bixgo-regions';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, Bell, Briefcase, ChevronRight, ClipboardList, Home, MessageSquare, ScanLine, Search, User, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BixgoCommunityMap } from '@/components/BixgoCommunityMap';
import type { BixgoService } from '@/lib/bixgo';
import icRide from '@/assets/bixgo/ic-ride.png';
import icFood from '@/assets/bixgo/ic-food.png';
import icSend from '@/assets/bixgo/ic-send.png';
import icJastip from '@/assets/bixgo/ic-jastip.png';
import icCar from '@/assets/bixgo/ic-car.png';
import icMart from '@/assets/bixgo/ic-mart.png';
import icBills from '@/assets/bixgo/ic-bills.png';
import icCash from '@/assets/bixgo/ic-cash.png';

export type BixgoView = 'home' | 'order' | 'activity' | 'inbox' | 'account' | 'services' | 'stores';

const TILES: { label: string; img: string; svc?: BixgoService; keywords: string }[] = [
  { label: 'Bike', img: icRide, svc: 'ride', keywords: 'bixride motor ojek ride transport' }, { label: 'Food', img: icFood, svc: 'food', keywords: 'bixfood makanan makan delivery' },
  { label: 'Express', img: icSend, svc: 'send', keywords: 'bixsend kirim paket kurir send' }, { label: 'Jastip', img: icJastip, keywords: 'titip belanja shopping' },
  { label: 'Car', img: icCar, svc: 'car', keywords: 'bixcar mobil taxi taksi transport' },
  { label: 'Mart', img: icMart, svc: 'mart', keywords: 'bixmart groceries belanja toko' }, { label: 'Pulsa & bills', img: icBills, keywords: 'tagihan ppob listrik data' },
  { label: 'Travel & eSIM', img: icCash, keywords: 'hotel perjalanan liburan roaming' },
];

export function BixgoHome({ enabled, balance, onPick, onSoon }: { enabled: Set<BixgoService>; balance: string; onPick: (s: BixgoService) => void; onSoon: (label: string) => void }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const tiles = TILES.filter(t => !query || `${t.label} ${t.keywords}`.toLowerCase().includes(query));
  return <>
    <header className="px-3 pt-3">
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1">
        <Search className="h-4 w-4 text-muted-foreground"/>
        <input aria-label="Search BIXGO" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Motor, car, food, Jastip…" className="min-w-0 w-full bg-transparent py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground"/>
        {q && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Clear search" title="Clear search" onClick={() => setQ('')}><X/></Button>}
      </div>
    </header>
    <GlobalRegions service="BIXGO" liveCc={BIXGO_COUNTRIES.map(c => c.cc)}/>
    <section className="no-scrollbar overflow-x-auto px-2 pt-4">
      <div className="grid grid-cols-4 gap-y-3">
        {tiles.map(t => <Button variant="ghost" key={t.label} onClick={() => t.svc && enabled.has(t.svc) ? onPick(t.svc) : onSoon(t.label)} className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-center active:scale-95 transition">
          <img src={t.img} alt="" width={56} height={56} className="h-14 w-14 object-contain drop-shadow-md"/>
          <span className="whitespace-normal text-[12px] font-semibold leading-tight">{t.label}</span>
        </Button>)}
      </div>
      {query && <p role="status" className="mt-2 px-2 text-xs text-muted-foreground">{tiles.length ? `${tiles.length} services` : 'No matches. Try motor, car, food, or Jastip.'}</p>}
    </section>
  </>;
}

export function BixgoInbox() {
  const items = [['Trip updates', 'Check Activity for your recorded trip status.'], ['Store orders', 'Check your store order status in BIX Food or BIX Mart.'], ['Help', 'Contact support through BIX CALL.']];
  return <section className="px-4 py-4"><h2 className="mb-3 text-lg font-bold">Inbox</h2>
    {items.map(([t, b]) => <div key={t} className="mb-2 flex gap-3 rounded-2xl border border-border bg-card p-3"><Bell className="h-5 w-5 shrink-0 text-primary"/><div><p className="text-sm font-semibold">{t}</p><p className="text-xs text-muted-foreground">{b}</p></div></div>)}
  </section>;
}

export function BixgoAccount({ name, balance, onBack, onSoon }: { name: string; balance: string; onBack: () => void; onSoon: (l: string) => void }) {
  const Row = ({ label, right, badge, to }: { label: string; right?: string; badge?: boolean; to?: string }) => {
    const inner = <><span className="text-[15px] font-semibold">{label}</span><span className="flex items-center gap-2 text-sm">{badge && <b style={{ color: 'var(--bixgo-alert)' }}>New</b>}{right && <b>{right}</b>}<ChevronRight className="h-4 w-4"/></span></>;
    return to ? <Link to={to} className="flex w-full items-center justify-between py-3.5">{inner}</Link> : <button onClick={() => onSoon(label)} className="flex w-full items-center justify-between py-3.5">{inner}</button>;
  };
  return <section className="pb-6">
    <div className="px-4 pt-3"><button aria-label="Back" onClick={onBack}><ArrowLeft className="h-6 w-6"/></button></div>
    <div className="mx-4 mt-3 rounded-3xl bg-card p-4 shadow-sm">
      <div className="flex items-center gap-3"><span className="grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground"><User className="h-8 w-8"/></span><b className="flex-1 text-lg">{name}</b><Link to="/profile" className="rounded-full bg-primary/10 px-4 py-1.5 text-sm font-bold text-primary">Profile</Link></div>
    </div>
    <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4">
      <div className="min-w-[150px] rounded-2xl border border-border bg-card p-3"><div className="flex justify-between"><span className="inline-block h-8 w-8 rounded-full border-[6px]" style={{ borderColor: 'var(--bixgo-wallet)' }}/><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">Utama</span></div><p className="mt-3 font-bold">BIX Wallet</p><p className="text-sm text-muted-foreground">{balance}</p></div>
      <Link to="/pay" className="min-w-[150px] rounded-2xl p-3 text-primary-foreground" style={{ background: 'var(--bixgo-header)' }}><p className="mt-11 font-bold">BIX PAY</p><p className="text-sm opacity-90">Bayar & transfer</p></Link>
    </div>
    <BixgoCommunityMap/>
    <div className="mt-5 px-4">
      <h3 className="text-xl font-black">Lebih banyak keuntungan</h3>
      <Row label="Tantangan" to="/arena"/>
      <h3 className="mt-5 text-xl font-black">Umum</h3>
      <Row label="Metode Pembayaran" to="/wallet"/><Row label="Settings" to="/settings"/><Row label="Bahasa" to="/settings"/>
      <h3 className="mt-5 text-xl font-black">Help</h3>
      <Row label="Help via BIX CALL" to="/call"/>
    </div>
  </section>;
}

export function BixgoBottomNav({ view, setView }: { view: BixgoView; setView: (v: BixgoView) => void }) {
  const tabs: [BixgoView | 'wallet', string, typeof Home][] = [['home', 'Home', Home], ['services', 'Services', Briefcase], ['activity', 'Activity', ClipboardList], ['wallet', 'Wallet', User], ['account', 'Account', User]];
  return <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto grid max-w-xl grid-cols-5 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)]">
    {tabs.map(([k, l, I]) => k === 'wallet' ? <Button asChild key={k} variant="ghost" className="flex h-auto flex-col gap-0.5 rounded-none px-1 py-2 text-[11px] text-muted-foreground"><Link to="/wallet"><I className="h-5 w-5"/>{l}</Link></Button> : <Button key={k} variant="ghost" onClick={() => setView(k)} aria-current={view === k ? 'page' : undefined} className={`flex h-auto flex-col gap-0.5 rounded-none px-1 py-2 text-[11px] ${view === k ? 'font-bold text-primary' : 'text-muted-foreground'}`}><I className="h-5 w-5"/>{l}</Button>)}
  </nav>;
}

