import { describe, expect, it } from 'vitest';
import { depositFreezeUntil, findLookalike, isLookalike, isTxHashFormat } from '@/lib/txhash-guard';

const REAL = '0x38d1999e8c36771a7575dc00d47f7ea6c41bd7d688dcadac082f958fb32dcf92';
const FAKE = '0x48d1999e8c36771a7575dc00d47f7ea6c41bd7d688dcadac082f958fb32dcf92';
const OTHER = '0x6c90e608b1f24a7d93c5e02f8a1b47d6e39c0f5a2b8d71e4c6f093a5d2e8b7c1';
const HOUR = 3600_000;

describe('disguised deposit TxID screening', () => {
  it('catches a TxID with a single character changed', () => {
    expect(isLookalike(FAKE, REAL)).toBe(true);
  });
  it('catches a TxID whose middle was rewritten but start and end were kept', () => {
    const middle = REAL.slice(0, 10) + 'f'.repeat(50) + REAL.slice(60);
    expect(isLookalike(middle, REAL)).toBe(true);
  });
  it('ignores letter case and the 0x prefix', () => {
    expect(isLookalike(FAKE.toUpperCase().replace('0X', ''), REAL)).toBe(true);
  });
  it('does not flag an unrelated TxID or the identical TxID', () => {
    expect(isLookalike(OTHER, REAL)).toBe(false);
    expect(isLookalike(REAL, REAL)).toBe(false);
  });
  it('flags only TxIDs that belong to another account', () => {
    expect(findLookalike(FAKE, [{ hash: REAL, userId: 'lily' }], 'cheat')?.hash).toBe(REAL);
    expect(findLookalike(FAKE, [{ hash: REAL, userId: 'lily' }], 'lily')).toBeNull();
    expect(findLookalike(OTHER, [{ hash: REAL, userId: 'lily' }], 'cheat')).toBeNull();
  });
  it('accepts only a full 64-character hash', () => {
    expect(isTxHashFormat('BEP20', REAL)).toBe(true);
    expect(isTxHashFormat('BEP20', REAL.slice(0, -1))).toBe(false);
    expect(isTxHashFormat('BEP20', 'b1d4c2aa-6f0e-4d8a-9a51-2f5f0c1e7a10')).toBe(false);
    expect(isTxHashFormat('TRC20', REAL.slice(2))).toBe(true);
    expect(isTxHashFormat('TRC20', REAL)).toBe(false);
  });
});

describe('deposit form pause after repeated bad TxIDs', () => {
  const now = Date.parse('2026-12-01T06:00:00Z');
  it('stays open after one disguised TxID', () => {
    expect(depositFreezeUntil([{ kind: 'lookalike', at: now - 60_000 }], now)).toBeNull();
  });
  it('pauses 2 hours from the second disguised TxID within 24 hours', () => {
    const last = now - 10 * 60_000;
    expect(depositFreezeUntil([{ kind: 'lookalike', at: now - 5 * HOUR }, { kind: 'lookalike', at: last }], now)).toBe(last + 2 * HOUR);
  });
  it('reopens once the 2 hours have passed', () => {
    expect(depositFreezeUntil([{ kind: 'lookalike', at: now - 5 * HOUR }, { kind: 'lookalike', at: now - 3 * HOUR }], now)).toBeNull();
  });
  it('pauses 1 hour after five TxIDs missing from the blockchain within 1 hour, not after four', () => {
    const four = [1, 2, 3, 4].map(m => ({ kind: 'not_found' as const, at: now - m * 60_000 }));
    expect(depositFreezeUntil(four, now)).toBeNull();
    expect(depositFreezeUntil([...four, { kind: 'not_found', at: now - 5 * 60_000 }], now)).toBe(now - 60_000 + HOUR);
  });
});
