import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Gauge } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, number } from '@/lib/bixlink';
import { capLevel, capMode, capPercent, type CapLevel } from '@/lib/cap-status';
import { useCapStatus } from '@/lib/use-cap-status';

const BAR: Record<CapLevel, string> = { ok: 'bg-chart-2', near: 'bg-chart-3', full: 'bg-destructive' };
const TONE: Record<CapLevel, string> = { ok: 'border-chart-2/40 text-chart-2', near: 'border-chart-3/60 text-chart-3', full: 'border-destructive/60 text-destructive' };
const STATUS: Record<CapLevel, string> = { ok: 'On track', near: 'Near the cap — plan your reinvest', full: 'Cap reached — time to reinvest' };
const NOTE = { reference: 'Reference from your active packages. Earnings are not stopped automatically.', enforced: 'Claims stop at this cap until you reinvest. Anything above it is held, not lost.' } as const;

function Bar({ pct, level }: { pct: number; level: CapLevel }) {
  return <div role="progressbar" aria-label="Cap used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="h-2 overflow-hidden rounded-full bg-muted">
    <div className={`h-full rounded-full ${BAR[level]}`} style={{ width: `${pct}%` }}/>
  </div>;
}

/** /profit: what the account has received against the cap of its active packages. A reference only — the server stops nothing here. */
export function CapStatusCard({ userId }: { userId?: string | undefined }) {
  const { data } = useCapStatus(userId);
  if (!data || !(Number(data.cap_usd) > 0)) return null;
  const mode = capMode(data);
  if (mode === 'none') return <section data-testid="cap-status-card" data-level="ok" data-mode="none" aria-label="Cap status" className="cap-compact mt-5 rounded-2xl border border-border bg-card p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <p className="flex min-w-0 items-center gap-2 text-xs font-extrabold tracking-wider text-chart-3"><Gauge size={15} className="shrink-0"/><span className="truncate">CAP STATUS</span></p>
      <span className="cap-status-label shrink-0 rounded-full border border-chart-2/40 px-2 py-0.5 text-[10px] font-bold text-chart-2">NO CAP</span>
    </div>
    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Your network runs without a cap. Earnings are not limited by your packages.</p>
  </section>;
  const pct = capPercent(Number(data.used_usd), Number(data.cap_usd)); const level = capLevel(pct);
  const bix = (v: number) => `${number(Number(v), { maximumFractionDigits: 2 })} BIX`;
  const rows: [string, string, string][] = [
    ['Passive profit claimed', money(Number(data.passive_usd)), `${money(Number(data.passive_usdt))} + ${bix(data.passive_bix)}`],
    ['Active bonus received', money(Number(data.bonus_usd)), `${money(Number(data.bonus_usdt))} + ${bix(data.bonus_bix)}`],
    ['Remaining to cap', money(Number(data.remaining_usd)), ''],
  ];
  return <section data-testid="cap-status-card" data-level={level} data-mode={mode} aria-label="Cap status" className="cap-compact mt-5 rounded-2xl border border-border bg-card p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <p className="flex min-w-0 items-center gap-2 text-xs font-extrabold tracking-wider text-chart-3"><Gauge size={15} className="shrink-0"/><span className="truncate">CAP STATUS</span></p>
      <span title={STATUS[level]} className={`cap-status-label shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${TONE[level]}`}>{STATUS[level]}</span>
    </div>
    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <b className="numeric min-w-0 truncate text-xl">{money(Number(data.used_usd))} <span className="text-sm font-semibold text-muted-foreground">/ {money(Number(data.cap_usd))}</span></b>
      <b className="cap-percent numeric shrink-0 text-sm">{pct.toFixed(0)}%</b>
    </div>
    <div className="mt-2"><Bar pct={pct} level={level}/></div>
    <div className="cap-remaining"><span>Remaining to cap</span><b className="numeric">{money(Number(data.remaining_usd))}</b></div>
    <details className="cap-breakdown mt-2"><summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Cap details</summary>
    <dl className="mt-3 divide-y divide-border/60 text-xs">{rows.map(([label, value, detail]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5">
      <dt className="min-w-0 text-muted-foreground"><span className="block truncate">{label}</span>{detail && <small className="numeric block truncate opacity-80">{detail}</small>}</dt>
      <dd className="numeric text-right font-semibold">{value}</dd>
    </div>)}</dl>
    </details>
    {level !== 'ok' && <Button asChild className="mt-3 h-10 w-full rounded-full"><Link to="/stake">Reinvest now <ArrowUpRight size={16}/></Link></Button>}
    <p className="mt-3 text-[10px] leading-4 text-muted-foreground">{NOTE[mode]}</p>
  </section>;
}

/** One-line version inside the Bonus Aktif card on /wallet and /network. */
export function CapStatusLine({ userId, hidden }: { userId?: string | undefined; hidden?: boolean | undefined }) {
  const { data } = useCapStatus(userId);
  if (!data || !(Number(data.cap_usd) > 0)) return null;
  const mode = capMode(data);
  if (mode === 'none') return <section data-testid="cap-status-card" data-level="ok" data-mode="none" aria-label="Cap status" className="cap-compact mt-5 rounded-2xl border border-border bg-card p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <p className="flex min-w-0 items-center gap-2 text-xs font-extrabold tracking-wider text-chart-3"><Gauge size={15} className="shrink-0"/><span className="truncate">CAP STATUS</span></p>
      <span className="cap-status-label shrink-0 rounded-full border border-chart-2/40 px-2 py-0.5 text-[10px] font-bold text-chart-2">NO CAP</span>
    </div>
    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">Your network runs without a cap. Earnings are not limited by your packages.</p>
  </section>;
  const pct = capPercent(Number(data.used_usd), Number(data.cap_usd)); const level = capLevel(pct);
  return <div data-testid="cap-status-line" data-level={level} className="mt-3 border-t border-border/60 pt-3 text-xs">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <span className="min-w-0 truncate text-muted-foreground">Cap used</span>
      <b className="numeric text-right">{hidden ? '••••' : `${money(Number(data.used_usd))} / ${money(Number(data.cap_usd))}`} · {pct.toFixed(0)}%</b>
    </div>
    <div className="mt-1.5"><Bar pct={pct} level={level}/></div>
    <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <span className="min-w-0 truncate text-muted-foreground">Remaining to cap</span>
      <b className="numeric text-right">{hidden ? '••••' : money(Number(data.remaining_usd))}</b>
    </div>
  </div>;
}
