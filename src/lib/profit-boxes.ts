/** Classified bonus boxes on /profit. Display only: the server decides who sees them and every recorded amount (bix_profit_boxes). */
export type ProfitBoxes = {
  show: boolean;
  sponsor?: { usdt: number; bix: number; usd: number; n: number };
  matching?: { usdt: number; bix: number; usd: number; n: number; day_usd: number };
  wd?: { usdt: number; n: number };
  vip?: { bix: number; level: number; n: number };
};

export type WeeklyNode = { weekly_stake_usd?: number | null };

/**
 * Weekly challenge (RewardPlus) projection: `pct`% of this week's USDT staking by direct members,
 * only once at least `minimum` direct members staked this week. A projection until settled.
 */
export function weeklyReward(direct: WeeklyNode[], minimum: number, pct: number): { active: number; usdt: number; qualified: boolean; reward: number } {
  const active = direct.filter(n => Number(n.weekly_stake_usd ?? 0) > 0).length;
  const usdt = direct.reduce((sum, n) => sum + Number(n.weekly_stake_usd ?? 0), 0);
  const qualified = active >= minimum;
  return { active, usdt, qualified, reward: qualified ? usdt * pct / 100 : 0 };
}
