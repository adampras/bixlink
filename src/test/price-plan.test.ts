import { describe, expect, it } from 'vitest';
import { bixForUsd, daysUntil, ladder, lastStage, memberMarket, parseCustomPrices, scaleMovement, stagePrice, type PricePlanConfig } from '@/lib/price-plan';

const step: PricePlanConfig = { mode: 'step', start_price: 0.5, step_usd: 0.1, target_usd: 5, custom_prices: [] };

describe('scheduled BIX reference price', () => {
  it('raises the current twelve-month schedule by $0.10 from $0.50 to $1.70', () => {
    const current: PricePlanConfig = { ...step, target_usd: 1.7 };
    expect(lastStage(current)).toBe(12);
    expect(ladder(current)).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7]);
    expect(stagePrice(current, 13)).toBe(1.7);
  });
  it('rises $0.10 each month from $0.50 and stops at the $5 target', () => {
    expect(stagePrice(step, 0)).toBe(0.5);
    expect(stagePrice(step, 1)).toBe(0.6);
    expect(stagePrice(step, 2)).toBe(0.7);
    expect(lastStage(step)).toBe(45);
    expect(stagePrice(step, 45)).toBe(5);
    expect(stagePrice(step, 80)).toBe(5);
    expect(ladder(step)).toHaveLength(46);
  });
  it('follows the admin custom list and holds the last price', () => {
    const custom: PricePlanConfig = { ...step, mode: 'custom', custom_prices: [0.5, 0.65, 0.85, 1.2, 5] };
    expect(lastStage(custom)).toBe(4);
    expect(stagePrice(custom, 1)).toBe(0.65);
    expect(stagePrice(custom, 9)).toBe(5);
    expect(parseCustomPrices('0.5, 0.65 0.85;1.2')).toEqual([0.5, 0.65, 0.85, 1.2]);
    expect(parseCustomPrices('0.5, abc')).toBeNull();
    expect(parseCustomPrices('0')).toBeNull();
  });
  it('gives fewer BIX for the same dollars as the price rises', () => {
    expect(bixForUsd(5, 0.5)).toBe(10);
    expect(bixForUsd(5, 1)).toBe(5);
    expect(bixForUsd(5, 5)).toBe(1);
    expect(bixForUsd(100, 0.5)).toBe(200);
  });
  it('counts days to the next price and rescales only the display simulation', () => {
    expect(daysUntil('2027-01-10T16:00:00Z', Date.parse('2026-12-23T16:00:00Z'))).toBe(18);
    expect(daysUntil('2027-01-10T16:00:00Z', Date.parse('2027-02-01T00:00:00Z'))).toBe(0);
    expect(daysUntil(null, 0)).toBeNull();
    expect(scaleMovement({ base: 0.5, lower: 0.49, upper: 0.51, intensity: 90 }, 0.5, 1)).toEqual({ base: 1, lower: 0.98, upper: 1.02, intensity: 90 });
    const same = { base: 0.5 }; expect(scaleMovement(same, 0.5, 0.5)).toBe(same);
  });
});

describe('member market view', () => {
  const admin1Chart = { base: 0.5, lower: 0.49, upper: 0.51, intensity: 90 };
  it('shows the Admin 2 network only the price and chart Admin 2 set', () => {
    const own = { base: 0.8, lower: 0.7, upper: 0.9 };
    expect(memberMarket({ in_scope: true, own_market: true, price: 0.8, base: 0.8, movement: own }, 0.5, admin1Chart)).toEqual({ price: 0.8, movement: own });
  });
  it('never falls back to the Admin 1 chart when Admin 2 has set none', () => {
    expect(memberMarket({ in_scope: true, own_market: true, price: 0.8, base: 0.8 }, 0.5, admin1Chart)).toEqual({ price: 0.8, movement: null });
  });
  it('keeps the Admin 1 chart for everyone else', () => {
    expect(memberMarket({ in_scope: false, price: 0.5, base: 0.5 }, 0.5, admin1Chart)).toEqual({ price: 0.5, movement: admin1Chart });
    expect(memberMarket(undefined, 0.5, admin1Chart)).toEqual({ price: 0.5, movement: admin1Chart });
    expect(memberMarket({ in_scope: true, price: 1, base: 0.5 }, 0.5, admin1Chart)).toEqual({ price: 1, movement: { base: 1, lower: 0.98, upper: 1.02, intensity: 90 } });
  });
});
