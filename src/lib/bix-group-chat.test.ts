import { describe, expect, it } from 'vitest';
import { arrivedSince, clock, dayLabel, isSystemNote, seenLabel, seenShort, swipeOffset, swipeReplies, voiceFile } from './bix-group-chat';

describe('BIX CALL group room rules', () => {
  it('replies only after the bubble is dragged sideways past 60px', () => {
    expect(swipeReplies(swipeOffset(59, 2) ?? 0)).toBe(false);
    expect(swipeReplies(swipeOffset(60, 2) ?? 0)).toBe(true);
    expect(swipeOffset(400, 0)).toBe(90);
  });
  it('leaves vertical scrolling alone and ignores tiny or leftward moves', () => {
    expect(swipeOffset(5, 40)).toBeNull();
    expect(swipeOffset(6, 3)).toBe(0);
    expect(swipeOffset(-80, 0)).toBe(0);
  });
  it('shows join and Live Class announcements as slim notes, never member text', () => {
    expect(isSystemNote('👋 BIX-161886 ditambahkan ke grup. Selamat bergabung!')).toBe(true);
    expect(isSystemNote('🔴 Live Class started — tap "Join Live Class" above.')).toBe(true);
    expect(isSystemNote('Semangat pagi kawan2..semoga hari ini semua di lancarkan')).toBe(false);
  });
  it('names voice files after the recorder format', () => {
    expect(voiceFile('audio/webm;codecs=opus')).toEqual({ ext: 'webm', type: 'audio/webm' });
    expect(voiceFile('audio/mp4')).toEqual({ ext: 'm4a', type: 'audio/mp4' });
    expect(voiceFile('audio/ogg;codecs=opus').ext).toBe('ogg');
    expect(voiceFile('')).toEqual({ ext: 'webm', type: 'audio/webm' });
  });
  it('labels today, yesterday and older days, and formats the recording timer', () => {
    const now = new Date(2026, 11, 4, 10, 0);
    expect(dayLabel(new Date(2026, 11, 4, 8, 36).toISOString(), now)).toBe('HARI INI');
    expect(dayLabel(new Date(2026, 11, 3, 21, 24).toISOString(), now)).toBe('KEMARIN');
    expect(dayLabel(new Date(2026, 10, 30, 9, 0).toISOString(), now)).toBe('30 NOVEMBER');
    expect(clock(65)).toBe('1:05');
  });
  it('counts only the messages that arrived after the last one read', () => {
    expect(arrivedSince(['a', 'b', 'c', 'd'], 'b')).toBe(2);
    expect(arrivedSince(['a', 'b'], 'b')).toBe(0);
    expect(arrivedSince(['x', 'y'], 'gone')).toBe(1);
  });
  it('words last seen by day and keeps member rows short', () => {
    const now = new Date(2026, 11, 8, 14, 30);
    expect(seenLabel(new Date(2026, 11, 8, 9, 5).toISOString(), now)).toBe('terakhir dilihat hari ini 09.05');
    expect(seenLabel(new Date(2026, 11, 7, 21, 40).toISOString(), now)).toBe('terakhir dilihat kemarin 21.40');
    expect(seenLabel(new Date(2026, 10, 30, 8, 0).toISOString(), now)).toMatch(/^terakhir dilihat 30 Nov 08\.00$/);
    expect(seenShort(new Date(2026, 11, 8, 14, 28).toISOString(), now)).toBe('Online');
    expect(seenShort(new Date(2026, 11, 8, 14, 10).toISOString(), now)).toBe('20 mnt lalu');
    expect(seenShort(new Date(2026, 11, 8, 9, 30).toISOString(), now)).toBe('5 jam lalu');
    expect(seenShort(new Date(2026, 11, 7, 9, 0).toISOString(), now)).toBe('Kemarin');
    expect(seenShort(null, now)).toBe('Offline');
  });
});
