import { describe, expect, it } from 'vitest';
import { captionIsLong, looksForeign, rewardSources } from '@/lib/bixtok-caption';

const cfg = { post_reward_bix: 0.05, post_reward_promo_bix: 0.2, post_reward_min_score: 70, post_reward_daily: 10, post_reward_daily_staker: 50, creator_share_pct: 60, features: { post_rewards: true, watch_rewards: false, bix_gifts: true } };

describe('BIXTOK reward guide', () => {
  it('shows the post reward amounts set on the server', () => {
    const s = rewardSources(cfg);
    expect(s.find(x => x.key === 'post')?.title).toContain('+0.05 BIX');
    expect(s.find(x => x.key === 'post')?.detail).toContain('10 konten');
    expect(s.find(x => x.key === 'promo')?.title).toContain('+0.2 BIX');
    expect(s.find(x => x.key === 'promo')?.detail).toContain('70–100%');
    expect(s.find(x => x.key === 'gift')?.title).toContain('60%');
  });
  it('never advertises a reward that is switched off', () => {
    const s = rewardSources({ ...cfg, features: { post_rewards: false, watch_rewards: false } });
    expect(s.some(x => x.key === 'post' || x.key === 'promo' || x.key === 'watch' || x.key === 'challenge')).toBe(false);
  });
});

describe('BIXTOK captions', () => {
  it('folds only long captions', () => {
    expect(captionIsLong('Halo BIXTOK')).toBe(false);
    expect(captionIsLong('a'.repeat(71))).toBe(true);
    expect(captionIsLong('baris satu\nbaris dua')).toBe(true);
  });
  it('offers translation for foreign captions only', () => {
    expect(looksForeign('Ayo gabung dengan kami di BIXLINK', 'id')).toBe(false);
    expect(looksForeign('Join our community and grow together', 'id')).toBe(true);
    expect(looksForeign('今天的直播非常精彩', 'id')).toBe(true);
    expect(looksForeign('#bixtok 🔥', 'id')).toBe(false);
  });
});
