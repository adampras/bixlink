import { describe, expect, it } from 'vitest';
import { gasSplit } from '@/lib/bixgo-pay';
import { receiptAmounts } from '@/lib/bixgo-earnings';

describe('BIXGO driver gas coupon', () => {
  it('pays the order fee from the coupon before the driver’s BIX', () => {
    expect(gasSplit(3, 10)).toEqual({ coupon: 3, bix: 0 });
    expect(gasSplit(3, 2)).toEqual({ coupon: 2, bix: 1 });
    expect(gasSplit(3, 0)).toEqual({ coupon: 0, bix: 3 });
  });
  it('counts only the BIX the driver really paid as the prepaid fee', () => {
    const trip = { id: 't', status: 'completed', created_at: '2026-12-09', total_idr: 160000, pay_method: 'Cash', gas_bix: 3 };
    expect(receiptAmounts({ ...trip, gas_trial_bix: 3 }).fee).toBe(0);
    expect(receiptAmounts({ ...trip, gas_trial_bix: 2 }).fee).toBe(1);
    expect(receiptAmounts(trip).fee).toBe(3);
  });
});
