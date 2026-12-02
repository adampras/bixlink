import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SupportFloat } from '@/components/SupportFloat';

vi.mock('@tanstack/react-router', () => ({ useRouterState: () => '/' }));
vi.mock('@/components/AdminSupportDesk', () => ({ useSupportDesk: () => ({ data: { float24: true } }) }));
vi.mock('@/components/CsTriage', () => ({ CsTriage: () => null }));
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ language: 'id' }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: {
  getSession: async () => ({ data: { session: null } }),
  onAuthStateChange: () => ({ data: { sub: null, subscription: { unsubscribe: vi.fn() } } }),
} } }));

const mount = () => render(<QueryClientProvider client={new QueryClient()}><SupportFloat/></QueryClientProvider>);

describe('CS launcher dismissal', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
  it('the direct X hides CS without opening chat and preserves dismissal on remount', async () => {
    const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Sembunyikan CS' }));
    expect(sessionStorage.getItem('bixlink-cs24-closed')).toBe('1');
    expect(screen.queryByRole('button', { name: 'Sembunyikan CS' })).toBeNull();
    expect(screen.queryByText('Masuk untuk chat dengan CS')).toBeNull();
    view.unmount();
    mount();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sembunyikan CS' })).toBeNull());
  });
});