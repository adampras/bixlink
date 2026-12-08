import { hostOf, previewable, youtubeId, type LinkPreview } from './bix-link';

const ENT: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, c: string) => {
  if (c[0] === '#') { const n = c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10); return n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ''; }
  return ENT[c.toLowerCase()] ?? m;
}).replace(/\s+/g, ' ').trim();

/** Reads at most `max` bytes of a response so a huge page can never exhaust the worker. */
async function head(res: Response, max: number): Promise<string> {
  const r = res.body?.getReader(); if (!r) return '';
  const dec = new TextDecoder(); let out = ''; let n = 0;
  while (n < max) { const { done, value } = await r.read(); if (done || !value) break; n += value.byteLength; out += dec.decode(value, { stream: true }); if (/<\/head>/i.test(out)) break; }
  void r.cancel().catch(() => {});
  return out;
}

/** Fetches a public page and follows up to 3 redirects, re-checking every hop against the preview rules. */
async function fetchPage(url: string): Promise<{ html: string; url: string } | null> {
  let at = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!previewable(at)) return null;
    const res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; BIXLINK-LinkPreview/1.0)', accept: 'text/html,application/xhtml+xml', 'accept-language': 'id,en;q=0.8' } });
    if (res.status >= 300 && res.status < 400) { const to = res.headers.get('location'); if (!to) return null; at = new URL(to, at).toString(); continue; }
    if (!res.ok || !/html/i.test(res.headers.get('content-type') ?? '')) return null;
    return { html: await head(res, 200_000), url: at };
  }
  return null;
}

/** Title, description and picture a page publishes for sharing. Returns null when the page gives nothing usable. */
export async function readLinkPreview(url: string): Promise<LinkPreview | null> {
  if (!previewable(url)) return null;
  try {
    if (youtubeId(url)) {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) return null;
      const j = await r.json() as { title?: string; author_name?: string };
      return j.title ? { title: String(j.title).slice(0, 160), desc: j.author_name ? String(j.author_name).slice(0, 120) : '', image: '', site: 'YouTube' } : null;
    }
    const page = await fetchPage(url); if (!page) return null;
    const meta: Record<string, string> = {};
    for (const tag of page.html.match(/<meta\b[^>]*>/gi) ?? []) {
      const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
      const val = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      if (key && val && !(key in meta)) meta[key] = decode(val[1] ?? val[2] ?? '');
    }
    const title = meta['og:title'] || meta['twitter:title'] || decode(/<title[^>]*>([^<]*)<\/title>/i.exec(page.html)?.[1] ?? '');
    const desc = meta['og:description'] || meta['twitter:description'] || meta['description'] || '';
    let image = meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || '';
    try { image = image ? new URL(image, page.url).toString() : ''; } catch { image = ''; }
    if (!/^https:\/\//.test(image)) image = '';
    if (!title && !image) return null;
    return { title: title.slice(0, 160), desc: desc.slice(0, 200), image: image.slice(0, 600), site: (meta['og:site_name'] || hostOf(page.url)).slice(0, 60) };
  } catch { return null; }
}
