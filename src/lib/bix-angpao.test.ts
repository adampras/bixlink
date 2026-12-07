import { describe, expect, it } from 'vitest';
import { angpaoError, angpaoStatus } from './bix-angpao';

describe('Angpao BIX rules', () => {
  it('accepts 1 to 100 receivers only', () => {
    expect(angpaoError(10, 0)).not.toBeNull();
    expect(angpaoError(10, 101)).not.toBeNull();
    expect(angpaoError(10, 2.5)).not.toBeNull();
    expect(angpaoError(10, 1)).toBeNull();
    expect(angpaoError(10, 100)).toBeNull();
  });
  it('needs at least 0.01 BIX per receiver and at most 10,000 BIX per packet', () => {
    expect(angpaoError(0.49, 50)).not.toBeNull();
    expect(angpaoError(0.5, 50)).toBeNull();
    expect(angpaoError(0.07, 7)).toBeNull();
    expect(angpaoError(10000, 10)).toBeNull();
    expect(angpaoError(10000.01, 10)).not.toBeNull();
  });
  it('refuses a packet larger than the BIX balance', () => {
    expect(angpaoError(500, 50, 499.99)).toBe('Saldo BIX tidak cukup.');
    expect(angpaoError(500, 50, 500)).toBeNull();
  });
  it('lets a member open a packet once, never the sender, and not after it is finished or expired', () => {
    const base = { mine: null, sender_id: 's', open: true, claimed: 3, count: 10 };
    expect(angpaoStatus(base, 'm')).toBe('claim');
    expect(angpaoStatus({ ...base, mine: 1.25 }, 'm')).toBe('mine');
    expect(angpaoStatus(base, 's')).toBe('sender');
    expect(angpaoStatus({ ...base, open: false, claimed: 10 }, 'm')).toBe('empty');
    expect(angpaoStatus({ ...base, open: false }, 'm')).toBe('expired');
  });
});
