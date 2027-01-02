import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowDownLeft, ArrowUpRight, Clock, HandCoins, Hourglass, Landmark, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import { getNetworkFinance } from '@/lib/admin-operations.functions';
import { money, number } from '@/lib/bixlink';

type Card = { tone: string; icon: LucideIcon; label: string; value: string; note: string };
const n = (v: unknown) => Number(v) || 0;

/** Ringkasan keuangan jaringan (scope ditentukan server): satu warna solid per jenis angka supaya masuk, keluar dan menunggu langsung terbaca. */
export function ReviewerFinance() {
  const load = useServerFn(getNetworkFinance);
  const { data: f, isError } = useQuery({ queryKey: ['network-finance'], queryFn: () => load(), staleTime: 30_000 });
  if (isError) return <p className="mt-6 text-sm text-destructive">Ringkasan keuangan belum dapat dimuat.</p>;
  const inUsd = f ? n(f.depositsApprovedUsd) + n(f.qrisApprovedUsd) : 0;
  const outUsd = f ? n(f.withdrawsApprovedUsd) : 0;
  const groups: [string, Card[]][] = f ? [
    ['Aliran Dana', [
      { tone: 'in', icon: ArrowDownLeft, label: 'Omset masuk (deposit)', value: money(inUsd), note: `Kripto ${money(n(f.depositsApprovedUsd))} · QRIS ${money(n(f.qrisApprovedUsd))} · ${number(n(f.depositsApprovedCount) + n(f.qrisApprovedCount))} transaksi` },
      { tone: 'out', icon: ArrowUpRight, label: 'Dana keluar (sudah di-WD)', value: money(outUsd), note: `${number(n(f.withdrawsApprovedCount))} transaksi · diterima member ${money(n(f.withdrawsPaidUsd))}` },
      { tone: 'net', icon: Landmark, label: 'Kas bersih jaringan', value: money(inUsd - outUsd), note: 'Omset masuk − dana keluar' },
      { tone: 'idr', icon: HandCoins, label: 'WD rupiah ke rekening', value: money(n(f.idrWithdrawsApprovedUsd)), note: 'Bagian dari dana keluar' },
    ]],
    ['Omset Staking Aktif', [
      { tone: 'stake', icon: ShieldCheck, label: 'Staking riil', value: money(n(f.stakeRealUsd)), note: 'Dari dana masuk riil' },
      { tone: 'loan', icon: HandCoins, label: 'Staking pinjaman / bantuan', value: money(n(f.stakeAssistedUsd)), note: 'Bukan dana masuk riil' },
    ]],
    ['Menunggu & Tim', [
      { tone: 'wait-in', icon: Clock, label: 'Deposit menunggu', value: money(n(f.depositsPendingUsd) + n(f.qrisPendingUsd)), note: `${number(n(f.depositsPendingCount))} kripto · ${number(n(f.qrisPendingCount))} QRIS` },
      { tone: 'wait-out', icon: Hourglass, label: 'WD menunggu', value: money(n(f.withdrawsPendingUsd)), note: `${number(n(f.withdrawsPendingCount))} transaksi · ${number(n(f.withdrawsRejectedCount))} pernah ditolak` },
      { tone: 'team', icon: Users, label: 'Member jaringan', value: number(n(f.members)), note: `${number(n(f.leaders))} leader disetujui` },
    ]],
  ] : [];
  return <section aria-label="Ringkasan keuangan jaringan" className="mt-6" data-testid="finance-cards">
    <h2 className="font-display text-lg font-bold">Ringkasan Keuangan Jaringan</h2>
    {!f && <p className="mt-3 text-sm text-muted-foreground">Memuat ringkasan…</p>}
    {groups.map(([title, cards]) => <div key={title} className="mt-4">
      <h3 className="text-[11px] font-black uppercase tracking-widest text-muted-foreground">{title}</h3>
      <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map(c => <div key={c.label} data-tone={c.tone} className="fin-card min-w-0">
          <span className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-1"><span className="min-w-0 text-[11px] font-bold leading-4">{c.label}</span><c.icon size={16} className="shrink-0" aria-hidden/></span>
          <b className="numeric mt-1 block truncate text-lg leading-6">{c.value}</b>
          <span className="mt-1 block text-[10px] leading-4">{c.note}</span>
        </div>)}
      </div>
    </div>)}
  </section>;
}
