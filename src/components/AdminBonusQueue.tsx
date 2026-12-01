import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { archiveBonusQueue, getBonusQueueStats, restoreBonusQueue } from '@/lib/admin-operations.functions';
import { money } from '@/lib/bixlink';

const AGES = [30, 14, 7] as const;

/** Owner 1: archive expired held assistance bonuses (flagged in place, never deleted) and restore them. */
export function AdminBonusQueue({ onMessage }: { onMessage: (m: string) => void }) {
  const load = useServerFn(getBonusQueueStats); const archive = useServerFn(archiveBonusQueue); const restore = useServerFn(restoreBonusQueue);
  const qc = useQueryClient();
  const [days, setDays] = useState<(typeof AGES)[number]>(30);
  const [idleOnly, setIdleOnly] = useState(true);
  const stats = useQuery({ queryKey: ['admin-bonus-queue'], queryFn: () => load(), retry: false });
  const done = async (text: string) => { await qc.invalidateQueries({ queryKey: ['admin-bonus-queue'] }); onMessage(text); };
  const fail = (e: unknown) => onMessage(e instanceof Error ? e.message : 'Permintaan gagal.');
  const doArchive = useMutation({ mutationFn: () => archive({ data: { days, idleOnly } }), onSuccess: r => done(`${r.n.toLocaleString('id-ID')} antrean bonus bantuan (${money(r.usd)}) diarsipkan.`), onError: fail });
  const doRestore = useMutation({ mutationFn: () => restore(), onSuccess: r => done(`${r.n.toLocaleString('id-ID')} antrean bonus (${money(r.usd)}) dipulihkan ke antrean.`), onError: fail });
  if (stats.isError) return null;
  const d = stats.data;
  const bucket = d?.buckets.find(b => b.days === days);
  const pick = bucket ? { n: idleOnly ? bucket.n_idle : bucket.n, usd: idleOnly ? bucket.usd_idle : bucket.usd, users: idleOnly ? bucket.users_idle : bucket.users } : { n: 0, usd: 0, users: 0 };
  const busy = doArchive.isPending || doRestore.isPending;
  return <section className="mt-8 rounded-[20px] border border-chart-3 bg-card p-5 text-xs">
    <h3 className="flex items-center gap-2 font-display text-lg font-black"><Archive size={18}/> Antrean bonus bantuan tertahan</h3>
    <p className="mt-1 text-muted-foreground">Hanya bonus yang bersumber dari staking bantuan dan masih tertahan yang bisa diarsipkan. Bonus dari deposit riil tidak pernah ikut. Arsip tidak menghapus data: antrean yang diarsipkan tidak tampil sebagai tertahan di member dan tidak cair otomatis sampai Anda memulihkannya.</p>
    <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{([
      ['Antrean aktif', d ? d.total.n.toLocaleString('id-ID') : '…'],
      ['Nilai tercatat', d ? money(d.total.usd) : '…'],
      ['Akun penerima', d ? String(d.total.users) : '…'],
      ['Tertua', d?.total.oldest ? new Date(d.total.oldest).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'],
    ] as const).map(([k, v]) => <div key={k} className="rounded-xl border border-border p-3"><span className="text-xs text-muted-foreground">{k}</span><b className="numeric block text-lg text-chart-3">{v}</b></div>)}</div>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Umur antrean lebih dari</span>
      <div role="group" aria-label="Umur antrean" className="flex gap-2">{AGES.map(a => <button type="button" key={a} aria-pressed={days === a} onClick={() => setDays(a)} className={`rounded-full border px-3 py-1.5 font-bold ${days === a ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{a} hari</button>)}</div>
    </div>
    <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={idleOnly} onChange={e => setIdleOnly(e.target.checked)}/> Hanya akun penerima tanpa omzet riil</label>
    <p className="mt-3 text-sm" aria-live="polite">Akan diarsipkan: <b className="text-chart-3">{pick.n.toLocaleString('id-ID')}</b> antrean · <b className="text-chart-3">{money(pick.usd)}</b> · {pick.users} akun</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" className="rounded-full" disabled={busy || !d || pick.n === 0} onClick={() => { if (window.confirm(`Arsipkan ${pick.n.toLocaleString('id-ID')} antrean bonus bantuan berumur lebih dari ${days} hari? Antrean ini tidak akan cair otomatis sampai dipulihkan.`)) doArchive.mutate(); }}><Archive/> {doArchive.isPending ? 'Mengarsipkan…' : 'Arsipkan antrean'}</Button>
      <Button size="sm" variant="outline" className="rounded-full" disabled={busy || !d || d.archive.n === 0} onClick={() => { if (window.confirm(`Pulihkan ${d?.archive.n.toLocaleString('id-ID')} antrean dari arsip ke antrean aktif?`)) doRestore.mutate(); }}><RotateCcw/> {doRestore.isPending ? 'Memulihkan…' : 'Pulihkan arsip'}</Button>
    </div>
    <p className="mt-3 text-muted-foreground">Arsip saat ini: <b className="text-foreground">{d ? d.archive.n.toLocaleString('id-ID') : '…'}</b> antrean · {d ? money(d.archive.usd) : '…'}{d?.archive.last_at ? ` · terakhir ${new Date(d.archive.last_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}</p>
  </section>;
}
