import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { money, number } from '@/lib/bixlink';

type Kind = 'buy' | 'stake' | 'sell' | 'transfer' | 'credit';
type Row = Record<string, string | number | boolean | null | undefined>;
type Summary = Record<'members' | 'supply' | 'sold' | 'left' | 'staked_bix' | 'staked_usd' | 'buy_count' | 'buy_usd' | 'ready_bix' | 'returned_bix' | 'swap_bought' | 'swap_sold' | 'sent_out' | 'received_in' | 'internal' | 'credited', number>;
const KINDS: [Kind, string][] = [['buy', 'Pembelian'], ['stake', 'Staking BIX'], ['sell', 'Penjualan / Penarikan'], ['transfer', 'Kiriman antar akun'], ['credit', 'Kredit masuk']];
const bix = (v: unknown) => `${number(Number(v ?? 0), { maximumFractionDigits: 4 })} BIX`;
const when = (v: unknown) => v ? new Date(String(v)).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const who = (name: unknown, code: unknown) => <><b className="block truncate">{String(name ?? '—')}</b><span className="numeric text-[11px] text-muted-foreground">{String(code ?? '')}</span></>;
const FLOW: Record<string, string> = { internal: 'Dalam jaringan', out: 'Keluar jaringan', in: 'Masuk dari luar' };
const SOURCE: Record<string, string> = { stake: 'Beli untuk staking', swap: 'Swap', buyback: 'Buyback developer' };

const COLS: Record<Kind, [string, (r: Row) => React.ReactNode][]> = {
  buy: [['Waktu', r => when(r['at'])], ['Member', r => who(r['username'], r['code'])], ['Jalur', r => SOURCE[String(r['source'])] ?? String(r['source'])], ['USDT dibayar', r => money(Number(r['usdt']))], ['BIX diterima', r => bix(r['bix'])], ['Harga', r => `$${number(Number(r['price']), { maximumFractionDigits: 6 })}`], ['Dana', r => r['real'] === null || r['real'] === undefined ? '—' : r['real'] ? 'Riil' : 'Non-deposit'], ['Status', r => String(r['status'])]],
  stake: [['Waktu', r => when(r['at'])], ['Member', r => who(r['username'], r['code'])], ['Paket', r => `${String(r['package'])} · ${String(r['days'])} hari`], ['Nilai paket', r => money(Number(r['usdt']))], ['BIX di-staking', r => bix(r['bix'])], ['Harga', r => `$${number(Number(r['price']), { maximumFractionDigits: 6 })}`], ['Dana', r => r['real'] ? 'Riil' : 'Non-deposit'], ['Status', r => String(r['status'])], ['BIX kembali', r => Number(r['returned_bix']) > 0 ? bix(r['returned_bix']) : '—']],
  sell: [['Waktu', r => when(r['at'])], ['Member', r => who(r['username'], r['code'])], ['Jalur', r => SOURCE[String(r['source'])] ?? String(r['source'])], ['BIX dijual', r => bix(r['bix'])], ['USDT diterima', r => money(Number(r['usdt']))], ['Harga', r => `$${number(Number(r['price']), { maximumFractionDigits: 6 })}`], ['Status', r => String(r['status'])]],
  transfer: [['Waktu', r => when(r['at'])], ['Pengirim', r => who(r['from_username'], r['from_code'])], ['Penerima', r => who(r['to_username'], r['to_code'])], ['Jumlah', r => bix(r['bix'])], ['Arah', r => FLOW[String(r['flow'])] ?? String(r['flow'])], ['Catatan', r => String(r['note'] ?? '—')], ['Status', r => String(r['status'])]],
  credit: [['Waktu', r => when(r['at'])], ['Member', r => who(r['username'], r['code'])], ['Jumlah', r => bix(r['bix'])], ['Sumber / keterangan', r => String(r['note'] ?? '—')], ['Dikirim oleh', r => String(r['by_username'] ?? 'Sistem')]],
};

