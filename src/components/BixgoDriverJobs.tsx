import { enableBackgroundAlerts } from '@/lib/bix-push';
import { BixgoTripPayee } from '@/components/BixgoDriverPay';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Camera, CheckCircle2, Loader2, MapPin, Navigation, Phone, Play, Video, Volume2, VolumeX, X } from 'lucide-react';
import { startBixCall } from '@/components/BixCall';
import { jobChime, orderAudioReady, unlockOrderAudio } from '@/lib/bixgo-order-audio';
import { shouldAlertNewOrders, tripNavigation } from '@/lib/bixgo-friendly';
import { BixgoTripChat } from '@/components/BixgoTripChat';
import { useBixgoText } from '@/lib/useBixgoText';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { isDirectTransfer, payKind, type PayKind } from '@/lib/bixgo-pay';
import { Button } from '@/components/ui/button';
import { BixgoCancelDialog } from '@/components/BixgoCancelDialog';
import { BixgoDriverLocation } from '@/components/BixgoDriverLocation';
import { BixgoEarnings } from '@/components/BixgoEarnings';
import { earningsTotals } from '@/lib/bixgo-earnings';
import { orderCategory } from '@/lib/bixgo-language';
import { BixgoDispatchGps } from '@/components/BixgoDispatchGps';

/** Drag-to-confirm control; fires once when the knob reaches the end. Keyboard: Enter/Space. */
export function SlideAccept({ onDone, busy }: { onDone: () => void; busy: boolean }) {
  const track = useRef<HTMLDivElement>(null); const [x, setX] = useState(0); const start = useRef<number | null>(null);
  const max = () => (track.current?.clientWidth ?? 300) - 64;
  const end = () => { if (start.current == null) return; start.current = null; if (x >= max() * 0.9) { setX(max()); onDone(); setTimeout(() => setX(0), 800); } else setX(0); };
  return <div ref={track} className="bgl-slide" role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy} aria-label="Slide to accept order" onKeyDown={e => { if (!busy && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onDone(); } }}
    onPointerMove={e => { if (start.current != null) setX(Math.max(0, Math.min(max(), e.clientX - start.current))); }} onPointerUp={end} onPointerCancel={end} onPointerLeave={end}>
    <span className="bgl-slide-label">{busy ? 'Accepting…' : 'Slide to accept'}</span>
    <span className="bgl-slide-knob" style={{ transform: `translateX(${x}px)`, transition: start.current == null ? 'transform .25s' : 'none' }} onPointerDown={e => { if (busy) return; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); start.current = e.clientX - x; }}>{busy ? <Loader2 className="h-5 w-5 animate-spin"/> : '»'}</span>
  </div>;
}

type Job = { id: string; city: string; service: string; vehicle: string; pickup: string; dropoff: string; km: number; total_idr: number; fare_idr?: number; pay_method?: string; status: string; fare_usdt: number; driver_usdt: number; fare_bix?: number; driver_bix?: number; gas_bix?: number; gas_trial_bix?: number; created_at: string; completed_at?: string | null; pickup_note?: string; rating?: number | null; rating_note?: string; owner_usdt?: number; owner_bix?: number; pickup_distance_km?: number | null; pickup_lat?: number | null; pickup_lng?: number | null; dropoff_lat?: number | null; dropoff_lng?: number | null };
const SVC: Record<string, string> = { ride: 'Ride', car: 'Car', food: 'Food', send: 'Send', mart: 'Mart' };

const usdt = (n: number) => `${Number(n || 0).toFixed(2)} USDT`;
const bixf = (n: number) => `${Number(n || 0).toFixed(2)} BIX`;
const rp = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
const BADGE: Record<PayKind, string> = { usdt: 'USDT · Auto hold', bix: 'BIX Token · Auto hold', cash: 'Cash · BIX fee first' };

