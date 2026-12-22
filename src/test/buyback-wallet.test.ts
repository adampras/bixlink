import { describe, expect, it } from 'vitest';
import { buybackWalletSchema } from '@/lib/buyback-wallet';

describe('member USDT BEP-20 wallet on Dev Buyback', () => {
  it('accepts a full hexadecimal address and trims surrounding space', () => {
    const address = '0x1234567890abcdef1234567890ABCDEF12345678';
    expect(buybackWalletSchema.parse(` ${address} `)).toBe(address);
  });
  it('rejects empty, shortened, non-hexadecimal and TRC-20 addresses', () => {
    for (const value of ['', '0xBAD', '0x1234567890abcdef1234567890ABCDEF1234567Z', 'TAbc123']) {
      expect(buybackWalletSchema.safeParse(value).success).toBe(false);
    }
  });
  it('rejects the zero wallet', () => {
    expect(buybackWalletSchema.safeParse('0x' + '0'.repeat(40)).success).toBe(false);
  });
});
