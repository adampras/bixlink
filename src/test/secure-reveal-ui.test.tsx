import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SecureReveal } from '@/components/SecureReveal';

const access = vi.hoisted(() => ({ network: undefined as 'admin1' | 'admin2' | undefined }));
vi.mock('@/lib/useMember', () => ({
  usePublicConfig: () => ({ data: { maintenanceAccess: { network: access.network } } }),
}));

function mount() {
  const qc = new QueryClient();
  qc.setQueryData(['my-bixlink', 'u1'], { referral: { code: 'BIX-411365' } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const view = render(<QueryClientProvider client={qc}><SecureReveal><p>0xOFFICIALWALLET</p></SecureReveal></QueryClientProvider>);
  const shield = view.container.querySelector('.secure-reveal') as HTMLElement;
  return { shield, veil: screen.getByRole('button', { name: 'Hold to reveal' }) };
}

describe('SecureReveal', () => {
  it('shows wallet addresses and QR immediately for Admin 2 and its network', () => {
    access.network = 'admin2';
    const qc = new QueryClient();
    const view = render(<QueryClientProvider client={qc}><SecureReveal><p>0xADMIN2WALLET</p><svg role="img" aria-label="QR pembayaran" /></SecureReveal></QueryClientProvider>);
    expect(view.getByText('0xADMIN2WALLET')).toBeVisible();
    expect(view.getByRole('img', { name: 'QR pembayaran' })).toBeVisible();
    expect(view.queryByRole('button', { name: 'Hold to reveal' })).toBeNull();
    fireEvent(window, new Event('blur'));
    expect(view.getByText('0xADMIN2WALLET')).toBeVisible();
    view.unmount();
    access.network = undefined;
  });
  it('keeps Admin 1 and its selected member trees shielded', () => {
    access.network = 'admin1';
    const { shield } = mount();
    expect(shield.dataset['open']).toBe('false');
    expect(shield.querySelector('.secure-reveal__body')?.getAttribute('aria-hidden')).toBe('true');
    access.network = undefined;
  });
  it('keeps the address closed until it is held and closes on release', () => {
    const { shield, veil } = mount();
    expect(shield.dataset['open']).toBe('false');
    fireEvent.pointerDown(veil);
    expect(shield.dataset['open']).toBe('true');
    expect(shield.textContent).toContain('BIX-411365');
    fireEvent.pointerUp(veil);
    expect(shield.dataset['open']).toBe('false');
  });
  it('closes when the page loses focus, goes to the background or another key is pressed', () => {
    const { shield, veil } = mount();
    fireEvent.pointerDown(veil);
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(shield.dataset['open']).toBe('false');
    fireEvent.pointerDown(veil);
    fireEvent.keyDown(window, { key: 'PrintScreen' });
    expect(shield.dataset['open']).toBe('false');
  });
  it('does not open while the page is not focused', () => {
    const { shield, veil } = mount();
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.pointerDown(veil);
    expect(shield.dataset['open']).toBe('false');
  });
});
