import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowDownToLine, BellRing, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { getPendingDepositAlerts } from '@/lib/admin-operations.functions';
import { Button } from '@/components/ui/button';
import { useMember, usePublicConfig, useReviewerAccess } from '@/lib/useMember';
import { useWithdrawAlerts } from '@/lib/use-withdraw-alerts';
import { nextWithdrawNotices, type WithdrawSeen, type WithdrawNotice } from '@/lib/admin-operations';
import { money } from '@/lib/bixlink';
import { ReviewerWithdrawPopup } from '@/components/ReviewerWithdrawPopup';

export function AdminWithdrawBadge({ userId, enabled }: { userId: string | undefined; enabled: boolean }) {
  const q = useWithdrawAlerts(userId, enabled);
  if (!enabled || !userId || !q.data?.allowed) return null;
  const count = q.data.count;
  return <Button asChild variant="outline" size="sm" className="wd-badge relative shrink-0 gap-1.5" title={`${count} penarikan menunggu`}><Link to={q.data.owner ? '/owner-desk' : '/review'} aria-label={`Antrean WD: ${count}`} onClick={() => { if (!q.data?.owner) { sessionStorage.setItem('bix-review-wallet-tab', 'yes'); window.dispatchEvent(new Event('bix-review-open-wallet')); } }}><BellRing size={16}/><span className="wd-badge-label">WD</span><span className={count > 0 ? 'rounded-full bg-destructive px-1.5 text-xs font-bold text-destructive-foreground' : 'text-xs text-muted-foreground'}>{count > 99 ? '99+' : count}</span></Link></Button>;
}

/** Incoming deposits get their own mint marker beside the red WD marker; a new one is announced once. */
export function AdminDepositBadge({ userId, enabled }: { userId: string | undefined; enabled: boolean }) {
  const load = useServerFn(getPendingDepositAlerts);
  const q = useQuery({ queryKey: ['admin-pending-deposits', userId], queryFn: () => load(), enabled: Boolean(userId) && enabled, staleTime: 15_000, refetchInterval: 30_000, refetchIntervalInBackground: false, retry: 1 });
  const seen = useRef<WithdrawSeen | null>(null);
  useEffect(() => { seen.current = null; }, [userId]);
  useEffect(() => {
    if (!q.data?.allowed) return;
    const next = nextWithdrawNotices(q.data.items, seen.current, new Date().toISOString());
    seen.current = next.seen;
    const first = next.fresh[0];
    if (first) toast.success(next.fresh.length === 1 ? 'Deposit masuk' : `${next.fresh.length} deposit masuk`, { description: next.fresh.length === 1 ? `${money(Number(first.amount_usd))} · ${first.member}` : `${q.data.count} menunggu diperiksa` });
  }, [q.data]);
  if (!enabled || !userId || !q.data?.allowed) return null;
  const count = q.data.count;
  return <Button asChild variant="outline" size="sm" className="wd-badge dep-badge relative shrink-0 gap-1.5 border-chart-2/60" title={`${count} deposit menunggu`}><Link to={q.data.owner ? '/owner-desk' : '/review'} aria-label={`Deposit masuk: ${count}`} onClick={() => { if (!q.data?.owner) { sessionStorage.setItem('bix-review-wallet-tab', 'yes'); window.dispatchEvent(new Event('bix-review-open-wallet')); } }}><ArrowDownToLine size={16} className="text-chart-2"/><span className="wd-badge-label">DEPOSIT</span><span className={count > 0 ? 'rounded-full bg-chart-2 px-1.5 text-xs font-bold text-background' : 'text-xs text-muted-foreground'}>{count > 99 ? '99+' : count}</span></Link></Button>;
}

