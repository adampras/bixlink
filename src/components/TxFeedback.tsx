import { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CheckCircle2, KeyRound, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { tactile } from '@/lib/bix-tactile';
import './lux-fx.css';

/* Device-level preferences: optional fiat display + optional transaction PIN.
   The PIN is a local confirmation step on this device (stored as a SHA-256 hash);
   server-side authorization still applies to every transaction. */
export const FIAT_KEY = 'bixlink-fiat-codes';
const PIN_KEY = 'bixlink-tx-pin';

export const getFiatCodes = (): string[] => { try { return JSON.parse(localStorage.getItem(FIAT_KEY) ?? '[]'); } catch { return []; } };
export const setFiatCodes = (codes: string[]) => { localStorage.setItem(FIAT_KEY, JSON.stringify(codes)); window.dispatchEvent(new Event('bixlink-preferences')); };

const hash = async (pin: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bixlink:${pin}`)))).map(b => b.toString(16).padStart(2, '0')).join('');
export const hasPin = () => typeof window !== 'undefined' && !!localStorage.getItem(PIN_KEY);
export const savePin = async (pin: string) => localStorage.setItem(PIN_KEY, await hash(pin));
export const clearPin = () => localStorage.removeItem(PIN_KEY);
export const checkPin = async (pin: string) => (await hash(pin)) === localStorage.getItem(PIN_KEY);

type Result = { ok: boolean; title: string; detail?: string | undefined };
let showResult: (r: Result) => void = () => {};
let askPin: ((resolve: (ok: boolean) => void) => void) | null = null;
let pendingPin: Promise<boolean> | null = null;

export const txFeedback = {
  success: (title: string, detail?: string) => { tactile.success(); showResult({ ok: true, title, detail }); },
  fail: (title: string, error?: unknown) => { tactile.error(); showResult({ ok: false, title, detail: error instanceof Error ? error.message : typeof error === 'string' ? error : undefined }); },
};
/** Resolves true when no PIN is set or the correct PIN is entered. */
export const confirmPin = (): Promise<boolean> => {
  if (!hasPin()) return Promise.resolve(true);
  // A second caller must not reuse one PIN approval for another transaction.
  if (pendingPin) return Promise.resolve(false);
  const request = askPin;
  // A missing host must never silently bypass a configured PIN.
  if (!request) return Promise.resolve(false);
  pendingPin = new Promise<boolean>(resolve => request(resolve)).finally(() => { pendingPin = null; });
  return pendingPin;
};

export function TxFeedbackHost() {
  const [result, setResult] = useState<Result | null>(null);
  const [pinRequested, setPinRequested] = useState(false);
  const pinResolver = useRef<((ok: boolean) => void) | null>(null);
  const checkingPin = useRef(false);
  const [checking, setChecking] = useState(false);
  const [pin, setPin] = useState(''); const [err, setErr] = useState('');
  useEffect(() => {
    const request = (resolve: (ok: boolean) => void) => {
      pinResolver.current = resolve;
      checkingPin.current = false;
      setChecking(false); setPin(''); setErr(''); setPinRequested(true);
    };
    showResult = setResult; askPin = request;
    return () => {
      if (askPin === request) askPin = null;
      if (showResult === setResult) showResult = () => {};
      const resolve = pinResolver.current;
      pinResolver.current = null;
      resolve?.(false);
    };
  }, []);
  const finishPin = (ok: boolean) => {
    const resolve = pinResolver.current;
    pinResolver.current = null;
    setPinRequested(false); setPin(''); setErr('');
    resolve?.(ok);
  };
  return <>
    <DialogPrimitive.Root open={pinRequested} onOpenChange={open => { if (!open) finishPin(false); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[200] bg-background/80 backdrop-blur-sm" />
        <DialogPrimitive.Content className="modal-panel fixed left-1/2 top-1/2 z-[201] w-[calc(100%-2rem)]! max-w-md! -translate-x-1/2 -translate-y-1/2 text-center" onInteractOutside={e => e.preventDefault()}>
          <form onSubmit={async e => {
            e.preventDefault();
            const resolve = pinResolver.current;
            if (pin.length !== 6 || checkingPin.current || !resolve) return;
            checkingPin.current = true; setChecking(true); setErr('');
            try {
              const valid = await checkPin(pin);
              if (pinResolver.current !== resolve) return;
              if (valid) { tactile.unlock(); finishPin(true); } else { tactile.error(); setErr('Wrong PIN. Try again.'); }
            } catch {
              if (pinResolver.current === resolve) setErr('PIN verification failed. Please retry.');
            } finally { checkingPin.current = false; setChecking(false); }
          }}>
            <div className={`pin-hud${checking ? ' is-scan' : ''}${err ? ' is-error' : ''}`} aria-hidden><i/><i/><i/><KeyRound size={30}/></div><DialogPrimitive.Title className="mt-3 font-display text-xl font-black">Transaction PIN</DialogPrimitive.Title><DialogPrimitive.Description className="mt-1 text-xs text-muted-foreground">Enter your 6-digit PIN to confirm.</DialogPrimitive.Description>
            <input aria-label="Transaction PIN" autoFocus className="form-input mt-4 text-center text-2xl tracking-[0.5em]" inputMode="numeric" type="password" autoComplete="off" maxLength={6} disabled={checking} value={pin} onChange={e => { const next = e.target.value.replace(/\D/g, ''); if (next.length > pin.length) tactile.tick(); setErr(''); setPin(next); }}/>
            <div className="pin-dots" aria-hidden>{[0, 1, 2, 3, 4, 5].map(i => <i key={i} className={i < pin.length ? 'on' : ''}/>)}</div>
            {err && <p role="alert" className="mt-2 text-xs text-destructive">{err}</p>}
            <div className="mt-5 grid grid-cols-2 gap-3"><Button type="button" variant="outline" className="rounded-full" onClick={() => finishPin(false)}>Cancel</Button><Button type="submit" disabled={pin.length !== 6 || checking} className="rounded-full bg-chart-3 text-background">Confirm</Button></div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
    {result && <div className="modal-backdrop" onClick={() => setResult(null)}><div role="dialog" aria-modal="true" className={`tx-result ${result.ok ? 'is-ok' : 'is-fail'}`} onClick={e => e.stopPropagation()}>
      <div className="tx-result-ring">{result.ok ? <CheckCircle2 size={52}/> : <XCircle size={52}/>}</div>
      <div className="eyebrow mt-5 justify-center">{result.ok ? 'TRANSACTION SUCCESS' : 'TRANSACTION FAILED'}</div>
      <h3 className="mt-2 font-display text-xl font-black">{result.title}</h3>
      {result.detail && <p className="mt-2 break-words text-sm text-muted-foreground">{result.detail}</p>}
      <Button className="tx-result-btn mt-6 w-full rounded-full" onClick={() => setResult(null)}>{result.ok ? 'Done' : 'Close'}</Button>
    </div></div>}
  </>;
}
