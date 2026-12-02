import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Landmark, Loader2, Minus, PackageCheck, Plus, QrCode, ShieldCheck, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { signPhotos, uploadMerchantPhoto } from '@/lib/bixgo-merchant';
import { BANKS } from '@/lib/bixgo-pay';
import { money } from '@/lib/bixlink';
import { MALL_COURIERS, MALL_STATUS_LABEL, MALL_STEPS, MALL_STEP_LABEL, mallActions, mallTotalIdr, rp, type MallMethods, type MallRole } from '@/lib/mall';

export type MallOrder = Tables<'bix_mall_orders'>;
export const mallOrdersKey = (u?: string) => ['mall-orders', u];
export const mallSellersKey = (u?: string) => ['mall-sellers', u];
const orderNo = (id: string) => `#${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
const copy = (text: string, ok: string) => { void navigator.clipboard?.writeText(text); toast.success(ok); };

/** Sellers that accept direct payment (flags only) and the rupiah reference rate. Signed-in members only. */
export function useMallSellers(userId?: string) {
  return useQuery({ queryKey: mallSellersKey(userId), enabled: !!userId, staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_mall_sellers'); if (error) throw error;
    return data as unknown as { rate: number; sellers: Record<string, MallMethods> };
  } });
}

/** Every BIXMALL order where the member is the buyer or the seller. */
export function useMallOrders(userId?: string) {
  return useQuery({ queryKey: mallOrdersKey(userId), enabled: !!userId, refetchInterval: () => (typeof document !== 'undefined' && document.hidden ? false : 20_000), queryFn: async () => {
    const { data, error } = await supabase.from('bix_mall_orders').select('*').or(`buyer_id.eq.${userId},seller_id.eq.${userId}`).order('created_at', { ascending: false }).limit(100);
    if (error) throw error; return data;
  } });
}

/** Seller's own QR and bank account. Buyers pay the seller directly; BIXLINK never holds the money. */
export function MallSellerPay({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['mall-pay', userId], queryFn: async () => { const { data, error } = await supabase.from('bix_mall_pay_profiles').select('*').eq('user_id', userId).maybeSingle(); if (error) throw error; return data; } });
  const [v, setV] = useState({ qris: false, bank: false, path: '', name: '', acc: '', holder: '' });
  const [img, setImg] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const d = q.data; if (d) setV({ qris: d.accept_qris, bank: d.accept_bank, path: d.qris_path ?? '', name: d.bank_name, acc: d.bank_account, holder: d.bank_holder }); }, [q.data]);
  useEffect(() => { if (v.path) void signPhotos([v.path]).then(m => setImg(m[v.path] ?? '')); else setImg(''); }, [v.path]);
  const upload = async (f?: File) => { if (!f) return; setBusy(true); try { const p = await uploadMerchantPhoto(userId, f); setV(s => ({ ...s, path: p, qris: true })); } catch (e) { toast.error((e as Error).message); } setBusy(false); };
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('bix_mall_pay_set', { p_qris: v.qris, p_bank: v.bank, p_qris_path: v.path, p_bank_name: v.name, p_bank_account: v.acc, p_bank_holder: v.holder });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Payment settings saved'); void q.refetch(); void qc.invalidateQueries({ queryKey: ['mall-sellers'] });
  };
  const ready = (v.qris && !!v.path) || (v.bank && !!v.acc);
  const chip = (k: 'qris' | 'bank', label: string) =>
    <button type="button" aria-pressed={v[k]} onClick={() => setV({ ...v, [k]: !v[k] })} className={`flex-1 rounded-xl border py-2.5 text-xs font-bold ${v[k] ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`}>{v[k] ? '✓ ' : ''}{label}</button>;
  return <section className="mall-panel" aria-label="Store payment account">
    <header className="mall-panel-head"><span className="mall-panel-icon"><QrCode size={18}/></span><div className="min-w-0"><h3>Store payment account</h3><p>Buyers pay straight to your QR or bank account.</p></div><span className={`mall-pill ${ready ? 'is-on' : ''}`}>{ready ? 'Active' : 'Not set'}</span></header>
    <div className="flex gap-2">{chip('qris', 'Accept QR')}{chip('bank', 'Accept bank transfer')}</div>
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border p-2.5">
      {img ? <img src={img} alt="My payment QR" className="h-24 w-24 shrink-0 rounded-lg bg-background object-contain"/> : <span className="grid h-24 w-24 shrink-0 place-items-center rounded-lg bg-muted"><QrCode className="h-9 w-9 text-muted-foreground"/></span>}
      <span className="min-w-0 text-xs text-muted-foreground"><b className="block text-foreground">{v.path ? 'Tap to replace your QR' : 'Add your QR image'}</b>QRIS or e-wallet QR, max 5 MB</span>
      <input type="file" accept="image/*" className="sr-only" onChange={e => void upload(e.target.files?.[0])}/>
    </label>
    <div className="grid gap-2">
      <p className="flex items-center gap-1.5 text-xs font-bold"><Landmark size={14} className="text-primary"/>Bank account</p>
      <select value={v.name} onChange={e => setV({ ...v, name: e.target.value })} className="form-input" aria-label="Bank"><option value="">Choose bank / e-wallet</option>{BANKS.map(b => <option key={b}>{b}</option>)}</select>
      <input value={v.acc} inputMode="numeric" maxLength={30} onChange={e => setV({ ...v, acc: e.target.value.replace(/[^0-9 -]/g, '') })} placeholder="Account number" aria-label="Account number" className="form-input"/>
      <input value={v.holder} maxLength={80} onChange={e => setV({ ...v, holder: e.target.value })} placeholder="Account holder name" aria-label="Account holder name" className="form-input"/>
    </div>
    <p className="mall-note"><ShieldCheck size={13}/>Your account is shown only to a buyer whose order is waiting for payment. Check that the money arrived before you confirm and ship.</p>
    <button type="button" disabled={busy} onClick={() => void save()} className="mall-primary">{busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin"/> : 'Save payment account'}</button>
  </section>;
}

type Payee = { method: 'qris' | 'bank'; total_idr: number; status: string; qris_path?: string | null; bank_name?: string | null; bank_account?: string | null; bank_holder?: string | null };

/** Where the buyer pays for one order, and the "I've paid" step. */
function MallPayee({ order, onChange }: { order: MallOrder; onChange: () => void }) {
  const [p, setP] = useState<Payee | null>(null), [img, setImg] = useState(''), [ref, setRef] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; void supabase.rpc('bix_mall_order_payee', { p_id: order.id }).then(({ data }) => { const v = data as unknown as Payee | null; if (!on) return; setP(v); if (v?.qris_path) void signPhotos([v.qris_path]).then(m => { if (on) setImg(m[v.qris_path!] ?? ''); }); }); return () => { on = false; }; }, [order.id, order.status]);
  if (!p) return null;
  const paid = async () => { setBusy(true); const { error } = await supabase.rpc('bix_mall_order_set', { p_id: order.id, p_action: 'paid', p_ref: ref }); setBusy(false); if (error) toast.error(error.message); else { toast.success('Payment report sent to the seller'); onChange(); } };
  return <div className="mall-payee">
    <div className="flex items-center justify-between gap-2"><b className="text-primary">{p.method === 'qris' ? 'Scan the seller QR' : 'Transfer to the seller'}</b><button type="button" className="mall-amount" onClick={() => copy(String(Math.round(p.total_idr)), 'Amount copied')}><span className="numeric" data-no-translate>{rp(p.total_idr)}</span><Copy size={12}/></button></div>
    {p.method === 'qris' && (img ? <img src={img} alt="Seller payment QR" className="mx-auto h-52 w-52 rounded-xl bg-white object-contain p-1"/> : <p className="text-muted-foreground">QR is not available. Ask the seller in chat.</p>)}
    {p.method === 'bank' && <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 p-2.5" data-no-translate><div className="min-w-0"><p className="font-bold">{p.bank_name}</p><p className="numeric text-base font-bold tracking-wide">{p.bank_account}</p><p className="truncate text-muted-foreground">a.n. {p.bank_holder}</p></div><button type="button" onClick={() => copy(p.bank_account ?? '', 'Account number copied')} className="mall-ghost shrink-0"><Copy size={12}/>Copy</button></div>}
    {order.status === 'pending' ? <div className="grid gap-2"><input value={ref} maxLength={60} onChange={e => setRef(e.target.value)} placeholder="Transfer reference / sender name (optional)" aria-label="Transfer reference" className="form-input"/><button type="button" disabled={busy} onClick={() => void paid()} className="mall-primary">I have paid</button></div>
      : <p className="text-muted-foreground">Payment reported. Waiting for the seller to check the money.</p>}
  </div>;
}

/** Buy a member product: quantity, delivery address and QR/bank choice; payment details appear right after ordering. */
export function MallCheckout({ product, methods, rate, userId, onOrders }: { product: { id: string; title: string; price_usd: number; image_url: string | null }; methods: MallMethods; rate: number; userId: string; onOrders?: () => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [placed, setPlaced] = useState<MallOrder | null>(null);
  const [qty, setQty] = useState(1), [method, setMethod] = useState<'qris' | 'bank'>(methods.qris ? 'qris' : 'bank');
  const [f, setF] = useState({ recipient: '', phone: '', address: '', note: '' });
  const start = () => { setPlaced(null); setQty(1); try { const s = JSON.parse(localStorage.getItem('bix-mall-address') ?? 'null'); if (s) setF(v => ({ ...v, recipient: s.recipient ?? '', phone: s.phone ?? '', address: s.address ?? '' })); } catch { /* ignore */ } setOpen(true); };
  const usd = Math.round(Number(product.price_usd) * qty * 100) / 100;
  const submit = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('bix_mall_order_place', { p_product: product.id, p_qty: qty, p_method: method, p_recipient: f.recipient, p_phone: f.phone, p_address: f.address, p_note: f.note });
    if (error) { setBusy(false); toast.error(error.message); return; }
    localStorage.setItem('bix-mall-address', JSON.stringify({ recipient: f.recipient, phone: f.phone, address: f.address }));
    const { data: row } = await supabase.from('bix_mall_orders').select('*').eq('id', data).maybeSingle();
    setBusy(false); setPlaced(row); void qc.invalidateQueries({ queryKey: mallOrdersKey(userId) }); toast.success('Order placed');
  };
  const refresh = async () => { void qc.invalidateQueries({ queryKey: mallOrdersKey(userId) }); if (placed) { const { data } = await supabase.from('bix_mall_orders').select('*').eq('id', placed.id).maybeSingle(); if (data) setPlaced(data); } };
  return <>
    <button type="button" className="boutique-cta w-full" onClick={start}>Buy now</button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="mall-dialog max-w-sm">
      <DialogHeader><DialogTitle>{placed ? 'Pay the seller' : 'Checkout'}</DialogTitle><DialogDescription>{placed ? <span data-no-translate>{orderNo(placed.id)}</span> : 'Direct payment to the seller · BIXLINK does not hold the money'}</DialogDescription></DialogHeader>
      <div className="flex items-center gap-3">{product.image_url && <img src={product.image_url} alt="" className="h-16 w-12 shrink-0 rounded-lg object-cover"/>}<div className="min-w-0 flex-1"><b className="block truncate" data-no-translate>{product.title}</b><span className="numeric text-xs text-muted-foreground" data-no-translate>{money(Number(product.price_usd))} × {placed?.qty ?? qty}</span></div>
        {!placed && <div className="flex shrink-0 items-center gap-1"><button type="button" aria-label="Decrease quantity" className="mall-step" onClick={() => setQty(n => Math.max(1, n - 1))}><Minus size={14}/></button><span className="numeric w-6 text-center font-bold">{qty}</span><button type="button" aria-label="Increase quantity" className="mall-step" onClick={() => setQty(n => Math.min(99, n + 1))}><Plus size={14}/></button></div>}</div>
      {placed ? <>
        <MallPayee order={placed} onChange={() => void refresh()}/>
        <button type="button" className="mall-ghost w-full justify-center py-2" onClick={() => { setOpen(false); onOrders?.(); }}>View my orders</button>
      </> : <>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Payment method">
          {methods.qris && <button type="button" aria-pressed={method === 'qris'} onClick={() => setMethod('qris')} className={`mall-method ${method === 'qris' ? 'is-on' : ''}`}><QrCode size={16}/>QR</button>}
          {methods.bank && <button type="button" aria-pressed={method === 'bank'} onClick={() => setMethod('bank')} className={`mall-method ${method === 'bank' ? 'is-on' : ''}`}><Landmark size={16}/>Bank transfer</button>}
        </div>
        <div className="grid gap-2">
          <input className="form-input" maxLength={80} placeholder="Recipient name" aria-label="Recipient name" value={f.recipient} onChange={e => setF({ ...f, recipient: e.target.value })}/>
          <input className="form-input" maxLength={30} inputMode="tel" placeholder="Phone / WhatsApp" aria-label="Phone / WhatsApp" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })}/>
          <textarea className="form-input min-h-16" maxLength={400} placeholder="Full delivery address" aria-label="Full delivery address" value={f.address} onChange={e => setF({ ...f, address: e.target.value })}/>
          <input className="form-input" maxLength={300} placeholder="Note for the seller (optional)" aria-label="Note for the seller" value={f.note} onChange={e => setF({ ...f, note: e.target.value })}/>
        </div>
        <div className="mall-total"><span>Total to pay</span><div className="text-right" data-no-translate><b className="numeric block text-base text-primary">{rp(mallTotalIdr(Number(product.price_usd), qty, rate))}</b><small className="numeric text-muted-foreground">{money(usd)}</small></div></div>
        <p className="mall-note"><Truck size={13}/>Delivery cost is agreed with the seller and is not included.</p>
        <button type="button" disabled={busy || f.recipient.trim().length < 2 || f.phone.trim().length < 6 || f.address.trim().length < 10} onClick={() => void submit()} className="mall-primary">{busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin"/> : 'Place order & see payment'}</button>
      </>}
    </DialogContent></Dialog>
  </>;
}

/** One side's order list: buyers pay and confirm arrival, sellers confirm the money and ship. */
export function MallOrders({ userId, role }: { userId: string; role: MallRole }) {
  const qc = useQueryClient(), q = useMallOrders(userId);
  const [busy, setBusy] = useState(''), [ship, setShip] = useState<Record<string, { courier: string; tracking: string }>>({});
  const list = (q.data ?? []).filter(o => (role === 'buyer' ? o.buyer_id : o.seller_id) === userId);
  const refresh = () => void qc.invalidateQueries({ queryKey: mallOrdersKey(userId) });
  const act = async (o: MallOrder, action: string, ok: string) => {
    const s = ship[o.id] ?? { courier: MALL_COURIERS[0]!, tracking: '' };
    setBusy(o.id);
    const { error } = await supabase.rpc('bix_mall_order_set', { p_id: o.id, p_action: action, p_courier: s.courier, p_tracking: s.tracking });
    setBusy('');
    if (error) toast.error(error.message); else { toast.success(ok); refresh(); }
  };
  if (q.isPending) return <p className="py-4 text-sm text-muted-foreground">Loading orders…</p>;
  if (q.isError) return <p role="alert" className="py-4 text-sm text-destructive">Orders unavailable.</p>;
  if (!list.length) return <p className="mall-empty"><PackageCheck size={22}/>{role === 'buyer' ? 'No member store orders yet.' : 'No incoming orders yet.'}</p>;
  return <div className="grid gap-3">{list.map(o => {
    const idx = MALL_STEPS.indexOf(o.status as typeof MALL_STEPS[number]), can = mallActions(o.status, role), s = ship[o.id] ?? { courier: MALL_COURIERS[0]!, tracking: '' }, off = busy === o.id;
    return <article key={o.id} className="mall-order">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="block truncate" data-no-translate>{o.title}</b><span className="numeric text-[11px] text-muted-foreground" data-no-translate>{orderNo(o.id)} · {o.qty} × {money(Number(o.price_usd))}</span></div><div className="shrink-0 text-right" data-no-translate><b className="numeric block text-primary">{rp(o.total_idr)}</b><small className="text-muted-foreground">{o.pay_method === 'qris' ? 'QR' : 'Bank'}</small></div></div>
      <p className={`mall-status ${idx < 0 ? 'is-off' : ''}`}>{MALL_STATUS_LABEL[o.status] ?? o.status}</p>
      {idx >= 0 && <ol className="mall-steps" aria-label="Order progress">{MALL_STEPS.map((st, i) => <li key={st} className={i <= idx ? 'is-done' : ''}>{MALL_STEP_LABEL[st]}</li>)}</ol>}
      {role === 'seller' && idx >= 0 && <div className="mall-ship" data-no-translate><b>{o.recipient} · {o.phone}</b><span>{o.address}</span>{o.note && <em>“{o.note}”</em>}{o.pay_ref && <small>Ref: {o.pay_ref}</small>}</div>}
      {role === 'buyer' && (o.status === 'pending' || o.status === 'paid') && <MallPayee order={o} onChange={refresh}/>}
      {(o.status === 'shipped' || o.status === 'completed') && <button type="button" className="mall-ghost" onClick={() => copy(o.tracking_number || o.courier, 'Copied')}><Truck size={13}/><span data-no-translate>{o.courier}{o.tracking_number ? ` · ${o.tracking_number}` : ''}</span><Copy size={12}/></button>}
      {can.includes('ship') && <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2"><select aria-label="Courier" className="form-input" value={s.courier} onChange={e => setShip({ ...ship, [o.id]: { ...s, courier: e.target.value } })}>{MALL_COURIERS.map(c => <option key={c}>{c}</option>)}</select><input aria-label="Tracking number" placeholder="Tracking number" maxLength={60} className="form-input min-w-0" value={s.tracking} onChange={e => setShip({ ...ship, [o.id]: { ...s, tracking: e.target.value } })}/></div>}
      {can.length > 0 && !(role === 'buyer' && o.status === 'pending') && <div className="flex gap-2">
        {can.includes('confirm') && <button type="button" disabled={off} className="mall-primary flex-1" onClick={() => void act(o, 'confirm', 'Payment confirmed')}>Money received</button>}
        {can.includes('reject') && <button type="button" disabled={off} className="mall-danger" onClick={() => void act(o, 'reject', 'Order declined')}>Decline</button>}
        {can.includes('ship') && <button type="button" disabled={off} className="mall-primary flex-1" onClick={() => void act(o, 'ship', 'Marked as shipped')}>Mark as shipped</button>}
        {can.includes('received') && <button type="button" disabled={off} className="mall-primary flex-1" onClick={() => void act(o, 'received', 'Order completed')}>Item received</button>}
      </div>}
      {role === 'buyer' && o.status === 'pending' && <button type="button" disabled={off} className="mall-danger self-start" onClick={() => void act(o, 'cancel', 'Order cancelled')}>Cancel order</button>}
    </article>;
  })}</div>;
}
