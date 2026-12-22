import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, HandCoins } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { loanTerms, usd0 } from '@/lib/support-loan';

type Amount = { usd: number; available: boolean };
type State = { eligible: boolean; reason: 'network' | 'not_found' | 'account' | 'exists' | null;
  leader?: { status: string; usd: number; kind: string; at: string } | null;
  stake?: { usd: number; days: number; at: string } | null; amounts?: Amount[] };
const rpc = async <T,>(fn: string, args: Record<string, unknown>) => { const { data, error } = await supabase.rpc(fn as never, args as never); if (error) throw error; return data as unknown as T; };

/** Loan approval inside an official CS chat. The server decides who may receive it (Admin 1 network only) and turns the approval into a 360-day stake — no wallet balance. */
export function SupportLoanPanel({ op, peer, name, code }: { op: string; peer: string; name: string; code: string | null }) {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['support-loan', peer], queryFn: () => rpc<State>('bix_support_loan_state', { p_peer: peer }) });
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const s = state.data;
  if (!s || s.reason === 'network' || s.reason === 'not_found') return null;

  const approve = async () => {
    if (pick === null) return; setBusy(true); setErr('');
    try {
      await rpc('bix_support_loan_grant', { p_op: op, p_peer: peer, p_usd: pick });
      toast.success(`Pinjaman ${usd0(pick)} aktif sebagai staking 360 hari.`);
      setPick(null);
      await Promise.all([qc.invalidateQueries({ queryKey: ['support-loan', peer] }), qc.invalidateQueries({ queryKey: ['support-thread'] }), qc.invalidateQueries({ queryKey: ['support-inboxes'] })]);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Gagal menyetujui pinjaman.'); } finally { setBusy(false); }
  };
  const active = s.leader?.status === 'approved';
  const status = s.leader ? (active ? `Aktif ${usd0(s.leader.usd)}${s.stake ? ` · staking ${s.stake.days} hari` : ''}` : `Sudah pernah diberikan (${s.leader.status})`)
    : s.reason === 'account' ? 'Tidak tersedia untuk akun ini' : 'Belum ada pinjaman';
  const t = pick === null ? null : loanTerms(pick);

  return <section className="grid gap-2 rounded-xl border border-border bg-card p-3" aria-label="Akun pinjaman" data-testid="support-loan">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <b className="flex min-w-0 items-center gap-1.5 text-sm"><HandCoins size={16} className="shrink-0 text-primary" aria-hidden="true"/><span className="truncate">Akun Pinjaman</span></b>
      <span data-testid="support-loan-status" className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${active ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>{active && <BadgeCheck size={12} aria-hidden="true"/>}{status}</span>
    </div>
    {s.eligible && <>
      <p className="text-xs text-muted-foreground">Pilih nilai pinjaman. Setelah disetujui langsung menjadi staking 360 hari — tidak ada saldo masuk ke wallet.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Nilai pinjaman">
        {(s.amounts ?? []).map(a => <button key={a.usd} type="button" disabled={!a.available || busy} aria-pressed={pick === a.usd} onClick={() => { setPick(a.usd); setErr(''); }}
          className={`grid min-h-12 gap-0.5 rounded-xl border px-2 py-1.5 text-left disabled:opacity-40 ${pick === a.usd ? 'border-primary bg-primary/10' : 'border-border'}`}>
          <b className="text-sm tabular-nums">{usd0(a.usd)}</b>
          <small className="text-[10px] text-muted-foreground">{a.available ? `Target ${usd0(a.usd * 5)}` : 'Ditutup'}</small>
        </button>)}
      </div>
      {t && <div className="grid gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs" data-testid="support-loan-confirm">
        <p>Setujui pinjaman <b>{usd0(t.usd)}</b> untuk <b>@{name}</b>{code ? ` (${code})` : ''}?</p>
        <ul className="grid gap-0.5 text-muted-foreground">
          <li>• Langsung staking {t.days} hari, tanpa saldo ke wallet</li>
          <li>• Target omzet tim {usd0(t.targetUsd)} (5×)</li>
          <li>• 30 hari pertama: omzet riil minimal {usd0(t.first30Usd)}</li>
        </ul>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => setPick(null)} className="min-h-11 rounded-xl border border-border font-semibold">Batal</button>
          <button type="button" disabled={busy} onClick={() => void approve()} className="min-h-11 rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-50">{busy ? 'Memproses…' : `Setujui ${usd0(t.usd)}`}</button>
        </div>
      </div>}
    </>}
    {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
  </section>;
}
