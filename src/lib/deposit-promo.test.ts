import { describe, expect, it } from 'vitest';
import { DEPOSIT_PROMO_PRICES, promoBlock, promoPay, type DepositPromoState } from './deposit-promo';

const pkg = { id: 'SPARK', price_usd: 30, pay_usd: 15, days: [360] };
const state = (o: Partial<DepositPromoState>): DepositPromoState => ({ used: false, left_usd: 1000, funds: 15, packages: [pkg], ...o });

describe('Promo Deposit 50%', () => {
  it('applies to the $30, $50, $100 and $200 packages only', () => { expect([...DEPOSIT_PROMO_PRICES]).toEqual([30, 50, 100, 200]); });
  it('charges half the package price', () => { expect(DEPOSIT_PROMO_PRICES.map(promoPay)).toEqual([15, 25, 50, 100]); });
  it('allows a member who deposited half', () => { expect(promoBlock(state({}), pkg)).toBeNull(); });
  it('is one promo per account', () => { expect(promoBlock(state({ used: true }), pkg)).toMatch(/sudah dipakai/); });
  it('needs the real half deposited first', () => { expect(promoBlock(state({ funds: 14.99 }), pkg)).toMatch(/Deposit \$15/); });
  it('stops when the subsidy quota is used up', () => { expect(promoBlock(state({ left_usd: 14 }), pkg)).toMatch(/Kuota/); });
});
