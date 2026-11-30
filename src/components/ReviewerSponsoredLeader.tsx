import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Crown, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { createReviewerSponsoredLeader } from '@/lib/admin-operations.functions';
import { LEADER_SEEDS, leaderTargets } from '@/lib/admin-operations';
import { money } from '@/lib/bixlink';

export function ReviewerSponsoredLeader({ onSaved }: { onSaved: () => void }) {
  const create = useServerFn(createReviewerSponsoredLeader);
  const [code, setCode] = useState('');
  const [seed, setSeed] = useState(100);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const target = leaderTargets(seed);
  return <section aria-label="Leader bersponsor 5×" className="mt-6 border-b border-border pb-6">
    <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Crown className="text-chart-3" size={20}/>Leader Bersponsor · 5×</h2>
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={async event => {
      event.preventDefault();
      if (busy || !code.trim()) return;
      if (!window.confirm(`Buka leader ${code.trim()} dengan bantuan ${money(seed)} dan target omzet riil ${money(target.turnover)}?`)) return;
      setBusy(true); setMessage(''); setFailed(false);
      try {
        const saved = await create({ data: { code, seedUsd: seed } });
        setMessage(`Leader tersimpan · bantuan ${money(saved.seedUsd)} · target ${money(saved.seedUsd * saved.multiple)}.`);
        setCode(''); onSaved();
      } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : 'Leader belum tersimpan.'); }
      finally { setBusy(false); }
    }}>
      <label className="space-y-2 text-sm"><span>Kode Member / Username</span><Input value={code} onChange={event => setCode(event.target.value)} disabled={busy} required maxLength={80} autoComplete="off" placeholder="BIX-123456 / @username"/></label>
      <label className="space-y-2 text-sm"><span>Paket Bantuan</span><Select value={String(seed)} onValueChange={value => setSeed(Number(value))} disabled={busy}><SelectTrigger aria-label="Paket Bantuan"><SelectValue/></SelectTrigger><SelectContent>{LEADER_SEEDS.map(value => <SelectItem key={value} value={String(value)}>{money(value)}</SelectItem>)}</SelectContent></Select></label>
      <dl className="grid grid-cols-2 gap-3 border-y border-border py-3 text-xs sm:col-span-2"><div><dt className="text-muted-foreground">Target omzet riil · 5×</dt><dd className="mt-1 font-bold text-chart-3">{money(target.turnover)}</dd></div><div><dt className="text-muted-foreground">Evaluasi {target.days} hari · 10%</dt><dd className="mt-1 font-bold">{money(target.evaluation)}</dd></div></dl>
      <p className="text-xs text-muted-foreground sm:col-span-2">Bantuan bukan deposit riil; modal dan profit tetap mengikuti syarat leader.</p>
      <Button type="submit" disabled={busy || !code.trim()} className="sm:col-span-2">{busy ? <LoaderCircle className="animate-spin"/> : <Crown/>}{busy ? 'Menyimpan…' : 'Buka Akun Leader 5×'}</Button>
      {message && <p role={failed ? 'alert' : 'status'} className={`break-words text-sm sm:col-span-2 ${failed ? 'text-destructive' : 'text-chart-2'}`}>{message}</p>}
    </form>
  </section>;
}