import { describe, expect, it } from 'vitest';
import { callLabel, callTone, photoCaption } from './bix-chat-room';

describe('BIX CALL room rules', () => {
  it('shows a caption only when the member typed one', () => {
    expect(photoCaption('📷 Foto', 'STK')).toBe('');
    expect(photoCaption('STK', 'STK')).toBe('');
    expect(photoCaption('  ', 'STK')).toBe('');
    expect(photoCaption(' Bukti transfer ', 'STK')).toBe('Bukti transfer');
  });
  it('colours call history: green incoming, gold outgoing, red missed or declined', () => {
    expect(callTone('ended', false)).toBe('in');
    expect(callTone('ended', true)).toBe('out');
    expect(callTone('missed', false)).toBe('miss');
    expect(callTone('declined', true)).toBe('miss');
  });
  it('labels call history in Indonesian', () => {
    expect(callLabel('missed', false)).toBe('Tak terjawab');
    expect(callLabel('missed', true)).toBe('Tidak dijawab');
    expect(callLabel('declined', false)).toBe('Ditolak');
    expect(callLabel('ended', true)).toBe('Keluar');
    expect(callLabel('ended', false)).toBe('Masuk');
  });
});
