import { describe, expect, it } from 'vitest';
import { buildTicket, deskForOperator, deskOperator, describeRecords, findTxid } from '@/lib/cs-desk';

const HASH = `0x${'a1'.repeat(32)}`;
const ops = [
  { id: 'u1', code: 'BIX-1', name: 'cs1', active: true },
  { id: 'u2', code: 'BIX-2', name: 'cs2', active: true },
  { id: 'u3', code: 'BIX-3', name: 'cs3', active: true },
];

describe('CS desks', () => {
  it('accepts only a complete TxID', () => {
    expect(findTxid(`ini txid saya ${HASH}`)).toEqual({ state: 'valid', value: HASH });
    expect(findTxid(`txid ${HASH.slice(0, -1)}`).state).toBe('invalid');
    expect(findTxid(`txid ${HASH.slice(2)}`).state).toBe('invalid');
    expect(findTxid('deposit saya belum masuk').state).toBe('none');
  });
  it('routes each desk to the operator of the same name', () => {
    expect(deskOperator('cs1', ops)?.id).toBe('u1');
    expect(deskOperator('cs2', ops)?.id).toBe('u2');
    expect(deskOperator('cs3', ops)?.id).toBe('u3');
  });
  it('opening a chat with an operator lands on that operator\'s desk', () => {
    expect(deskForOperator('u2', ops)?.id).toBe('cs2');
    expect(deskForOperator('u3', ops)?.id).toBe('cs3');
    expect(deskForOperator('someone-else', ops)).toBeNull();
  });
  it('falls back to an operator on duty when the named one rests', () => {
    expect(deskOperator('cs2', ops.map(o => (o.id === 'u2' ? { ...o, active: false } : o)))?.active).toBe(true);
    expect(deskOperator('cs1', ops.map(o => ({ ...o, active: false })))).toBeNull();
  });
  it('ticket carries member identity, issue and TxID', () => {
    const t = buildTicket({ desk: 'cs1', topic: 'Deposit belum masuk', username: 'utami', memberCode: 'BIX-451031', txid: HASH, notes: ['sudah 2 jam', ''] });
    expect(t).toContain('TIKET CS1');
    expect(t).toContain('@utami · BIX-451031');
    expect(t).toContain('Kendala: Deposit belum masuk');
    expect(t).toContain(`TxID: ${HASH}`);
    expect(t).toContain('Keterangan: sudah 2 jam');
  });
  it('shows ledger status as recorded and never invents rows', () => {
    expect(describeRecords([], 'id')).toContain('Belum ada catatan');
    expect(describeRecords([{ type: 'withdraw', status: 'pending', amount_usd: 26.7, created_at: '2026-12-01T10:00:00Z', tx_hash: null }], 'id')).toBe('- **$26.70** · menunggu ditinjau · 2026-12-01');
  });
});

describe('CS inbox search', () => {
  const t = { name: 'ZaynSukses', code: 'BIX-104636', last: 'Why this appears on my account?' };
  it('finds a member by username, @username, member code or last message', async () => {
    const { threadMatches } = await import('@/lib/cs-desk');
    expect(threadMatches(t, '@zayn')).toBe(true);
    expect(threadMatches(t, ' 104636 ')).toBe(true);
    expect(threadMatches(t, 'APPEARS')).toBe(true);
    expect(threadMatches(t, '')).toBe(true);
    expect(threadMatches(t, 'budi')).toBe(false);
    expect(threadMatches({ name: 'x', code: null, last: '' }, 'bix')).toBe(false);
  });
});
