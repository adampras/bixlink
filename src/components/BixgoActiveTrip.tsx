import { receiptAmounts } from '@/lib/bixgo-earnings';
import { BixgoTripPayee } from '@/components/BixgoDriverPay';
import { isDirectTransfer } from '@/lib/bixgo-pay';
import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { BixgoCancelDialog } from '@/components/BixgoCancelDialog';
import { BixgoTripMap } from '@/components/BixgoTripMap';
import { getBixgoDriver } from '@/lib/bixgo-trip.functions';
import { signedUrl } from '@/lib/bix-avatar';
import { canCancelTrip } from '@/lib/bixgo-trip';
import { Link } from '@tanstack/react-router';
import { CarFront, Loader2, Phone, Video, Radar, X, CheckCircle2, Navigation, Star, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { startBixCall } from '@/components/BixCall';
import { BixgoTripChat } from '@/components/BixgoTripChat';
import { tripNavigation } from '@/lib/bixgo-friendly';

type Trip = { id: string; status: string; vehicle: string; pickup: string; dropoff: string; km: number; total_idr: number; pay_method: string | null; driver_name: string; plate: string; driver_user_id: string | null; created_at: string; rating?: number | null; cancel_reason?: string | null; cancel_note?: string | null; cancelled_at?: string | null; pickup_lat?: number | null; pickup_lng?: number | null; dropoff_lat?: number | null; dropoff_lng?: number | null; driver_lat?: number | null; driver_lng?: number | null; driver_location_at?: string | null; fare_usdt?: number; driver_usdt?: number; fare_bix?: number; driver_bix?: number; fare_idr?: number; gas_bix?: number };
type Driver = { name: string; vehicle_model: string; plate: string; license_id: string; approved: boolean; avatar_path: string | null; rating: number | null; rating_count: number };

const STEPS = ['pending', 'assigned', 'in_transit', 'completed'] as const;
const LABEL: Record<string, string> = { pending: 'Searching for a driver…', assigned: 'Driver is on the way', in_transit: 'On the trip', completed: 'Trip completed', cancelled: 'Cancelled' };
const rp = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

/** Passenger live trip card: polls own latest booking, shows driver and BIX CALL contact buttons. */
export function BixgoActiveTrip({ lux = false, onOpen }: { lux?: boolean; onOpen?: () => void }) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef('');
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [idOpen, setIdOpen] = useState(false);
  const [driver, setDriver] = useState<Driver | null>(null);
  const [photo, setPhoto] = useState('');
  const fetchDriver = useServerFn(getBixgoDriver);
  useEffect(() => {
    let live = true; setDriver(null); setPhoto('');
    if (trip?.driver_user_id) void fetchDriver({ data: { id: trip.id } }).then(async value => {
      const d = value as Driver | null; const url = d?.avatar_path ? await signedUrl('bix-avatars', d.avatar_path) : '';
      if (live) { setDriver(d); setPhoto(url); }
    }).catch(() => {});
    return () => { live = false; };
  }, [trip?.id, trip?.driver_user_id, fetchDriver]);
  const load = async () => {
    const { data: u } = await supabase.auth.getUser(); if (!u.user) return;
    const { data } = await supabase.from('bixgo_bookings').select('id,status,vehicle,pickup,dropoff,km,total_idr,pay_method,driver_name,plate,driver_user_id,created_at,completed_at,rating,cancel_reason,cancel_note,cancelled_at,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,driver_lat,driver_lng,driver_location_at,fare_usdt,driver_usdt,fare_bix,driver_bix,fare_idr,gas_bix')
      .eq('user_id', u.user.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const t = data as (Trip & { completed_at: string | null }) | null;
    const fresh = t && ((t.status === 'cancelled' && t.cancelled_at && Date.now() - Date.parse(t.cancelled_at) < 30 * 60_000) || ['pending', 'assigned', 'in_transit'].includes(t.status) || (t.status === 'completed' && t.completed_at && Date.now() - new Date(t.completed_at).getTime() < 30 * 60_000));
    if (t && last.current && last.current !== t.status) { navigator.vibrate?.([200, 100, 200]); toast.success(LABEL[t.status] ?? t.status); }
    last.current = t?.status ?? '';
    setTrip(fresh ? t : null);
  };
  useEffect(() => { void load(); const i = setInterval(() => void load(), 8000); return () => clearInterval(i); }, []);
  if (!trip) return null;
  const idx = STEPS.indexOf(trip.status as typeof STEPS[number]);
  const name = trip.driver_name || 'Driver';
  const share = async () => {
    const msg = `BIXGO trip #${trip.id.slice(0, 8).toUpperCase()}\n${trip.vehicle} · ${name}${trip.plate ? ` · ${trip.plate}` : ''}\n${trip.pickup} → ${trip.dropoff}\n${tripNavigation(trip.dropoff, trip.dropoff_lat, trip.dropoff_lng)}`;
    try { if (navigator.share) await navigator.share({ title: 'BIXGO', text: msg }); else { await navigator.clipboard.writeText(msg); toast.success('Trip details copied'); } } catch { /* share sheet closed */ }
  };
  const rate = async () => { setBusy(true); const { error } = await supabase.rpc('bixgo_rate_trip', { p_id: trip.id, p_rating: stars, p_note: review }); setBusy(false); if (error) toast.error(error.message); else { toast.success('Rating sent'); void load(); } };

  const { pay_method, ...record } = trip;
  const receipt = receiptAmounts({ ...record, ...(pay_method ? { pay_method } : {}) });
  const amount = (n: number | null, unit: string) => n == null ? 'Belum tercatat' : unit === 'IDR' ? rp(n) : `${n.toFixed(2)} ${unit}`;

  if (onOpen) return <Button variant="outline" onClick={onOpen} className="pointer-events-auto mx-3 flex h-auto min-h-16 w-[calc(100%-1.5rem)] items-center justify-between gap-3 rounded-lg bg-card p-3 text-left shadow-lg"><span className="min-w-0"><b className="block text-xs">{LABEL[trip.status] ?? trip.status}</b><span data-no-translate className="block truncate text-[10px] text-muted-foreground">{trip.pickup} → {trip.dropoff}</span></span><b className="shrink-0 text-xs">{rp(trip.total_idr)}</b></Button>;

  return <section className={`bixgo-trip mx-3 my-3 rounded-3xl border border-primary/40 bg-card/90 p-4 shadow-lg backdrop-blur ${lux ? 'bgl-trip' : ''}`} aria-label="Active trip">
    <div className="flex items-center justify-between">
      <b className="text-[11px] uppercase tracking-widest text-primary">Active trip · #{trip.id.slice(0, 8).toUpperCase()}</b>
      <span className="text-[11px] text-muted-foreground">{trip.vehicle}</span>
    </div>
    {lux && (trip.status === 'completed' ? <div className="bgl-done-head"><div className="bgl-done-seal"><CheckCircle2 className="h-14 w-14"/></div><h2>Ride complete</h2><p>Thank you for riding with us</p></div> : <h2 className="bgl-trip-title">{LABEL[trip.status] ?? trip.status}</h2>)}
    <div className="mt-3 flex items-center gap-3">
      <span className="relative grid h-14 w-14 place-items-center rounded-full bg-primary/15">
        {trip.status === 'pending' ? <><span className="absolute inset-0 animate-ping rounded-full bg-primary/25"/><Radar className="h-7 w-7 text-primary"/></> : trip.status === 'completed' ? <CheckCircle2 className="h-7 w-7 text-primary"/> : <CarFront className="h-7 w-7 text-primary"/>}
      </span>
      <div className="min-w-0 flex-1">
        <b className="block text-base">{LABEL[trip.status] ?? trip.status}</b>
        {trip.driver_user_id ? <span className="block truncate text-xs text-muted-foreground">{name}{trip.plate ? ` · ${trip.plate}` : ''}</span> : <span className="block text-xs text-muted-foreground">{trip.status === 'cancelled' ? 'Request closed · no trip charge' : 'Searching nearby drivers across city borders'}</span>}
      </div>
      <b className="text-sm tabular-nums">{rp(trip.total_idr)}</b>
    </div>
    {trip.driver_user_id && <div className="bgl-trip-driver mt-3 flex items-center gap-3 border-t border-border pt-3">
      <Button variant="ghost" className="h-16 w-16 shrink-0 overflow-hidden rounded-full border border-primary/40 p-0" aria-label="View driver ID" onClick={() => setIdOpen(true)}>{photo ? <img src={photo} alt={driver?.name ?? name} className="h-full w-full object-cover" onError={() => setPhoto('')}/> : <span className="text-xl font-bold text-primary">{name.slice(0, 2).toUpperCase()}</span>}</Button>
      <div className="min-w-0 text-xs"><b className="block text-sm">{driver?.name ?? name}</b><p>{driver?.vehicle_model || trip.vehicle} · {driver?.plate || trip.plate}</p><p className="text-primary">{driver?.approved ? 'Active BIXGO partner' : 'Assigned driver'}{driver?.rating != null ? ` · ★ ${driver.rating} (${driver.rating_count})` : ''}</p></div>
    </div>}
    {trip.driver_user_id && ['assigned', 'in_transit'].includes(trip.status) && isDirectTransfer(trip.pay_method) && <BixgoTripPayee id={trip.id} role="rider"/>}
    {trip.status === 'cancelled' && <p className="mt-3 text-xs text-muted-foreground">{trip.cancel_reason}{trip.cancel_note ? ` · ${trip.cancel_note}` : ''} · No cancellation fee</p>}
    {trip.driver_user_id && ['assigned', 'in_transit'].includes(trip.status) && <BixgoTripMap driver={trip.driver_lat != null && trip.driver_lng != null ? { lat: trip.driver_lat, lng: trip.driver_lng } : null} pickup={trip.pickup_lat != null && trip.pickup_lng != null ? { lat: trip.pickup_lat, lng: trip.pickup_lng } : null} at={trip.driver_location_at ?? null}/>}
    <BixgoCancelDialog id={trip.id} role="rider" open={cancelOpen} onClose={() => setCancelOpen(false)} onDone={() => void load()}/>
    <Dialog open={idOpen} onOpenChange={setIdOpen}><DialogContent className="z-[900] bg-background text-foreground"><DialogTitle>BIXGO Driver ID</DialogTitle><DialogDescription>{driver?.approved ? 'Approved partner' : 'Assigned partner'}</DialogDescription>{photo && <img src={photo} alt={name} className="mx-auto h-44 w-44 rounded-lg object-cover"/>}<b className="text-lg">{driver?.name ?? name}</b><p className="text-sm">{driver?.vehicle_model || trip.vehicle} · {trip.plate}</p><p className="break-all text-xs text-muted-foreground">License: {driver?.license_id ?? 'Not available'}</p></DialogContent></Dialog>
    <ol className="mt-3 grid grid-cols-4 gap-1" aria-label="Trip progress">{STEPS.map((s, i) => <li key={s} className={`h-1.5 rounded-full ${i <= idx ? 'bg-primary' : 'bg-muted'}`}/>)}</ol>
    <p className="mt-2 truncate text-xs text-muted-foreground">{trip.pickup} → {trip.dropoff} · {Number(trip.km).toFixed(1)} km · {trip.pay_method}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {trip.driver_user_id && ['assigned', 'in_transit'].includes(trip.status) && <>
        <Button onClick={() => startBixCall(trip.driver_user_id ?? '', name, 'voice')} className="bgl-contact flex flex-1 items-center justify-center gap-1.5 rounded-full bg-primary py-2.5 text-sm font-bold text-primary-foreground"><Phone className="h-4 w-4"/>BIX CALL</Button>
        <BixgoTripChat tripId={trip.id} peerId={trip.driver_user_id} peerName={name} status={trip.status} role="rider"/>
        <Button size="icon" variant="outline" aria-label="Video call driver" title="Video call driver" onClick={() => startBixCall(trip.driver_user_id ?? '', name, 'video')}><Video/></Button>
        <Button asChild size="icon" variant="outline"><a href={tripNavigation(trip.dropoff, trip.dropoff_lat, trip.dropoff_lng)} target="_blank" rel="noopener noreferrer" aria-label="Open route"><Navigation className="h-4 w-4"/></a></Button>
        <Button size="icon" variant="outline" aria-label="Share trip" title="Share trip" onClick={() => void share()}><Share2 className="h-4 w-4"/></Button>
      </>}
      {canCancelTrip(trip.status) && <Button variant="outline" disabled={busy} onClick={() => setCancelOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-destructive/50 py-2.5 text-sm font-bold text-destructive">{busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <X className="h-4 w-4"/>}Cancel trip</Button>}
    </div>
    {lux && trip.status === 'completed' && <div className="bgl-receipt bgl-gold-card"><div className="flex items-start justify-between gap-2"><div><p className="bgl-cap">Total paid</p><p className="bgl-receipt-total">{amount(receipt.gross, receipt.unit)}</p></div><span className="bgl-hex" aria-hidden>BIX</span></div><p className="bgl-cap mt-2">Fare breakdown</p><dl><div><dt>Distance</dt><dd>{Number(trip.km).toFixed(1)} km</dd></div><div><dt>Payment method</dt><dd>{trip.pay_method}</dd></div><div className="bgl-tot"><dt>Total fare</dt><dd>{amount(receipt.gross, receipt.unit)}</dd></div></dl><p className="bgl-cap mt-3">Platform commission</p><dl><div><dt>Platform commission</dt><dd>{amount(receipt.fee, receipt.feeUnit)}</dd></div><div><dt>{receipt.kind === 'cash' ? 'Cash to driver' : 'Paid to driver'}</dt><dd>{amount(receipt.net, receipt.unit)}</dd></div></dl><p className="mt-3 text-[10px] text-muted-foreground">Amounts as recorded for this trip.</p></div>}
    {trip.status === 'completed' && trip.driver_user_id && <div className="mt-3 rounded-2xl border border-primary/30 p-3 text-center">
      {trip.rating ? <p className="text-xs font-bold text-primary">Thanks! You rated {'★'.repeat(trip.rating)}</p> : <>
        <p className="text-xs font-bold">Rate {name}</p>
        <div className="mt-1 flex justify-center gap-1">{[1, 2, 3, 4, 5].map(r => <button key={r} aria-label={`${r} stars`} onClick={() => setStars(r)}><Star className={`${lux ? 'bgl-star h-10 w-10' : 'h-7 w-7'} ${stars >= r ? 'fill-primary text-primary' : 'text-muted-foreground'}`}/></button>)}</div>
        <input value={review} maxLength={200} onChange={e => setReview(e.target.value)} placeholder="Short feedback (optional)" className="form-input mt-2 text-xs"/>
        <button disabled={!stars || busy} onClick={() => void rate()} className="mt-2 w-full rounded-full bg-primary py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">Send rating</button>
      </>}
    </div>}
    {lux && trip.status === 'completed' && trip.driver_user_id && <div className="bgl-tip"><span className="bgl-coin" aria-hidden>BIX</span><div className="min-w-0 flex-1"><b>Leave a tip (optional)</b><small>Show your appreciation</small></div><Link to="/pay" className="bgl-tip-btn">+ Add BIX tip</Link></div>}
    <p className="mt-2 text-[10px] text-muted-foreground">Trip chat stays in BIXGO. Voice and video calls use BIX CALL.</p>
  </section>;
}
