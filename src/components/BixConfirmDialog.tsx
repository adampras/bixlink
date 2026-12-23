import { useEffect } from 'react';
import { createPortal } from 'react-dom';

export type BixConfirmState = {
  title: string;
  body: string;
  confirmLabel?: string;
  tone?: 'danger' | 'gold';
  onConfirm: () => void | Promise<void>;
};

/** Shared in-app confirmation dialog for BIXCALL actions, portalled to body so shell transforms never clip it. */
export function BixConfirmDialog({ state, onClose }: { state: BixConfirmState | null; onClose: () => void }) {
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, onClose]);

  if (!state || typeof document === 'undefined') return null;
  const run = () => { const fn = state.onConfirm; onClose(); void fn(); };

  return createPortal(
    <div className="bcl-confirm-bg" onClick={onClose}>
      <div className="bcl-confirm" role="alertdialog" aria-modal="true" aria-labelledby="bcl-confirm-t" aria-describedby="bcl-confirm-b" onClick={e => e.stopPropagation()}>
        <b id="bcl-confirm-t">{state.title}</b>
        <p id="bcl-confirm-b">{state.body}</p>
        <div className="bcl-confirm-acts">
          <button type="button" className="bcl-confirm-btn" onClick={onClose}>Batal</button>
          <button type="button" className={`bcl-confirm-btn ${state.tone === 'gold' ? 'is-gold' : 'is-danger'}`} onClick={run}>{state.confirmLabel ?? 'Lanjutkan'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}