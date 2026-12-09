/** BIXGO payment rules shown in the app (the server RPC bixgo_driver_accept enforces the same numbers). */
export const DRIVER_ADJ_MIN = -20;
export const DRIVER_ADJ_MAX = 30;
export const BIXGO_BIX_USD = 0.5;
export const DRIVER_SHARE = 0.85;

export type PayKind = 'usdt' | 'bix' | 'cash';
/** Direct-to-driver methods (cash, driver QR, bank transfer) all count as 'cash': the fee is BIX gas taken on accept. */
export const payKind = (m: string | null | undefined): PayKind => {
  const s = (m ?? 'USDT').toLowerCase();
  return s.startsWith('bix') ? 'bix' : s === 'cash' || s === 'qris' || s === 'bank' ? 'cash' : 'usdt';
};
export const isDirectTransfer = (m: string | null | undefined) => ['qris', 'bank'].includes((m ?? '').toLowerCase());
export const BANKS = ['BCA', 'BRI', 'Mandiri', 'BNI', 'BSI', 'CIMB Niaga', 'Permata', 'Danamon', 'Jago', 'SeaBank', 'GoPay', 'OVO', 'DANA', 'ShopeePay', 'Maybank', 'Other'];

/** Driver-adjusted fare plus what moves for each payment kind. */
export function tripQuote(totalIdr: number, adjPct: number, usdtIdr: number, commissionPct: number, kind: PayKind) {
  const adj = Math.min(DRIVER_ADJ_MAX, Math.max(DRIVER_ADJ_MIN, adjPct));
  const fareIdr = Math.round(totalIdr * (1 + adj / 100));
  const usd = Math.round(fareIdr / usdtIdr * 100) / 100;
  const bix = kind === 'bix' ? Math.round(usd / BIXGO_BIX_USD * 100) / 100 : 0;
  const gasBix = kind === 'cash' ? Math.round(usd * commissionPct / 100 / BIXGO_BIX_USD * 100) / 100 : 0;
  return { fareIdr, usd, bix, gasBix, driverBix: Math.round(bix * DRIVER_SHARE * 100) / 100 };
}

/** Trial gas coupon pays the order fee first; only the remainder needs the driver's own BIX. Mirrors bixgo_driver_accept. */
export function gasSplit(gasBix: number, couponLeft: number) {
  const coupon = Math.round(Math.min(Math.max(0, gasBix), Math.max(0, couponLeft)) * 100) / 100;
  return { coupon, bix: Math.round((Math.max(0, gasBix) - coupon) * 100) / 100 };
}
