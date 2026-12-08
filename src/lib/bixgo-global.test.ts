import { describe, it, expect } from 'vitest';
import { cryptoEquivalent, formatMoney } from './bixgo-global';
describe('BIXGO global display', () => {
  it('converts 160,000 IDR at 16,000/USDT to 10 USD', () => { expect(formatMoney(160_000, 'USD', 16_000)).toBe('$10.00'); });
  it('converts to AED at 3.6725 per USD', () => { expect(formatMoney(160_000, 'AED', 16_000)).toBe('AED 36.73'); });
  it('prices BIX at the 0.50 reference', () => { expect(cryptoEquivalent(160_000, 16_000)).toEqual({ usdt: 10, bix: 20 }); });
  it('converts to MYR at 4.45 per USD', () => { expect(formatMoney(160_000, 'MYR', 16_000)).toBe('RM 44.50'); });
});
import { REGION_CITIES, nearestCity } from './bixgo-regions';
import { BIXGO_DEFAULTS, cityFare } from './bixgo';
describe('BIXGO open countries', () => {
  it('opens Indonesia, Malaysia, Singapore and the UAE', () => { expect([...new Set(REGION_CITIES.map(c => c.cc))]).toEqual(['ID', 'MY', 'SG', 'AE']); });
  it('keeps every city id unique', () => { expect(new Set(REGION_CITIES.map(c => c.id)).size).toBe(REGION_CITIES.length); });
  it('finds Marina Bay from a Singapore GPS point and shows SGD', () => { const c = nearestCity({ lat: 1.2839, lng: 103.859 }); expect(c?.id).toBe('sg-marina-bay'); expect(c?.cur).toBe('SGD'); });
  it('finds Downtown Dubai from a Dubai GPS point and shows AED', () => { const c = nearestCity({ lat: 25.198, lng: 55.275 }); expect(c?.id).toBe('ae-downtown-dubai'); expect(c?.cur).toBe('AED'); });
  it('returns no city outside every service area', () => { expect(nearestCity({ lat: 48.8566, lng: 2.3522 })).toBeNull(); });
  it('applies the Singapore city rate', () => { expect(cityFare(BIXGO_DEFAULTS, 'sg-orchard', 100_000)).toBe(340_000); });
  it('formats Singapore fares in SGD', () => { expect(formatMoney(160_000, 'SGD', 16_000)).toBe('S$13.40'); });
});
