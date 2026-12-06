/** Pure maths for the BIX CALL photo editor (crop boxes are fractions of the rotated photo). */
export type EditBox = { x: number; y: number; w: number; h: number };
export const FULL_BOX: EditBox = { x: 0, y: 0, w: 1, h: 1 };

/** Largest centred box with the given width:height ratio inside a photo of pw × ph pixels. */
export function ratioBox(ratio: number, pw: number, ph: number): EditBox {
  if (!(ratio > 0) || !(pw > 0) || !(ph > 0)) return FULL_BOX;
  const w = Math.min(1, (ratio * ph) / pw), h = Math.min(1, pw / (ratio * ph));
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** Same result as CSS `grayscale() brightness() contrast()`, applied to RGBA bytes so every browser exports what the preview shows. */
export function tonePixels(px: Uint8ClampedArray, bright: number, contrast: number, mono: boolean) {
  for (let i = 0; i < px.length; i += 4) {
    let r = px[i] ?? 0, g = px[i + 1] ?? 0, b = px[i + 2] ?? 0;
    if (mono) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = l; g = l; b = l; }
    px[i] = (r * bright - 127.5) * contrast + 127.5;
    px[i + 1] = (g * bright - 127.5) * contrast + 127.5;
    px[i + 2] = (b * bright - 127.5) * contrast + 127.5;
  }
}
