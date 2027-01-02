import { describe, expect, it } from 'vitest';
import { qrisUsdt, qrisVerdict, type QrisReceipt } from '@/lib/qris-deposit';

const good: QrisReceipt = { is_receipt: true, success: true, amount_idr: 160000, merchant: 'BIXLINK GO', reference: '2701-0212 3456', paid_at: '2 Jan 2027 14:30' };

describe('company QRIS deposit', () => {
  it('credits rupiah at the rate, floored to cents', () => {
    expect(qrisUsdt(160000, 16000)).toBe(10);
    expect(qrisUsdt(100000, 16300)).toBe(6.13);
    expect(qrisUsdt(0, 16000)).toBe(0);
  });
  it('reads a matching successful payment to the official merchant as a match', () => {
    expect(qrisVerdict(good, 160000)).toBe('match');
  });
  it('sends anything else to the admin for a check', () => {
    expect(qrisVerdict(null, 160000)).toBe('check');
    expect(qrisVerdict({ ...good, amount_idr: 150000 }, 160000)).toBe('check');
    expect(qrisVerdict({ ...good, merchant: 'Toko Lain' }, 160000)).toBe('check');
    expect(qrisVerdict({ ...good, reference: null }, 160000)).toBe('check');
    expect(qrisVerdict({ ...good, success: false }, 160000)).toBe('check');
    expect(qrisVerdict({ ...good, is_receipt: false }, 160000)).toBe('check');
  });
});
