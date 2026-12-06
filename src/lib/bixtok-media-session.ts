/**
 * Phones show a system playback card for any page that plays sound. A website cannot remove
 * that card, so BIXTOK names it itself; without this the phone falls back to the title and
 * icon of whichever page hosts the app.
 */
export function brandBixtokPlayback(artwork: string, title = 'BIXTOK'): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title, artist: 'BIXLINK GLOBAL', album: 'BIXTOK',
      artwork: [{ src: new URL(artwork, location.href).href, sizes: '512x512' }],
    });
  } catch { /* older browsers */ }
}
