import { describe, expect, it } from 'vitest';
import { fiatLaneOpen, readFiatGateway } from '@/lib/fiat-gateway';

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
