import { describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const chain = {
      middleware: () => chain,
      inputValidator: () => chain,
      handler: (handler: unknown) => handler,
    };
    return chain;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));

import { getMaintenanceAccess, saveSiteControl } from '@/lib/site-control.functions';

type Handler = (args: { context: { supabase: unknown; userId: string }; data?: unknown }) => Promise<unknown>;
const access = getMaintenanceAccess as unknown as Handler;
const save = saveSiteControl as unknown as Handler;

function client(excluded: boolean, owner = false, reviewer = false) {
  const rpc = vi.fn(async (name: string): Promise<{ data: boolean; error: { message: string } | null }> => ({ data: name === 'bix_growth_excluded' ? excluded : owner, error: null }));
  const maybeSingle = vi.fn(async () => ({ data: reviewer ? { role: 'reviewer' } : null, error: null }));
  const filter = { select: () => filter, eq: () => filter, maybeSingle };
  return { rpc, from: vi.fn(() => filter) };
}

describe('maintenance server access', () => {
  it('uses authenticated caller ancestry for Admin 1 members', async () => {
    const sb = client(false);
    expect(await access({ context: { supabase: sb, userId: 'member-one' } })).toEqual({ isOperator: false, network: 'admin1' });
    expect(sb.rpc).toHaveBeenCalledWith('bix_growth_excluded', { p_user: 'member-one' });
  });
  it('uses authenticated caller ancestry for Admin 2 members', async () => {
    const sb = client(true);
    expect(await access({ context: { supabase: sb, userId: 'member-two' } })).toEqual({ isOperator: false, network: 'admin2' });
    expect(sb.rpc).toHaveBeenCalledWith('bix_growth_excluded', { p_user: 'member-two' });
  });
  it('keeps server-validated Admin 2 reviewer access', async () => {
    expect(await access({ context: { supabase: client(true, false, true), userId: 'reviewer' } })).toEqual({ isOperator: true, network: 'admin2' });
  });
  it('keeps server-validated owner access', async () => {
    expect(await access({ context: { supabase: client(false, true), userId: 'owner' } })).toEqual({ isOperator: true, network: 'admin1' });
  });
  it('rejects network classification errors instead of guessing Admin 1', async () => {
    const sb = client(false);
    sb.rpc.mockResolvedValue({ data: false, error: { message: 'unavailable' } });
    await expect(access({ context: { supabase: sb, userId: 'member' } })).rejects.toThrow('Tidak dapat memeriksa');
  });
  it('does not let a member or Admin 2 save maintenance controls', async () => {
    for (const reviewer of [false, true]) {
      const sb = client(true, false, reviewer);
      await expect(save({ context: { supabase: sb, userId: 'non-owner' }, data: { maintenance: false, staging: false, maintenanceAdmin2: true } })).rejects.toThrow('Hanya Admin 1');
      expect(sb.from).not.toHaveBeenCalled();
    }
  });
});