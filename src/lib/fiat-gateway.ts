/** Bank/QRIS availability per network. The database decides (bix_fiat_lane_open); this mirrors it for labels and switches. */
export type FiatGateway = { admin1: boolean; admin2: boolean };
export type FiatLane = keyof FiatGateway;

/** A lane is open unless Admin 1 has explicitly closed it. */
export function readFiatGateway(value: unknown): FiatGateway {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { admin1: v['admin1'] !== false, admin2: v['admin2'] !== false };
}

export const fiatLaneOpen = (value: unknown, lane: FiatLane) => readFiatGateway(value)[lane];
export const FIAT_LANES: { lane: FiatLane; label: string }[] = [
  { lane: 'admin1', label: 'Bank / QRIS · Jaringan Admin 1' },
  { lane: 'admin2', label: 'Bank / QRIS · Jaringan Admin 2' },
];

/** Local currencies of the Bank/QRIS desk. Bounds mirror bix_fiat_currency in the database, which is the authority. */
export type FiatCurrency = { code: string; label: string; minPrice: number; maxPrice: number; minOrder: number; decimals: number; locale: string; qr: string };
export const FIAT_CURRENCIES: FiatCurrency[] = [
  { code: 'IDR', label: 'Rupiah', minPrice: 100, maxPrice: 1_000_000, minOrder: 10_000, decimals: 0, locale: 'id-ID', qr: 'QRIS' },
  { code: 'MYR', label: 'Ringgit', minPrice: 0.03, maxPrice: 300, minOrder: 3, decimals: 2, locale: 'ms-MY', qr: 'DuitNow QR' },
  { code: 'SGD', label: 'Dolar Singapura', minPrice: 0.01, maxPrice: 90, minOrder: 1, decimals: 2, locale: 'en-SG', qr: 'PayNow QR' },
  { code: 'CNY', label: 'Yuan', minPrice: 0.05, maxPrice: 450, minOrder: 5, decimals: 2, locale: 'zh-CN', qr: 'QR' },
  { code: 'INR', label: 'Rupee', minPrice: 0.5, maxPrice: 5500, minOrder: 50, decimals: 2, locale: 'en-IN', qr: 'UPI QR' },
  { code: 'AED', label: 'Dirham', minPrice: 0.02, maxPrice: 250, minOrder: 3, decimals: 2, locale: 'en-AE', qr: 'QR' },
  { code: 'ZAR', label: 'Rand', minPrice: 0.1, maxPrice: 1200, minOrder: 10, decimals: 2, locale: 'en-ZA', qr: 'QR' },
];
const IDR = FIAT_CURRENCIES[0] as FiatCurrency;
/** Unknown codes fall back to rupiah, the currency every earlier ad and order used. */
export const fiatCurrency = (code: string | null | undefined): FiatCurrency => FIAT_CURRENCIES.find(c => c.code === String(code ?? '').toUpperCase()) ?? IDR;
export function fmtFiat(n: number, code: string | null | undefined) {
  const c = fiatCurrency(code);
  const v = Number(n) || 0;
  return c.code === 'IDR' ? 'Rp' + Math.round(v).toLocaleString('id-ID') : `${c.code} ${v.toLocaleString(c.locale, { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals })}`;
}
/** Order total exactly as the server rounds it: to the currency's decimals. */
export function fiatTotal(bix: number, price: number, code: string | null | undefined) {
  const f = 10 ** fiatCurrency(code).decimals;
  return Math.round((Number(bix) || 0) * (Number(price) || 0) * f + 1e-9) / f;
}
export const fiatMethodLabel = (method: string, code: string | null | undefined) => method === 'bank' ? 'Transfer Bank' : fiatCurrency(code).qr;

/** Merchant rules set by Admin 1: off and 1,000 BIX until changed. */
export type FiatRules = { merchantOnly: boolean; minCollateral: number };
export function readFiatRules(value: unknown): FiatRules {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const min = Number(v['min_collateral_bix']);
  return { merchantOnly: v['merchant_only'] === true, minCollateral: Number.isFinite(min) && min >= 1 ? min : 1000 };
}
export const MERCHANT_STATUS: Record<string, string> = { pending: 'Menunggu persetujuan Admin 1', active: 'Merchant Resmi aktif', suspended: 'Dibekukan Admin 1', released: 'Sudah dilepas', rejected: 'Pengajuan ditolak' };
/** Collateral is held while the merchant is applying, active or frozen. */
export const merchantHoldsCollateral = (status: string | null | undefined) => status === 'pending' || status === 'active' || status === 'suspended';

/** The five countries offered in Wallet → Deposit/Withdraw by local QR. Codes must exist in FIAT_CURRENCIES. */
export const FIAT_QR_COUNTRIES: { code: string; country: string; flag: string }[] = [
  { code: 'IDR', country: 'Indonesia', flag: '🇮🇩' },
  { code: 'MYR', country: 'Malaysia', flag: '🇲🇾' },
  { code: 'SGD', country: 'Singapura', flag: '🇸🇬' },
  { code: 'INR', country: 'India', flag: '🇮🇳' },
  { code: 'CNY', country: 'Tiongkok', flag: '🇨🇳' },
];
/** Countries an admin closed for their own network; anything unreadable means none closed. */
export function readFiatClosed(value: unknown): string[] {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const list = v['closed'];
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').map(x => x.toUpperCase()) : [];
}
export const fiatCountryOpen = (closed: string[], code: string) => !closed.includes(code.toUpperCase());
/** Flip one country in the closed list, as the admin switch sends it. */
export const toggleFiatClosed = (closed: string[], code: string) => fiatCountryOpen(closed, code) ? [...closed, code.toUpperCase()] : closed.filter(c => c !== code.toUpperCase());
/** Where the Wallet hands over to the Bank/QR desk: buy = deposit, sell = withdraw. */
export const FIAT_PRESET_KEY = 'bix-fiat-preset';
export const FIAT_CUR_KEY = 'bix-fiat-cur';
