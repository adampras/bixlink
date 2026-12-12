import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { BellRing, Check, X } from 'lucide-react';
import { getReviewerQueue, reviewerDecide } from '@/lib/reviewer.functions';
import { type WithdrawNotice } from '@/lib/admin-operations';
import { dateTime, money } from '@/lib/bixlink';
import { WdIdentityCard, useWdIdentities } from '@/components/WdIdentity';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

/** Presentation only: reads and reviews through the existing reviewer-scoped operations. */
export function ReviewerWithdrawPopup({ userId, items, onClose, onQueue }: {
  userId: string; items: WithdrawNotice[]; onClose: () => void; onQueue: () => void;
}) {
  const load = useServerFn(getReviewerQueue);
  const decide = useServerFn(reviewerDecide);
  const qc = useQueryClient();
  const queue = useQuery({ queryKey: ['reviewer-wd-popup', userId], queryFn: () => load(), staleTime: 0, refetchInterval: 20_000 });
  const identities = useWdIdentities(items.map(item => item.id));
  const [busy, setBusy] = useState(false);
  const flight = useRef(false);
  const [message, setMessage] = useState('');
  const review = async (id: string, status: 'approved' | 'rejected') => {
    if (flight.current) return;
    flight.current = true; setBusy(true); setMessage('');
    try {
      await decide({ data: { id, status } });
      await Promise.all([queue.refetch(), qc.invalidateQueries({ queryKey: ['admin-pending-withdraws'] })]);
      setMessage(status === 'approved' ? 'Penarikan disetujui.' : 'Penarikan ditolak.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Penarikan belum dapat ditinjau.'); }
    finally { flight.current = false; setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="bg-popover text-popover-foreground" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onInteractOutside={event => { if (busy) event.preventDefault(); }}>
      <DialogTitle className="flex items-center gap-2 pr-6 text-chart-3"><BellRing size={20}/>Antrean WD · {items.length}</DialogTitle>
      <DialogDescription className="sr-only">Detail permintaan penarikan member.</DialogDescription>
      {items.map(item => {
        const transaction = queue.data?.items.find(row => row.id === item.id && row.type === 'withdraw');
        return <section key={item.id} className="min-w-0 border-b border-border pb-4 last:border-b-0">
          <div className="flex flex-wrap items-center justify-between gap-2"><b className="numeric text-xl">{money(Number(transaction?.amount_usd ?? item.amount_usd))}</b><span className="text-xs text-muted-foreground">{dateTime(item.created_at)}</span></div>
          {transaction && <><p className="mt-1 text-sm text-muted-foreground">Kirim bersih {money(Number(transaction.net_usd))}</p><p className="mt-2 break-all font-mono text-xs text-muted-foreground">{transaction.address ?? '—'}{transaction.network ? ` · ${transaction.network}` : ''}</p></>}
          {identities.isError ? <p className="mt-2 text-sm text-destructive">Identitas belum dapat dimuat.</p> : <WdIdentityCard who={identities.data?.[item.id]} fullDetails/>}
          {queue.isError && <p className="mt-2 text-sm text-destructive">Detail transaksi belum dapat dimuat.</p>}
          {transaction?.status === 'pending' && transaction.own && <p className="mt-3 rounded-lg border border-chart-3 p-2 text-sm text-chart-3">Penarikan Anda sendiri · menunggu diproses Admin 1.</p>}
          {transaction?.status === 'pending' && !transaction.own && <div className="mt-3 flex flex-wrap gap-2"><Button disabled={busy || !identities.data?.[item.id]} onClick={() => review(item.id, 'approved')}><Check size={16}/>Setujui</Button><Button variant="destructive" disabled={busy || !identities.data?.[item.id]} onClick={() => review(item.id, 'rejected')}><X size={16}/>Tolak</Button></div>}
          {transaction && transaction.status !== 'pending' && <p className="mt-2 text-sm text-muted-foreground">{transaction.status === 'approved' ? 'Disetujui' : 'Ditolak'}</p>}
          {queue.isSuccess && !transaction && <p className="mt-2 text-sm text-muted-foreground">Permintaan tidak tersedia dalam antrean Anda.</p>}
        </section>;
      })}
      {message && <p role="status" className="break-words text-sm">{message}</p>}
      {(queue.isError || identities.isError) && <Button variant="outline" disabled={busy} onClick={() => { void queue.refetch(); void identities.refetch(); }}>Coba lagi</Button>}
      <Button variant="outline" disabled={busy} onClick={onQueue}>Buka Antrean WD</Button>
    </DialogContent>
  </Dialog>;
}