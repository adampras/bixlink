/** Pure rules for the BIX CALL 1-on-1 room and call history (no network, no balances). */
export const PHOTO_DEFAULT_BODY = '📷 Foto';

/** Caption typed on the photo review screen; the server's default label and stickers carry none. */
export function photoCaption(body: string | null | undefined, stickerBody: string): string {
  const b = (body ?? '').trim();
  return !b || b === PHOTO_DEFAULT_BODY || b === stickerBody ? '' : b;
}

export type CallTone = 'in' | 'out' | 'miss';
/** Green = answered incoming, gold = outgoing, red = missed or declined. */
export function callTone(status: string, outgoing: boolean): CallTone {
  return status === 'missed' || status === 'declined' ? 'miss' : outgoing ? 'out' : 'in';
}
export function callLabel(status: string, outgoing: boolean): string {
  if (status === 'declined') return 'Ditolak';
  if (status === 'missed') return outgoing ? 'Tidak dijawab' : 'Tak terjawab';
  return outgoing ? 'Keluar' : 'Masuk';
}
