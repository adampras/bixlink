/** Shared BIX HUB catalog grouped by function; Owner 1 toggles each id via readiness.dockHub. */
export const HUB_GROUPS = ['Trading & Finance', 'Wallet & Payments', 'Ecosystem', 'Account'] as const;
export const HUB_ITEMS = [
  { id: 'trade', to: '/trade', label: 'Trade', note: 'Buy / sell BIX', group: 'Trading & Finance' },
  { id: 'bixtrade', to: '/bixtrade', label: 'BIXTRADE', note: 'Arbitrage bot', group: 'Trading & Finance' },
  { id: 'presale', to: '/presale', label: 'Presale', note: 'Genesis', group: 'Trading & Finance' },
  { id: 'boost', to: '/boost', label: 'Boost APY', note: 'Engine', group: 'Trading & Finance' },
  { id: 'buyback', to: '/buyback', label: 'Dev Buyback', note: 'Sell BIX', group: 'Trading & Finance' },
  { id: 'exchange', to: '/exchange', label: 'Exchanger', note: 'Live charts', group: 'Trading & Finance' },
  { id: 'onchain', to: '/sovereign-wallet', label: 'On-chain Wallet', note: 'Open apps wallet', group: 'Wallet & Payments' },
  { id: 'pay', to: '/pay', label: 'BIX PAY', note: 'Transfer', group: 'Wallet & Payments' },
  { id: 'vault', to: '/consortium-vault', label: 'Consortium', note: '5 nations', group: 'Wallet & Payments' },
  { id: 'bixtok', to: '/bixtok', label: 'BIXTOK', note: 'Video & LIVE', group: 'Ecosystem' },
  { id: 'call', to: '/call', label: 'BIX CALL', note: 'Voice & Video', group: 'Ecosystem' },
  { id: 'bixgo', to: '/bixgo', label: 'BIXGO', note: 'VIP Ride · Food · Send', group: 'Ecosystem' },
  { id: 'gold', to: '/gold', label: 'BIX GOLD', note: 'Gold · Gram savings', group: 'Ecosystem' },
  { id: 'care', to: '/care', label: 'BIXCARE', note: 'Bengkel · Cuci · Laundry · Rental', group: 'Ecosystem' },
  { id: 'nft', to: '/nft-marketplace', label: 'BIXMALL', note: 'Luxury Mall · VIP', group: 'Ecosystem' },
  { id: 'mining', to: '/mining', label: 'Mining', note: 'Rig pre-order', group: 'Ecosystem' },
  { id: 'game', to: '/game', label: 'BIXGAME', note: 'Arena · Runner', group: 'Ecosystem' },
  { id: 'arena', to: '/arena', label: 'Fox Arena', note: 'Missions', group: 'Ecosystem' },
  { id: 'spin', to: '/spin', label: 'BIX SPIN', note: 'Daily prize wheel', group: 'Ecosystem' },
  { id: 'home', to: '/', label: 'Home', note: 'Overview', group: 'Account' },
  { id: 'profile', to: '/profile', label: 'Profile', note: 'Account', group: 'Account' },
  { id: 'settings', to: '/settings', label: 'Settings', note: 'Preferences', group: 'Account' },
] as const;
export type HubId = typeof HUB_ITEMS[number]['id'];
export const hubVisible = (cfg: Record<string, boolean> | undefined, id: string) => cfg?.[id] !== false;
/** Apply the owner-chosen order (unknown/new ids keep catalog order at the end). */
export function hubOrdered<T extends { id: string }>(items: readonly T[], order: string[] | undefined): T[] {
  const rank = new Map((order ?? []).map((id, i) => [id, i]));
  return items.map((it, i) => ({ it, r: rank.get(it.id) ?? 1000 + i })).sort((a, b) => a.r - b.r).map(x => x.it);
}

/** Matrix model: three pillars regroup the same catalog (classic groups stay untouched). */
export const PILLARS = [
  { id: 'daily', label: 'Layanan Ekosistem Harian', note: 'BIXTOK · BIXGO · BIX CALL · BIXMALL · BIXCARE · BIXGAME · Fox Arena', ids: ['bixtok', 'bixgo', 'call', 'nft', 'care', 'game', 'arena', 'spin'] },
  { id: 'finance', label: 'Finansial & Aset', note: 'Pay · Gold · Trade', ids: ['pay', 'gold', 'onchain', 'vault', 'trade', 'bixtrade', 'presale', 'boost', 'buyback', 'exchange', 'mining'] },
  { id: 'account', label: 'Akun & Preferensi', note: 'Home · Profile', ids: ['home', 'profile', 'settings'] },
] as const;
export type DockModel = 'classic' | 'owner' | 'all';
/** 'owner' = Matrix only for Owner 1 (trial); 'all' = everyone; 'classic' = current model. */
export const useMatrix = (model: DockModel | undefined, isAdmin: boolean) => (model ?? 'owner') === 'all' || ((model ?? 'owner') === 'owner' && isAdmin);
export const pillarOf = (id: string) => PILLARS.find(p => (p.ids as readonly string[]).includes(id))?.id ?? 'account';

/** Preview only; never grants service access. Requires the server Owner 1 answer. */
export const hubCobaltPreview = (userId: string | undefined, owner1: boolean | undefined) => !!userId && owner1 === true;

/** CS controls require the owner identity, not membership of the flagship design audience. */
export const hubCsVisible = (userId: string | undefined, isOwner1: boolean | undefined) => !!userId && isOwner1 === true;
