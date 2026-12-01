import { describe, expect, it } from 'vitest';
import { showsConditionalLane, targetProgress } from './bonus-lanes';

const none = { usdt: 0, bix: 0, n: 0 };

describe('bonus lanes', () => {
  it('shows a plain member only the real lane', () => {
    expect(showsConditionalLane({ is_leader: false, assist: none, held: none })).toBe(false);
  });
  it('shows the conditional lane to supported leaders and to accounts with assistance or held bonuses', () => {
    expect(showsConditionalLane({ is_leader: true, assist: none, held: none })).toBe(true);
    expect(showsConditionalLane({ is_leader: false, assist: { usdt: 5, bix: 10, n: 1 }, held: none })).toBe(true);
    expect(showsConditionalLane({ is_leader: false, assist: none, held: { usdt: 5, bix: 10, n: 1 } })).toBe(true);
  });
  it('reports team turnover $2,400 of a $5,000 target as 48%', () => {
    expect(targetProgress({ turnover: 2400, target: 5000, personal_turnover: 0, personal_target: 3000 })).toBe(48);
  });
  it('uses the better of team and personal progress and never exceeds 100%', () => {
    expect(targetProgress({ turnover: 0, target: 5000, personal_turnover: 1500, personal_target: 3000 })).toBe(50);
    expect(targetProgress({ turnover: 9000, target: 5000, personal_turnover: 0, personal_target: 3000 })).toBe(100);
    expect(targetProgress({ turnover: 10, target: 0, personal_turnover: 0, personal_target: 0 })).toBe(0);
  });
});
