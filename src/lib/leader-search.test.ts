import { describe, expect, it } from 'vitest';
import { matchesLeaderSearch } from './leader-search';

describe('leader and loan ID/username search', () => {
  const member = { code: 'BIX-556356', username: 'teta108' };
  it('matches a full BIX ID regardless of case', () => {
    expect(matchesLeaderSearch(member, 'bix-556356')).toBe(true);
    expect(matchesLeaderSearch(member, 'BIX-966920')).toBe(false);
  });
  it('matches partial member IDs', () => {
    expect(matchesLeaderSearch(member, '5563')).toBe(true);
  });
  it('matches usernames with optional @ and whitespace', () => {
    expect(matchesLeaderSearch(member, ' @TETA108 ')).toBe(true);
    expect(matchesLeaderSearch(member, 'andriyan')).toBe(false);
  });
  it('keeps all accounts for an empty search', () => {
    expect(matchesLeaderSearch(member, '  ')).toBe(true);
  });
  it('handles missing identity fields', () => {
    expect(matchesLeaderSearch({ code: null, username: null }, '556356')).toBe(false);
  });
});