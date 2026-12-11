/** Pure WhatsApp-style text marks for BIX CALL bubbles: *bold*, _italic_, ~strike~, `code` and ```code block```. */
export type FormatPart = { text: string; b?: true; i?: true; s?: true; code?: true };
type Style = Omit<FormatPart, 'text'>;

const MARKS: Record<string, 'b' | 'i' | 's'> = { '*': 'b', '_': 'i', '~': 's' };
const wordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const blank = (c: string | undefined) => !c || /\s/.test(c);

/** Index of the mark that closes the one at `open`, or -1. A pair stays on one line and hugs its text, like WhatsApp. */
function closing(text: string, open: number, mark: string): number {
  for (let j = open + 2; j < text.length; j++) {
    const c = text[j];
    if (c === '\n') return -1;
    if (c === mark && !blank(text[j - 1]) && !wordChar(text[j + 1])) return j;
  }
  return -1;
}

function walk(text: string, style: Style, out: FormatPart[]) {
  let plain = '';
  const flush = () => { if (plain) { out.push({ text: plain, ...style }); plain = ''; } };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? '';
    if (c === '`') {
      const block = text.startsWith('```', i);
      const end = block ? text.indexOf('```', i + 3) : text.indexOf('`', i + 1);
      const from = i + (block ? 3 : 1);
      const inner = end > from ? text.slice(from, end) : '';
      if (inner.trim() && (block || !inner.includes('\n'))) {
        flush(); out.push({ text: block ? inner.replace(/^\n|\n$/g, '') : inner, ...style, code: true });
        i = end + (block ? 2 : 0); continue;
      }
    }
    const kind = MARKS[c];
    if (kind && !style[kind] && !wordChar(text[i - 1]) && !blank(text[i + 1])) {
      const end = closing(text, i, c);
      if (end > 0) { flush(); walk(text.slice(i + 1, end), { ...style, [kind]: true }, out); i = end; continue; }
    }
    plain += c;
  }
  flush();
}

/** Splits a message into runs of text with the marks that apply to each; unmatched marks stay as typed. */
export function formatParts(text: string): FormatPart[] {
  const out: FormatPart[] = [];
  walk(text, {}, out);
  return out;
}

/** Enter sends only on a keyboard-and-mouse device; on a phone it starts a new line, and Shift+Enter always does. */
export function enterSends(key: string, shift: boolean, composing: boolean, finePointer: boolean): boolean {
  return key === 'Enter' && !shift && !composing && finePointer;
}

/** One-line text for chat lists, reply quotes and alerts: marks are removed the same way bubbles read them, line breaks become spaces. */
export function plainText(text: string | null | undefined): string {
  return formatParts(text ?? '').map(p => p.text).join('').replace(/\s+/g, ' ').trim();
}

/** A sent text can be corrected for 15 minutes, like WhatsApp; the server enforces the same window. */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export function canEditAt(createdAt: string, now: number = Date.now()): boolean {
  const t = new Date(createdAt).getTime();
  return Number.isFinite(t) && now - t < EDIT_WINDOW_MS;
}

/** Wraps the selected text in a mark (or removes it when already wrapped); marks hug the words on each line so bubbles read them. */
export function wrapSelection(text: string, start: number, end: number, mark: string): { text: string; start: number; end: number } {
  const a = Math.max(0, Math.min(start, end)); const b = Math.min(text.length, Math.max(start, end));
  const sel = text.slice(a, b);
  if (!sel.trim()) return { text, start: a, end: b };
  const out = sel.split('\n').map(line => {
    const m = /^(\s*)(.*?)(\s*)$/.exec(line); const core = m?.[2] ?? '';
    if (!core) return line;
    const on = core.length > mark.length * 2 && core.startsWith(mark) && core.endsWith(mark);
    return `${m?.[1] ?? ''}${on ? core.slice(mark.length, -mark.length) : `${mark}${core}${mark}`}${m?.[3] ?? ''}`;
  }).join('\n');
  return { text: text.slice(0, a) + out + text.slice(b), start: a, end: a + out.length };
}
