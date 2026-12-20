import { describe, expect, it } from 'vitest';
import { usdtSendSchema } from './usdt-transfer';

const base = { code: 'BIX-123456', amount: 25, note: '' };

describe('member USDT transfer sources', () => {
  it('refuses staking profit as a transfer source', () => {
    expect(usdtSendSchema.safeParse({ ...base, bucket: 'profit' }).success).toBe(false);
  });
  it('still accepts a transfer from deposit USDT', () => {
    expect(usdtSendSchema.safeParse({ ...base, bucket: 'deposit' }).success).toBe(true);
  });
});
