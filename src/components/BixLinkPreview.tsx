import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Globe, Play } from 'lucide-react';
import { getLinkPreview } from '@/lib/bix-link.functions';
import { formatParts } from '@/lib/bix-chat-format';
import { firstUrl, hostOf, previewable, splitLinks, youtubeId, type LinkPreview } from '@/lib/bix-link';

const cache = new Map<string, Promise<LinkPreview | null>>();

function Marked({ text }: { text: string }) {
  const parts = formatParts(text);
  if (parts.length === 1 && !parts[0]?.b && !parts[0]?.i && !parts[0]?.s && !parts[0]?.code) return <>{text}</>;
  return <>{parts.map((p, i) => p.b || p.i || p.s || p.code ? <span key={i} className={`bcf${p.b ? ' is-b' : ''}${p.i ? ' is-i' : ''}${p.s ? ' is-s' : ''}${p.code ? ' is-c' : ''}`}>{p.text}</span> : <span key={i}>{p.text}</span>)}</>;
}

/** Message text with tappable links and WhatsApp-style marks; line breaks are kept by the bubble's own styling. */
export function LinkText({ text }: { text: string }) {
  const parts = splitLinks(text);
  return <>{parts.map((p, i) => p.href ? <a key={i} className="blk-a" href={p.href} target="_blank" rel="noopener noreferrer nofollow" onClick={e => e.stopPropagation()}>{p.text}</a> : <Marked key={i} text={p.text}/>)}</>;
}

/** Visual card for the first link of a message. Details load once per link, and only when the card scrolls into view. */
export function LinkCard({ text, compact = false }: { text: string; compact?: boolean }) {
  const url = firstUrl(text); const yt = youtubeId(url);
  const load = useServerFn(getLinkPreview);
  const box = useRef<HTMLAnchorElement>(null);
  const [seen, setSeen] = useState(false);
  const [info, setInfo] = useState<LinkPreview | null>(null);
  const [noImg, setNoImg] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, [seen, url]);
  useEffect(() => {
    setInfo(null); setNoImg(false);
    if (!seen || !url || !previewable(url)) return;
    let live = true;
    let p = cache.get(url);
    if (!p) { p = load({ data: { url } }).then(r => r.preview).catch(() => null); cache.set(url, p); }
    void p.then(r => { if (live) setInfo(r); });
    return () => { live = false; };
  }, [seen, url]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!url) return null;
  const image = yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : info?.image ?? '';
  const site = yt ? 'YouTube' : info?.site || hostOf(url);
  const title = info?.title || (yt ? 'Video YouTube' : hostOf(url));
  return <a ref={box} className={`blk${compact ? ' is-compact' : ''}${yt ? ' is-video' : ''}`} href={url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Buka tautan ${site}: ${title}`} onClick={e => e.stopPropagation()}>
    {image && !noImg ? <span className="blk-img"><img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setNoImg(true)}/>{yt && <i aria-hidden="true"><Play size={compact ? 14 : 22} fill="currentColor"/></i>}</span>
      : <span className="blk-img is-empty" aria-hidden="true"><Globe size={compact ? 18 : 26}/></span>}
    <span className="blk-body"><small>{site}</small><b>{title}</b>{!compact && info?.desc && <em>{info.desc}</em>}</span>
  </a>;
}

/** Card shown above the message box shortly after a link is pasted or typed. */
export function ComposerLink({ text }: { text: string }) {
  const url = firstUrl(text);
  const [shown, setShown] = useState('');
  useEffect(() => { if (!url) { setShown(''); return; } const t = setTimeout(() => setShown(url), 500); return () => clearTimeout(t); }, [url]);
  return shown && shown === url ? <div className="blk-compose"><LinkCard text={shown} compact/></div> : null;
}