/** Driver order desk: accept open trips, start, complete. USDT/BIX fares settle 85% to driver; cash trips charge the company fee in BIX on accept. */
export function BixgoDriverJobs({ online, adj = 0, onRating, lux = false, showSummary = true }: { lux?: boolean; showSummary?: boolean; online: boolean; adj?: number; onRating?: (r: { avg: number | null; n: number }) => void }) {
  const text = useBixgoText();
  const [sound, setSound] = useState(true);
  const [audioReady, setAudioReady] = useState(false);
  useEffect(() => { setAudioReady(orderAudioReady()); }, [online]);
  const [open, setOpen] = useState<Job[]>([]);
  const [mine, setMine] = useState<Job[]>([]);
  const [gpsReady, setGpsReady] = useState(false);
  const [serverGpsReady, setServerGpsReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [pax, setPax] = useState<Record<string, string>>({});
  const seen = useRef(new Set<string>());
  const primed = useRef(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('bixgo_driver_jobs');
    if (error) { setOpen([]); setServerGpsReady(false); return; }
    const d = data as { open: Job[]; mine: Job[]; gps_ready?: boolean; rating?: { avg: number | null; n: number } };
    setServerGpsReady(d.gps_ready === true);
    if (d.rating) onRating?.(d.rating);
    const nextOpen = d.open ?? [];
    const fresh = nextOpen.filter(j => !seen.current.has(j.id));
    if (shouldAlertNewOrders(primed.current, online, fresh.length)) { if (sound) setAudioReady(jobChime()); navigator.vibrate?.([300, 120, 300, 120, 300]); toast.success(`New order · ${fresh[0]?.pickup}`); }
    nextOpen.forEach(j => seen.current.add(j.id)); primed.current = true;
    setOpen(nextOpen); setMine(d.mine ?? []);
    const act = (d.mine ?? []).filter(j => j.status === 'assigned' || j.status === 'in_transit').map(j => j.id);
    if (act.length) { const { data: rows } = await supabase.from('bixgo_bookings').select('id,user_id').in('id', act); setPax(Object.fromEntries((rows ?? []).map(r => [r.id, r.user_id]))); }
  }, [online, onRating, sound]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10_000); return () => clearInterval(t); }, [load, online]);

  const act = async (id: string, fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(id); const { error } = await fn(); setBusy(null);
    if (error) toast.error(error.message); else { toast.success(ok); void load(); }
  };
  const accept = (j: Job) => act(j.id, () => supabase.rpc('bixgo_driver_accept', { p_id: j.id }), payKind(j.pay_method) === 'cash' ? 'Order accepted · BIX fee paid, collect cash from passenger' : 'Order accepted · passenger fare held');
  const advance = (id: string, s: string, ok: string) => act(id, () => supabase.rpc('bixgo_driver_advance', { p_id: id, p_status: s }), ok);

  const active = mine.filter(j => j.status === 'assigned' || j.status === 'in_transit');
  const done = mine.filter(j => j.status === 'completed');
  const totals = earningsTotals(done);
  const earned = totals.usdt;
  const earnedBix = totals.bix;
  const Btn = ({ id, onClick, children, ghost }: { id: string; onClick: () => void; children: React.ReactNode; ghost?: boolean }) =>
    <Button disabled={busy === id} onClick={onClick} className={`flex flex-1 items-center justify-center gap-1 rounded-full py-2 text-xs font-bold ${ghost ? 'border border-border text-muted-foreground' : 'bg-primary text-primary-foreground'}`}>{busy === id ? <Loader2 className="h-3.5 w-3.5 animate-spin"/> : children}</Button>;
  const Pay = ({ j }: { j: Job }) => { const k = payKind(j.pay_method); return <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${k === 'cash' ? 'border-destructive/50 text-destructive' : 'border-primary/50 text-primary'}`}>{BADGE[k]}</span>; };
  const Route = ({ j }: { j: Job }) => <div className="space-y-1 text-[11px]">
    <p className="flex gap-1"><MapPin className="h-3.5 w-3.5 shrink-0 text-primary"/>{j.pickup}</p>
    <p className="flex gap-1"><Navigation className="h-3.5 w-3.5 shrink-0 text-muted-foreground"/>{j.dropoff}</p>
    {j.pickup_note && <p className="rounded-lg bg-primary/10 px-2 py-1 text-[10px]"><b className="text-primary">Note:</b> {j.pickup_note}</p>}
    <p className="text-muted-foreground tabular-nums">{SVC[j.service] ?? j.service} · {j.city} · {j.vehicle} · {Number(j.km).toFixed(1)} km</p>
  </div>;
  const amount = (j: Job) => { const k = payKind(j.pay_method); return k === 'bix' ? bixf(j.fare_bix ?? 0) : k === 'cash' ? `${rp(j.fare_idr ?? j.total_idr)} cash` : usdt(j.fare_usdt); };

  const today = new Date().toDateString();
  const doneToday = done.filter(j => j.completed_at && new Date(j.completed_at).toDateString() === today);
  return <div className="space-y-3">
    {showSummary && lux && <div className="bgl-drv-head"><div><small>Today's trips</small><b>{String(doneToday.length).padStart(2, '0')}</b><span>Completed</span></div><i aria-hidden/><div><small>Earned today</small><b>{earningsTotals(doneToday).usdt.toFixed(2)}</b><span>USDT</span></div></div>}
    <div className={`grid grid-cols-3 gap-2 text-center tabular-nums ${lux || !showSummary ? 'hidden' : ''}`}>
      <div className="rounded-xl border border-primary/30 p-2"><b className="block text-sm text-primary">{usdt(earned)}</b><span className="text-[10px] text-muted-foreground">USDT received</span></div>
      <div className="rounded-xl border border-primary/30 p-2"><b className="block text-sm text-primary">{bixf(earnedBix)}</b><span className="text-[10px] text-muted-foreground">BIX received</span></div>
      <div className="rounded-xl border border-border p-2"><b className="block text-sm">{done.length}</b><span className="text-[10px] text-muted-foreground">Completed</span></div>
    </div>

    {active.length > 0 && <BixgoDriverLocation ids={active.map(j => j.id)}/>}
    {cancelId && <BixgoCancelDialog id={cancelId} role="driver" open onClose={() => setCancelId(null)} onDone={() => void load()}/>}
    {active.map(j => <div key={j.id} data-order-category={orderCategory(j.service)} className="bixgo-order-category space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <p className="bixgo-order-label text-xs font-bold">{orderCategory(j.service) === 'people' ? 'People' : orderCategory(j.service) === 'food' ? 'Food pickup' : 'Goods'}</p>
      <p className="flex items-center justify-between gap-2 text-xs font-bold"><span>{j.status === 'assigned' ? 'Go to pickup' : 'On trip'}</span><Pay j={j}/><span className="tabular-nums text-primary">{amount(j)}</span></p>
      {payKind(j.pay_method) === 'cash' && <p className="text-[10px] text-muted-foreground">Fee paid: {bixf(j.gas_bix ?? 0)}{(j.gas_trial_bix ?? 0) > 0 ? ` (${bixf(j.gas_trial_bix ?? 0)} from gas coupon)` : ''}. Collect {rp(j.fare_idr ?? j.total_idr)} cash from the passenger.</p>}
      <Route j={j}/>
      <Button asChild variant="outline" className="w-full"><a href={j.status === 'assigned' ? tripNavigation(j.pickup, j.pickup_lat, j.pickup_lng) : tripNavigation(j.dropoff, j.dropoff_lat, j.dropoff_lng)} target="_blank" rel="noreferrer"><Navigation className="h-3.5 w-3.5"/>Voice navigation</a></Button>
      {pax[j.id] && <div className="flex gap-2">
        <Button variant="outline" onClick={() => startBixCall(pax[j.id] ?? '', 'Passenger', 'voice')} className="h-auto min-h-11 flex-1 whitespace-normal text-xs"><Phone className="h-3.5 w-3.5"/>Call passenger</Button>
        <BixgoTripChat tripId={j.id} peerId={pax[j.id] ?? ''} peerName={text('Rider')} status={j.status} role="driver"/>
        <Button variant="outline" size="icon" title={text('Video call')} aria-label={text('Video call')} onClick={() => startBixCall(pax[j.id] ?? '', 'Passenger', 'video')}><Video/></Button>
      </div>}
      {pax[j.id] && orderCategory(j.service) !== 'people' && <Button asChild variant="outline" className="h-auto min-h-10 w-full gap-2 whitespace-normal text-xs"><Link to="/call" search={{ chat: pax[j.id] ?? '', n: 'Passenger' }}><Camera className="h-4 w-4"/>Delivery photo via Chat</Link></Button>}
      <div className="flex gap-2">
        {j.status === 'assigned' && <><Btn id={j.id} onClick={() => void advance(j.id, 'in_transit', 'Trip started')}><Play className="h-3.5 w-3.5"/>Start trip</Btn><Btn ghost id={j.id} onClick={() => setCancelId(j.id)}><X className="h-3.5 w-3.5"/>Cancel trip</Btn></>}
        {isDirectTransfer(j.pay_method) && <BixgoTripPayee id={j.id} role="driver"/>}
        {j.status === 'in_transit' && <Btn id={j.id} onClick={() => void advance(j.id, 'completed', 'Trip completed')}><CheckCircle2 className="h-3.5 w-3.5"/>Confirm completed</Btn>}
      </div>
    </div>)}

    <div>
      <div className="mb-2 flex items-center justify-between gap-2"><h4 className="text-xs font-black">Incoming orders</h4>{online && <Button variant="outline" size="sm" aria-pressed={sound && audioReady} onClick={async () => {
        if (sound && audioReady) { setSound(false); return; }
        const ready = await unlockOrderAudio(); setAudioReady(ready); setSound(true);
        if (ready) jobChime(); else toast.error(text('Tap again to enable order sound.'));
        void enableBackgroundAlerts().then(r => { if (r === 'iframe') toast.message(text('Open BIXGO in its own tab or the installed app to get locked-screen alerts.')); else if (r === 'denied') toast.error(text('Notifications are blocked. Allow them in your browser site settings.')); else if (r === 'ok') toast.success(text('Background order alerts on')); });
      }} className="h-auto min-h-9 whitespace-normal text-[11px]">{sound && audioReady ? <Volume2/> : <VolumeX/>}{text(sound && audioReady ? 'Order sound on' : 'Enable order sound')}</Button>}</div>
      {online && sound && !audioReady && <p className="mb-2 text-[10px] text-muted-foreground">{text('Tap to enable sound. Background alerts depend on your phone and browser.')}</p>}
      {!online && <p className="text-[11px] text-muted-foreground">Go online to receive nearby orders across city borders.</p>}
      {online && <BixgoDispatchGps onReady={setGpsReady} onUpdated={() => void load()}/>}
      {online && gpsReady && serverGpsReady && !open.length && <p className="text-[11px] text-muted-foreground">No open orders right now. This list refreshes every 10 seconds.</p>}
      <div className="space-y-2">{(online && gpsReady && serverGpsReady ? open : []).map(j => { const est = Math.round(Number(j.total_idr) * (1 + adj / 100)); return <div key={j.id} data-order-category={orderCategory(j.service)} className={`bixgo-order-category space-y-2 rounded-lg border border-border p-3 ${lux ? 'bgl-driver-order' : ''}`}>
        <p className="bixgo-order-label text-xs font-bold">{orderCategory(j.service) === 'people' ? 'People' : orderCategory(j.service) === 'food' ? 'Food pickup' : 'Goods'}</p>
        {j.pickup_distance_km != null && <p className="text-[11px] text-muted-foreground"><span>Distance to pickup</span> · {Number(j.pickup_distance_km).toFixed(1)} km</p>}
        <div className="flex items-center justify-between gap-2"><Pay j={j}/><b className="text-xs tabular-nums">{rp(est)}{adj !== 0 && <span className="ml-1 text-[10px] text-primary">({adj > 0 ? '+' : ''}{adj}%)</span>}</b></div>
        {lux && <div className="bgl-driver-radar"><small>Incoming order</small><MapPin className="mt-2 h-5 w-5 text-primary"/><strong>{Number(j.km).toFixed(1)}<em>km</em></strong><span className="tracking-[.4em]">TRIP</span><hr/><small>Payout (est.)</small><b>{payKind(j.pay_method) === 'bix' ? bixf((j.driver_bix ?? 0) * (1 + adj / 100)) : payKind(j.pay_method) === 'cash' ? rp(est) : usdt((j.driver_usdt ?? 0) * (1 + adj / 100))}</b></div>}
        {lux ? <div className="bgl-route-card"><div className="bgl-route-line"><p><small>Pickup</small>{j.pickup}</p><p><small>Destination</small>{j.dropoff}</p></div><div className="bgl-route-tag"><span>♛</span><b>{SVC[j.service] ?? j.service}</b><small>{j.vehicle}</small></div></div> : <Route j={j}/>}
        {lux ? <SlideAccept busy={busy === j.id} onDone={() => void accept(j)}/> : <Btn id={j.id} onClick={() => void accept(j)}>Accept order</Btn>}
      </div>; })}</div>
    </div>
    <BixgoEarnings trips={mine}/>
    <p className="text-[10px] text-muted-foreground">USDT/BIX orders hold the passenger's fare; on completion 85% goes to you and 15% to BIXLINK. Cash orders take the BIXLINK fee from your BIX balance when you accept. Cancelling before the trip starts releases held amounts and records your reason.</p>
  </div>;
}
