import { describe, expect, it } from 'vitest';
import { laneAllows, laneLabel } from '@/lib/bix-comm-access';

describe('BIX CALL per-network call rule', () => {
  it('free network calls without staking', () => expect(laneAllows(false, 10, 0)).toBe(true));
  it('paid network needs at least the $10 package', () => {
    expect(laneAllows(true, 10, 0)).toBe(false);
    expect(laneAllows(true, 10, 9.99)).toBe(false);
    expect(laneAllows(true, 10, 10)).toBe(true);
  });
  it('labels the switch state', () => {
    expect(laneLabel({ paid: false, voiceMin: 10, videoMin: 10 })).toBe('Gratis untuk semua');
    expect(laneLabel({ paid: true, voiceMin: 10, videoMin: 25 })).toContain('video $25');
  });
});
