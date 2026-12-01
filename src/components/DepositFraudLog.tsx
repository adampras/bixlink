import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LockOpen, ShieldAlert } from 'lucide-react';
import { getDepositFraudAttempts, getManualDepositApproval, setManualDepositApproval } from '@/lib/admin-operations.functions';
import { Button } from '@/components/ui/button';
import { dateTime } from '@/lib/bixlink';

/** Owner 1 view of TxIDs the system refused before they could reach the review queue. */
export function DepositFraudLog() {
  const load = useServerFn(getDepositFraudAttempts);
  const q = useQuery({ queryKey: ['deposit-fraud-attempts'], queryFn: () => load(), refetchInterval: 60000 });
  const rows = q.data ?? [];
  return <section className="border-t border-destructive pt-4">
    <h2 className="mb-1 flex items-center gap-2 font-bold text-destructive"><ShieldAlert size={16}/>TxID mencurigakan · {rows.length}</h2>
    <p className="mb-2 text-[11px] text-muted-foreground">TxID di bawah ini ditolak otomatis dan tidak pernah masuk antrean deposit. Merah = meniru TxID member lain. Kuning = TxID tidak ada di blockchain.</p>
    <div className="space-y-2">
      {rows.map(r => <div key={r.id} className={`rounded-xl border bg-card p-3 text-xs ${r.kind === 'lookalike' ? 'border-destructive' : 'border-chart-3'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><b>@{r.username}{r.fullName ? ` · ${r.fullName}` : ''}</b><span className="text-muted-foreground">{dateTime(r.createdAt)}</span></div>
        <p className={`mt-1 font-bold ${r.kind === 'lookalike' ? 'text-destructive' : 'text-chart-3'}`}>{r.kind === 'lookalike' ? `Meniru TxID milik @${r.matchedUsername ?? 'member lain'}` : 'TxID tidak ada di blockchain'}</p>
        <p className="mt-1 break-all font-mono text-muted-foreground">{r.txHash}</p>
        {r.matchedHash && <p className="break-all font-mono text-muted-foreground">Asli: {r.matchedHash}</p>}
      </div>)}
      {q.isError && <p role="alert" className="text-sm text-destructive">Catatan belum dapat dimuat.</p>}
      {!q.isError && !rows.length && <p className="text-sm text-muted-foreground">Belum ada percobaan mencurigakan.</p>}
    </div>
  </section>;
}

/** Owner 1 switch: lock or open manual approval of reported deposits that carry no TxID. */
export function DepositApprovalLock() {
  const load = useServerFn(getManualDepositApproval); const save = useServerFn(setManualDepositApproval);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['deposit-manual-approval'], queryFn: () => load() });
  const m = useMutation({ mutationFn: (open: boolean) => save({ data: { open } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['deposit-manual-approval'] }) });
  const open = q.data?.open === true;
  return <section className="rounded-xl border border-border bg-card p-3 text-xs">
    <h2 className="font-bold">Persetujuan deposit tanpa TxID</h2>
    <p className="mt-1 text-muted-foreground">Terkunci: deposit hanya disetujui bila TxID sah terbukti di blockchain. Dibuka: Admin boleh menyetujui manual laporan "Saya sudah transfer" tanpa TxID.</p>
    <div className="mt-2 grid grid-cols-2 gap-2">
      <Button size="sm" variant={!open ? 'default' : 'outline'} aria-pressed={!open} disabled={m.isPending || !q.data} onClick={() => m.mutate(false)}><Lock/>Terkunci</Button>
      <Button size="sm" variant={open ? 'destructive' : 'outline'} aria-pressed={open} disabled={m.isPending || !q.data} onClick={() => { if (window.confirm('Buka persetujuan manual tanpa TxID?')) m.mutate(true); }}><LockOpen/>Dibuka</Button>
    </div>
    <p role="status" className={`mt-2 font-bold ${open ? 'text-destructive' : 'text-chart-2'}`}>{!q.data ? 'Memuat…' : open ? 'Posisi sekarang: DIBUKA' : 'Posisi sekarang: TERKUNCI — hanya TxID sah'}</p>
    {(m.isError || q.isError) && <p role="alert" className="mt-1 text-destructive">Saklar belum dapat dimuat atau disimpan.</p>}
  </section>;
}
