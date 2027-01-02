import { describe, expect, it } from 'vitest';
import { idrPayout, leaderTargets, reviewerLeaderSchema, nextWithdrawNotices } from '@/lib/admin-operations';

describe('Admin 2 sponsored leader rules', () => {
  it('locks the turnover target at five times the seed', () => {
    expect(leaderTargets(1000).turnover).toBe(5000);
  });
  it('preserves the 10 percent evaluation target', () => {
    expect(leaderTargets(1000).evaluation).toBe(100);
  });
  it('preserves the 30 day evaluation', () => {
    expect(leaderTargets(1000).days).toBe(30);
  });
  it('accepts only the four delegated seed amounts', () => {
    for (const seedUsd of [100, 500, 1000, 5000]) expect(reviewerLeaderSchema.safeParse({ code: 'BIX-123456', seedUsd }).success).toBe(true);
    for (const seedUsd of [0, 99, 10000]) expect(reviewerLeaderSchema.safeParse({ code: 'BIX-123456', seedUsd }).success).toBe(false);
  });
});
describe('WD notifications', () => {
  const old = { id: 'old', created_at: '2026-11-30T04:00:00.000Z', amount_usd: 10, member: 'old' };
  const fresh = { id: 'new', created_at: '2026-11-30T04:02:00.000Z', amount_usd: 250, member: 'new' };
  it('shows existing requests as a badge without a new-request alert', () => {
    expect(nextWithdrawNotices([old], null, '2026-11-30T04:01:00.000Z').fresh).toEqual([]);
  });
  it('alerts a new request exactly once across repeated polls and page navigation', () => {
    const first = nextWithdrawNotices([old], null, '2026-11-30T04:01:00.000Z');
    const second = nextWithdrawNotices([fresh, old], first.seen, '2026-11-30T04:03:00.000Z');
    expect(second.fresh.map(item => item.id)).toEqual(['new']);
    expect(nextWithdrawNotices([fresh, old], second.seen, '2026-11-30T04:04:00.000Z').fresh).toEqual([]);
  });
});
describe('Rupiah withdrawal payout', () => {
  it('pays the net USDT at the rate, rounded down to whole rupiah', () => {
    expect(idrPayout(98.5, 16250)).toBe(1600625);
    expect(idrPayout(10.333, 16001)).toBe(165338);
  });
  it('pays nothing without an amount or a rate', () => {
    expect(idrPayout(0, 16250)).toBe(0);
    expect(idrPayout(50, 0)).toBe(0);
  });
});
