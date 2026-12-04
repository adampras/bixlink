/** Pure rules for the BIX CALL group room: gestures, system notes and voice-note files. */
export const SWIPE_REPLY_PX = 60;
export const VOICE_BODY = '🎤 Pesan suara';
export const PHOTO_BODY = '📷 Foto';
export const VOICE_MAX_MS = 120_000;
export const VOICE_MIN_MS = 700;

/** Join and Live Class announcements render as a slim centered note instead of a full bubble. */
export function isSystemNote(body: string): boolean {
  return /^👋 .{1,80} ditambahkan ke grup\. Selamat bergabung!$/u.test(body) || body.startsWith('🔴 Live Class started');
}

/** Horizontal drag of a bubble: null = the finger is scrolling (cancel), otherwise the bubble offset in px. */
export function swipeOffset(dx: number, dy: number): number | null {
  if (Math.abs(dy) > 24 && dx < 24) return null;
  return dx > 8 ? Math.min(dx, 90) : 0;
}
export const swipeReplies = (offset: number) => offset >= SWIPE_REPLY_PX;

/** File extension and clean content type for whatever the phone's recorder produced. */
export function voiceFile(mime: string): { ext: 'm4a' | 'ogg' | 'webm'; type: string } {
  const type = (mime.split(';')[0] ?? '').trim() || 'audio/webm';
  return { ext: type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm', type };
}

export const clock = (secs: number) => `${Math.floor(Math.max(0, secs) / 60)}:${String(Math.floor(Math.max(0, secs) % 60)).padStart(2, '0')}`;

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso); const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'HARI INI';
  if (d.toDateString() === y.toDateString()) return 'KEMARIN';
  return d.toLocaleDateString('id-ID', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
}

/** Stable name colour slot (0–5) per sender so a busy discussion stays easy to follow. */
export function senderTone(id: string): number {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6;
  return h;
}
