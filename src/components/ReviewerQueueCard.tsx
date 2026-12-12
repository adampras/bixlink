import { Check, X } from 'lucide-react';
import type { getReviewerQueue } from '@/lib/reviewer.functions';
import type { WithdrawIdentity } from '@/lib/admin-operations.functions';
import { dateTime, money } from '@/lib/bixlink';
import { WdIdentityCard } from '@/components/WdIdentity';
import { Button } from '@/components/ui/button';

export type ReviewerQueueItem = Awaited<ReturnType<typeof getReviewerQueue>>['items'][number];

/** Presentation only: one deposit or withdrawal request with the requester's full identity. */
export function ReviewerQueueCard({ item: t, who, busy, onDecide }: {
  item: ReviewerQueueItem; who: WithdrawIdentity | undefined; busy: boolean; onDecide: (status: 'approved' | 'rejected') => void;
}) {
  const withdraw = t.type === 'withdraw';
  const tone = t.status === 'approved' ? 'text-chart-2' : t.status === 'rejected' ? 'text-destructive' : 'text-chart-3';
  return <article className="min-w-0 rounded-[20px] border border-border bg-card p-4 text-xs">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2"><b className="numeric text-xl">{money(Number(t.amount_usd))}</b><span className="text-muted-foreground">{dateTime(t.created_at)}</span></div>
    <p className="mt-1 text-sm text-muted-foreground">{withdraw ? 'Penarikan' : 'Deposit'}{Number(t.fee_usd) > 0 ? ` · Kirim bersih ${money(Number(t.net_usd))}` : ''} · <span className={tone}>{t.status === 'approved' ? 'Disetujui' : t.status === 'rejected' ? 'Ditolak' : 'Menunggu'}</span></p>
    <p className="mt-1 break-all font-mono text-muted-foreground">{t.tx_hash ?? t.address ?? '—'}{withdraw && t.network ? ` · ${t.network}` : ''}</p>
    {t.type === 'deposit' && t.status === 'pending' && t.tx_hash && !t.verified_at && <p className="mt-1 font-bold text-destructive">Blockchain: belum terbukti · tombol setuju akan mengecek blockchain dan ditolak bila dana tidak masuk.</p>}
    <WdIdentityCard who={who} showNetwork={false} fullDetails/>
    {t.status === 'pending' && t.own && withdraw && <p className="mt-3 rounded-lg border border-chart-3 p-2 text-sm text-chart-3">Penarikan akun Admin 2 · diproses Admin 2.</p>}
    {t.status === 'pending' && (t.own && !withdraw
      ? <p className="mt-3 text-sm text-muted-foreground">Deposit akun sendiri tidak dapat disetujui sendiri.</p>
      : <div className="mt-3 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => onDecide('approved')}><Check size={16}/>Approve</Button><Button variant="destructive" disabled={busy} onClick={() => onDecide('rejected')}><X size={16}/>Reject</Button></div>)}
  </article>;
}
