import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Banknote, Coins, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';

export type FiatRail = 'crypto' | 'fiat';

/** true/false once the server has answered for this member's network; undefined while loading. */
export function useFiatOpen(userId?: string | undefined) {
  const q = useQuery({ queryKey: ['fiat-gateway', userId], enabled: !!userId, staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_fiat_gateway_me');
    if (error) throw error;
    return Boolean((data as { open?: boolean } | null)?.open);
  } });
  return q.data;
}

export function FiatRailTabs({ rail, onChange }: { rail: FiatRail; onChange: (r: FiatRail) => void }) {
  return <div className="mt-3 grid grid-cols-2 gap-1 rounded-full border border-border p-1" role="group" aria-label="Jalur pembayaran">
    <Button size="sm" variant={rail === 'crypto' ? 'default' : 'ghost'} aria-pressed={rail === 'crypto'} className="rounded-full" onClick={() => onChange('crypto')}><Coins/> Kripto</Button>
    <Button size="sm" variant={rail === 'fiat' ? 'default' : 'ghost'} aria-pressed={rail === 'fiat'} className="rounded-full" onClick={() => onChange('fiat')}><Banknote/> Bank / QRIS</Button>
  </div>;
}

export function FiatRailPanel({ kind }: { kind: 'deposit' | 'withdraw' }) {
  const buy = kind === 'deposit';
  const steps = buy
    ? ['Pilih penjual dan jumlah BIX', 'Transfer rupiah ke rekening atau QRIS penjual dalam 15 menit', 'Penjual mengecek uang masuk, lalu BIX masuk ke saldo Anda']
    : ['Isi rekening atau QRIS Anda, lalu pasang jumlah BIX yang dijual', 'Pembeli mentransfer rupiah langsung ke rekening Anda', 'Cek mutasi bank, lalu lepas BIX ke pembeli'];
  return <div className="mt-4 grid gap-3">
    <p className="text-sm">{buy ? 'Beli BIX dengan rupiah langsung dari member lain lewat transfer bank atau QRIS.' : 'Jual BIX dan terima rupiah langsung ke rekening bank atau QRIS Anda.'}</p>
    <ol className="grid gap-2 text-xs text-muted-foreground">{steps.map((s, i) => <li key={s} className="flex gap-2 rounded-xl border border-border p-2"><b className="text-primary">{i + 1}</b><span>{s}</span></li>)}</ol>
    <p className="flex items-start gap-2 rounded-xl border border-chart-2/40 bg-chart-2/10 p-2 text-xs"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-chart-2"/>BIX penjual dikunci selama transaksi. Uang rupiah berpindah langsung antar rekening member, dan saldo USDT Anda tidak berubah di jalur ini.</p>
    <Button asChild className="w-full rounded-full"><Link to="/p2p" hash="p2p-fiat">{buy ? 'Buka meja Bank / QRIS · Beli BIX' : 'Buka meja Bank / QRIS · Jual BIX'}</Link></Button>
  </div>;
}
