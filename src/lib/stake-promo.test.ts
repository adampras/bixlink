import { describe, expect, it } from 'vitest';
import { readStakePromo } from './stake-promo';

describe('promo configuration', () => {
  it('fails closed without a saved owner switch', () => {
    expect(readStakePromo(null)).toEqual({ enabled: false, amounts: {} });
  });
  it('keeps independently configured amounts for all package sizes', () => {
    expect(readStakePromo({ enabled: true, amounts: { SEED: 0.2, PIONEER: 25, BUILDER: 75 } })).toEqual({ enabled: true, amounts: { SEED: 0.2, PIONEER: 25, BUILDER: 75 } });
  });
  it('does not turn malformed values into spendable rewards', () => {
    expect(readStakePromo({ enabled: 'true', amounts: { SEED: -1, SPARK: '50', PIONEER: Infinity, BUILDER: 0 } })).toEqual({ enabled: false, amounts: { BUILDER: 0 } });
  });
});