import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Banknote, Coins, QrCode, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { FIAT_CUR_KEY, FIAT_PRESET_KEY, FIAT_QR_COUNTRIES, fiatCountryOpen, fiatCurrency, readFiatClosed, readFiatRules, type FiatRules } from '@/lib/fiat-gateway';
import { useMember } from '@/lib/useMember';

export type FiatRail = 'crypto' | 'fiat' | 'qris' | 'idr';

export type FiatMe = FiatRules & { open: boolean; closed: string[]; merchant: { status: string; collateral_bix: number; note: string | null } | null };

/** The member's Bank/QRIS state from the server: lane open, merchant rules and own merchant status; undefined while loading. */
export function useFiatGateway(userId?: string | undefined) {
  const q = useQuery({ queryKey: ['fiat-gateway', userId], enabled: !!userId, staleTime: 60_000, queryFn: async (): Promise<FiatMe> => {
    const { data, error } = await supabase.rpc('bix_fiat_gateway_me');
    if (error) throw error;
    const v = (data ?? {}) as { open?: boolean; merchant?: FiatMe['merchant'] };
    return { ...readFiatRules(v), open: Boolean(v.open), closed: readFiatClosed(v), merchant: v.merchant ?? null };
  } });
  return q.data;
}
/** true/false once the server has answered for this member's network; undefined while loading. */
export const useFiatOpen = (userId?: string | undefined) => useFiatGateway(userId)?.open;

export function FiatRailTabs({ rail, onChange, fiat = true, qris = false, idr = false }: { rail: FiatRail; onChange: (r: FiatRail) => void; fiat?: boolean; qris?: boolean; idr?: boolean }) {
  return <div className={`mt-3 grid gap-1 rounded-2xl border border-border p-1 ${1 + Number(fiat) + Number(qris) + Number(idr) === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="group" aria-label="Jalur pembayaran">
    <Button size="sm" variant={rail === 'crypto' ? 'default' : 'ghost'} aria-pressed={rail === 'crypto'} className="h-auto min-h-9 whitespace-normal rounded-full" onClick={() => onChange('crypto')}><Coins/> Kripto</Button>
    {qris && <Button size="sm" variant={rail === 'qris' ? 'default' : 'ghost'} aria-pressed={rail === 'qris'} className="h-auto min-h-9 whitespace-normal rounded-full" onClick={() => onChange('qris')}><QrCode/> QRIS</Button>}
    {idr && <Button size="sm" variant={rail === 'idr' ? 'default' : 'ghost'} aria-pressed={rail === 'idr'} className="h-auto min-h-9 whitespace-normal rounded-full" onClick={() => onChange('idr')}><Banknote/> Rupiah</Button>}
    {fiat && <Button size="sm" variant={rail === 'fiat' ? 'default' : 'ghost'} aria-pressed={rail === 'fiat'} className="h-auto min-h-9 whitespace-normal rounded-full" onClick={() => onChange('fiat')}><Banknote/> QR 5 Negara</Button>}
  </div>;
}

/** Wallet → Deposit/Withdraw by local QR: pick one of five countries, then continue at the Official Merchant desk with that currency and USDT preselected. */
export function FiatRailPanel({ kind }: { kind: 'deposit' | 'withdraw' }) {
  const { user } = useMember();
  const gw = useFiatGateway(user?.id);
  const closed = gw?.closed ?? [];
  const buy = kind === 'deposit';
  const open = FIAT_QR_COUNTRIES.filter(c => fiatCountryOpen(closed, c.code));
  const [pick, setPick] = useState('');
  const code = open.some(c => c.code === pick) ? pick : open[0]?.code ?? '';
  const cur = code ? fiatCurrency(code) : null;
  const steps = buy
    ? ['Pilih negara', 'Pilih Merchant Resmi dan isi nominal', `Scan ${cur?.qr ?? 'QR'} dan bayar dalam 15 menit`, 'Merchant mengecek uang masuk, USDT masuk ke saldo']
    : ['Pilih negara', 'Isi rekening atau QR Anda, pilih Merchant Resmi', 'USDT dikunci, merchant membayar dalam 15 menit', 'Cek mutasi bank, lalu lepas USDT'];
  const handOver = () => { try { localStorage.setItem(FIAT_CUR_KEY, code); localStorage.setItem(FIAT_PRESET_KEY, buy ? 'buy' : 'sell'); } catch { /* storage blocked: the desk opens on its default */ } };
  return <div className="mt-4 grid gap-3" data-testid="fiat-qr-flow">
    <p className="text-sm font-bold">{buy ? 'Deposit dengan QR mata uang lokal' : 'Tarik ke rekening atau QR mata uang lokal'}</p>
    <div role="group" aria-label="Negara" className="grid grid-cols-2 gap-2">
      {FIAT_QR_COUNTRIES.map(c => { const on = fiatCountryOpen(closed, c.code); const f = fiatCurrency(c.code); return <button key={c.code} type="button" disabled={!on} aria-pressed={code === c.code} onClick={() => setPick(c.code)}
        className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-2xl border p-2 text-left disabled:opacity-50 ${code === c.code ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}>
        <span aria-hidden="true" className="text-2xl leading-none">{c.flag}</span>
        <span className="min-w-0"><b className="block truncate text-sm">{c.country} · {c.code}</b><small className="block truncate text-[11px] text-muted-foreground">{f.qr}</small><small className={`text-[10px] font-black ${on ? 'text-chart-2' : 'text-chart-3'}`}>{on ? 'BUKA' : 'TUTUP'}</small></span>
      </button>; })}
    </div>
    {!open.length ? <p role="status" className="rounded-xl border border-chart-3/40 bg-chart-3/10 p-2 text-xs">Semua negara sedang ditutup untuk jaringan Anda.</p> : <>
      <ol className="grid gap-1.5 text-xs text-muted-foreground">{steps.map((s, i) => <li key={s} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-border p-2"><b className="grid size-5 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">{i + 1}</b><span>{s}</span></li>)}</ol>
      <p className="flex items-start gap-2 rounded-xl border border-chart-2/40 bg-chart-2/10 p-2 text-xs"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-chart-2"/>{buy ? 'USDT merchant dikunci sampai pembayaran Anda dicek. Uang berpindah langsung ke rekening merchant, tidak lewat rekening perusahaan.' : 'Hanya USDT yang bisa ditarik yang boleh dijual. USDT Anda dikunci dan baru berpindah setelah Anda menekan lepas.'}</p>
      <Button asChild className="w-full rounded-full"><Link to="/p2p" hash="p2p-fiat" onClick={handOver}><QrCode/> {buy ? `Lanjut deposit ${code}` : `Lanjut tarik ${code}`}</Link></Button>
    </>}
  </div>;
}
