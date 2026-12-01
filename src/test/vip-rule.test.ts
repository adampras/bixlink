import { describe, expect, it } from 'vitest';
import { vipQualifies } from '@/lib/vip-rule';

describe('VIP 60:40 rule', () => {
  it('lets VIP 1–3 qualify from a single leg', () => {
    expect(vipQualifies(3, 30000, 30000, 30000)).toBe(true);
  });
  it('rejects VIP 4 when one leg carries more than 60%', () => {
    expect(vipQualifies(4, 50000, 60000, 45000)).toBe(false);
  });
  it('accepts VIP 4 at exactly 60% strong leg and 40% other legs', () => {
    expect(vipQualifies(4, 50000, 50000, 30000)).toBe(true);
  });
  it('still requires the total target on VIP 4+', () => {
    expect(vipQualifies(5, 100000, 90000, 40000)).toBe(false);
  });
});
