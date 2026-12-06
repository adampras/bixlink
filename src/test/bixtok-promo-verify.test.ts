import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => ({
  getUser: vi.fn(), rpc: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { auth: { getUser: mocked.getUser }, rpc: mocked.rpc } }));
import { Route } from '@/routes/api/bixtok-post-reward';
const handler = (Route as unknown as { server: { handlers: { POST: (input: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const request = () => new Request('http://localhost/api/bixtok-post-reward', { method: 'POST', headers: { authorization: 'Bearer test-session' } });

describe('BIXTOK ordinary rewards without paid verification', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocked.getUser.mockResolvedValue({ data: { user: { id: 'test-member' } } });
  });
  it('settles the existing 0.05 BIX ordinary reward without AI or any media fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external requests permitted'));
    mocked.rpc.mockResolvedValueOnce({ data: { videos: [{ id: 'post-1' }] } }).mockResolvedValueOnce({ data: { amount: 0.05, promo: false, score: null } });
    const result = await handler({ request: request() });
    expect(await result.json()).toEqual({ items: [{ amount: 0.05, promo: false, score: null }], retry: false });
    expect(mocked.rpc.mock.calls[1]?.[0]).toBe('bixtok_post_reward_settle');
    expect(mocked.rpc.mock.calls[1]?.[1]).toEqual({ p_user: 'test-member', p_video: 'post-1', p_score: null, p_verdict: 'Hadiah unggah sesuai pengaturan Admin 1' });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it('reads the owner-configured amount rather than hardcoding a reward', async () => {
    mocked.rpc.mockResolvedValueOnce({ data: { videos: [{ id: 'post-1' }] } }).mockResolvedValueOnce({ data: { amount: 0.12 } });
    expect((await (await handler({ request: request() })).json()).items[0].amount).toBe(0.12);
  });
  it('does not report an already rewarded post as a new payment', async () => {
    mocked.rpc.mockResolvedValueOnce({ data: { videos: [{ id: 'post-1' }] } }).mockResolvedValueOnce({ data: { amount: 0, skipped: 'post' } });
    expect((await (await handler({ request: request() })).json()).items).toEqual([]);
  });
  it('rejects an invalid session before reading or settling rewards', async () => {
    mocked.getUser.mockResolvedValue({ data: { user: null } });
    expect((await handler({ request: request() })).status).toBe(401);
    expect(mocked.rpc).not.toHaveBeenCalled();
  });
});
