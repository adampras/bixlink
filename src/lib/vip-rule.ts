/** Mirrors SQL bix_vip_counted_sales: VIP 1–3 count all team sales (one leg is fine);
 * VIP 4+ count the strongest leg up to 60% of the target plus every other leg. */
export const VIP_BALANCED_FROM = 4;
export function vipCountedSales(level: number, targetUsd: number, totalUsd: number, strongLegUsd: number) {
  if (level < VIP_BALANCED_FROM) return totalUsd;
  return Math.min(strongLegUsd, targetUsd * 0.6) + Math.max(totalUsd - strongLegUsd, 0);
}
export const vipQualifies = (level: number, targetUsd: number, totalUsd: number, strongLegUsd: number) =>
  vipCountedSales(level, targetUsd, totalUsd, strongLegUsd) >= targetUsd;
