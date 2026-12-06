import { describe, expect, it } from 'vitest';
import { ratioBox, tonePixels } from '@/lib/bix-photo-edit';

describe('BIX CALL photo editor maths', () => {
  it('centres a square crop inside a landscape photo', () => { expect(ratioBox(1, 2000, 1000)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 }); });
  it('centres a 16:9 crop inside a portrait photo', () => { const b = ratioBox(16 / 9, 900, 1600); expect(b.w).toBe(1); expect(b.h).toBeCloseTo(0.31640625); expect(b.y).toBeCloseTo((1 - b.h) / 2); });
  it('brightens pixels and leaves alpha alone', () => { const px = new Uint8ClampedArray([100, 100, 100, 200]); tonePixels(px, 1.2, 1, false); expect([...px]).toEqual([120, 120, 120, 200]); });
  it('keeps pixels unchanged at neutral settings', () => { const px = new Uint8ClampedArray([10, 128, 250, 255]); tonePixels(px, 1, 1, false); expect([...px]).toEqual([10, 128, 250, 255]); });
});
