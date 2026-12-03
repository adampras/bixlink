import { useEffect, useId, useState } from 'react';

/** BIX CALL mark: obsidian chat bubble, tilted handset and three sound waves. The skin is a per-device look only. */
const KEY = 'bixcall-icon-skin';
const EVT = 'bc-icon-skin';
export const ICON_SKINS = [
  ['obsidian', 'Obsidian Gold', '#040507', '#FFD700', '#A855F7'],
  ['emerald', 'Cyber Emerald', '#03130d', '#34f5a1', '#10b981'],
  ['purple', 'Royal Purple', '#1a0833', '#f3e8ff', '#A855F7'],
  ['titanium', 'Titanium', '#0d0f12', '#f4f4f5', '#9ca3af'],
  ['ruby', 'Ruby Crimson', '#1c0508', '#ffd9a0', '#e11d48'],
] as const;
type SkinId = (typeof ICON_SKINS)[number][0];
const skinOf = (id: string | null) => ICON_SKINS.find(s => s[0] === id) ?? ICON_SKINS[0];

function useSkin() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { try { setId(localStorage.getItem(KEY)); } catch { /* optional */ } };
    read(); window.addEventListener(EVT, read); return () => window.removeEventListener(EVT, read);
  }, []);
  return skinOf(id);
}

export function BixCallMark({ size = 32, skin }: { size?: number; skin?: SkinId }) {
  const chosen = useSkin(); const [, , bg, line, glow] = skin ? skinOf(skin) : chosen;
  const g = useId().replace(/:/g, '');
  return <svg className="bc-mark" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
    <defs><linearGradient id={g} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={line}/><stop offset="1" stopColor={glow}/></linearGradient></defs>
    <path d="M20 3.5c9.1 0 16.5 6.9 16.5 15.5S29.1 34.5 20 34.5c-2.7 0-5.3-.6-7.5-1.7L5 36l2.4-6.6C4.9 26.6 3.5 23 3.5 19 3.5 10.4 10.9 3.5 20 3.5Z" fill={bg} stroke={`url(#${g})`} strokeWidth="1.5" strokeLinejoin="round"/>
    <g transform="translate(9.6 14.4) scale(.56)" fill="none" stroke={line} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/></g>
    <g fill="none" stroke={line} strokeWidth="1.5" strokeLinecap="round"><path d="M21.6 15.4a3.1 3.1 0 0 1 3.1 3.1"/><path d="M21.6 12.4a6.1 6.1 0 0 1 6.1 6.1" opacity=".8"/><path d="M21.6 9.4a9.1 9.1 0 0 1 9.1 9.1" opacity=".55"/></g>
  </svg>;
}

export function IconSkinPicker() {
  const cur = useSkin()[0];
  const pick = (id: string) => { try { localStorage.setItem(KEY, id); } catch { /* optional */ } window.dispatchEvent(new Event(EVT)); };
  return <section className="comm-card"><h3 className="comm-h">Gaya ikon BIX CALL</h3>
    <div className="bc-skins">{ICON_SKINS.map(([id, label]) => <button key={id} type="button" aria-pressed={cur === id} onClick={() => pick(id)}><BixCallMark size={44} skin={id}/><span>{label}</span></button>)}</div>
  </section>;
}
