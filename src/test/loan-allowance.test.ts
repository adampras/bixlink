import { describe, expect, it } from 'vitest';
import { allowanceCheck, spendableUsdt } from '@/lib/loan-allowance';

describe('assistance package staking rule', () => {
  it('uses the package only for the exact amount, 100% USDT, 360 days', () => {
    expect(allowanceCheck(500, 500, 360, 'usdt')).toBe('match');
  });
  it('treats any other amount as a wrong package that returns the account to normal', () => {
    expect(allowanceCheck(500, 10, 360, 'usdt')).toBe('wrong');
    expect(allowanceCheck(500, 1000, 360, 'usdt')).toBe('wrong');
    expect(allowanceCheck(500, 100, 30, 'hybrid')).toBe('wrong');
  });
  it('refuses the right amount with another duration or payment mode without cancelling', () => {
    expect(allowanceCheck(500, 500, 30, 'usdt')).toBe('terms');
    expect(allowanceCheck(500, 500, 360, 'hybrid')).toBe('terms');
  });
  it('does nothing for accounts without an unused package', () => {
    expect(allowanceCheck(0, 10, 30, 'usdt')).toBe('none');
  });
  it('counts only own USDT for a wrong amount', () => {
    expect(spendableUsdt(600, 500, 'wrong')).toBe(100);
    expect(spendableUsdt(500, 500, 'wrong')).toBe(0);
    expect(spendableUsdt(500, 500, 'match')).toBe(500);
  });
});
