import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { confirmPin } from '@/components/TxFeedback';
import { ANGPAO_MAX_COUNT, angpaoError, angpaoStatus, bixText, type Angpao, type AngpaoMode } from '@/lib/bix-angpao';

/** Angpao BIX form: the packet is held from the sender's BIX only after the PIN and the server checks pass. */
export function AngpaoForm({ group, me, onSent }: { group: string; me: string; onSent: () => void }) {
  const [total, setTotal] = useState(''); const [count, setCount] = useState('10'); const [mode, setMode] = useState<AngpaoMode>('lucky');
  const [note, setNote] = useState(''); const [bal, setBal] = useState<number | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { void supabase.rpc('bix_asset_balances' as never, { p_user: me } as never).then(({ data }) => { const r = (data as { bix_balance: number | null }[] | null)?.[0]; setBal(r?.bix_balance == null ? null : Number(r.bix_balance)); }); }, [me]);
  const t = Number(total.replace(',', '.')); const n = Number(count);
  const send = async () => {
    const bad = angpaoError(t, n, bal); if (bad) { setErr(bad); return; }
    if (busy || !(await confirmPin())) return;
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('bix_group_packet_send' as never, { p_group: group, p_total: t, p_count: n, p_mode: mode, p_note: note } as never);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    try { navigator.vibrate?.(20); } catch { /* optional */ }
    onSent();
  };
  return <form className="bx-angpao-form" onSubmit={e => { e.preventDefault(); void send(); }}>
    <p className="bx-angpao-bal">Saldo BIX Anda <b>{bal == null ? '—' : bixText(bal)}</b></p>
    <div className="bx-angpao-modes" role="group" aria-label="Cara pembagian">
      <button type="button" aria-pressed={mode === 'lucky'} onClick={() => setMode('lucky')}><b>🎲 Angka Hoki</b><small>Jumlah acak tiap orang</small></button>
      <button type="button" aria-pressed={mode === 'equal'} onClick={() => setMode('equal')}><b>⚖️ Bagi Rata</b><small>Semua dapat sama</small></button>
    </div>
    <label>Total BIX<input className="form-input" inputMode="decimal" placeholder="mis. 100" value={total} onChange={e => setTotal(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 12))}/></label>
    <label>Jumlah penerima (maks. {ANGPAO_MAX_COUNT})<input className="form-input" inputMode="numeric" value={count} onChange={e => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))}/></label>
    <label>Ucapan (opsional)<input className="form-input" maxLength={80} placeholder="Semangat tim!" value={note} onChange={e => setNote(e.target.value)}/></label>
    {t > 0 && n > 0 && mode === 'equal' && <p className="bx-angpao-hint">Tiap penerima ± {bixText(Math.floor((t / n) * 1e4) / 1e4)} BIX</p>}
    <p className="bx-angpao-hint">Berlaku 24 jam. Sisa yang tidak diambil kembali ke saldo BIX Anda.</p>
    {err && <p className="bx-grp-msg" role="alert">{err}</p>}
    <button type="submit" className="bx-angpao-send" disabled={busy}>{busy ? 'Mengirim…' : `🧧 Kirim Angpao${t > 0 ? ` ${bixText(t)} BIX` : ''}`}</button>
  </form>;
}

export function AngpaoCard({ p, me, busy, onClaim, onDetail }: { p: Angpao | undefined; me: string; busy: boolean; onClaim: () => void; onDetail: () => void }) {
  if (!p) return <div className="bx-angpao is-done"><div className="bx-angpao-h"><i>🧧</i><span><b>Angpao BIX</b><small>Memuat…</small></span></div></div>;
  const s = angpaoStatus(p, me);
  const line = s === 'mine' ? `Anda mendapat ${bixText(p.mine ?? 0)} BIX` : s === 'sender' ? `Kiriman Anda · ${bixText(p.total)} BIX` : s === 'empty' ? 'Angpao sudah habis' : s === 'expired' ? 'Angpao kedaluwarsa' : p.mode === 'lucky' ? 'Angka Hoki — siapa cepat dia dapat' : 'Bagi Rata';
  return <div className={`bx-angpao${s === 'claim' ? '' : ' is-done'}`} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
    <div className="bx-angpao-h"><i aria-hidden="true">🧧</i><span><b>{p.note || 'Angpao BIX'}</b><small>{line}</small></span></div>
    {s === 'claim' ? <button type="button" className="bx-angpao-open" disabled={busy} onClick={onClaim}>{busy ? 'Membuka…' : 'Buka Angpao'}</button>
      : <button type="button" className="bx-angpao-open is-ghost" onClick={onDetail}>Lihat penerima</button>}
    <div className="bx-angpao-meta"><span>{p.claimed}/{p.count} diambil</span><span>{p.open ? 'Berlaku 24 jam' : 'Selesai'}</span></div>
  </div>;
}

export function AngpaoDetail({ p }: { p: Angpao }) {
  const top = p.mode === 'lucky' && !p.open && p.claims.length > 1 ? Math.max(...p.claims.map(c => Number(c.amount))) : null;
  return <div className="bx-angpao-detail">
    <p className="bx-angpao-bal">{p.mode === 'lucky' ? 'Angka Hoki' : 'Bagi Rata'} · <b>{bixText(Number(p.claimed_bix))}</b> dari {bixText(Number(p.total))} BIX diambil · {p.claimed}/{p.count} orang</p>
    {!p.open && p.claimed < p.count && <p className="bx-angpao-hint">Sisa {bixText(Number(p.total) - Number(p.claimed_bix))} BIX kembali ke pengirim.</p>}
    {p.claims.length === 0 ? <p className="bx-grp-empty">Belum ada yang mengambil.</p>
      : <ul>{p.claims.map((c, i) => <li key={i}><span>@{c.name}{top != null && Number(c.amount) === top && <em>👑 Paling hoki</em>}</span><b>{bixText(Number(c.amount))} BIX</b></li>)}</ul>}
  </div>;
}
