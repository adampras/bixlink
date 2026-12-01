import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getWithdrawIdentities, type WithdrawIdentity } from '@/lib/admin-operations.functions';

export function useWdIdentities(ids: string[]) {
  const load = useServerFn(getWithdrawIdentities);
  const key = [...ids].sort();
  return useQuery({ queryKey: ['wd-identities', key], queryFn: () => load({ data: { ids: key } }), enabled: key.length > 0, staleTime: 30_000 });
}

const BADGE: Record<WithdrawIdentity['wdStatus'], [string, string]> = {
  free: ['Bebas WD', 'border-chart-2 text-chart-2'],
  limited: ['WD Terbatas', 'border-chart-3 text-chart-3'],
  locked: ['Terkunci', 'border-destructive text-destructive'],
};

export function WdIdentityCard({ who, showNetwork = true, fullDetails = false }: { who: WithdrawIdentity | undefined; showNetwork?: boolean; fullDetails?: boolean }) {
  if (!who) return <p className="mt-1 text-[11px] text-muted-foreground">Memuat identitas pemohon…</p>;
  const [label, tone] = BADGE[who.wdStatus];
  const leader = who.leaderStatus === 'approved' ? `${who.supportKind === 'loan' ? 'Leader Loan' : 'Leader Bersponsor'} · $${Number(who.virtualUsd).toLocaleString('en-US')}` : 'Member reguler';
  const fieldClass = fullDetails ? 'min-w-0 break-words [overflow-wrap:anywhere]' : 'min-w-0 truncate';
  return <div className={`mt-2 rounded-lg border border-border bg-background/40 p-2 ${fullDetails ? 'text-sm' : 'text-[11px]'}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      <div className="min-w-0"><b className={`block text-sm ${fieldClass}`}>{who.fullName || who.username || 'Tanpa nama'}</b>
        <span className={`block text-muted-foreground ${fieldClass}`}>@{who.username ?? '—'} · {who.code ?? '—'}</span></div>
      <span className={`shrink-0 rounded-full border px-2 py-0.5 font-bold ${tone}`}>{label}</span>
    </div>
    <dl className={`mt-1 grid grid-cols-1 gap-x-3 ${fullDetails ? 'gap-y-2' : 'gap-y-0.5 sm:grid-cols-2'}`}>
      <div className={fieldClass}><dt className="inline text-muted-foreground">Email: </dt><dd className="inline">{who.email ?? '—'}</dd></div>
      <div className={fieldClass}><dt className="inline text-muted-foreground">WA: </dt><dd className="inline">{who.whatsapp || '—'}</dd></div>
      <div className={fieldClass}><dt className="inline text-muted-foreground">Sponsor: </dt><dd className="inline">{who.sponsorUsername ? `@${who.sponsorUsername}` : '—'} {who.sponsorCode ? `(${who.sponsorCode})` : ''}</dd></div>
      {showNetwork && <div className={fieldClass}><dt className="inline text-muted-foreground">Jaringan: </dt><dd className="inline">{who.network}</dd></div>}
      <div className={fieldClass}><dt className="inline text-muted-foreground">Status: </dt><dd className="inline">{leader}</dd></div>
      <div className={fieldClass}><dt className="inline text-muted-foreground">Akses: </dt><dd className="inline capitalize">{who.ownerAccess}</dd></div>
    </dl>
    <p className="mt-1 text-muted-foreground">{who.wdNote}</p>
  </div>;
}
