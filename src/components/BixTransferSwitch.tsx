import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, UserCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { dateTime } from '@/lib/bixlink';

type State = { role: 'owner1' | 'owner2'; open: boolean; updated_at: string; total: number; accounts: { user_id: string; username: string | null; code: string | null }[] };

export function BixTransferSwitch() {
  const { user } = useMember();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const [identity, setIdentity] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['bix-transfer-switch', user?.id, page], enabled: !!user, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_transfer_state', { p_page: page });
      if (error) throw error;
      return data as unknown as State | null;
    },
  });
  const s = q.data;
  if (q.isError) return <section className="mt-3 rounded-2xl border border-border bg-card p-3"><p role="alert" className="text-sm">Status transfer BIX belum dapat dimuat.</p><Button variant="outline" size="sm" onClick={() => void q.refetch()}>Coba lagi</Button></section>;
  if (!s) return null;
  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['bix-transfer-switch'] }), qc.invalidateQueries({ queryKey: ['bix-transfer-open'] })]);
  };
  const flip = async (on: boolean) => {
    if (busy || !window.confirm(on ? 'Buka transfer BIX untuk semua member yang Anda kelola?' : 'Tutup transfer BIX? Hanya akun pilihan yang tetap boleh mengirim.')) return;
    setBusy(true); setMsg('');
    try {
      const { error } = await supabase.rpc('bix_transfer_set', { p_open: on });
      if (error) throw error;
      await refresh(); setMsg('Saklar tersimpan.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Saklar gagal disimpan.'); }
    finally { setBusy(false); }
  };
  const allow = async (value: string, on: boolean) => {
    if (busy || !value.trim()) return;
    if (!window.confirm(on ? `Izinkan ${value.trim()} mengirim BIX meskipun saklar ditutup?` : `Hapus izin khusus ${value}?`)) return;
    setBusy(true); setMsg('');
    try {
      const { error } = await supabase.rpc('bix_transfer_allow_set', { p_identity: value.trim(), p_allow: on });
      if (error) throw error;
      if (on) setIdentity('');
      setPage(0); await refresh(); setMsg(on ? 'Akun pilihan tersimpan.' : 'Izin khusus dihapus.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Izin gagal disimpan.'); }
    finally { setBusy(false); }
  };
  return <section data-testid="bix-transfer-switch" aria-label="Saklar transfer BIX antar member" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Send size={13}/> SAKLAR TRANSFER BIX</p>
    <label className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm">
      <span className="min-w-0 font-bold">Transfer BIX antar member</span>
      <span data-testid="bix-transfer-state" className={`text-[11px] font-black ${s.open ? 'text-chart-2' : 'text-chart-3'}`}>{s.open ? 'BUKA' : 'TUTUP'}</span>
      <Switch checked={s.open} disabled={busy} onCheckedChange={flip} aria-label="Transfer BIX antar member"/>
    </label>
    <p className="text-[11px] leading-4 text-muted-foreground">Buka: semua member yang Anda kelola boleh mengirim. Tutup: hanya akun pilihan yang boleh mengirim. Saldo dan aturan BIX terkunci tetap berlaku.</p>
    <p className="mt-1 text-[11px] text-muted-foreground">Terakhir diubah {dateTime(s.updated_at)}</p>
    <div className="mt-3 border-t border-border pt-3">
      <h3 className="flex items-center gap-2 text-sm font-bold"><UserCheck size={15}/> Akun pilihan <span className="text-xs text-muted-foreground">({s.total})</span></h3>
      <form className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={e => { e.preventDefault(); void allow(identity, true); }}>
        <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">ID BIX / Username<input className="form-input min-w-0 w-full" placeholder="BIX-123456 atau @username" value={identity} maxLength={120} onChange={e => setIdentity(e.target.value)} autoComplete="off"/></label>
        <Button type="submit" size="sm" className="self-end" disabled={busy || !identity.trim()}>Izinkan akun</Button>
      </form>
      <div className="mt-2 space-y-2">{s.accounts.map(a => <div key={a.user_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border p-2 text-xs"><div className="min-w-0"><b className="block truncate">{a.username ?? 'Member'}</b><span className="font-mono text-muted-foreground">{a.code ?? '—'}</span></div><Button variant="outline" size="sm" disabled={busy || !a.code} onClick={() => void allow(a.code ?? '', false)} aria-label={`Hapus izin ${a.code}`}>Hapus izin</Button></div>)}</div>
      {!s.total && <p className="mt-2 text-xs text-muted-foreground">Belum ada akun pilihan.</p>}
      {s.total > 20 && <div className="mt-2 flex items-center justify-between gap-2"><Button size="sm" variant="outline" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>Sebelumnya</Button><span className="text-xs">{page + 1} / {Math.ceil(s.total / 20)}</span><Button size="sm" variant="outline" disabled={busy || (page + 1) * 20 >= s.total} onClick={() => setPage(page + 1)}>Berikutnya</Button></div>}
    </div>
    {msg && <p role="status" className="mt-2 text-xs text-chart-2">{msg}</p>}
  </section>;
}
