import { describe, expect, it } from 'vitest';
import { expectedPrize, spinAction, spinAngle, tierIndex, type OpenSpin } from './spin';

const base: OpenSpin = { open: true, poolOpen: true, segments: [], tiers: [{ min: 0, spins: 1 }, { min: 5, spins: 2 }, { min: 100, spins: 3 }, { min: 10000.01, spins: 10 }], stakeUsd: 0, quota: 1, freeUsed: 0, bixpUsed: 0, vbixCost: 50, vbixDailyMax: 10, vbixBalance: 0, resetAt: '', history: [] };

describe('BIX SPIN', () => {
  it('offers the free spin first, then one spin per 50 BIXP', () => {
    expect(spinAction(base)).toBe('free');
    expect(spinAction({ ...base, freeUsed: 1, vbixBalance: 49 })).toBe('none');
    expect(spinAction({ ...base, freeUsed: 1, vbixBalance: 50 })).toBe('bixp');
    expect(spinAction({ ...base, freeUsed: 1, vbixBalance: 500, bixpUsed: 10 })).toBe('none');
    expect(spinAction({ ...base, poolOpen: false })).toBe('none');
  });
  it('stakers get more free spins than free members', () => {
    expect(spinAction({ ...base, quota: 3, freeUsed: 2 })).toBe('free');
    expect(tierIndex(base.tiers, 0)).toBe(0);
    expect(tierIndex(base.tiers, 5)).toBe(1);
    expect(tierIndex(base.tiers, 10000)).toBe(2);
    expect(tierIndex(base.tiers, 10001)).toBe(3);
  });
  it('lands the drawn segment under the pointer and always turns forward', () => {
    const a = spinAngle(0, 2, 10);
    expect(((a + 2.5 * 36) % 360 + 360) % 360).toBeCloseTo(0);
    expect(spinAngle(a, 0, 10)).toBeGreaterThan(a + 360 * 5);
  });
  it('averages prizes by weight', () => {
    expect(expectedPrize([{ bix: 0, w: 1 }, { bix: 10, w: 1 }])).toBe(5);
  });
});
