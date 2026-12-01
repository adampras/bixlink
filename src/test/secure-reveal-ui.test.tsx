import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SecureReveal } from '@/components/SecureReveal';

function mount() {
  const qc = new QueryClient();
  qc.setQueryData(['my-bixlink', 'u1'], { referral: { code: 'BIX-411365' } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const view = render(<QueryClientProvider client={qc}><SecureReveal><p>0xOFFICIALWALLET</p></SecureReveal></QueryClientProvider>);
  const shield = view.container.querySelector('.secure-reveal') as HTMLElement;
  return { shield, veil: screen.getByRole('button', { name: 'Hold to reveal' }) };
}

describe('SecureReveal', () => {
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
