/** Boardroom invitations: a long unguessable key carried in an official link (short room codes are not accepted for private rooms). */
export const ROOM_KEY_RE = /^br[0-9a-f]{64}$/;
const INVITE_ORIGIN = 'https://bixlink.com';

/** Accepts a pasted invitation link, or the bare key, and returns the key; anything else (including old 6-character codes) is null. */
export function roomKeyFrom(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let key = raw;
  const m = /[?&]room=([^&#\s]+)/i.exec(raw);
  if (m?.[1]) key = m[1];
  key = key.toLowerCase();
  return ROOM_KEY_RE.test(key) ? key : null;
}

export const roomLink = (key: string) => `${INVITE_ORIGIN}/call?tab=boardroom&room=${key}`;

export function inviteText(title: string, host: string, key: string): string {
  return `Undangan BIX CALL Boardroom\n${title}${host ? `\nHost: @${host}` : ''}\n\nMasuk lewat tautan resmi:\n${roomLink(key)}`;
}
