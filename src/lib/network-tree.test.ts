import { describe, it, expect } from 'vitest';
import { memberKind, branchRows } from './network-tree';
const status = { user_id: 'a', real_usd: 0, milestone_usd: 0, loan: false, vip: 0 };
describe('network status', () => {
 it('hides loan classification for a free account', () => expect(memberKind(status, 0)).toBe('free'));
 it('classifies active real USDT and BIX stakes', () => { expect(memberKind({ ...status, real_usd: 100 }, 0)).toBe('real'); expect(memberKind(status, 10)).toBe('real'); });
 it('uses an actual loan record, not virtual funding alone', () => { expect(memberKind({ ...status, milestone_usd: 100 }, 0)).toBe('milestone'); expect(memberKind({ ...status, loan: true, real_usd: 100 }, 0)).toBe('loan'); });
 it('never labels missing status as free', () => expect(memberKind(undefined, 0)).toBe('unknown'));
});
describe('branch expansion', () => {
 const nodes = [{ user_id: 'a', parent_id: 'root', depth: 1 }, { user_id: 'b', parent_id: 'a', depth: 2 }, { user_id: 'root', parent_id: 'b', depth: 3 }];
 it('starts with direct children only', () => expect(branchRows(nodes, 'root', new Set()).map(r => r.node.user_id)).toEqual(['a']));
 it('expands children in order and stops cycles', () => expect(branchRows(nodes, 'root', new Set(['a','b'])).map(r => [r.node.user_id, r.indent])).toEqual([['a',0],['b',1]]));
});
