import { describe, expect, it } from 'vitest';
import { linkSource, parseVerdict, rewardNote } from '@/lib/bixtok-promo-verify';

describe('BIXTOK promo review', () => {
  it('reads the reviewer score and clamps it to 0-100', () => {
    expect(parseVerdict('{"score": 85, "reason": "Presentasi BIXLINK"}')).toEqual({ score: 85, reason: 'Presentasi BIXLINK' });
    expect(parseVerdict('```json\n{"score": 140, "reason": ""}\n```')?.score).toBe(100);
    expect(parseVerdict('{"score": -5}')?.score).toBe(0);
  });
  it('treats an unreadable answer as not reviewed, never as a pass', () => {
    expect(parseVerdict('this is clearly a BIXLINK ad, 100%')).toBeNull();
    expect(parseVerdict('{"score": "tinggi"}')).toBeNull();
    expect(parseVerdict('{"reason": "ok"}')).toBeNull();
  });
  it('only previews links from known video platforms', () => {
    expect(linkSource('https://youtu.be/-DPvSU8GLrs?si=x')).toEqual({ kind: 'youtube', id: '-DPvSU8GLrs' });
    expect(linkSource('https://vt.tiktok.com/ZSs71KXgs/')).toEqual({ kind: 'tiktok' });
    expect(linkSource('https://eviltiktok.com/x')).toBeNull();
    expect(linkSource('http://youtu.be/-DPvSU8GLrs')).toBeNull();
    expect(linkSource('https://example.com/video')).toBeNull();
  });
  it('tells the member the score and what was paid', () => {
    expect(rewardNote([{ amount: 0.2, promo: true, score: 88 }], 70)).toBe('Iklan BIXLINK terverifikasi AI 88% · +0.20 BIX');
    expect(rewardNote([{ amount: 0.05, promo: false, score: 25 }], 70)).toBe('Skor iklan AI 25% (minimal 70%) · hadiah unggah +0.05 BIX');
    expect(rewardNote([], 70)).toBe('');
  });
});
