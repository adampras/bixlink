import { describe, expect, it } from 'vitest';
import { canEditAt, enterSends, formatParts, plainText, wrapSelection } from '@/lib/bix-chat-format';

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

describe('chat previews and editing window', () => {
  it('removes the marks from list and quote previews', () => {
    expect(plainText('Harga *naik* bulan _depan_ ~batal~')).toBe('Harga naik bulan depan batal');
    expect(plainText('*Info*\n\nbaris kedua')).toBe('Info baris kedua');
  });
  it('keeps symbols that are not marks', () => {
    expect(plainText('2 * 3 * 4 nama_file_baru')).toBe('2 * 3 * 4 nama_file_baru');
    expect(plainText(null)).toBe('');
  });
  it('allows editing only within 15 minutes of sending', () => {
    const sent = '2026-12-11T08:00:00.000Z'; const t = new Date(sent).getTime();
    expect(canEditAt(sent, t + 14 * 60 * 1000)).toBe(true);
    expect(canEditAt(sent, t + 15 * 60 * 1000)).toBe(false);
  });
});

describe('BIX CALL quick format buttons', () => {
  it('wraps the selected words so the bubble reads them as bold', () => {
    const r = wrapSelection('Harga naik besok', 6, 10, '*');
    expect(r.text).toBe('Harga *naik* besok');
    expect(formatParts(r.text)).toContainEqual({ text: 'naik', b: true });
    expect(r.text.slice(r.start, r.end)).toBe('*naik*');
  });
  it('keeps spaces outside the marks and marks each selected line', () => {
    expect(wrapSelection(' satu \ndua', 0, 10, '_').text).toBe(' _satu_ \n_dua_');
  });
  it('removes the mark when the selection is already wrapped', () => {
    expect(wrapSelection('ini ~salah~ ya', 4, 11, '~').text).toBe('ini salah ya');
  });
  it('leaves the text alone when nothing is selected', () => {
    expect(wrapSelection('halo', 2, 2, '*').text).toBe('halo');
  });
});
