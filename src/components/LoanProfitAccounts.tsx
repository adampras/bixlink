import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Undo2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Switch } from '@/components/ui/switch';
import { money } from '@/lib/bixlink';

type Row = { user_id: string; username: string | null; full_name: string | null; code: string | null; usd: number; own: 'open' | 'closed' | null; on: boolean };
type Mode = 'open' | 'closed' | 'follow';

/**
 * Passive profit of assistance packages, account by account. The database decides who may change which account
 * (bix_loan_profit_account_set); an account with its own setting no longer follows the network switch.
 */
export function LoanProfitAccounts() {
  const qc = useQueryClient();
  const [input, setInput] = useState(''); const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setQ(input.trim()), 250); return () => window.clearTimeout(t); }, [input]);
  const key = ['loan-profit-accounts', q];
  const list = useQuery({
    queryKey: key, retry: false, staleTime: 15_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_loan_profit_accounts', { p_q: q }); if (error) throw error; return (data ?? []) as unknown as Row[]; },
  });
  const set = async (row: Row, mode: Mode) => {
    if (busy) return;
    setBusy(row.user_id); setMsg('');
    try {
      const { data, error } = await supabase.rpc('bix_loan_profit_account_set', { p_user: row.user_id, p_mode: mode });
      if (error) throw new Error(error.message);
      const next = data as unknown as Pick<Row, 'own' | 'on'>;
      qc.setQueryData<Row[]>(key, old => (old ?? []).map(r => r.user_id === row.user_id ? { ...r, own: next.own, on: next.on } : r));
      setMsg(`@${row.username ?? '—'}: ${mode === 'follow' ? 'kembali ikut saklar jaringan' : next.on ? 'profit pasif dibuka' : 'profit pasif ditutup'}.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Gagal menyimpan'); await qc.invalidateQueries({ queryKey: ['loan-profit-accounts'] }); }
    finally { setBusy(null); }
  };
  const rows = list.data ?? [];
  return <div data-testid="loan-profit-accounts" className="mt-3 border-t border-border/60 pt-3">
    <p className="text-[10px] font-black tracking-widest text-muted-foreground">SAKLAR PER AKUN</p>
    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-full border border-border bg-background px-3 focus-within:border-primary">
      <Search size={15} className="shrink-0 text-primary"/>
      <input aria-label="Cari akun bantuan" value={input} onChange={e => setInput(e.target.value)} placeholder="Cari ID BIX, @username atau nama…" className="h-9 min-w-0 bg-transparent text-sm outline-none"/>
      {input ? <button type="button" aria-label="Hapus pencarian" onClick={() => setInput('')} className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X size={14}/></button> : null}
    </div>
    <p className="mt-1 text-[11px] text-muted-foreground">{list.isFetching ? 'Memuat…' : list.isError ? 'Daftar akun belum dapat dimuat.' : `${rows.length} akun dengan staking bantuan aktif${rows.length === 100 ? ' (100 teratas, gunakan pencarian)' : ''}`}</p>
    <div className="mt-1 max-h-[26rem] divide-y divide-border/60 overflow-y-auto">{rows.map(r => <div key={r.user_id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-[11px]">
      <div className="min-w-0">
        <b className="block truncate text-sm">{r.full_name || r.username || 'Tanpa nama'}</b>
        <span className="block truncate text-muted-foreground">@{r.username ?? '—'} · {r.code ?? '—'} · Bantuan {money(Number(r.usd))}</span>
        {r.own
          ? <button type="button" disabled={busy !== null} onClick={() => set(r, 'follow')} className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-bold text-primary disabled:opacity-50"><Undo2 size={11}/>Diatur sendiri · kembalikan ikut jaringan</button>
          : <span className="text-muted-foreground">Ikut saklar jaringan</span>}
      </div>
      <span className={`font-black ${r.on ? 'text-chart-2' : 'text-destructive'}`}>{r.on ? 'Buka' : 'Tutup'}</span>
      <Switch checked={r.on} disabled={busy !== null} onCheckedChange={v => set(r, v ? 'open' : 'closed')} aria-label={`Profit pasif bantuan @${r.username ?? r.user_id}`}/>
    </div>)}</div>
    {msg && <p role="status" className="mt-1 text-xs text-primary">{msg}</p>}
  </div>;
}
