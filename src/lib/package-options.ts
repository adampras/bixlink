import type { Package } from '@/lib/bixlink';

export const PACKAGE_DURATIONS = [30, 60, 90, 180, 360] as const;
export function packageApy(pkg: Package, days: number): number {
  return Number(pkg.duration_apys?.[String(days)] ?? pkg.apy);
}
/** A duration whose rate is 0 is closed for new staking (the server refuses it too). */
export function durationOpen(pkg: Package, days: number): boolean {
  return packageApy(pkg, days) > 0;
}
export function initialDuration(pkg: Package): number {
  const preferred = PACKAGE_DURATIONS.includes(pkg.lock_days as typeof PACKAGE_DURATIONS[number]) ? pkg.lock_days : 30;
  return durationOpen(pkg, preferred) ? preferred : PACKAGE_DURATIONS.find(d => durationOpen(pkg, d)) ?? preferred;
}