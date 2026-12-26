/** Promo Deposit 50%: the member pays half of the package price; the server (bix_deposit_promo_stake) decides and records everything. */
export type DepositPromoPackage = { id: string; price_usd: number; pay_usd: number; days: number[] };
export type DepositPromoState = { used: boolean; left_usd: number; funds: number; packages: DepositPromoPackage[] };

export const DEPOSIT_PROMO_PRICES = [30, 50, 100, 200] as const;

/** What the member pays for a promo package: half the price, in cents. */
export function promoPay(price: number): number { return Math.round(price * 50) / 100; }

/** Why a package cannot be taken right now, or null when the button may be pressed (the server re-checks). */
export function promoBlock(s: DepositPromoState, p: DepositPromoPackage): string | null {
  if (s.used) return 'Promo sudah dipakai di akun ini.';
  if (s.left_usd < p.price_usd - p.pay_usd) return 'Kuota promo sudah habis.';
  if (s.funds < p.pay_usd) return `Deposit $${p.pay_usd} dulu untuk memakai promo ini.`;
  if (!p.days.length) return 'Paket ini sedang ditutup.';
  return null;
}