/** BIX supply and BIX history of the Admin 2 network. The database scopes every row (bix_o2_desk_scope); nothing here can change a balance. */
export function ReviewerBixSupply() {
  const [kind, setKind] = useState<Kind>('buy'); const [draft, setDraft] = useState(''); const [q, setQ] = useState('');
  const sum = useQuery({ queryKey: ['o2-bix-summary'], staleTime: 30_000, retry: false, queryFn: async () => { const { data, error } = await supabase.rpc('bix_o2_bix_summary'); if (error) throw new Error(error.message); return data as unknown as Summary; } });
  const rows = useQuery({ queryKey: ['o2-bix-ledger', kind, q], staleTime: 15_000, retry: false, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_o2_bix_ledger', q ? { p_kind: kind, p_q: q, p_limit: 200 } : { p_kind: kind, p_limit: 200 });
    if (error) throw new Error(error.message);
    return (data as unknown as Row[] | null) ?? [];
  } });
  const s = sum.data;
  const pct = s && Number(s.supply) > 0 ? Math.min(100, Number(s.sold) / Number(s.supply) * 100) : 0;
  const cards: [string, string, string][] = s ? [
    ['Dibeli untuk staking', bix(s.sold), `${number(Number(s.buy_count))} pembelian · ${money(Number(s.buy_usd))}`],
    ['Sedang di-staking', bix(s.staked_bix), `Nilai paket ${money(Number(s.staked_usd))}`],
    ['Dibeli, belum di-staking', bix(s.ready_bix), `Kembali dari unstake ${bix(s.returned_bix)}`],
    ['Kiriman antar akun', bix(s.internal), `Masuk dari luar ${bix(s.received_in)} · keluar ${bix(s.sent_out)}`],
    ['Kredit BIX masuk', bix(s.credited), 'Profit, bonus, promo dan kiriman admin'],
    ['Swap lama & penjualan', bix(s.swap_bought), `Dijual / buyback ${bix(s.swap_sold)}`],
  ] : [];
  const cols = COLS[kind];
  return <section data-testid="o2-bix-supply" aria-label="Suplai dan riwayat BIX jaringan" className="mt-6">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <h2 className="min-w-0 truncate font-display text-lg font-bold">Suplai BIX Jaringan Admin 2</h2>
      {s && <span className="shrink-0 text-xs text-muted-foreground">{number(Number(s.members))} akun</span>}
    </div>
    {sum.isError ? <p className="mt-3 text-sm text-destructive">Ringkasan BIX belum dapat dimuat.</p> : !s ? <p className="mt-3 text-sm text-muted-foreground">Memuat ringkasan…</p> : <>
      <div className="mt-3 rounded-[16px] border border-chart-3/40 bg-card p-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          {([['Suplai', s.supply, 'text-foreground'], ['Terjual', s.sold, 'text-chart-3'], ['Sisa', s.left, 'text-chart-2']] as const).map(([label, value, tone]) => <div key={label} className="min-w-0"><span className="block text-[11px] text-muted-foreground">{label}</span><b className={`numeric block truncate text-base sm:text-xl ${tone}`}>{number(Number(value), { maximumFractionDigits: 2 })}</b><span className="text-[10px] text-muted-foreground">BIX</span></div>)}
        </div>
        <div role="progressbar" aria-label="Suplai BIX terjual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><i className="block h-full rounded-full bg-chart-3" style={{ width: `${pct}%` }}/></div>
        <p className="mt-1 text-[11px] text-muted-foreground">Setiap pembelian BIX untuk staking di jaringan ini mengurangi suplai. Angka suplai diatur Admin 1.</p>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{cards.map(([label, value, note]) => <div key={label} className="min-w-0 rounded-[16px] border border-border bg-card p-3">
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
        <b className="numeric block truncate text-lg">{value}</b>
        <span className="block text-[11px] text-muted-foreground">{note}</span>
      </div>)}</div>
    </>}
    <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Riwayat BIX">{KINDS.map(([k, label]) => <Button key={k} size="sm" role="tab" aria-selected={kind === k} variant={kind === k ? 'default' : 'outline'} className="rounded-full" onClick={() => setKind(k)}>{label}</Button>)}</div>
    <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); setQ(draft.trim()); }}>
      <input className="form-input w-full" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Cari username atau kode BIX" aria-label="Cari riwayat BIX"/>
      <Button type="submit" variant="outline" className="shrink-0 gap-2"><Search size={15}/>Cari</Button>
    </form>
    {rows.isError ? <p className="mt-3 text-sm text-destructive">Riwayat belum dapat dimuat.</p> : rows.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Memuat riwayat…</p>
      : !rows.data?.length ? <p className="mt-3 text-sm text-muted-foreground">Belum ada catatan.</p>
      : <div className="mt-3 overflow-x-auto rounded-[16px] border border-border"><table className="w-full min-w-[760px] text-left text-xs">
        <thead className="bg-muted/40 text-[11px] uppercase text-muted-foreground"><tr>{cols.map(([h]) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}</tr></thead>
        <tbody>{rows.data.map((r, i) => <tr key={String(r['id'] ?? i)} className="border-t border-border/60 align-top">{cols.map(([h, cell]) => <td key={h} className="numeric max-w-[220px] px-3 py-2">{cell(r)}</td>)}</tr>)}</tbody>
      </table></div>}
    <p className="mt-2 text-[11px] text-muted-foreground">Menampilkan hingga 200 catatan terbaru per jenis. "Dana riil" = BIX dibeli dari deposit terverifikasi. BIX adalah catatan ledger internal, bukan token on-chain.</p>
  </section>;
}
