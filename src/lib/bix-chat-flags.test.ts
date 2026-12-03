import { describe, expect, it } from 'vitest';
import { MAX_PINS, arrangeThreads, canPin, type ChatFlags } from './bix-chat-flags';

const list = [{ peer: 'a', unread: 0 }, { peer: 'b', unread: 2 }, { peer: 'c', unread: 0 }, { peer: 'd', unread: 1 }];
const flags: ChatFlags = { c: { pinned: true, favorite: false }, d: { pinned: false, favorite: true } };

describe('BIX CALL chat marks', () => {
  it('keeps pinned chats on top and the rest in their original order', () => {
    expect(arrangeThreads(list, flags, 'all').map(t => t.peer)).toEqual(['c', 'a', 'b', 'd']);
  });
  it('Belum dibaca shows only chats with unread messages', () => {
    expect(arrangeThreads(list, flags, 'unread').map(t => t.peer)).toEqual(['b', 'd']);
  });
  it('Favorit shows only chats marked favourite', () => {
    expect(arrangeThreads(list, flags, 'fav').map(t => t.peer)).toEqual(['d']);
  });
  it('allows at most 10 pinned chats', () => {
    expect(MAX_PINS).toBe(10);
    const full: ChatFlags = Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`p${n}`, { pinned: true, favorite: false }]));
    expect(canPin(full, 'new')).toBe(false);
    expect(canPin(full, 'p3')).toBe(true);
    const nine = { ...full }; delete nine['p9'];
    expect(canPin(nine, 'new')).toBe(true);
  });
});
