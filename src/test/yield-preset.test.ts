import { describe, expect, it } from 'vitest';
import { apyToDaily, cleanDaily, dailyToApy, flatApys, ladderApys, shiftApys } from '@/lib/yield-preset';

describe('flat daily profit 0%–1.2%', () => {
  it('accepts values below 0.5% down to 0%', () => { expect(cleanDaily(0.2)).toBe(0.2); expect(cleanDaily(0)).toBe(0); expect(cleanDaily(-1)).toBe(0); });
  it('0% stores as 0 annual and reads back as 0', () => { expect(dailyToApy(0)).toBe(0); expect(apyToDaily(0)).toBe(0); });
  it('shift keeps closed durations closed and never closes an open one', () => { const a = { '30': 0, '60': dailyToApy(0.05), '90': dailyToApy(0.8), '180': dailyToApy(1), '360': dailyToApy(1.2) }; expect(Object.values(shiftApys(a, 0.05)).map(apyToDaily)).toEqual([0, 0.1, 0.85, 1.05, 1.2]); expect(Object.values(shiftApys(a, -0.05)).map(apyToDaily)).toEqual([0, 0.05, 0.75, 0.95, 1.15]); });
  it('clamps above 1.2% down to 1.2%', () => expect(cleanDaily(2)).toBe(1.2));
  it('removes trailing decimals', () => expect(cleanDaily(0.8123)).toBe(0.8));
  it('1.2% daily stores as 438 annual and reads back as 1.2', () => { expect(dailyToApy(1.2)).toBe(438); expect(apyToDaily(438)).toBe(1.2); });
  it('ladder is 0.5/0.6/0.8/1.0/1.2', () => expect(Object.values(ladderApys()).map(apyToDaily)).toEqual([0.5, 0.6, 0.8, 1, 1.2]));
  it('flat sets every duration equal', () => expect(new Set(Object.values(flatApys(0.8))).size).toBe(1));
  it('shift stays within range', () => expect(Object.values(shiftApys(flatApys(1.2), 0.05)).map(apyToDaily)).toEqual([1.2, 1.2, 1.2, 1.2, 1.2]));
});
