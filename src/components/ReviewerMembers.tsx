import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Archive, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { getNetworkMembers, type NetworkMember } from '@/lib/admin-operations.functions';
import { MEMBER_KIND_LABEL, type MemberFilter, type MemberKind } from '@/lib/admin-operations';
import { date, money } from '@/lib/bixlink';

const FILTERS: [MemberFilter, string][] = [['all', 'Semua'], ['real', 'Deposit Riil'], ['loan', 'Pinjaman'], ['mixed', 'Riil + Pinjaman'], ['none', 'Belum Ada Dana'], ['archived', 'Arsip']];
const KIND_TONE: Record<MemberKind, string> = {
  real: 'border-chart-2 bg-chart-2/15 text-chart-2', loan: 'border-chart-3 bg-chart-3/15 text-chart-3',
  mixed: 'border-primary bg-primary/15 text-primary', none: 'border-border text-muted-foreground',
};
const KIND_EDGE: Record<MemberKind, string> = { real: 'border-l-chart-2', loan: 'border-l-chart-3', mixed: 'border-l-primary', none: 'border-l-border' };

const statusOf = (m: NetworkMember): string => {
  if (m.ownerAccess === 'closed') return 'Terkunci';
  if (m.leaderStatus === 'approved') return m.supportKind === 'loan' ? 'Akun Loan' : 'Leader Bersponsor';
  return 'Member Reguler';
};

