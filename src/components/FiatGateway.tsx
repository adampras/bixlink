import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Banknote, Coins, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { readFiatRules, type FiatRules } from '@/lib/fiat-gateway';

export type FiatRail = 'crypto' | 'fiat';

export type FiatMe = FiatRules & { open: boolean; merchant: { status: string; collateral_bix: number; note: string | null } | null };

/** The member's Bank/QRIS state from the server: lane open, merchant rules and own merchant status; undefined while loading. */
export function useFiatGateway(userId?: string | undefined) {
  const q = useQuery({ queryKey: ['fiat-gateway', userId], enabled: !!userId, staleTime: 60_000, queryFn: async (): Promise<FiatMe> => {
    const { data, error } = await supabase.rpc('bix_fiat_gateway_me');
    if (error) throw error;
    const v = (data ?? {}) as { open?: boolean; merchant?: FiatMe['merchant'] };
    return { ...readFiatRules(v), open: Boolean(v.open), merchant: v.merchant ?? null };
  } });
  return q.data;
}
/** true/false once the server has answered for this member's network; undefined while loading. */
export const useFiatOpen = (userId?: string | undefined) => useFiatGateway(userId)?.open;

export function FiatRailTabs({ rail, onChange }: { rail: FiatRail; onChange: (r: FiatRail) => void }) {
  return <div className="mt-3 grid grid-cols-2 gap-1 rounded-full border border-border p-1" role="group" aria-label="Jalur pembayaran">
    <Button size="sm" variant={rail === 'crypto' ? 'default' : 'ghost'} aria-pressed={rail === 'crypto'} className="rounded-full" onClick={() => onChange('crypto')}><Coins/> Kripto</Button>
    <Button size="sm" variant={rail === 'fiat' ? 'default' : 'ghost'} aria-pressed={rail === 'fiat'} className="rounded-full" onClick={() => onChange('fiat')}><Banknote/> Bank / QRIS</Button>
  </div>;
}

export function FiatRailPanel({ kind }: { kind: 'deposit' | 'withdraw' }) {
  const buy = kind === 'deposit';
  const steps = buy
    ? ['Pilih USDT atau BIX, mata uang, lalu penjual', 'Transfer ke rekening atau QR penjual dalam 15 menit', 'Penjual mengecek uang masuk, lalu USDT atau BIX masuk ke saldo Anda']
    : ['Isi rekening atau QR Anda, lalu pilih Merchant Resmi yang membeli atau pasang iklan sendiri', 'Pembeli mentransfer langsung ke rekening Anda dalam 15 menit', 'Cek mutasi bank, lalu lepas aset ke pembeli'];
  return <div className="mt-4 grid gap-3">
    <p className="text-sm">{buy ? 'Beli USDT dari Merchant Resmi atau BIX dari member dengan mata uang lokal (IDR, MYR, SGD, CNY, INR, AED, ZAR) lewat transfer bank atau QR.' : 'Jual USDT ke Merchant Resmi atau BIX ke member, dan terima mata uang lokal langsung ke rekening bank atau QR Anda.'}</p>
    <ol className="grid gap-2 text-xs text-muted-foreground">{steps.map((s, i) => <li key={s} className="flex gap-2 rounded-xl border border-border p-2"><b className="text-primary">{i + 1}</b><span>{s}</span></li>)}</ol>
    <p className="flex items-start gap-2 rounded-xl border border-chart-2/40 bg-chart-2/10 p-2 text-xs"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-chart-2"/>Aset penjual dikunci selama transaksi. Uang berpindah langsung antar rekening, tidak lewat rekening perusahaan. USDT hanya lewat Merchant Resmi.</p>
    <Button asChild className="w-full rounded-full"><Link to="/p2p" hash="p2p-fiat">{buy ? 'Buka meja Bank / QRIS · Beli' : 'Buka meja Bank / QRIS · Jual'}</Link></Button>
  </div>;
}
