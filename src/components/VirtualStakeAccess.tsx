import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Coins, UserCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { Button } from '@/components/ui/button';

type State = { total: number; accounts: { user_id: string; username: string | null; code: string | null }[] };

// Owner 1 only: the server returns null for everyone else, so nothing renders.
export function VirtualStakeAccess() {
  const { user } = useMember();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const [identity, setIdentity] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['virtual-stake-access', user?.id, page], enabled: !!user, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('bix_virtual_stake_state', { p_page: page });
      if (error) throw error;
      return data as unknown as State | null;
    },
  });
  const s = q.data;
  if (q.isError) return <section className="mt-3 rounded-2xl border border-border bg-card p-3"><p role="alert" className="text-sm">Daftar akun staking saldo virtual belum dapat dimuat.</p><Button variant="outline" size="sm" onClick={() => void q.refetch()}>Coba lagi</Button></section>;
  if (!s) return null;
  const allow = async (value: string, on: boolean) => {
    const v = value.trim();
    if (busy || !v) return;
    if (!window.confirm(on ? `Izinkan ${v} staking memakai saldo virtual?` : `Hapus izin staking saldo virtual ${v}?`)) return;
    setBusy(true); setMsg('');
    try {
      const { error } = await supabase.rpc('bix_virtual_stake_allow_set', { p_identity: v, p_allow: on });
      if (error) throw error;
      if (on) setIdentity('');
      setPage(0); await qc.invalidateQueries({ queryKey: ['virtual-stake-access'] });
      setMsg(on ? 'Akun pilihan tersimpan.' : 'Izin dihapus.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Izin gagal disimpan.'); }
    finally { setBusy(false); }
  };
  return <section data-testid="virtual-stake-access" aria-label="Staking dengan saldo virtual" className="mt-3 rounded-2xl border border-border bg-card/70 p-3">
    <p className="flex items-center gap-2 text-[10px] font-black tracking-widest text-muted-foreground"><Coins size={13}/> STAKING SALDO VIRTUAL</p>
    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Admin 1 dan akun pilihan di bawah boleh staking memakai saldo virtual. Staking ini dicatat sebagai dana virtual, bukan deposit riil; saldo tetap harus mencukupi.</p>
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
