import { describe, expect, it } from 'vitest';
import { enterSends, formatParts } from '@/lib/bix-chat-format';

describe('BIX CALL message marks', () => {
  it('turns *bold*, _italic_ and ~strike~ into styled runs', () => {
    expect(formatParts('Harga *naik* bulan _depan_ ~batal~')).toEqual([
      { text: 'Harga ' }, { text: 'naik', b: true }, { text: ' bulan ' }, { text: 'depan', i: true }, { text: ' ' }, { text: 'batal', s: true },
    ]);
  });
  it('keeps paragraphs and blank lines exactly as written', () => {
    const text = 'Baris satu\n\nBaris dua\n• poin';
    expect(formatParts(text).map(p => p.text).join('')).toBe(text);
  });
  it('leaves marks alone when they are not a pair around text', () => {
    expect(formatParts('2 * 3 * 4')).toEqual([{ text: '2 * 3 * 4' }]);
    expect(formatParts('nama_file_baru')).toEqual([{ text: 'nama_file_baru' }]);
    expect(formatParts('*awal\nakhir*')).toEqual([{ text: '*awal\nakhir*' }]);
  });
  it('combines marks and keeps code untouched', () => {
    expect(formatParts('*_penting_*')).toEqual([{ text: 'penting', b: true, i: true }]);
    expect(formatParts('kode `a*b*c` selesai')).toEqual([{ text: 'kode ' }, { text: 'a*b*c', code: true }, { text: ' selesai' }]);
  });
  it('Enter makes a new line on phones and sends only on a keyboard device without Shift', () => {
    expect(enterSends('Enter', false, false, false)).toBe(false);
    expect(enterSends('Enter', false, false, true)).toBe(true);
    expect(enterSends('Enter', true, false, true)).toBe(false);
    expect(enterSends('Enter', false, true, true)).toBe(false);
  });
});
