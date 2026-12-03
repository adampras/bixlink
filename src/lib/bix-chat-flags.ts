/** BIX CALL chat list marks: pinned chats stay on top, favourites feed the Favorit filter. Rows live in bix_chat_flags (own rows only). */
export const MAX_PINS = 10;
export type ChatFlag = { pinned: boolean; favorite: boolean };
export type ChatFlags = Record<string, ChatFlag>;
export type ChatFilter = 'all' | 'unread' | 'fav';
const NONE: ChatFlag = { pinned: false, favorite: false };

export const flagOf = (flags: ChatFlags, peer: string): ChatFlag => flags[peer] ?? NONE;
export const pinCount = (flags: ChatFlags) => Object.values(flags).filter(f => f.pinned).length;
/** A chat that is already pinned can always be changed; a new pin needs a free slot. */
export const canPin = (flags: ChatFlags, peer: string) => flagOf(flags, peer).pinned || pinCount(flags) < MAX_PINS;

/** Filter the chat list, then lift pinned chats to the top without disturbing the server's newest-first order. */
export function arrangeThreads<T extends { peer: string; unread: number }>(list: T[], flags: ChatFlags, filter: ChatFilter): T[] {
  const kept = list.filter(t => filter === 'all' || (filter === 'unread' ? t.unread > 0 : flagOf(flags, t.peer).favorite));
  return [...kept.filter(t => flagOf(flags, t.peer).pinned), ...kept.filter(t => !flagOf(flags, t.peer).pinned)];
}
