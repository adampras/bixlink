import { describe, expect, it } from 'vitest';
import { capLevel, capMode, capPercent, earningMs } from './cap-status';

const DAY = 86_400_000;

describe('cap indicator', () => {
  it('shows the share of the package cap already received', () => {
    expect(capPercent(1200, 1500)).toBe(80);
    expect(capPercent(2000, 1500)).toBe(100);
    expect(capPercent(50, 0)).toBe(0);
  });
  it('is on track below 70%, near from 70% and reached at 100%', () => {
    expect(capLevel(69.9)).toBe('ok');
    expect(capLevel(70)).toBe('near');
    expect(capLevel(99.9)).toBe('near');
    expect(capLevel(100)).toBe('full');
  });
});

describe('loan passive profit pause', () => {
  const base = { started: 0, lockMs: 30 * DAY, pausedSec: 0, paused: false, fetchedAt: 10 * DAY };
  it('counts the whole time when profit was never switched off', () => {
    expect(earningMs({ ...base, now: 10 * DAY })).toBe(10 * DAY);
  });
  it('adds nothing while profit is switched off', () => {
    const frozen = earningMs({ ...base, now: 10 * DAY, paused: true, pausedSec: 2 * 86_400 });
    expect(frozen).toBe(8 * DAY);
    expect(earningMs({ ...base, now: 15 * DAY, paused: true, pausedSec: 2 * 86_400 })).toBe(frozen);
  });
  it('continues from the last figure after profit is switched on again', () => {
    expect(earningMs({ ...base, now: 12 * DAY, pausedSec: 2 * 86_400 })).toBe(10 * DAY);
  });
  it('stops at the end of the lock period', () => {
    expect(earningMs({ ...base, now: 40 * DAY })).toBe(30 * DAY);
  });
});

describe('capMode', () => {
  it('shows no cap when the network runs without one', () => {
    expect(capMode({ capped: false, enforced: false })).toBe('none');
    expect(capMode({ capped: false, enforced: true })).toBe('none');
  });
  it('is a reference unless the server enforces it', () => {
    expect(capMode({})).toBe('reference');
    expect(capMode({ capped: true })).toBe('reference');
    expect(capMode({ capped: true, enforced: true })).toBe('enforced');
  });
});
