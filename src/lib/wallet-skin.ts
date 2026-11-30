export const WALLET_SKINS = [
  { id: 'auric', label: 'Gold' },
  { id: 'violet', label: 'Purple (OVO)' },
  { id: 'emerald', label: 'Green (GoPay)' },
  { id: 'sapphire', label: 'Blue (DANA)' },
  { id: 'ruby', label: 'Orange (Shopee)' },
  { id: 'obsidian', label: 'Obsidian' },
] as const;
export type WalletSkin = typeof WALLET_SKINS[number]['id'];
const IDS = WALLET_SKINS.map(s => s.id) as readonly string[];

/** Active skins rotate once per 24h (UTC day). One active skin = fixed color. None = default. */
export function pickWalletSkin(active: readonly string[] | undefined, now = Date.now()): WalletSkin | undefined {
  const list = (active ?? []).filter(id => IDS.includes(id)) as WalletSkin[];
  if (list.length === 0) return undefined;
  const day = Math.floor(now / 86_400_000);
  return list[day % list.length];
}

/** Member-chosen card color, stored on this device only (presentation; never affects balances). */
export const MEMBER_CARD_COLORS = [
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'auric', label: 'Gold' },
  { id: 'emerald', label: 'Emerald' },
] as const;
export type MemberCardColor = typeof MEMBER_CARD_COLORS[number]['id'];
const KEY = 'bixlink-wallet-card-theme';
export function getMemberCardColor(): MemberCardColor | undefined {
  if (typeof window === 'undefined') return undefined;
  const v = window.localStorage.getItem(KEY);
  return MEMBER_CARD_COLORS.some(c => c.id === v) ? (v as MemberCardColor) : undefined;
}
export function setMemberCardColor(id: MemberCardColor | undefined) {
  if (id) window.localStorage.setItem(KEY, id); else window.localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('bixlink-card-theme'));
}
