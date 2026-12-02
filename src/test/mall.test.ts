import { describe, expect, it } from 'vitest';
import { mallActions, mallTotalIdr, mallWaiting } from '@/lib/mall';

describe('BIXMALL direct payment flow', () => {
  it('lets the buyer mark a waiting order as paid or cancel it, never confirm the money', () => {
    expect(mallActions('pending', 'buyer')).toEqual(['paid', 'cancel']);
    expect(mallActions('paid', 'buyer')).toEqual([]);
  });
  it('makes the seller confirm the money before shipping', () => {
    expect(mallActions('pending', 'seller')).toEqual(['confirm', 'reject']);
    expect(mallActions('paid', 'seller')).toEqual(['confirm', 'reject']);
    expect(mallActions('paid', 'seller')).not.toContain('ship');
    expect(mallActions('processing', 'seller')).toEqual(['ship']);
  });
  it('lets only the buyer confirm arrival and closes finished orders', () => {
    expect(mallActions('shipped', 'buyer')).toEqual(['received']);
    expect(mallActions('shipped', 'seller')).toEqual([]);
    for (const s of ['completed', 'cancelled', 'rejected']) { expect(mallActions(s, 'buyer')).toEqual([]); expect(mallActions(s, 'seller')).toEqual([]); }
  });
  it('converts the listing price to rupiah rounded up to Rp100', () => {
    expect(mallTotalIdr(10, 2, 16000)).toBe(320000);
    expect(mallTotalIdr(1.01, 1, 16250)).toBe(16500);
  });
  it('counts only orders waiting for that side', () => {
    const o = [{ buyer_id: 'a', seller_id: 'b', status: 'paid' }, { buyer_id: 'a', seller_id: 'b', status: 'shipped' }, { buyer_id: 'b', seller_id: 'a', status: 'completed' }];
    expect(mallWaiting(o, 'b', 'seller')).toBe(1);
    expect(mallWaiting(o, 'a', 'buyer')).toBe(1);
  });
});
