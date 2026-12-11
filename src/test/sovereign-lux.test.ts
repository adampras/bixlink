import { describe, expect, it } from 'vitest';
import { refCode, refDecision, sheenShift, sovereignVisible } from '@/lib/sovereign-lux';

describe('Sovereign look audience', () => {
  it('shows it to Owner 1 network accounts and hides it from the Owner 2 tree', () => {
    expect(sovereignVisible(true, { ok: true, owner2: false }, null)).toBe(true);
    expect(sovereignVisible(true, { ok: true, owner2: true }, 'on')).toBe(false);
  });
  it('does not decide for a signed-in account until the server has answered', () => {
    expect(sovereignVisible(true, null, 'on')).toBeNull();
    expect(sovereignVisible(true, { ok: false, owner2: false }, null)).toBeNull();
  });
  it('shows it to signed-out visitors unless this device was told off', () => {
    expect(sovereignVisible(false, null, null)).toBe(true);
    expect(sovereignVisible(false, null, 'on')).toBe(true);
    expect(sovereignVisible(false, null, 'off')).toBe(false);
  });
  it('reads the invitation code from the link before the stored one', () => {
    expect(refCode('?ref=bix-123456', 'BIX-654321')).toBe('BIX-123456');
    expect(refCode('', ' BIX-654321 ')).toBe('BIX-654321');
    expect(refCode('?ref=hello', null)).toBeNull();
  });
  it('turns the look off only for an Owner 2 tree invitation', () => {
    expect(refDecision(true)).toBe('on');
    expect(refDecision(false)).toBe('off');
    expect(refDecision(null)).toBeNull();
  });
});

describe('balance card sheen', () => {
  it('rests at 45° and never leaves the card', () => {
    expect(sheenShift(0, 45)).toEqual({ x: 0, y: 0 });
    expect(sheenShift(90, 180)).toEqual({ x: 1, y: 1 });
    expect(sheenShift(-90, -90)).toEqual({ x: -1, y: -1 });
    expect(sheenShift(Number.NaN, 45).x).toBe(0);
  });
});
