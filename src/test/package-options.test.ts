import { describe, expect, it } from 'vitest';
import { PACKAGE_DURATIONS, durationOpen, initialDuration, packageApy } from '@/lib/package-options';
import { fallbackPackages } from '@/lib/bixlink';

describe('duration packages', () => {
  it('offers all five requested durations', () => {
    expect(PACKAGE_DURATIONS).toEqual([30, 60, 90, 180, 360]);
  });
  it('uses saved APY for the selected duration, including zero', () => {
    const pkg = fallbackPackages[0];
    if (!pkg) throw new Error('Missing package');
    expect(packageApy({ ...pkg, duration_apys: { '60': 0, '360': 23 } }, 60)).toBe(0);
    expect(packageApy({ ...pkg, duration_apys: { '360': 23 } }, 360)).toBe(23);
  });
  it('treats a 0% duration as closed and starts on the first open one', () => {
    const pkg = fallbackPackages[0];
    if (!pkg) throw new Error('Missing package');
    const closed = { ...pkg, lock_days: 30, duration_apys: { '30': 0, '60': 0, '90': 292, '180': 365, '360': 438 } };
    expect(durationOpen(closed, 30)).toBe(false);
    expect(durationOpen(closed, 90)).toBe(true);
    expect(initialDuration(closed)).toBe(90);
  });
  it('does not select a retired 540-day duration', () => {
    const pkg = fallbackPackages[7];
    if (!pkg) throw new Error('Missing package');
    expect(initialDuration(pkg)).toBe(30);
  });
});