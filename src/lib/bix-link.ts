/** Pure link rules for BIX CALL chat bubbles: finding links in a message and deciding which ones may be previewed. */
export type LinkPart = { text: string; href?: string };
export type LinkPreview = { title: string; desc: string; image: string; site: string };

const LINK = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const trimTail = (s: string) => s.replace(/[.,;:!?)\]}'"]+$/u, '');

/** Splits a message into plain text and tappable links (http, https and bare www.). */
export function splitLinks(text: string): LinkPart[] {
  const out: LinkPart[] = []; let at = 0;
  for (const m of text.matchAll(LINK)) {
    const raw = trimTail(m[0]); const i = m.index ?? 0;
    const href = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (!safeUrl(href)) continue;
    if (i > at) out.push({ text: text.slice(at, i) });
    out.push({ text: raw, href }); at = i + raw.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** First link of a message — the one that gets the visual card. */
export function firstUrl(text: string | null | undefined): string {
  return splitLinks(text ?? '').find(p => p.href)?.href ?? '';
}

function safeUrl(href: string): URL | null {
  try { const u = new URL(href); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u : null; } catch { return null; }
}

export function hostOf(href: string): string {
  return safeUrl(href)?.hostname.replace(/^www\./, '') ?? '';
}

/** YouTube video id for watch, short, shorts, live and embed links; '' for anything else. */
export function youtubeId(href: string): string {
  const u = safeUrl(href); if (!u) return '';
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  let id = '';
  if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? '';
  else if (h === 'youtube.com' || h === 'youtube-nocookie.com') id = u.searchParams.get('v') ?? (/^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(u.pathname)?.[1] ?? '');
  return /^[\w-]{6,20}$/.test(id) ? id : '';
}

/** Only public https pages on a normal domain name may be fetched for a preview (no IP addresses, ports or internal names). */
export function previewable(href: string): boolean {
  const u = safeUrl(href); if (!u || u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|corp|test|invalid|onion)$/.test(h);
}
