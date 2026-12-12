import { describe, expect, it, vi } from 'vitest';
import { readReviewerScopePages, reviewerDecideScope, reviewerViewScope } from '@/lib/reviewer-scope';

describe('reviewer withdrawal scope pagination', () => {
  it('retains a pending withdrawal member beyond the first 1000 scoped rows', async () => {
    const ids = [...Array.from({ length: 1000 }, (_, i) => `member-${i}`), 'BIX-895001'];
    const read = vi.fn(async (from: number, to: number) => ({ data: ids.slice(from, to + 1), error: null }));
    const scope = await readReviewerScopePages(read);
    expect(scope).toHaveLength(1001);
    expect(scope).toContain('BIX-895001');
    expect(read.mock.calls).toEqual([[0, 999], [1000, 1999]]);
  });
  it('never adds an outside member to the server-decided scope', async () => {
    const scope = await readReviewerScopePages(async () => ({ data: ['own-member'], error: null }));
    expect(scope).toEqual(['own-member']);
    expect(scope).not.toContain('outside-member');
  });
  it('fails closed when a later scope page cannot be read', async () => {
    await expect(readReviewerScopePages(async from => from === 0
      ? { data: Array.from({ length: 1000 }, (_, i) => `member-${i}`), error: null }
      : { data: null, error: { message: 'Scope unavailable' } })).rejects.toThrow('Scope unavailable');
  });
  it('returns no scope when the server returns no downline', async () => {
    expect(await readReviewerScopePages(async () => ({ data: [], error: null }))).toEqual([]);
  });
});
describe('reviewer own withdrawal', () => {
  it('is visible to the reviewer alongside the network', () => {
    expect(reviewerViewScope(['member-1'], 'admin-2')).toEqual(['member-1', 'admin-2']);
  });
  it('allows Admin 2 to approve or reject its own withdrawal', () => {
    expect(reviewerDecideScope(['member-1'], 'admin-2', 'withdraw')).toEqual(['member-1', 'admin-2']);
  });
  it('does not authorize Admin 2 to approve its own deposit', () => {
    expect(reviewerDecideScope(['member-1', 'admin-2'], 'admin-2', 'deposit')).toEqual(['member-1']);
  });
  it('keeps other networks outside withdrawal approval scope', () => {
    expect(reviewerDecideScope(['member-1'], 'admin-2', 'withdraw')).not.toContain('other-network');
  });
});
