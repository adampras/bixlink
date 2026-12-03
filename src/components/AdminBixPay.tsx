import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { getAdminTransfers, reverseTransfer } from '@/lib/bixlink.functions';
import { Undo2 } from 'lucide-react';
import { dateTime, number } from '@/lib/bixlink';

export function AdminBixPay({ onMessage }: { onMessage: (m: string) => void }) {
  const list = useServerFn(getAdminTransfers); const reverse = useServerFn(reverseTransfer);
  const { data = [], refetch } = useQuery({ queryKey: ['admin-transfers'], queryFn: () => list() });
  return <div className="mt-8 space-y-4">
    <h3 className="font-display text-lg font-black">BIX PAY transactions</h3>
    <div className="space-y-2">{data.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4 text-xs"><div><b className="text-sm">{t.sender_code} → {t.recipient_code}</b><div className="text-muted-foreground">{dateTime(t.created_at)}{t.note ? ` · ${t.note}` : ''}</div></div><div className="flex items-center gap-3"><div className="text-right"><b className="numeric text-chart-3">{number(Number(t.amount_bix), { maximumFractionDigits: 8 })} BIX</b><div className="capitalize">{t.status}</div></div>{t.status === 'completed' && <Button size="sm" variant="destructive" className="rounded-full" onClick={async () => { if (!confirm('Reverse this payment?')) return; try { await reverse({ data: { id: t.id } }); await refetch(); onMessage('Payment reversed.'); } catch { onMessage('Could not reverse payment.'); } }}><Undo2/> Reverse</Button>}</div></div>)}{!data.length && <p className="text-sm text-muted-foreground">No BIX PAY transactions yet.</p>}</div>
  </div>;
}
