/** BIXGO Global presentation layer: currency display, international hubs and travel catalog.
 *  Display-only conversions from the IDR fare engine; no payment, booking or FX execution happens. */
import { REGION_CITIES } from './bixgo-regions';
export const BIX_REF_USD = 0.5; // BIXGO internal reference: 1 BIX = $0.50 (2 BIX per USDT)

export const GLOBAL_CURRENCIES = [
  { code: 'USD', symbol: '$', perUsd: 1, flag: '🇺🇸' },
  { code: 'EUR', symbol: '€', perUsd: 0.92, flag: '🇪🇺' },
  { code: 'AED', symbol: 'AED ', perUsd: 3.6725, flag: '🇦🇪' },
  { code: 'SGD', symbol: 'S$', perUsd: 1.34, flag: '🇸🇬' },
  { code: 'IDR', symbol: 'Rp ', perUsd: 0, flag: '🇮🇩' },
  { code: 'MYR', symbol: 'RM ', perUsd: 4.45, flag: '🇲🇾' },
] as const;
export type GlobalCurrency = typeof GLOBAL_CURRENCIES[number]['code'];

/** Convert an IDR amount to USD using the owner's USDT/IDR reference. */
export const idrToUsd = (idr: number, usdtIdr: number) => idr / usdtIdr;

/** Format an IDR fare in the selected display currency. */
export function formatMoney(idr: number, cur: GlobalCurrency, usdtIdr: number) {
  if (cur === 'IDR') return 'Rp ' + Math.round(idr).toLocaleString('id-ID');
  const c = GLOBAL_CURRENCIES.find(x => x.code === cur)!;
  const v = idrToUsd(idr, usdtIdr) * c.perUsd;
  return c.symbol + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** USDT and BIX equivalents of an IDR amount (BIX at internal reference price). */
export function cryptoEquivalent(idr: number, usdtIdr: number) {
  const usdt = idrToUsd(idr, usdtIdr);
  return { usdt: +usdt.toFixed(2), bix: +(usdt / BIX_REF_USD).toFixed(2) };
}

/** Open scope: Indonesia, Malaysia, Singapore and the United Arab Emirates. */
export const GLOBAL_CITIES = REGION_CITIES;

/** Travel hub catalog (USD, market-referenced retail prices). Preview-only until a member payment rule exists. */
export const TRAVEL_CATALOG = {
  esim: [
    { id: 'e1', name: 'ASEAN eSIM 3 GB · 7 days', note: 'ID · MY · SG · TH', usd: 7.5 },
    { id: 'e2', name: 'ASEAN eSIM 10 GB · 30 days', note: 'ID · MY · SG · TH', usd: 16 },
    { id: 'e3', name: 'Malaysia eSIM 1 GB/day · 7 days', note: 'Maxis / CelcomDigi route', usd: 9 },
    { id: 'e4', name: 'Indonesia eSIM 15 GB · 30 days', note: 'Telkomsel / Indosat route', usd: 12 },
    { id: 'e5', name: 'Singapore eSIM 5 GB · 7 days', note: 'Singtel / StarHub route', usd: 8 },
    { id: 'e6', name: 'UAE eSIM 5 GB · 15 days', note: 'e& / du route', usd: 19 },
  ],
  hotel: [
    { id: 'h1', name: 'Executive Business Room', note: 'Jakarta · Surabaya · Makassar · per night', usd: 45 },
    { id: 'h2', name: 'KL Sentral Executive', note: 'Kuala Lumpur · per night', usd: 75 },
    { id: 'h3', name: 'Seminyak Luxury Villa', note: 'Bali · per night', usd: 120 },
    { id: 'h4', name: 'Langkawi Island Resort', note: 'Kedah · per night', usd: 220 },
    { id: 'h5', name: 'Marina Bay Business Hotel', note: 'Singapore · per night', usd: 260 },
    { id: 'h6', name: 'Downtown Dubai Suite', note: 'Dubai · per night', usd: 210 },
  ],
  lounge: [
    { id: 'l1', name: 'CGK Premium Lounge', note: 'Soekarno-Hatta · 3 hours', usd: 22, at: { name: 'Soekarno-Hatta Airport (CGK)', detail: 'Tangerang, Banten', lat: -6.1256, lng: 106.6559 } },
    { id: 'l2', name: 'DPS Lounge', note: 'Ngurah Rai · 3 hours', usd: 22, at: { name: 'Ngurah Rai Airport (DPS)', detail: 'Tuban, Badung, Bali', lat: -8.7482, lng: 115.1672 } },
    { id: 'l3', name: 'KLIA Plaza Premium', note: 'KLIA 1 & 2 · 3 hours', usd: 32, at: { name: 'KLIA (KUL)', detail: 'Sepang, Selangor', lat: 2.7456, lng: 101.7072 } },
    { id: 'l4', name: 'Changi Premium Lounge', note: 'Singapore Changi · 3 hours', usd: 45, at: { name: 'Changi Airport (SIN)', detail: 'Airport Boulevard, Singapore', lat: 1.3644, lng: 103.9915 } },
    { id: 'l5', name: 'DXB Business Lounge', note: 'Dubai International · 3 hours', usd: 55, at: { name: 'Dubai International Airport (DXB)', detail: 'Al Garhoud, Dubai', lat: 25.2532, lng: 55.3657 } },
    { id: 'l6', name: 'AUH Premium Lounge', note: 'Zayed International · 3 hours', usd: 50, at: { name: 'Zayed International Airport (AUH)', detail: 'Abu Dhabi', lat: 24.4330, lng: 54.6511 } },
  ],
} as const;
export type TravelKind = keyof typeof TRAVEL_CATALOG;

const CUR_KEY = 'bixgo_currency';
export const readCurrency = (): GlobalCurrency => {
  try { const v = localStorage.getItem(CUR_KEY); if (GLOBAL_CURRENCIES.some(c => c.code === v)) return v as GlobalCurrency; } catch { /* ignore */ }
  return 'IDR';
};
export const saveCurrency = (c: GlobalCurrency) => { try { localStorage.setItem(CUR_KEY, c); } catch { /* ignore */ } };
