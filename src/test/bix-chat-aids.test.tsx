import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChatBox, readDraft, useChatDraft } from '@/components/BixChatAids';

function Room({ id, editing = false }: { id: string; editing?: boolean }) {
  const [text, setText] = useState('');
  useChatDraft(id, text, setText, editing);
  return <form><ChatBox value={text} onChange={setText} placeholder="Tulis pesan…" label="Tulis pesan" maxLength={4000}/></form>;
}
const box = () => screen.getByLabelText('Tulis pesan') as HTMLTextAreaElement;

describe('BIX CALL unsent drafts', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);
  it('keeps the unsent text of one chat and restores it when that chat opens again', () => {
    const first = render(<Room id="p-a"/>);
    fireEvent.change(box(), { target: { value: 'belum terkirim' } });
    expect(readDraft('p-a')).toBe('belum terkirim');
    first.unmount();
    render(<Room id="p-b"/>);
    expect(box().value).toBe('');
    cleanup();
    render(<Room id="p-a"/>);
    expect(box().value).toBe('belum terkirim');
  });
  it('forgets the draft once the box is emptied by sending', () => {
    render(<Room id="g-1"/>);
    fireEvent.change(box(), { target: { value: 'halo' } });
    fireEvent.change(box(), { target: { value: '' } });
    expect(readDraft('g-1')).toBe('');
  });
  it('does not overwrite the draft with a message that is being edited', () => {
    localStorage.setItem('bc-draft-p-a', 'draf lama');
    const r = render(<Room id="p-a" editing/>);
    fireEvent.change(box(), { target: { value: 'teks pesan yang diedit' } });
    expect(readDraft('p-a')).toBe('draf lama');
    fireEvent.change(box(), { target: { value: '' } });
    r.rerender(<Room id="p-a"/>);
    expect(box().value).toBe('draf lama');
  });
});

describe('BIX CALL quick format bar', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);
  it('appears only while text is selected and wraps the selection', async () => {
    render(<Room id="p-f"/>);
    fireEvent.change(box(), { target: { value: 'Harga naik besok' } });
    expect(screen.queryByRole('toolbar', { name: 'Format teks' })).toBeNull();
    box().setSelectionRange(6, 10); fireEvent.select(box());
    fireEvent.click(screen.getByRole('button', { name: 'Tebal' }));
    expect(box().value).toBe('Harga *naik* besok');
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });
    expect(screen.getByRole('toolbar', { name: 'Format teks' })).toBeTruthy();
  });
});
