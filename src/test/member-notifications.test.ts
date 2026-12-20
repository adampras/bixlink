import { describe, expect, it } from 'vitest';
import { latestNoticeTime, memberNotices, unreadNotices } from '@/lib/member-notifications';

const me = 'u1';
const base = { userId: me, lang: 'id' as const, stakes: [], wallet: [], bix: [], usdt: [] };
describe('bell notifications', () => {
  it('shows only deposits, staking, BIX/USDT transfers and withdrawals', () => {
    const items = memberNotices({ ...base,
      wallet: [
        { id: 'd', type: 'deposit', status: 'approved', amount_usd: 100, created_at: '2026-12-01T00:00:00Z', reviewed_at: '2026-12-01T01:00:00Z' },
        { id: 'w', type: 'withdraw', status: 'pending', amount_usd: 50, created_at: '2026-12-02T00:00:00Z' },
        { id: 'r', type: 'reward', status: 'approved', amount_usd: 5, created_at: '2026-12-03T00:00:00Z' },
      ],
      stakes: [{ id: 's', package_id: 'STK-01', status: 'active', amount_usd: 10, created_at: '2026-12-04T00:00:00Z' }],
      bix: [{ id: 'b', sender_id: me, recipient_code: 'BIX-222222', amount_bix: 25, status: 'completed', created_at: '2026-12-05T00:00:00Z' }],
      usdt: [{ id: 'x', sender_id: 'other', sender_code: 'BIX-333333', amount_usd: 7, created_at: '2026-12-06T00:00:00Z' }],
    });
    expect(items.map(i => i.id)).toEqual(['usdt:x', 'bix:b:completed', 'stake:s:active', 'tx:w:pending', 'tx:d:approved']);
    expect(items.some(i => i.id.includes(':r:'))).toBe(false);
    expect(items[0]?.title).toBe('Terima USDT dari BIX-333333');
    expect(items[1]?.title).toBe('Kirim BIX ke BIX-222222');
    expect(items[3]?.title).toBe('Penarikan USDT · Menunggu');
  });
  it('a new account or new device starts with nothing unread, and only later activity counts', () => {
    const old = memberNotices({ ...base, stakes: [{ id: 's', package_id: 'STK-01', status: 'active', amount_usd: 10, created_at: '2026-12-04T00:00:00Z' }] });
    expect(unreadNotices(old, null)).toBe(0);
    const seen = latestNoticeTime(old);
    expect(unreadNotices(old, seen)).toBe(0);
    const later = memberNotices({ ...base, stakes: [{ id: 's', package_id: 'STK-01', status: 'active', amount_usd: 10, created_at: '2026-12-04T00:00:00Z' }], wallet: [{ id: 'd', type: 'deposit', status: 'approved', amount_usd: 100, created_at: '2026-12-05T00:00:00Z' }] });
    expect(unreadNotices(later, seen)).toBe(1);
    expect(unreadNotices(later, latestNoticeTime(later))).toBe(0);
  });
  it('an empty account marks the first real activity as new', () => {
    const seen = latestNoticeTime([]);
    const first = memberNotices({ ...base, wallet: [{ id: 'd', type: 'deposit', status: 'pending', amount_usd: 100, created_at: '2026-12-05T00:00:00Z' }] });
    expect(unreadNotices(first, seen)).toBe(1);
  });
});