/** Member list of the network the server scopes to this admin: real deposit vs loan at a glance, plus archive/restore for loan-only accounts. */
export function ReviewerMembers() {
  const load = useServerFn(getNetworkMembers);
  const qc = useQueryClient();
  const [input, setInput] = useState(''); const [q, setQ] = useState('');
  const [kind, setKind] = useState<MemberFilter>('all');
  const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState('');
  const normalize = (raw: string) => raw.trim().replace(/^@+/, '');
  useEffect(() => {
    const next = normalize(input);
    if (next === q) return;
    const timer = window.setTimeout(() => setQ(next), 250);
    return () => window.clearTimeout(timer);
  }, [input, q]);
  const { data, isFetching, isError } = useQuery({ queryKey: ['network-members', q, kind], queryFn: () => load({ data: { q, kind } }), staleTime: 30_000 });
  const rows = data?.rows ?? []; const counts = data?.counts;
  const setArchive = async (m: NetworkMember, on: boolean) => {
    if (busy) return;
    setBusy(m.userId); setMsg('');
    try {
      const { error } = await supabase.rpc('bix_member_archive_set', { p_user: m.userId, p_on: on });
      if (error) throw new Error(error.message);
      setMsg(on ? `@${m.username ?? m.code ?? 'member'} dinonaktifkan dan masuk Arsip.` : `@${m.username ?? m.code ?? 'member'} dipulihkan.`);
      setConfirm('');
      await qc.invalidateQueries({ queryKey: ['network-members'] });
    } catch (e) { setMsg(e instanceof Error && e.message ? e.message : 'Gagal disimpan.'); }
    finally { setBusy(''); }
  };
  return <section aria-label="Daftar member jaringan" className="mt-6">
    <h2 className="font-display text-lg font-bold">Daftar Member</h2>
    <p className="mt-1 text-xs text-muted-foreground">Hijau = dana riil (deposit terverifikasi). Kuning = pinjaman. Ungu = keduanya.</p>
    <form className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={e => { e.preventDefault(); setQ(normalize(input)); }}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-full border border-border bg-background px-3 focus-within:border-primary">
        <Search size={15} className="shrink-0 text-primary"/>
        <input aria-label="Pencarian cepat ID atau username" value={input} onChange={e => setInput(e.target.value)} placeholder="Cari cepat ID BIX, @username, nama atau WA…" className="h-10 min-w-0 bg-transparent text-sm outline-none"/>
        {input ? <button type="button" aria-label="Hapus pencarian" onClick={() => { setInput(''); setQ(''); }} className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X size={14}/></button> : null}
      </div>
      <button type="submit" className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border px-4 text-sm"><Search size={14}/>Cari</button>
    </form>
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Jenis dana member">{FILTERS.map(([value, label]) => <Button key={value} size="sm" variant={kind === value ? 'default' : 'outline'} aria-pressed={kind === value} className="h-auto min-h-8 rounded-full" onClick={() => { setKind(value); setConfirm(''); }}>{label}{counts ? ` (${counts[value] ?? 0})` : ''}</Button>)}</div>
    {isError && <p className="mt-3 text-sm text-destructive">Daftar member belum dapat dimuat.</p>}
    {msg && <p role="status" className="mt-2 text-xs">{msg}</p>}
    <p className="mt-2 text-xs text-muted-foreground">{isFetching ? 'Memuat…' : q ? `${rows.length} hasil untuk "${q}"` : `${rows.length} member ditampilkan (maks. 200 terbaru)`}</p>
    <div className="mt-2 space-y-2">{rows.map(m => <article key={m.userId} data-kind={m.kind} className={`rounded-[16px] border border-l-4 border-border bg-card p-3 text-[11px] ${KIND_EDGE[m.kind]}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0"><b className="block truncate text-sm">{m.fullName || m.username || 'Tanpa nama'}</b><span className="block truncate text-muted-foreground">@{m.username ?? '—'} · {m.code ?? '—'} · {statusOf(m)}</span></div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 font-black ${KIND_TONE[m.kind]}`}>{m.archived ? 'Arsip · ' : ''}{MEMBER_KIND_LABEL[m.kind]}</span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-xl border border-chart-2/40 bg-chart-2/10 p-2"><dt className="text-muted-foreground">Deposit riil</dt><dd className="numeric truncate text-sm font-black text-chart-2">{money(Number(m.realDepositUsd))}</dd><dd className="truncate text-muted-foreground">{m.depositCount > 0 ? `${m.depositCount}× · terakhir ${m.lastDepositAt ? date(m.lastDepositAt) : '—'}` : 'Belum ada deposit'}</dd></div>
        <div className="min-w-0 rounded-xl border border-chart-3/40 bg-chart-3/10 p-2"><dt className="text-muted-foreground">Pinjaman</dt><dd className="numeric truncate text-sm font-black text-chart-3">{money(Number(m.loanUsd))}</dd><dd className="truncate text-muted-foreground">{Number(m.loanUsd) > 0 ? 'Akun pinjaman aktif' : 'Tidak ada pinjaman'}</dd></div>
      </dl>
      <dl className="mt-2 grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-3">
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Staking riil: </dt><dd className="inline text-chart-2">{money(Number(m.realStakeUsd))}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Staking pinjaman: </dt><dd className="inline text-chart-3">{money(Number(m.assistedStakeUsd))}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Direct: </dt><dd className="inline">{m.directCount}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">WA: </dt><dd className="inline">{m.whatsapp || '—'}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Bergabung: </dt><dd className="inline">{m.joinedAt ? date(m.joinedAt) : '—'}</dd></div>
        <div className="min-w-0 truncate"><dt className="inline text-muted-foreground">Sponsor: </dt><dd className="inline">{m.sponsorUsername ? `@${m.sponsorUsername}` : '—'}</dd></div>
      </dl>
      {m.archived
        ? <div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-muted-foreground">Diarsipkan {m.archivedAt ? date(m.archivedAt) : ''} · akun tidak bisa dipakai.</span><Button size="sm" variant="outline" className="rounded-full" disabled={!!busy} onClick={() => void setArchive(m, false)}><RotateCcw size={14}/> Pulihkan</Button></div>
        : m.kind === 'loan' && (confirm === m.userId
          ? <div className="mt-2 flex flex-wrap items-center gap-2"><span>Nonaktifkan akun ini? Riwayat tetap tersimpan dan bisa dipulihkan.</span><Button size="sm" variant="destructive" className="rounded-full" disabled={!!busy} onClick={() => void setArchive(m, true)}>Ya, arsipkan</Button><Button size="sm" variant="ghost" className="rounded-full" disabled={!!busy} onClick={() => setConfirm('')}>Batal</Button></div>
          : <Button size="sm" variant="outline" className="mt-2 rounded-full" onClick={() => setConfirm(m.userId)}><Archive size={14}/> Nonaktifkan & arsipkan</Button>)}
    </article>)}</div>
    {!isFetching && data && rows.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{q ? `Member dengan ID atau username "${q}" tidak ditemukan.` : kind === 'archived' ? 'Arsip kosong.' : 'Belum ada member pada jenis ini.'}</p>}
  </section>;
}
