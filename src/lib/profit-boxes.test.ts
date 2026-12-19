import { describe, expect, it } from 'vitest';
import { weeklyReward } from './profit-boxes';

describe('weekly challenge projection', () => {
  it('pays the weekly percentage once enough direct members staked this week', () => {
    const r = weeklyReward([{ weekly_stake_usd: 100 }, { weekly_stake_usd: 500 }, { weekly_stake_usd: 1000 }, { weekly_stake_usd: 0 }], 3, 5);
    expect(r).toEqual({ active: 3, usdt: 1600, qualified: true, reward: 80 });
  });
  it('shows no reward below the minimum number of direct members', () => {
    const r = weeklyReward([{ weekly_stake_usd: 1000 }, { weekly_stake_usd: 1000 }, { weekly_stake_usd: null }], 3, 5);
    expect(r.qualified).toBe(false);
    expect(r.reward).toBe(0);
    expect(r.active).toBe(2);
  });
});
