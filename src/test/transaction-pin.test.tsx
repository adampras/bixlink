import { webcrypto } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TxFeedbackHost, confirmPin, savePin } from '@/components/TxFeedback';
import { StakeConfirmation } from '@/components/StakeConfirmation';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

const pkg = { id: 'EXPLORER', price_usd: 100, apy: 12, lock_days: 30 };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(async () => {
  cleanup();
  await Promise.resolve();
  vi.unstubAllGlobals();
});

function mountStake(submit = vi.fn().mockResolvedValue({ id: 'recorded-request', status: 'pending' })) {
  render(<><TxFeedbackHost /><StakeConfirmation pkg={pkg} usdt={100} bix={0} reference={0.5} close={vi.fn()} submit={submit} /></>);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm staking request' }));
  return submit;
}

describe('Shared transaction PIN', () => {
  it('allows a member without a PIN to submit once and reads back the recorded status', async () => {
    const submit = mountStake();
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledWith('usdt');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('pending'));
  });

  it('keeps an incorrect PIN from submitting, then accepts the correct PIN above staking', async () => {
    await savePin('384271');
    const submit = mountStake();
    const input = await screen.findByLabelText('Transaction PIN', { selector: 'input' });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '111111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('alert');
    expect(submit).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '384271' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('recorded-request'));
  });

  it('cancels without sending a stake and lets the member retry', async () => {
    await savePin('384271');
    const submit = mountStake();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm staking request' })).toBeEnabled());
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm staking request' }));
    fireEvent.change(await screen.findByLabelText('Transaction PIN', { selector: 'input' }), { target: { value: '384271' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it('rejects concurrent callers and never leaves confirmation pending when the host unmounts', async () => {
    await savePin('384271');
    const host = render(<TxFeedbackHost />);
    let first: Promise<boolean> = Promise.resolve(true);
    let second: Promise<boolean> = Promise.resolve(true);
    act(() => { first = confirmPin(); second = confirmPin(); });
    expect(await second).toBe(false);
    host.unmount();
    expect(await first).toBe(false);
    expect(await second).toBe(false);
  });

  it('does not bypass a configured PIN when no confirmation host exists', async () => {
    await savePin('384271');
    expect(await confirmPin()).toBe(false);
  });

  it('does not duplicate the request when execution is tapped repeatedly', async () => {
    let finish: ((value: { id: string; status: string }) => void) | undefined;
    const submit = vi.fn(() => new Promise<{ id: string; status: string }>(resolve => { finish = resolve; }));
    mountStake(submit);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Submitting request…' }));
    expect(submit).toHaveBeenCalledTimes(1);
    await act(async () => { finish?.({ id: 'one-request', status: 'pending' }); });
    expect(screen.getByRole('status')).toHaveTextContent('one-request');
  });
});