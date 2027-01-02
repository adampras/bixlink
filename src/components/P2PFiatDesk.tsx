import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, BadgeCheck, Banknote, CheckCircle2, Clock, Copy, QrCode, ShieldCheck, Upload, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useFiatGateway, type FiatMe } from '@/components/FiatGateway';
import { FIAT_CURRENCIES, MERCHANT_STATUS, fiatCurrency, fiatMethodLabel, fiatTotal, fmtFiat, merchantHoldsCollateral, FIAT_PRESET_KEY } from '@/lib/fiat-gateway';

// price_idr / min_idr / total_idr hold amounts in the row's own currency and amount_bix / remaining_bix the row's asset, BIX or USDT (legacy column names).
// An ad's seller_id is its advertiser: on a 'buy' ad that member buys BIX and pays the local currency.
type Ad = { id: string; seller_id: string; price_idr: number; remaining_bix: number; min_idr: number; methods: string[]; status: string; currency: string; side: 'sell' | 'buy'; asset: 'BIX' | 'USDT' };
type Order = { id: string; ad_id: string; seller_id: string; buyer_id: string; amount_bix: number; price_idr: number; total_idr: number; currency: string; asset: 'BIX' | 'USDT'; method: string; status: string; proof_path: string | null; note: string | null; expires_at: string; paid_at: string | null; created_at: string };
type Profile = { bank_name: string; bank_account: string; bank_holder: string; qris_path: string | null };
type Merchants = Record<string, number>;

const rpc = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await supabase.rpc(fn as never, args as never); if (error) throw new Error(error.message); return data as unknown; };
const bixN = (n: number) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const BANKS = ['BCA', 'Mandiri', 'BRI', 'BNI', 'BSI', 'CIMB', 'Maybank', 'Public Bank', 'RHB', 'DBS', 'OCBC', 'UOB', 'ICBC', 'SBI', 'HDFC', 'Emirates NBD', 'FNB', 'Standard Bank'];
const CUR_KEY = 'bix-fiat-cur';

export const FIAT_STATUS: Record<string, { label: string; cls: string }> = {
  pending_pay: { label: 'Menunggu pembayaran pembeli', cls: 'bg-chart-3/15 text-chart-3' },
  paid: { label: 'Pembeli sudah bayar · penjual cek rekening', cls: 'bg-primary/15 text-primary' },
  disputed: { label: 'Banding · ditinjau admin', cls: 'bg-destructive/15 text-destructive' },
  released: { label: 'Selesai · aset masuk ke pembeli', cls: 'bg-chart-2/15 text-chart-2' },
  cancelled: { label: 'Dibatalkan', cls: 'bg-muted text-muted-foreground' },
  expired: { label: 'Kedaluwarsa (lewat 15 menit)', cls: 'bg-muted text-muted-foreground' },
  refunded: { label: 'Aset dikembalikan ke penjual', cls: 'bg-muted text-muted-foreground' },
};

async function signed(path: string | null) { if (!path) return ''; const { data } = await supabase.storage.from('bix-p2p').createSignedUrl(path, 900); return data?.signedUrl ?? ''; }
async function upload(uid: string, kind: string, file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Maksimal 5 MB');
  if (!/^image\//.test(file.type)) throw new Error('Hanya gambar');
  const path = `${uid}/${kind}-${Date.now()}.${(file.name.split('.').pop() || 'jpg').replace(/[^a-z0-9]/gi, '').slice(0, 5)}`;
  const { error } = await supabase.storage.from('bix-p2p').upload(path, file, { upsert: true, contentType: file.type });
  if (error) throw new Error(error.message);
  return path;
}
function useNow() { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), 1000); return () => clearInterval(t); }, []); return n; }

