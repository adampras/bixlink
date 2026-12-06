import { describe, expect, it } from 'vitest';
import { fiatCurrency, fiatLaneOpen, fiatTotal, fmtFiat, merchantHoldsCollateral, readFiatGateway, readFiatRules } from '@/lib/fiat-gateway';

describe('Bank/QRIS switch per network', () => {
  it('keeps both networks open until Admin 1 closes one', () => {
    expect(readFiatGateway(null)).toEqual({ admin1: true, admin2: true });
  });
  it('closing the Admin 2 network leaves the Admin 1 network open', () => {
    const cfg = { admin1: true, admin2: false };
    expect(fiatLaneOpen(cfg, 'admin2')).toBe(false);
    expect(fiatLaneOpen(cfg, 'admin1')).toBe(true);
  });
  it('closing the Admin 1 network leaves the Admin 2 network open', () => {
    const cfg = { admin1: false, admin2: true };
    expect(fiatLaneOpen(cfg, 'admin1')).toBe(false);
    expect(fiatLaneOpen(cfg, 'admin2')).toBe(true);
  });
});

describe('Bank/QRIS local currencies', () => {
  it('totals a ringgit order to two decimals', () => {
    expect(fiatTotal(5, 2.2, 'MYR')).toBe(11);
    expect(fiatTotal(3, 2.235, 'MYR')).toBe(6.71);
  });
  it('totals a rupiah order to whole rupiah', () => {
    expect(fiatTotal(7.5, 7001, 'IDR')).toBe(52508);
    expect(fmtFiat(52508, 'IDR')).toBe('Rp52.508');
  });
  it('treats an unknown currency as rupiah, like every earlier ad', () => {
    expect(fiatCurrency('USD').code).toBe('IDR');
    expect(fiatCurrency(undefined).code).toBe('IDR');
  });
});

describe('Official merchant rules', () => {
  it('starts with member ads allowed and a 1,000 BIX minimum collateral', () => {
    expect(readFiatRules(null)).toEqual({ merchantOnly: false, minCollateral: 1000 });
  });
  it('reads the values Admin 1 saved', () => {
    expect(readFiatRules({ merchant_only: true, min_collateral_bix: 2500 })).toEqual({ merchantOnly: true, minCollateral: 2500 });
  });
  it('holds collateral while applying, active or frozen and frees it when released or rejected', () => {
    expect(['pending', 'active', 'suspended'].every(merchantHoldsCollateral)).toBe(true);
    expect(['released', 'rejected', null].some(merchantHoldsCollateral)).toBe(false);
  });
});
