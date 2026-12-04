import { describe, expect, it } from 'vitest';
import { laneOf, rosterState, rosterSummary } from './leader-roster';

const row = (user_id: string, status: string, extra: Partial<{ expired_at: string | null; qualified_at: string | null; virtual_usd: number }> = {}) => ({ user_id, status, virtual_usd: 500, ...extra });

describe('leader/loan roster control', () => {
  it('marks an account closed by the 30-day rule as needing recovery', () => {
    expect(rosterState(row('a', 'rejected', { expired_at: '2026-11-26T16:15:00Z' }))).toBe('expired');
  });
  it('does not offer recovery for a manual rejection', () => {
    expect(rosterState(row('a', 'rejected', { expired_at: null }))).toBe('other');
  });
  it('separates running and qualified accounts', () => {
    expect(rosterState(row('a', 'approved'))).toBe('active');
    expect(rosterState(row('a', 'approved', { qualified_at: '2026-12-01T00:00:00Z' }))).toBe('qualified');
    expect(rosterState({ ...row('a', 'approved'), stats: { qualified: true } })).toBe('qualified');
  });
  it('defaults to the Admin 1 lane unless the server says Admin 2', () => {
    expect(laneOf({ a: 'owner2' }, 'a')).toBe('owner2');
    expect(laneOf({ a: 'owner2' }, 'b')).toBe('owner1');
    expect(laneOf(undefined, 'a')).toBe('owner1');
  });
  it('sums running capital per lane without expired packages', () => {
    const rows = [row('a', 'approved', { virtual_usd: 1000 }), row('b', 'rejected', { expired_at: 'x', virtual_usd: 500 }), row('c', 'approved', { virtual_usd: 100 }), row('d', 'rejected', { virtual_usd: 100 })];
    const s = rosterSummary(rows, { b: 'owner2', c: 'owner2' });
    expect(s.owner1).toEqual({ capital: 1000, active: 1, expired: 0, qualified: 0 });
    expect(s.owner2).toEqual({ capital: 100, active: 1, expired: 1, qualified: 0 });
  });
});
