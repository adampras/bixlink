import { describe, it, expect } from 'vitest';
import { memberKind, childIndex, branchChildren } from './network-tree';
const status = { user_id: 'a', real_usd: 0, milestone_usd: 0, loan: false, vip: 0 };
describe('network status', () => {
 it('hides loan classification for a free account', () => expect(memberKind(status, 0)).toBe('free'));
 it('classifies active real USDT and BIX stakes', () => { expect(memberKind({ ...status, real_usd: 100 }, 0)).toBe('real'); expect(memberKind(status, 10)).toBe('real'); });
 it('uses an actual loan record, not virtual funding alone', () => { expect(memberKind({ ...status, milestone_usd: 100 }, 0)).toBe('milestone'); expect(memberKind({ ...status, loan: true, real_usd: 100 }, 0)).toBe('loan'); });
 it('never labels missing status as free', () => expect(memberKind(undefined, 0)).toBe('unknown'));
});
describe('card branches', () => {
 const nodes = [{ user_id: 'a', parent_id: 'root', depth: 1 }, { user_id: 'c', parent_id: 'root', depth: 1 }, { user_id: 'b', parent_id: 'a', depth: 2 }, { user_id: 'root', parent_id: 'b', depth: 3 }, { user_id: 'x', parent_id: 'x', depth: 1 }];
 const index = childIndex(nodes);
 it('lists only the direct members under a card, in order', () => expect(branchChildren(index, 'root', new Set(['root'])).map(n => n.user_id)).toEqual(['a','c']));
 it('opens the next row under a direct member', () => expect(branchChildren(index, 'a', new Set(['root','a'])).map(n => n.user_id)).toEqual(['b']));
 it('never repeats a member already above in the branch', () => { expect(branchChildren(index, 'b', new Set(['root','a','b']))).toEqual([]); expect(index.get('x')).toBeUndefined(); });
});
