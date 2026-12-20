import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { dateTime, money, number } from '@/lib/bixlink';
import { capPercent, type PassiveClaim } from '@/lib/cap-status';

type Row = { userId: string; username: string | null; fullName: string | null; code: string | null; activeUsd: number; claimedUsd: number; claimedUsdt: number; claimedBix: number; claims: number; lastClaimAt: string | null; capUsd: number; usedUsd: number; remainingUsd: number; capped: boolean; withdrawnUsd: number };
type Data = { totals: { members: number; claims: number; usd: number; usdt: number; bix: number }; rows: Row[] };
const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;

function History({ userId }: { userId: string }) {
  const q = useQuery({
    queryKey: ['reviewer-passive-history', userId],
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_reviewer_passive_history', { p_user: userId }); if (error) throw error; return (data ?? []) as unknown as PassiveClaim[]; },
  });
  if (q.isPending) return <p className="mt-2 text-muted-foreground">Memuat riwayat…</p>;
  if (q.isError) return <p role="alert" className="mt-2 text-destructive">Riwayat belum dapat dimuat.</p>;
  if (!q.data.length) return <p className="mt-2 text-muted-foreground">Belum ada klaim profit pasif.</p>;
  return <ul className="mt-2 max-h-64 divide-y divide-border/60 overflow-y-auto">{q.data.map(c => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
    <div className="min-w-0"><b className="block truncate">{c.pkg ?? '—'}{c.stakeUsd != null && ` · ${money(Number(c.stakeUsd))}`} · {c.source === 'real' ? 'Riil' : 'Bantuan'}</b><span className="block truncate text-muted-foreground">{dateTime(c.at)}</span></div>
    <div className="numeric text-right"><b className="block text-chart-2">+{money(Number(c.usd))}</b><span className="block text-muted-foreground">{money(Number(c.usdt))} + {bix(c.bix)}</span></div>
  </li>)}</ul>;
}

/** Profit pasif per member untuk Admin 1 (semua) dan Admin 2 (jaringannya); cakupan diputuskan server (bix_admin_scope_ids). */
export function ReviewerPassive() {
  const [input, setInput] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null);
  const { data, isFetching, isError } = useQuery({
    queryKey: ['reviewer-passive', q], staleTime: 30_000,
    queryFn: async () => { const { data: d, error } = await supabase.rpc('bix_reviewer_passive', { p_q: q, p_limit: 100 }); if (error) throw error; return d as unknown as Data; },
  });
  const t = data?.totals;
  return <section data-testid="reviewer-passive" aria-label="Profit pasif member" className="mt-6">
    <h2 className="font-display text-lg font-bold">Profit Pasif Member</h2>
    {isError && <p className="mt-3 text-sm text-destructive">Data profit pasif belum dapat dimuat.</p>}
    {t && <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
      <div className="min-w-0 rounded-[16px] border border-border bg-card p-3"><span className="block truncate text-xs text-muted-foreground">Total profit pasif diklaim</span><b className="numeric block truncate text-xl text-chart-2">{money(Number(t.usd))}</b><span className="block text-[11px] text-muted-foreground">{number(t.claims)} klaim · {number(t.members)} member</span></div>
      <div className="min-w-0 rounded-[16px] border border-border bg-card p-3"><span className="block truncate text-xs text-muted-foreground">Bagian USDT</span><b className="numeric block truncate text-xl">{money(Number(t.usdt))}</b><span className="block text-[11px] text-muted-foreground">Masuk dompet utama member</span></div>
      <div className="min-w-0 rounded-[16px] border border-border bg-card p-3"><span className="block truncate text-xs text-muted-foreground">Bagian BIX</span><b className="numeric block truncate text-xl text-chart-3">{bix(Number(t.bix))}</b><span className="block text-[11px] text-muted-foreground">Dibayar dari cadangan BIX</span></div>
    </div>}
    <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); setQ(input.trim()); }}>
      <input aria-label="Cari member profit pasif" value={input} onChange={e => setInput(e.target.value)} placeholder="Cari username, nama atau kode BIX" className="h-10 min-w-0 rounded-full border border-border bg-background px-4 text-sm"/>
      <button type="submit" className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border px-4 text-sm"><Search size={14}/>Cari</button>
    </form>
    <p className="mt-2 text-xs text-muted-foreground">{isFetching ? 'Memuat…' : `${data?.rows.length ?? 0} member (maks. 100, urut klaim terbesar)`}</p>
    <div className="mt-2 space-y-2">{(data?.rows ?? []).map(m => {
      const pct = capPercent(Number(m.usedUsd), Number(m.capUsd)); const shown = open === m.userId;
      const cap = !m.capped ? ['Tanpa capping', 'border-chart-2 text-chart-2'] : !(Number(m.capUsd) > 0) ? ['Tanpa paket aktif', 'border-border text-muted-foreground'] : pct >= 100 ? [`Capping ${pct.toFixed(0)}%`, 'border-destructive text-destructive'] : pct >= 70 ? [`Capping ${pct.toFixed(0)}%`, 'border-chart-3 text-chart-3'] : [`Capping ${pct.toFixed(0)}%`, 'border-chart-2 text-chart-2'];
      return <div key={m.userId} className="rounded-[16px] border border-border bg-card p-3 text-[11px]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
          <div className="min-w-0"><b className="block truncate text-sm">{m.fullName || m.username || 'Tanpa nama'}</b><span className="block truncate text-muted-foreground">@{m.username ?? '—'} · {m.code ?? '—'}</span></div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 font-bold ${cap[1]}`}>{cap[0]}</span>
        </div>
        <dl className="mt-1 grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-3">
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Profit pasif diklaim: </dt><dd className="numeric inline font-bold text-chart-2">{money(Number(m.claimedUsd))}</dd></div>
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">USDT + BIX: </dt><dd className="numeric inline">{money(Number(m.claimedUsdt))} + {bix(m.claimedBix)}</dd></div>
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Total WD disetujui: </dt><dd className="numeric inline text-chart-3">{money(Number(m.withdrawnUsd))}</dd></div>
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Paket aktif: </dt><dd className="numeric inline">{money(Number(m.activeUsd))}</dd></div>
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Diterima / batas: </dt><dd className="numeric inline">{money(Number(m.usedUsd))} / {m.capped && Number(m.capUsd) > 0 ? money(Number(m.capUsd)) : '—'}</dd></div>
          <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Sisa ke batas: </dt><dd className="numeric inline">{m.capped && Number(m.capUsd) > 0 ? money(Number(m.remainingUsd)) : '—'}</dd></div>
        </dl>
        <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : m.userId)} className="mt-2 inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 font-bold">Riwayat klaim · {m.claims}{m.lastClaimAt ? ` · terakhir ${dateTime(m.lastClaimAt)}` : ''}<ChevronDown size={12} className={shown ? 'rotate-180' : ''}/></button>
        {shown && <History userId={m.userId}/>}
      </div>; })}{data && !data.rows.length && <p className="text-sm text-muted-foreground">Belum ada member dengan paket aktif atau klaim profit pasif.</p>}</div>
  </section>;
}
