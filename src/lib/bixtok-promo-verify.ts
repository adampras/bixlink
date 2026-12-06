/** Reward receipt formatting; values come only from the authenticated settlement. */
export type RewardItem = { amount: number; promo: boolean; score: number | null };
const bix = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export function rewardNote(items: RewardItem[]): string {
  if (!items.length) return '';
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  return `Hadiah unggah${items.length > 1 ? ` · ${items.length} konten` : ''}${total > 0 ? ` · +${bix(total)} BIX` : ''}`;
}
