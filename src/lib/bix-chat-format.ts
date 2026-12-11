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
