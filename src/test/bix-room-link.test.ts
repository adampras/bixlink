import { describe, expect, it } from 'vitest';
import { roomKeyFrom, roomLink } from '@/lib/bix-room-link';

const KEY = `br${'a1b2c3d4'.repeat(8)}`;

describe('Boardroom invitation link', () => {
  it('is a long official link, not a short code', () => {
    expect(roomLink(KEY)).toBe(`https://bixlink.com/call?tab=boardroom&room=${KEY}`);
    expect(KEY.length).toBe(66);
  });
  it('reads the key from a pasted link or the bare key', () => {
    expect(roomKeyFrom(`  ${roomLink(KEY)} `)).toBe(KEY);
    expect(roomKeyFrom(`https://bixlink.com/call?room=${KEY.toUpperCase()}&tab=boardroom`)).toBe(KEY);
    expect(roomKeyFrom(KEY)).toBe(KEY);
  });
  it('rejects short room codes and malformed keys', () => {
    expect(roomKeyFrom('4XHRP8')).toBeNull();
    expect(roomKeyFrom('https://bixlink.com/call?tab=boardroom&room=4XHRP8')).toBeNull();
    expect(roomKeyFrom(KEY.slice(0, 40))).toBeNull();
    expect(roomKeyFrom('')).toBeNull();
  });
});
