import { describe, expect, it } from 'vitest';
import { PULL_TRIGGER, dayPart, entranceAllowed, greeting, pullAllowed, pullProgress } from '@/lib/polish-fx';

describe('polish preview helpers', () => {
  it('greets by the time of day in the member language', () => {
    expect(dayPart(7)).toBe('morning');
    expect(dayPart(12)).toBe('day');
    expect(dayPart(17)).toBe('evening');
    expect(dayPart(23)).toBe('night');
    expect(dayPart(2)).toBe('night');
    expect(greeting(7, 'id')).toBe('Selamat pagi');
    expect(greeting(21, 'en')).toBe('Good night');
  });
  it('refreshes only after a full pull', () => {
    expect(pullProgress(-20)).toBe(0);
    expect(pullProgress(PULL_TRIGGER / 2)).toBeLessThan(1);
    expect(pullProgress(PULL_TRIGGER)).toBe(1);
    expect(pullProgress(PULL_TRIGGER * 3)).toBe(1);
  });
  it('keeps pull-to-refresh and the opening animation off pages with their own gestures', () => {
    expect(pullAllowed('/wallet')).toBe(true);
    expect(pullAllowed('/bixgo')).toBe(false);
    expect(pullAllowed('/call')).toBe(false);
    expect(entranceAllowed('/profit')).toBe(true);
    expect(entranceAllowed('/call')).toBe(false);
    expect(entranceAllowed('/admin')).toBe(false);
  });
});
