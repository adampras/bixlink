import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Member reports on BIXTOK videos, grouped per video. Reads/deletes are admin-only in the database. */
export function AdminBixtokReports({ onMessage }: { onMessage: (m: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-bixtok-reports'], queryFn: async () => {
    const { data, error } = await supabase.from('bixtok_video_flags').select('video_id,reason,created_at').eq('kind', 'report').order('created_at', { ascending: false }).limit(500);
    if (error) throw error;
    const ids = [...new Set((data ?? []).map(r => r.video_id))];
    const vids = ids.length ? (await supabase.from('bixtok_videos').select('id,creator_name,caption,enabled').in('id', ids)).data ?? [] : [];
    return ids.map(id => { const rows = (data ?? []).filter(r => r.video_id === id); const v = vids.find(x => x.id === id);
      return { id, count: rows.length, reasons: [...new Set(rows.map(r => r.reason).filter(Boolean))], last: rows[0]?.created_at ?? '', creator: v?.creator_name ?? '—', caption: v?.caption ?? '', enabled: v?.enabled ?? false }; })
      .sort((a, b) => b.count - a.count);
  } });
  const done = async (m: string) => { onMessage(m); await qc.invalidateQueries({ queryKey: ['admin-bixtok-reports'] }); await qc.invalidateQueries({ queryKey: ['admin-bixtok'] }); await qc.invalidateQueries({ queryKey: ['bixtok'] }); };
  const takeDown = async (id: string) => { const { error } = await supabase.from('bixtok_videos').update({ enabled: false }).eq('id', id); await done(error ? error.message : 'Video diturunkan dari feed.'); };
  const dismiss = async (id: string) => { const { error } = await supabase.from('bixtok_video_flags').delete().eq('video_id', id).eq('kind', 'report'); await done(error ? error.message : 'Laporan ditutup.'); };
  return <div className="rounded-xl border border-border bg-card p-5">
    <h3 className="font-bold">Laporan video dari member ({q.data?.length ?? 0})</h3>
    {q.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Memuat…</p> : !q.data?.length ? <p className="mt-2 text-sm text-muted-foreground">Belum ada laporan.</p>
      : <ul className="mt-3 space-y-2">{q.data.map(r => <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border p-3 text-sm">
        <div className="min-w-0"><p className="truncate font-semibold">@{r.creator} · {r.count} laporan{!r.enabled && ' · sudah diturunkan'}</p><p className="truncate text-xs text-muted-foreground">{r.caption || '(tanpa caption)'}</p><p className="text-xs text-muted-foreground">{r.reasons.join(' · ')}</p></div>
        <div className="flex shrink-0 gap-2">{r.enabled && <button type="button" className="rounded-md border border-destructive px-2 py-1 text-xs font-semibold text-destructive" onClick={() => void takeDown(r.id)}>Turunkan</button>}<button type="button" className="rounded-md border border-border px-2 py-1 text-xs font-semibold" onClick={() => void dismiss(r.id)}>Tutup</button></div>
      </li>)}</ul>}
  </div>;
}
