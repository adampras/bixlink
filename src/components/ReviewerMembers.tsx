import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Search } from 'lucide-react';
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
  const { data, isFetching, isError } = useQuery({ queryKey: ['network-members', q], queryFn: () => load({ data: { q } }), staleTime: 30_000 });
  return <section aria-label="Daftar member jaringan" className="mt-6">
    <h2 className="font-display text-lg font-bold">Daftar Member Jaringan</h2>
    <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); setQ(input.trim()); }}>
      <input aria-label="Cari member" value={input} onChange={e => setInput(e.target.value)} placeholder="Cari username, nama, kode BIX atau WhatsApp" className="h-10 min-w-0 rounded-full border border-border bg-background px-4 text-sm"/>
      <button type="submit" className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border px-4 text-sm"><Search size={14}/>Cari</button>
    </form>
    {isError && <p className="mt-3 text-sm text-destructive">Daftar member belum dapat dimuat.</p>}
    <p className="mt-2 text-xs text-muted-foreground">{isFetching ? 'Memuat…' : `${data?.length ?? 0} member ditampilkan (maks. 200 terbaru)`}</p>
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
  </section>;
}
