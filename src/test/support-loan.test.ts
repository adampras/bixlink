import { describe, expect, it } from 'vitest';
import { loanTerms, usd0 } from '@/lib/support-loan';

describe('CS-approved loan terms', () => {
  it('is always a 360-day stake with a 5× team turnover target', () => {
    expect(loanTerms(500)).toMatchObject({ days: 360, targetUsd: 2500 });
  });
  it('needs 10% real turnover in the first 30 days', () => {
    expect(loanTerms(1000).first30Usd).toBe(100);
    expect(usd0(loanTerms(5000).targetUsd)).toBe('$25,000');
  });
});
