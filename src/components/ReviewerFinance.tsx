import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getNetworkFinance } from '@/lib/admin-operations.functions';
import { money, number } from '@/lib/bixlink';

/** Ringkasan keuangan jaringan untuk Admin 2 (scope ditentukan server). */
export function ReviewerFinance() {
  const load = useServerFn(getNetworkFinance);
  const { data, isError } = useQuery({ queryKey: ['network-finance'], queryFn: () => load(), staleTime: 30_000 });
  if (isError) return <p className="mt-6 text-sm text-destructive">Ringkasan keuangan belum dapat dimuat.</p>;
  const f = data;
  const net = f ? Number(f.depositsApprovedUsd) - Number(f.withdrawsApprovedUsd) : 0;
  const cards: [string, string, string, string][] = f ? [
    ['Deposit masuk (disetujui)', money(Number(f.depositsApprovedUsd)), `Menunggu: ${money(Number(f.depositsPendingUsd))} · ${f.depositsPendingCount} transaksi`, 'text-chart-2'],
    ['Penarikan (disetujui)', money(Number(f.withdrawsApprovedUsd)), `Menunggu: ${money(Number(f.withdrawsPendingUsd))} · ${f.withdrawsPendingCount} transaksi`, 'text-chart-3'],
    ['Kas bersih jaringan', money(net), 'Deposit disetujui − penarikan disetujui', net >= 0 ? 'text-chart-2' : 'text-destructive'],
    ['Omzet staking aktif', money(Number(f.stakeRealUsd) + Number(f.stakeAssistedUsd)), `Riil ${money(Number(f.stakeRealUsd))} · Bantuan ${money(Number(f.stakeAssistedUsd))}`, 'text-foreground'],
  ] : [];
  return <section aria-label="Ringkasan keuangan jaringan" className="mt-6">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <h2 className="min-w-0 truncate font-display text-lg font-bold">Ringkasan Keuangan Jaringan</h2>
      {f && <span className="shrink-0 text-xs text-muted-foreground">{number(f.members)} member · {number(f.leaders)} leader</span>}
    </div>
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {f ? cards.map(([label, value, note, tone]) => <div key={label} className="min-w-0 rounded-[16px] border border-border bg-card p-3">
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
        <b className={`numeric block truncate text-xl ${tone}`}>{value}</b>
        <span className="block text-[11px] text-muted-foreground">{note}</span>
      </div>) : <p className="text-sm text-muted-foreground">Memuat ringkasan…</p>}
    </div>
    <p className="mt-2 text-[11px] text-muted-foreground">Panduan warna: <span className="text-chart-2">Hijau = Bebas/Lolos</span> · <span className="text-chart-3">Kuning = Terbatas/Menunggu</span> · <span className="text-destructive">Merah = Terkunci/Ditolak</span>. Staking bantuan bukan dana masuk riil.</p>
  </section>;
}
