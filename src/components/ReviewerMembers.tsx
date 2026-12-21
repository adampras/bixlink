import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Search, X } from 'lucide-react';
import { getNetworkMembers, type NetworkMember } from '@/lib/admin-operations.functions';
import { date, money } from '@/lib/bixlink';

const statusOf = (m: NetworkMember): [string, string] => {
  if (m.ownerAccess === 'closed') return ['Terkunci', 'border-destructive text-destructive'];
  if (m.leaderStatus === 'approved') return [`${m.supportKind === 'loan' ? 'Akun Loan' : 'Leader Bersponsor'} · ${money(Number(m.virtualUsd), { maximumFractionDigits: 0, minimumFractionDigits: 0 })}`, 'border-chart-3 text-chart-3'];
  return ['Member Reguler', 'border-chart-2 text-chart-2'];
};

/** Daftar member jaringan (Admin 2: downline sendiri; scope dari server). */
export function ReviewerMembers() {
  const load = useServerFn(getNetworkMembers);
  const [input, setInput] = useState(''); const [q, setQ] = useState('');
  const normalize = (raw: string) => raw.trim().replace(/^@+/, '');
  useEffect(() => {
    const next = normalize(input);
    if (next === q) return;
    const timer = window.setTimeout(() => setQ(next), 250);
    return () => window.clearTimeout(timer);
  }, [input, q]);
  const { data, isFetching, isError } = useQuery({ queryKey: ['network-members', q], queryFn: () => load({ data: { q } }), staleTime: 30_000 });
  return <section aria-label="Daftar member jaringan" className="mt-6">
    <h2 className="font-display text-lg font-bold">Daftar Member Jaringan</h2>
    <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); setQ(normalize(input)); }}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-full border border-border bg-background px-3 focus-within:border-primary">
        <Search size={15} className="shrink-0 text-primary"/>
        <input aria-label="Pencarian cepat ID atau username" value={input} onChange={e => setInput(e.target.value)} placeholder="Cari cepat ID BIX, @username, nama atau WA…" className="h-10 min-w-0 bg-transparent text-sm outline-none"/>
        {input ? <button type="button" aria-label="Hapus pencarian" onClick={() => { setInput(''); setQ(''); }} className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X size={14}/></button> : null}
      </div>
      <button type="submit" className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border px-4 text-sm"><Search size={14}/>Cari</button>
    </form>
    {isError && <p className="mt-3 text-sm text-destructive">Daftar member belum dapat dimuat.</p>}
    <p className="mt-2 text-xs text-muted-foreground">{isFetching ? 'Mencari…' : q ? `${data?.length ?? 0} hasil untuk "${q}"` : `${data?.length ?? 0} member ditampilkan (maks. 200 terbaru)`}</p>
    <div className="mt-2 space-y-2">{(data ?? []).map(m => { const [label, tone] = statusOf(m); return <div key={m.userId} className="rounded-[16px] border border-border bg-card p-3 text-[11px]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0"><b className="block truncate text-sm">{m.fullName || m.username || 'Tanpa nama'}</b><span className="block truncate text-muted-foreground">@{m.username ?? '—'} · {m.code ?? '—'}</span></div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 font-bold ${tone}`}>{label}</span>
      </div>
      <dl className="mt-1 grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-3">
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">WA: </dt><dd className="inline">{m.whatsapp || '—'}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Bergabung: </dt><dd className="inline">{m.joinedAt ? date(m.joinedAt) : '—'}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Sponsor: </dt><dd className="inline">{m.sponsorUsername ? `@${m.sponsorUsername}` : '—'}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Staking riil: </dt><dd className="inline text-chart-2">{money(Number(m.realStakeUsd))}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Staking bantuan: </dt><dd className="inline text-chart-3">{money(Number(m.assistedStakeUsd))}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Direct: </dt><dd className="inline">{m.directCount}</dd></div>
      </dl>
    </div>; })}</div>
    {!isFetching && data && data.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{q ? `Member dengan ID atau username "${q}" tidak ditemukan.` : 'Belum ada member di jaringan.'}</p>}
  </section>;
}