/** Member-to-member BIX trade paid in local currency by bank transfer / QR outside the app; the seller's BIX sits in escrow until the seller confirms receipt. */
export function P2PFiatDesk({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['p2p-fiat', userId], refetchInterval: () => (document.hidden ? false : 10_000),
    queryFn: async () => {
      await supabase.rpc('bix_p2p_fiat_expire' as never);
      const [ads, orders, prof, mer] = await Promise.all([
        supabase.from('bix_p2p_fiat_ads' as never).select('*').in('status', ['open']).order('price_idr').limit(200),
        supabase.from('bix_p2p_fiat_orders' as never).select('*').or(`buyer_id.eq.${userId},seller_id.eq.${userId}`).order('created_at', { ascending: false }).limit(30),
        supabase.from('bix_p2p_pay_profiles' as never).select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('bix_fiat_merchants').select('user_id, collateral_bix').eq('status', 'active').limit(500),
      ]);
      const merchants: Merchants = {};
      for (const m of mer.data ?? []) merchants[m.user_id] = Number(m.collateral_bix);
      return { ads: (ads.data ?? []) as unknown as Ad[], orders: (orders.data ?? []) as unknown as Order[], profile: (prof.data ?? null) as unknown as Profile | null, merchants };
    },
  });
  const [tab, setTab] = useState<'buy' | 'sell' | 'orders'>('buy');
  const [cur, setCur] = useState('IDR');
  useEffect(() => { try { const c = localStorage.getItem(CUR_KEY); if (c) setCur(fiatCurrency(c).code); } catch { /* storage blocked */ } }, []);
  const pickCur = (c: string) => { setCur(c); try { localStorage.setItem(CUR_KEY, c); } catch { /* storage blocked */ } };
  const [asset, setAsset] = useState<'BIX' | 'USDT'>('BIX');
  const [take, setTake] = useState<Ad | null>(null);
  // Arriving from Wallet → QR 5 Negara: open on USDT and the side the member chose, once.
  useEffect(() => { try { const p = localStorage.getItem(FIAT_PRESET_KEY); if (p === 'buy' || p === 'sell') { localStorage.removeItem(FIAT_PRESET_KEY); setAsset('USDT'); setTab(p); } } catch { /* storage blocked */ } }, []);
  const [open, setOpen] = useState<string | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['p2p-fiat'] }); qc.invalidateQueries({ queryKey: ['p2p-bal'] }); qc.invalidateQueries({ queryKey: ['fiat-gateway'] }); };
  const d = q.data;
  const gw = useFiatGateway(userId);
  const merchants = d?.merchants ?? {};
  const active = (d?.orders ?? []).filter(o => ['pending_pay', 'paid', 'disputed'].includes(o.status)).length;
  const order = d?.orders.find(o => o.id === open) ?? null;
  // Closed for this member's network: nothing new can start, but running orders and own ads can still be finished.
  const closed = gw?.open === false;
  const mine = (d?.ads ?? []).filter(a => a.seller_id === userId);
  // Official merchants first, then best price for the member: cheapest to buy from, highest to sell to.
  const market = (side: 'sell' | 'buy') => (d?.ads ?? []).filter(a => a.seller_id !== userId && a.currency === cur && a.asset === asset && a.side === side)
    .sort((a, b) => Number(b.seller_id in merchants) - Number(a.seller_id in merchants) || (side === 'sell' ? a.price_idr - b.price_idr : b.price_idr - a.price_idr));
  const view = closed ? 'orders' : tab;
  // Arriving from Wallet: the desks above load late and push this one down, so settle the scroll once more.
  useEffect(() => { if (window.location.hash !== '#p2p-fiat') return; const go = () => document.getElementById('p2p-fiat')?.scrollIntoView({ block: 'start' }); go(); const t = setTimeout(go, 1500); return () => clearTimeout(t); }, []);
  if (closed && !(d?.orders ?? []).length && !mine.length && !merchantHoldsCollateral(gw?.merchant?.status)) return null;

  const adRow = (a: Ad) => { const m = merchants[a.seller_id]; const sell = a.side === 'sell'; return <button key={a.id} onClick={() => setTake(a)} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-left active:scale-[.98]">
    <span className="min-w-0">
      {m !== undefined ? <b className="flex items-center gap-1 text-sm text-chart-2"><BadgeCheck size={14} className="shrink-0" /><span className="truncate">Merchant Resmi ·{a.seller_id.slice(-5).toUpperCase()}</span></b> : <b className="text-sm">{sell ? 'Penjual' : 'Pembeli'} ·{a.seller_id.slice(-5).toUpperCase()}</b>}
      <small className="block text-muted-foreground">{sell ? 'Stok' : 'Butuh'} {bixN(a.remaining_bix)} {a.asset} · min {fmtFiat(a.min_idr, a.currency)} · {a.methods.map(x => fiatMethodLabel(x, a.currency)).join(' / ')}</small>
      {m !== undefined && <small className="block text-[10px] text-muted-foreground">Agunan terkunci {bixN(m)} BIX</small>}
    </span>
    <span className="shrink-0 text-right"><b className="text-primary">{fmtFiat(a.price_idr, a.currency)}</b><small className="block text-[10px] text-muted-foreground">per {a.asset}</small><span className="rounded bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">{sell ? 'BELI' : 'JUAL'}</span></span>
  </button>; };

  return <section id="p2p-fiat" className="p2p-panel grid scroll-mt-24 gap-3" aria-label="P2P Bank dan QRIS">
    <header className="flex items-center justify-between gap-2">
      <div><b className="text-sm tracking-wide">P2P BANK / QRIS · MATA UANG LOKAL</b><p className="text-[11px] text-muted-foreground">BIX atau USDT penjual dikunci di escrow · dilepas hanya setelah penjual cek uang masuk</p></div>
      <ShieldCheck size={20} className="shrink-0 text-chart-2" />
    </header>
    {closed && <p role="status" className="rounded-xl border border-chart-3/40 bg-chart-3/10 p-2 text-xs">Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda. Pesanan yang berjalan tetap bisa diselesaikan.</p>}
    {!closed && <>
      <div role="group" aria-label="Mata uang" className="flex gap-1 overflow-x-auto pb-1">
        {FIAT_CURRENCIES.filter(c => !(gw?.closed ?? []).includes(c.code)).map(c => <button key={c.code} title={c.label} aria-pressed={cur === c.code} onClick={() => pickCur(c.code)} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${cur === c.code ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`}>{c.code}</button>)}
      </div>
      <div role="group" aria-label="Aset" className="grid grid-cols-2 gap-1 rounded-xl border border-border p-1 text-xs font-bold">
        {(['BIX', 'USDT'] as const).map(a => <button key={a} aria-pressed={asset === a} onClick={() => setAsset(a)} className={`rounded-lg py-1.5 ${asset === a ? 'bg-chart-2/20 text-chart-2' : 'text-muted-foreground'}`}>{a}{a === 'USDT' ? ' · via Merchant Resmi' : ''}</button>)}
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-border p-1 text-xs font-bold">
        {(['buy', 'sell', 'orders'] as const).map(t => <button key={t} onClick={() => setTab(t)} className={`rounded-lg py-2 ${tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{t === 'buy' ? `Beli ${asset}` : t === 'sell' ? `Jual ${asset}` : `Pesanan${active ? ` (${active})` : ''}`}</button>)}
      </div>
    </>}

    {view === 'buy' && <div className="grid gap-2">
      {market('sell').length === 0 && <p className="text-xs text-muted-foreground">Belum ada iklan jual {asset} dalam {cur}. {asset === 'USDT' ? 'USDT dijual oleh Merchant Resmi; coba mata uang lain.' : 'Coba mata uang lain atau pasang iklan di tab Jual BIX.'}</p>}
      {market('sell').map(adRow)}
    </div>}

    {view === 'sell' && <div className="grid gap-3">
      <div className="grid gap-2">
        <small className="font-bold text-muted-foreground">JUAL CEPAT KE MERCHANT RESMI · {cur}</small>
        {market('buy').length === 0 && <p className="text-xs text-muted-foreground">Belum ada Merchant Resmi yang membeli {asset} dalam {cur}.</p>}
        {market('buy').map(adRow)}
      </div>
      <SellPanel userId={userId} cur={cur} asset={asset} gw={gw} profile={d?.profile ?? null} ads={mine} onDone={refresh} />
    </div>}
    {closed && <MyAds ads={mine} onDone={refresh} />}
    {closed && merchantHoldsCollateral(gw?.merchant?.status) && gw && <MerchantCard gw={gw} hasProfile onDone={refresh} />}

    {view === 'orders' && <div className="grid gap-2">
      {(d?.orders ?? []).length === 0 && <p className="text-xs text-muted-foreground">Belum ada pesanan.</p>}
      {(d?.orders ?? []).map(o => { const st = FIAT_STATUS[o.status] ?? { label: o.status, cls: '' }; return <button key={o.id} onClick={() => setOpen(o.id)} className="grid gap-1 rounded-xl border border-border bg-background/60 px-3 py-2 text-left text-xs">
        <span className="flex justify-between gap-2"><b>{o.buyer_id === userId ? 'Beli' : 'Jual'} {bixN(o.amount_bix)} {o.asset}</b><b>{fmtFiat(o.total_idr, o.currency)}</b></span>
        <span className={`w-fit rounded px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
      </button>; })}
    </div>}

    <ul className="grid gap-1 rounded-xl bg-background/50 p-3 text-[11px] text-muted-foreground">
      <li>🔒 BIX atau USDT penjual dikunci sistem selama transaksi — tidak bisa dibatalkan sepihak.</li>
      <li>💵 USDT hanya lewat Merchant Resmi. USDT yang dibeli masuk saldo sebagai deposit riil; hanya USDT yang bisa ditarik yang boleh dijual.</li>
      <li>⏱️ Pembeli wajib bayar dalam 15 menit, jika tidak pesanan batal otomatis.</li>
      <li>🏦 Penjual: lepas aset hanya setelah uang terlihat di mutasi m-Banking, jangan percaya foto struk saja.</li>
      <li>✅ Merchant Resmi disetujui Admin 1 dan mengunci agunan BIX selama bertugas.</li>
      <li>⚖️ Ada masalah? Tekan Banding — admin meninjau bukti dan memutuskan.</li>
      <li>🚫 Jangan transaksi di luar aplikasi atau ke rekening atas nama berbeda.</li>
    </ul>

    {take && <TakeDialog ad={take} merchant={take.seller_id in merchants} onClose={() => setTake(null)} onDone={id => { setTake(null); refresh(); setTab('orders'); setOpen(id); }} />}
    {order && <OrderDialog order={order} userId={userId} onClose={() => setOpen(null)} onDone={refresh} />}
  </section>;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[80] grid place-items-end bg-background/90 p-3 sm:place-items-center" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} className="grid max-h-[92dvh] w-full max-w-md gap-3 overflow-y-auto rounded-2xl border border-primary/40 bg-card p-4" onClick={e => e.stopPropagation()}>
      <div className="flex items-start justify-between"><b>{title}</b><button aria-label="Tutup" onClick={onClose}><X size={18} /></button></div>
      {children}
    </div>
  </div>;
}

function TakeDialog({ ad, merchant, onClose, onDone }: { ad: Ad; merchant: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const [bix, setBix] = useState(''); const [method, setMethod] = useState(ad.methods[0] ?? 'bank'); const [busy, setBusy] = useState(false);
  // Taking a buy ad is a cash-out: this member's BIX is locked and the advertiser pays to this member's account.
  const cashOut = ad.side === 'buy';
  const n = Number(bix) || 0; const total = fiatTotal(n, ad.price_idr, ad.currency);
  const go = async () => { setBusy(true); try { const id = await rpc('bix_p2p_fiat_take', { p_ad: ad.id, p_amount: n, p_method: method }) as string; toast.success(cashOut ? `${ad.asset} dikunci · pembeli membayar dalam 15 menit` : 'Pesanan dibuat · bayar dalam 15 menit'); onDone(id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  return <Sheet title={`${cashOut ? 'Jual' : 'Beli'} ${ad.asset} · ${fmtFiat(ad.price_idr, ad.currency)}/${ad.asset}`} onClose={onClose}>
    {merchant && <p className="flex items-center gap-1 text-xs font-bold text-chart-2"><BadgeCheck size={14} />Merchant Resmi · agunan terkunci</p>}
    <label className="text-xs font-semibold">{`Jumlah ${ad.asset} (${cashOut ? 'dibutuhkan' : 'stok'} ${bixN(ad.remaining_bix)})`}<input inputMode="decimal" value={bix} onChange={e => setBix(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-base" /></label>
    <div className="flex gap-2">{ad.methods.map(m => <button key={m} onClick={() => setMethod(m)} aria-pressed={method === m} className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-2 text-xs font-bold ${method === m ? 'border-primary text-primary' : 'border-border'}`}>{m === 'bank' ? <Banknote size={14} /> : <QrCode size={14} />}{fiatMethodLabel(m, ad.currency)}</button>)}</div>
    <p className="rounded-lg bg-background p-2 text-sm">{cashOut ? 'Anda terima' : 'Total bayar'} <b className="text-primary">{fmtFiat(total, ad.currency)}</b><small className="block text-[10px] text-muted-foreground">Minimal {fmtFiat(ad.min_idr, ad.currency)} · {cashOut ? 'dibayar ke rekening di Profil Pembayaran Anda; aset dilepas setelah Anda cek uang masuk' : 'rekening penjual muncul setelah pesanan dibuat'}</small></p>
    <button disabled={busy || n <= 0 || n > Number(ad.remaining_bix) || total < Number(ad.min_idr)} onClick={go} className="rounded-xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">{busy ? 'Memproses…' : cashOut ? `Kunci ${ad.asset} & buat pesanan` : 'Buat pesanan'}</button>
  </Sheet>;
}

function OrderDialog({ order: o, userId, onClose, onDone }: { order: Order; userId: string; onClose: () => void; onDone: () => void }) {
  const now = useNow(); const buyer = o.buyer_id === userId; const [busy, setBusy] = useState(false); const [ok, setOk] = useState(false);
  const [payee, setPayee] = useState<Profile & { method: string } | null>(null); const [qr, setQr] = useState(''); const [proof, setProof] = useState('');
  useEffect(() => {
    if (buyer && ['pending_pay', 'paid', 'disputed'].includes(o.status)) void rpc('bix_p2p_fiat_payee', { p_order: o.id }).then(async p => { const v = p as (Profile & { method: string }) | null; setPayee(v); if (v?.qris_path && o.method === 'qris') setQr(await signed(v.qris_path)); }).catch(() => {});
    void signed(o.proof_path).then(setProof);
  }, [o.id, o.status, o.proof_path, buyer, o.method]);
  const left = Math.max(0, new Date(o.expires_at).getTime() - now); const mm = String(Math.floor(left / 60000)).padStart(2, '0'); const ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  const act = async (action: string, proofPath: string | null = null) => { setBusy(true); try { await rpc('bix_p2p_fiat_act', { p_order: o.id, p_action: action, p_proof: proofPath }); toast.success(action === 'release' ? `${o.asset} dilepas ke pembeli` : action === 'paid' ? 'Bukti terkirim · menunggu penjual' : action === 'dispute' ? 'Banding dikirim ke admin' : 'Pesanan dibatalkan'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const sendProof = async (f: File | undefined) => { if (!f) return; setBusy(true); try { const p = await upload(userId, 'proof', f); setBusy(false); await act('paid', p); } catch (e) { toast.error((e as Error).message); setBusy(false); } };
  const copy = (v: string) => { navigator.clipboard.writeText(v); toast.success('Disalin'); };
  const st = FIAT_STATUS[o.status] ?? { label: o.status, cls: '' };
  const total = fmtFiat(o.total_idr, o.currency);
  return <Sheet title={`${buyer ? 'Beli' : 'Jual'} ${bixN(o.amount_bix)} ${o.asset}`} onClose={onClose}>
    <span className={`w-fit rounded px-2 py-1 text-[11px] font-bold ${st.cls}`}>{st.label}</span>
    <p className="rounded-lg bg-background p-2 text-sm">Total <b className="text-primary">{total}</b> · {fmtFiat(o.price_idr, o.currency)}/{o.asset} · {fiatMethodLabel(o.method, o.currency)}</p>
    {o.status === 'pending_pay' && <p className="flex items-center gap-1 text-xs font-bold text-chart-3"><Clock size={14} />Sisa waktu bayar {mm}:{ss}</p>}
    {o.note && <p className="text-xs text-muted-foreground">{o.note}</p>}

    {buyer && payee && o.status === 'pending_pay' && <div className="grid gap-2 rounded-xl border border-primary/30 bg-background p-3 text-xs">
      <b>1 · Transfer tepat {total} ke penjual</b>
      {o.method === 'bank' ? <>
        <span>{payee.bank_name} · a.n. <b>{payee.bank_holder}</b></span>
        <button onClick={() => copy(payee.bank_account.replace(/\D/g, ''))} className="flex items-center justify-between rounded-lg bg-card p-2 font-mono text-sm">{payee.bank_account}<Copy size={14} /></button>
      </> : qr ? <img src={qr} alt="QR penjual" className="mx-auto max-h-64 rounded-lg bg-card" /> : <span>Memuat QR…</span>}
      <button onClick={() => copy(String(o.total_idr))} className="flex items-center justify-center gap-1 rounded-lg border border-border py-2 font-semibold"><Copy size={14} />Salin nominal</button>
      <small className="text-muted-foreground">Pastikan nama penerima sama. Jangan tulis kata “BIX/USDT/crypto” di berita transfer.</small>
      <b className="mt-1">2 · Unggah bukti transfer</b>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary py-3 font-bold text-primary-foreground"><Upload size={16} />{busy ? 'Mengirim…' : 'Saya sudah bayar · unggah bukti'}<input type="file" accept="image/*" className="hidden" disabled={busy} onChange={e => sendProof(e.target.files?.[0])} /></label>
      <button disabled={busy} onClick={() => act('cancel')} className="text-xs text-muted-foreground underline">Batalkan pesanan (belum bayar)</button>
    </div>}

    {proof && <a href={proof} target="_blank" rel="noreferrer" className="text-xs"><img src={proof} alt="Bukti transfer" className="max-h-56 rounded-lg border border-border" /><span className="underline">Lihat bukti transfer</span></a>}

    {!buyer && o.status === 'pending_pay' && <p className="text-xs text-muted-foreground">{o.asset} Anda terkunci aman. Menunggu pembeli transfer dan mengunggah bukti.</p>}
    {!buyer && ['paid', 'disputed'].includes(o.status) && <div className="grid gap-2 rounded-xl border border-chart-3/40 bg-background p-3 text-xs">
      <p className="flex gap-1 font-bold text-chart-3"><AlertTriangle size={14} className="shrink-0" />Buka m-Banking Anda dulu. Foto struk bisa dipalsukan.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} className="mt-0.5" />Saya sudah membuka m-Banking dan dana {total} benar-benar masuk di mutasi rekening saya.</label>
      <button disabled={busy || !ok} onClick={() => act('release')} className="flex items-center justify-center gap-2 rounded-xl bg-chart-2 py-3 font-bold text-background disabled:opacity-50"><CheckCircle2 size={16} />Konfirmasi & lepas {o.asset}</button>
    </div>}
    {o.status === 'paid' && <button disabled={busy} onClick={() => act('dispute')} className="rounded-xl border border-destructive/50 py-2 text-xs font-bold text-destructive">Banding ke admin</button>}
  </Sheet>;
}

function SellPanel({ userId, cur, asset, gw, profile, ads, onDone }: { userId: string; cur: string; asset: 'BIX' | 'USDT'; gw: FiatMe | undefined; profile: Profile | null; ads: Ad[]; onDone: () => void }) {
  const c = fiatCurrency(cur);
  const [p, setP] = useState<Profile>({ bank_name: '', bank_account: '', bank_holder: '', qris_path: null });
  useEffect(() => { if (profile) setP(profile); }, [profile]);
  const [qrUrl, setQrUrl] = useState(''); useEffect(() => { void signed(p.qris_path).then(setQrUrl); }, [p.qris_path]);
  const [price, setPrice] = useState(''); const [amt, setAmt] = useState(''); const [min, setMin] = useState('');
  const [side, setSide] = useState<'sell' | 'buy'>('sell');
  const [methods, setMethods] = useState<string[]>(['bank']); const [busy, setBusy] = useState(false);
  const hasBank = !!(profile?.bank_account && profile.bank_holder); const hasQr = !!profile?.qris_path;
  const isMerchant = gw?.merchant?.status === 'active';
  const buying = isMerchant && side === 'buy';
  const canPost = isMerchant || (asset === 'BIX' && !gw?.merchantOnly);
  const saveProfile = async () => { setBusy(true); try { await rpc('bix_p2p_set_pay', { p_bank_name: p.bank_name, p_bank_account: p.bank_account, p_bank_holder: p.bank_holder, p_qris_path: p.qris_path ?? '' }); toast.success('Profil pembayaran tersimpan'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const qrUp = async (f?: File) => { if (!f) return; try { const path = await upload(userId, 'qris', f); setP(v => ({ ...v, qris_path: path })); toast.message('QR terunggah · tekan Simpan'); } catch (e) { toast.error((e as Error).message); } };
  const post = async () => { setBusy(true); try { await rpc('bix_p2p_fiat_post', { p_price: Number(price), p_amount: Number(amt), p_min: Number(min) || c.minOrder, p_methods: methods, p_currency: c.code, p_side: buying ? 'buy' : 'sell', p_asset: asset }); toast.success(buying ? 'Iklan beli aktif' : `Iklan aktif · ${asset} dikunci di escrow`); setAmt(''); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const total = useMemo(() => fiatTotal(Number(amt), Number(price), c.code), [amt, price, c.code]);
  const priceOk = Number(price) >= c.minPrice && Number(price) <= c.maxPrice;
  // A buy ad pays out, so it does not need this member's own account details.
  const methodOk = (k: string) => buying || (k === 'bank' ? hasBank : hasQr);
  const inp = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
  return <div className="grid gap-3">
    <details className="rounded-xl border border-border p-3" open={!hasBank && !hasQr}>
      <summary className="cursor-pointer text-xs font-bold">Profil pembayaran {hasBank || hasQr ? '✓' : '(wajib diisi)'}</summary>
      <div className="mt-2 grid gap-2 text-xs">
        <label>Nama bank<input list="bix-fiat-banks" value={p.bank_name} maxLength={40} onChange={e => setP({ ...p, bank_name: e.target.value })} className={inp} placeholder="mis. BCA, Maybank, DBS" /></label>
        <datalist id="bix-fiat-banks">{BANKS.map(b => <option key={b} value={b} />)}</datalist>
        <label>Nomor rekening<input inputMode="numeric" value={p.bank_account} onChange={e => setP({ ...p, bank_account: e.target.value })} className={inp} /></label>
        <label>Nama pemilik rekening (sesuai buku tabungan)<input value={p.bank_holder} maxLength={80} onChange={e => setP({ ...p, bank_holder: e.target.value })} className={inp} /></label>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border p-2"><QrCode size={16} />{p.qris_path ? 'Ganti gambar QR' : 'Unggah gambar QR pembayaran (opsional)'}<input type="file" accept="image/*" className="hidden" onChange={e => qrUp(e.target.files?.[0])} /></label>
        {qrUrl && <img src={qrUrl} alt="QR saya" className="max-h-40 w-fit rounded-lg" />}
        <button disabled={busy} onClick={saveProfile} className="rounded-lg bg-primary py-2 font-bold text-primary-foreground disabled:opacity-50">Simpan profil</button>
        <small className="text-muted-foreground">Rekening hanya terlihat oleh pembeli yang sedang punya pesanan aktif dengan Anda.</small>
      </div>
    </details>
    {canPost ? <div className="grid gap-2 text-xs">
      <b>{`Pasang iklan ${buying ? 'beli' : 'jual'} ${asset} · ${c.code}`}</b>
      {isMerchant && <div role="group" aria-label="Jenis iklan" className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1 font-bold">
        {(['sell', 'buy'] as const).map(s => <button key={s} aria-pressed={side === s} onClick={() => setSide(s)} className={`rounded-md py-1.5 ${side === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{s === 'sell' ? `Saya jual ${asset}` : `Saya beli ${asset}`}</button>)}
      </div>}
      <div className="grid grid-cols-2 gap-2">
        <label>{`Harga per ${asset} (${c.code})`}<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} className={inp} placeholder={`${c.minPrice} – ${c.maxPrice.toLocaleString('id-ID')}`} /></label>
        <label>{`Jumlah ${asset}`}<input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} className={inp} /></label>
      </div>
      <label>{`Minimal pesanan (${c.code})`}<input inputMode="decimal" value={min} onChange={e => setMin(e.target.value)} className={inp} placeholder={String(c.minOrder)} /></label>
      <div className="flex gap-2">{(['bank', 'qris'] as const).map(k => { const en = methodOk(k); return <label key={k} className={`flex flex-1 items-center gap-2 rounded-lg border border-border p-2 ${en ? '' : 'opacity-50'}`}><input type="checkbox" disabled={!en} checked={en && methods.includes(k)} onChange={e => setMethods(m => e.target.checked ? [...m.filter(x => x !== k), k] : m.filter(x => x !== k))} />{fiatMethodLabel(k, c.code)}</label>; })}</div>
      <p className="rounded-lg bg-background p-2">Nilai iklan ≈ <b className="text-primary">{fmtFiat(total, c.code)}</b> · {buying ? `${asset} member dikunci saat mereka menerima iklan ini; Anda membayar ke rekening mereka dalam 15 menit.` : `${asset} langsung dikunci sampai terjual atau iklan ditutup.`}</p>
      <button disabled={busy || !(Number(amt) > 0) || !priceOk || !methods.some(methodOk)} onClick={post} className="rounded-xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50">Pasang iklan</button>
    </div> : <p className="rounded-xl border border-border p-3 text-xs text-muted-foreground">{asset === 'USDT' ? 'Iklan USDT hanya dipasang Merchant Resmi.' : 'Saat ini hanya Merchant Resmi yang memasang iklan.'} Anda tetap bisa menjual {asset} ke Merchant Resmi di atas.</p>}
    <MyAds ads={ads} onDone={onDone} />
    {gw && <MerchantCard gw={gw} hasProfile={hasBank || hasQr} onDone={onDone} />}
  </div>;
}

/** Official merchant status: apply by locking BIX collateral, approved only by Admin 1; the collateral returns on release. */
function MerchantCard({ gw, hasProfile, onDone }: { gw: FiatMe; hasProfile: boolean; onDone: () => void }) {
  const m = gw.merchant; const held = merchantHoldsCollateral(m?.status);
  const [amt, setAmt] = useState(''); const [busy, setBusy] = useState(false);
  const n = Number(amt) || gw.minCollateral;
  const run = async (fn: string, args: Record<string, unknown>, okMsg: string) => { setBusy(true); try { await rpc(fn, args); toast.success(okMsg); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  return <details className="rounded-xl border border-chart-2/40 p-3 text-xs" open={held}>
    <summary className="flex cursor-pointer items-center gap-1 font-bold"><BadgeCheck size={14} className="text-chart-2" />Merchant Resmi{m && held ? ` · ${MERCHANT_STATUS[m.status] ?? m.status}` : ''}</summary>
    <div className="mt-2 grid gap-2">
      {held && m ? <>
        <p>Agunan terkunci <b className="text-primary">{bixN(m.collateral_bix)} BIX</b>. Agunan kembali ke saldo saat status merchant dilepas.</p>
        {m.note && <p className="text-muted-foreground">Catatan Admin 1: {m.note}</p>}
        {m.status !== 'suspended' && <button disabled={busy} onClick={() => { if (confirm('Lepas status Merchant Resmi dan kembalikan agunan?')) void run('bix_fiat_merchant_resign', {}, 'Status merchant dilepas · agunan kembali'); }} className="rounded-lg border border-border py-2 font-bold disabled:opacity-50">{m.status === 'pending' ? 'Batalkan pengajuan' : 'Berhenti jadi merchant'}</button>}
      </> : <>
        <p className="text-muted-foreground">Merchant Resmi tampil paling atas dengan lencana, boleh memasang iklan USDT, iklan beli, dan sampai 20 iklan. Syarat: kunci agunan minimal <b className="text-foreground">{bixN(gw.minCollateral)} BIX</b> dan disetujui Admin 1.</p>
        {m?.status === 'rejected' && <p className="text-destructive">Pengajuan sebelumnya ditolak{m.note ? `: ${m.note}` : '.'}</p>}
        <label>Agunan BIX<input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} placeholder={String(gw.minCollateral)} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label>
        <button disabled={busy || !hasProfile || n < gw.minCollateral} onClick={() => { if (confirm(`Kunci ${bixN(n)} BIX sebagai agunan dan ajukan ke Admin 1?`)) void run('bix_fiat_merchant_apply', { p_collateral: n }, 'Pengajuan terkirim · agunan dikunci'); }} className="rounded-lg bg-primary py-2 font-bold text-primary-foreground disabled:opacity-50">Ajukan jadi Merchant Resmi</button>
        {!hasProfile && <small className="text-muted-foreground">Isi dan simpan Profil pembayaran dulu.</small>}
      </>}
    </div>
  </details>;
}

function MyAds({ ads, onDone }: { ads: Ad[]; onDone: () => void }) {
  return ads.length > 0 ? <div className="grid gap-1"><small className="font-bold text-muted-foreground">IKLAN SAYA</small>
      {ads.map(a => <div key={a.id} className="flex items-center justify-between rounded-lg bg-background/50 px-2 py-1.5 text-xs"><span>{a.side === 'buy' ? 'Beli' : 'Jual'} {bixN(a.remaining_bix)} {a.asset} @ {fmtFiat(a.price_idr, a.currency)}</span><button className="underline" onClick={async () => { try { await rpc('bix_p2p_fiat_close', { p_ad: a.id }); toast.success(a.side === 'buy' ? 'Iklan ditutup' : `Iklan ditutup · sisa ${a.asset} kembali`); onDone(); } catch (e) { toast.error((e as Error).message); } }}>Tutup</button></div>)}
    </div> : null;
}