/** One root host survives navigation; header and panel share its cached, server-scoped read. */
export function AdminWithdrawAlertHost() {
  const { user } = useMember();
  const { data: config } = usePublicConfig();
  const reviewer = useReviewerAccess(user?.id);
  const enabled = Boolean(config?.isAdmin || reviewer.data);
  const q = useWithdrawAlerts(user?.id, enabled);
  const [notice, setNotice] = useState<{ owner: boolean; body: string; items: WithdrawNotice[] } | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<WithdrawSeen | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    seen.current = null; setNotice(null);
    if (!user?.id) return;
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(`bix-wd-seen:${user.id}`) ?? 'null');
      if (stored && typeof stored === 'object' && 'since' in stored && typeof stored.since === 'string' && 'ids' in stored && Array.isArray(stored.ids) && stored.ids.every(id => typeof id === 'string')) seen.current = { since: stored.since, ids: stored.ids };
    } catch { /* Storage unavailable: root lifetime still prevents repeat alerts. */ }
  }, [user?.id]);

  useEffect(() => {
    if (!enabled) return;
    const unlock = () => {
      try { audio.current ??= new AudioContext(); void audio.current.resume().catch(() => {}); } catch { /* Browser cannot play audio. */ }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); void audio.current?.close().catch(() => {}); audio.current = null; };
  }, [enabled, user?.id]);

  useEffect(() => {
    if (!enabled || !user?.id || !q.data?.allowed) { setNotice(null); return; }
    const next = nextWithdrawNotices(q.data.items, seen.current, new Date().toISOString());
    seen.current = next.seen;
    try { sessionStorage.setItem(`bix-wd-seen:${user.id}`, JSON.stringify(next.seen)); } catch { /* optional */ }
    const item = next.fresh[0];
    if (!item) return;
    setNotice(previous => ({ owner: q.data.owner, items: [...new Map([...(previous?.items ?? []), ...next.fresh].map(row => [row.id, row])).values()], body: next.fresh.length === 1 ? `${money(Number(item.amount_usd))} · ${item.member}` : `${next.fresh.length} permintaan baru · ${q.data.count} menunggu` }));
    const ctx = audio.current;
    if (ctx?.state === 'running') {
      [880, 1174].forEach((frequency, index) => {
        const oscillator = ctx.createOscillator(); const gain = ctx.createGain();
        const start = ctx.currentTime + index * 0.16;
        oscillator.frequency.value = frequency; gain.gain.setValueAtTime(0.08, start); gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
        oscillator.connect(gain); gain.connect(ctx.destination); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(start); oscillator.stop(start + 0.3);
      });
    }
  }, [q.data, user?.id, enabled]);

  if (!notice) return null;
  if (!notice.owner && user?.id) return <ReviewerWithdrawPopup userId={user.id} items={notice.items} onClose={() => setNotice(null)} onQueue={() => { sessionStorage.setItem('bix-review-wallet-tab', 'yes'); window.dispatchEvent(new Event('bix-review-open-wallet')); void navigate({ to: '/review' }); setNotice(null); }}/>;
  return <aside aria-live="polite" className="fixed right-4 bottom-24 left-4 z-50 mx-auto max-w-sm rounded-lg border border-chart-3 bg-popover p-4 text-popover-foreground shadow-lg md:right-6 md:left-auto">
    <div className="flex items-center justify-between gap-2"><b className="flex items-center gap-2 text-sm"><BellRing size={17} className="text-chart-3"/>Penarikan Baru Menunggu</b><Button size="icon" variant="ghost" aria-label="Tutup notifikasi WD" onClick={() => setNotice(null)}><X size={16}/></Button></div>
    <p className="mt-1 break-words text-sm">{notice.body}</p><Button size="sm" className="mt-3 w-full" onClick={() => { if (!notice.owner) { sessionStorage.setItem('bix-review-wallet-tab', 'yes'); window.dispatchEvent(new Event('bix-review-open-wallet')); } void navigate({ to: notice.owner ? '/owner-desk' : '/review' }); setNotice(null); }}>Buka Antrean WD</Button>
  </aside>;
}