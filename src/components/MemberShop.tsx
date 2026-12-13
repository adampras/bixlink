import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, Heart, ImagePlus, Pencil, Plus, Search, Store, Trash2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { updateSetting } from '@/lib/bixlink.functions';
import { money } from '@/lib/bixlink';
import { Link } from '@tanstack/react-router';
import { MallCheckout, useMallSellers } from '@/components/MallPay';
import { mallTotalIdr, rp } from '@/lib/mall';

type Product = { id: string; user_id: string; title: string; description: string; price_usd: number; image_url: string | null; studio: string; order_url: string | null; status: string; category?: string; seller_tier?: string; review_note?: string | null };
export const SHOP_CATEGORIES = ['Fashion', 'Accessories', 'Collectibles', 'Lifestyle', 'Digital', 'General'];
/** Shopper-facing category name; stored values stay unchanged. */
export const catLabel = (c: string) => (c === 'ALL' ? 'All' : c === 'General' ? 'Other' : c);
export type MemberShopConfig = { enabled: boolean; tiers: { min: number; slots: number }[]; overrides?: Record<string, number>; autoApprove?: boolean; autoMaxPrice?: number };
export const defaultMemberShop: MemberShopConfig = { enabled: true, tiers: [{ min: 100, slots: 2 }, { min: 500, slots: 5 }, { min: 1000, slots: 10 }, { min: 5000, slots: 25 }, { min: 10000, slots: 100 }] };
const STUDIOS: Record<string, string> = { obsidian: 'studio-obsidian', white: 'studio-white', gold: 'studio-gold' };

/** Auto-Studio: centre-crop to a square, lift exposure/contrast/saturation, sharpen, return a compact JPEG. */
async function autoStudio(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const W = 800, H = 800, r = Math.max(W / img.width, H / img.height);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!;
  x.filter = 'brightness(1.08) contrast(1.12) saturate(1.18)';
  x.drawImage(img, (W - img.width * r) / 2, (H - img.height * r) / 2, img.width * r, img.height * r);
  x.filter = 'none';
  const d = x.getImageData(0, 0, W, H), s = new Uint8ClampedArray(d.data), o = d.data;
  for (let y = 1; y < H - 1; y++) for (let i = 1; i < W - 1; i++) for (let k = 0; k < 3; k++) {
    const p = (y * W + i) * 4 + k; o[p] = s[p]! * 1.6 - (s[p - 4]! + s[p + 4]! + s[p - W * 4]! + s[p + W * 4]!) * .15;
  }
  x.putImageData(d, 0, 0);
  return c.toDataURL('image/jpeg', .82);
}

function CheckoutButton({ p }: { p: Product }) {
  const [open, setOpen] = useState(false); const [ok, setOk] = useState(false);
  const inv = `INV-BIX-${p.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
  return <>
    <button type="button" className="boutique-cta" onClick={() => { setOk(false); setOpen(true); }}>Buy now</button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="mall-dialog max-w-sm">
      <DialogHeader><DialogTitle>Checkout</DialogTitle><DialogDescription className="numeric">{inv}</DialogDescription></DialogHeader>
      <div className="flex gap-3">{p.image_url && <img src={p.image_url} alt={p.title} className="h-20 w-16 rounded-lg object-cover"/>}<div className="min-w-0"><b className="block truncate">{p.title}</b><span className="boutique-badge mt-1"><Check size={10}/> Curated seller</span></div></div>
      <div className="space-y-1 rounded-xl border border-border p-3 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Item price</span><b className="numeric">{money(Number(p.price_usd))}</b></div><div className="flex justify-between"><span className="text-muted-foreground">BIXLINK fee</span><b className="numeric">{money(0)}</b></div><div className="flex justify-between border-t border-border pt-1"><span>Total</span><b className="numeric text-primary">{money(Number(p.price_usd))}</b></div></div>
      <p className="text-xs text-muted-foreground">Payment is completed on the seller's own checkout page. BIXLINK does not hold, process or refund payments — confirm details with the seller before paying.</p>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} className="mt-0.5"/> I understand this purchase is made directly with the seller.</label>
      <div className="flex gap-2"><Button variant="outline" className="flex-1 rounded-full" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!ok} className="flex-1 rounded-full" asChild={ok}>{ok ? <a href={p.order_url!} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>Continue to seller</a> : <span>Continue to seller</span>}</Button></div>
    </DialogContent></Dialog>
  </>;
}

function ProductCard({ p, children, liked, onLike, onSeller, buy, rate }: { p: Product; children?: React.ReactNode; liked?: boolean; onLike?: () => void; onSeller?: () => void; buy?: React.ReactNode; rate?: number | undefined }) {
  return <div id={`mall-p-${p.id}`} className="mall-card">
    <div className={`mall-card-art ${STUDIOS[p.studio] ?? STUDIOS['obsidian']}`}>{p.image_url && <img src={p.image_url} alt={p.title} loading="lazy"/>}{onLike && <button type="button" aria-label={liked ? 'Remove from wishlist' : 'Save to wishlist'} aria-pressed={liked} onClick={onLike} className="mall-card-like"><Heart size={14} className={liked ? 'fill-primary text-primary' : ''}/></button>}</div>
    <div className="mall-card-body"><h3 data-no-translate>{p.title}</h3>
      <b className="numeric mall-card-price" data-no-translate>{rate ? rp(mallTotalIdr(Number(p.price_usd), 1, rate)) : money(Number(p.price_usd))}</b>{rate ? <small className="numeric" data-no-translate>{money(Number(p.price_usd))}</small> : null}
      <span className="mall-card-meta">{onSeller && <button type="button" onClick={onSeller} aria-label="Open seller store"><Store size={11}/>View store</button>}<em>{catLabel(p.category ?? 'General')}</em></span>
      {p.status !== 'approved' && <span className="mall-pill w-fit uppercase">{p.status}</span>}{p.status !== 'approved' && p.review_note && <span className="block text-[10px] text-muted-foreground">{p.review_note}</span>}
      <div className="mall-card-foot">{buy ?? (p.order_url && p.status === 'approved' && <CheckoutButton p={p}/>)}{children}</div></div>
  </div>;
}

export function MemberShop({ userId, onMessage, syncCategory, syncSearch, section, onOrders, onPay }: { userId?: string | undefined; onMessage?: (m: string) => void; syncCategory?: string; syncSearch?: string; section?: 'browse' | 'sell'; onOrders?: () => void; onPay?: () => void }) {
  const pay = useMallSellers(userId);
  /** Direct QR/bank checkout when the seller set a payment account; otherwise the seller's own link, or a sign-in prompt. */
  const buyFor = (p: Product): React.ReactNode => {
    const m = pay.data?.sellers[p.user_id];
    if (userId && m && (m.qris || m.bank) && p.user_id !== userId) return <MallCheckout product={p} methods={m} rate={pay.data?.rate ?? 16000} userId={userId} {...(onOrders ? { onOrders } : {})}/>;
    if (userId && p.user_id === userId) return <span className="mall-card-note">Your item</span>;
    if (!userId && !p.order_url) return <Link to="/auth" className="boutique-cta">Sign in to buy</Link>;
    if (userId && pay.data && !p.order_url) return <span className="mall-card-note">Seller has not set up payment yet</span>;
    return undefined;
  };
  const approved = useQuery({ queryKey: ['member-products', 'approved'], queryFn: async () => { const { data, error } = await supabase.from('bix_member_products').select('*').eq('status', 'approved').order('created_at', { ascending: false }).limit(60); if (error) throw error; return data as Product[]; } });
  // A BIXTOK yellow-cart link lands on its product.
  useEffect(() => { const id = typeof location !== 'undefined' ? location.hash.slice(1) : ''; if (!id.startsWith('mall-p-') || !approved.data) return undefined; const t = setTimeout(() => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('mall-spot'); } }, 250); return () => clearTimeout(t); }, [approved.data]);
  const mine = useQuery({ queryKey: ['member-products', 'mine', userId], enabled: !!userId, queryFn: async () => {
    const [{ data, error }, slots] = await Promise.all([supabase.from('bix_member_products').select('*').eq('user_id', userId!).order('created_at', { ascending: false }), supabase.rpc('bix_my_shop_slots')]);
    if (error) throw error; return { items: data as Product[], slots: Number(slots.data ?? 0) };
  } });
  const blank = { title: '', description: '', price: '', orderUrl: '', studio: 'obsidian', image: '', category: 'General', terms: false };
  const [form, setForm] = useState(blank);
  const [seller, setSeller] = useState<string | null>(null);
  const [cat, setCat] = useState('ALL'), [find, setFind] = useState(''), [sort, setSort] = useState('new'), [onlyLiked, setOnlyLiked] = useState(false), [liked, setLiked] = useState<string[]>([]);
  useEffect(() => { if (syncCategory) setCat(syncCategory); }, [syncCategory]);
  useEffect(() => { if (syncSearch !== undefined) setFind(syncSearch); }, [syncSearch]);
  useEffect(() => { try { setLiked(JSON.parse(localStorage.getItem('bix-wishlist') ?? '[]')); } catch { /* ignore */ } }, []);
  const like = (id: string) => setLiked(l => { const n = l.includes(id) ? l.filter(x => x !== id) : [...l, id]; localStorage.setItem('bix-wishlist', JSON.stringify(n)); return n; });
  const list = (approved.data ?? []).filter(p => (!seller || p.user_id === seller) && (cat === 'ALL' || (p.category ?? 'General') === cat) && p.title.toLowerCase().includes(find.toLowerCase()) && (!onlyLiked || liked.includes(p.id))).sort((a, b) => sort === 'low' ? a.price_usd - b.price_usd : sort === 'high' ? b.price_usd - a.price_usd : 0);
    const storeId = (u: string) => `BIX-STORE #${u.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
  const sellerItems = seller ? (approved.data ?? []).filter(p => p.user_id === seller) : [];
  const openSeller = (u: string) => { setSeller(u); requestAnimationFrame(() => document.getElementById('member-store')?.scrollIntoView({ behavior: 'smooth' })); };
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const say = (m: string) => { setMsg(m); onMessage?.(m); };
  const used = (mine.data?.items ?? []).filter(p => p.status !== 'rejected').length, slots = mine.data?.slots ?? 0;
  /** null = list only, 'new' = add form, otherwise the id of the product being edited. */
  const [editing, setEditing] = useState<string | null>(null), [confirmDel, setConfirmDel] = useState<string | null>(null);
  const closeForm = () => { setEditing(null); setForm(blank); setMsg(''); };
  const startEdit = (p: Product) => { setMsg(''); setForm({ title: p.title, description: p.description, price: String(p.price_usd), orderUrl: p.order_url ?? '', studio: p.studio, image: p.image_url ?? '', category: p.category ?? 'General', terms: true }); setEditing(p.id); requestAnimationFrame(() => document.getElementById('sell-product')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      if (!form.terms) throw new Error('Setujui ketentuan penjual terlebih dahulu.');
      const row = { title: form.title.trim(), description: form.description.trim(), price_usd: Number(form.price), image_url: form.image || null, studio: form.studio, order_url: form.orderUrl.trim() || null, category: form.category };
      const q = editing && editing !== 'new' ? supabase.from('bix_member_products').update(row).eq('id', editing) : supabase.from('bix_member_products').insert({ ...row, terms_accepted_at: new Date().toISOString() });
      const { data, error } = await q.select('status, review_note').single();
      if (error) throw error; closeForm(); await Promise.all([mine.refetch(), approved.refetch()]);
      if (data.status === 'approved') { toast.success(editing === 'new' ? 'Barang sudah tayang di BIXMALL' : 'Perubahan tersimpan dan barang tayang'); } else { toast.message(`Menunggu tinjauan: ${data.review_note ?? 'pemeriksaan manual'}`); }
    } catch (err) { say(err instanceof Error ? err.message : 'Barang belum bisa disimpan.'); } finally { setBusy(false); }
  }
  async function remove(id: string) { const { error } = await supabase.from('bix_member_products').delete().eq('id', id); setConfirmDel(null); if (error) toast.error(error.message); else toast.success('Barang dihapus'); await Promise.all([mine.refetch(), approved.refetch()]); }
  const STATUS: Record<string, [string, string]> = { approved: ['Tayang', 'is-on'], pending: ['Menunggu tinjauan', 'is-wait'], rejected: ['Ditolak', 'is-off'] };
  const synced = syncCategory !== undefined, rate = pay.data?.rate;
  const payReady = !userId || !pay.data || !!pay.data.sellers[userId];
  return <section id="member-store" className={section === 'sell' ? '' : 'mall-sec'}>
    {section !== 'sell' && <><div className="mall-sec-head"><h2>{seller ? 'Seller store' : 'Member products'}</h2><span className="numeric">{list.length} items</span></div>
    {seller && <div className="mall-seller">
      <span className="mall-panel-icon"><Store size={18}/></span><div className="min-w-0"><b className="numeric block truncate" data-no-translate>{storeId(seller)}</b><small className="numeric">{sellerItems.length} items</small></div>
      <button type="button" onClick={() => setSeller(null)} className="mall-ghost"><X size={13}/><span>All stores</span></button>
    </div>}
    {!synced && <div className="mall-cats" role="group" aria-label="Store categories">{['ALL', ...SHOP_CATEGORIES].map(c => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)}>{catLabel(c)}</button>)}</div>}
    <div className="mall-tools">{!synced && <label><Search size={14}/><input aria-label="Search member store" placeholder="Search" value={find} onChange={e => setFind(e.target.value)}/></label>}
      <select aria-label="Sort member products" className="form-input" value={sort} onChange={e => setSort(e.target.value)}><option value="new">Newest</option><option value="low">Lowest price</option><option value="high">Highest price</option></select>
      <button type="button" aria-pressed={onlyLiked} onClick={() => setOnlyLiked(v => !v)} className="mall-ghost"><Heart size={13} className={onlyLiked ? 'fill-primary' : ''}/><span>Wishlist</span></button></div>
    <div className="mall-grid">{list.map(p => <ProductCard key={p.id} p={p} liked={liked.includes(p.id)} onLike={() => like(p.id)} {...(seller ? {} : { onSeller: () => openSeller(p.user_id) })} buy={buyFor(p)} rate={rate}/>)}{approved.isLoading && Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton-shimmer aspect-square rounded-2xl"/>)}</div>
    {!approved.isLoading && !list.length && <div className="mall-empty"><Store size={22}/>{onlyLiked ? 'Your wishlist is empty.' : 'No matching products.'}</div>}</>}
    {section !== 'browse' && userId && <div id="sell-product" className={`mall-studio${section === 'sell' ? '' : ' mt-10'}`}>
      <div className="mall-studio-head"><div className="min-w-0"><h3>{editing === 'new' ? 'Tambah barang' : editing ? 'Edit barang' : 'Barang saya'}</h3><p className="numeric">{used} dari {slots} barang terpakai</p></div>
        {editing ? <button type="button" className="mall-ghost" onClick={closeForm}><X size={14}/><span>Tutup</span></button> : slots > 0 && <button type="button" className="mall-primary" disabled={used >= slots} onClick={() => { setForm(blank); setMsg(''); setEditing('new'); }}><Plus size={16} className="mr-1 inline"/>{used >= slots ? 'Kuota penuh' : 'Tambah barang'}</button>}</div>
      {!payReady && slots > 0 && <div className="mall-alert" role="status"><span>Pembeli belum bisa membeli barang Anda. Pasang QR atau rekening bank toko dulu.</span>{onPay && <button type="button" className="mall-primary" onClick={onPay}>Atur pembayaran</button>}</div>}
      {slots === 0 && <p className="mall-note">Aktifkan paket staking minimal $100 untuk mulai berjualan. Semakin besar paket, semakin banyak barang yang bisa dipasang.</p>}
      {editing && slots > 0 && <form onSubmit={submit} className="mall-form">
        <fieldset><legend><i>1</i>Foto barang</legend>
          <label className={`${STUDIOS[form.studio] ?? STUDIOS['obsidian']} mall-photo`}>
            {form.image ? <img src={form.image} alt="Pratinjau foto barang" className="h-full w-full object-cover"/> : <span><ImagePlus size={26}/>Ketuk untuk pilih foto<small>Foto dirapikan otomatis</small></span>}
            <input type="file" accept="image/*" className="sr-only" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 12e6) return say('Foto terlalu besar (maks. 12 MB).'); try { const img = await autoStudio(f); setForm(v => ({ ...v, image: img })); } catch { say('Foto tidak bisa dibaca. Coba foto lain.'); } }}/>
          </label>
        </fieldset>
        <fieldset><legend><i>2</i>Nama &amp; kategori</legend>
          <label>Nama barang<input required minLength={3} maxLength={80} placeholder="Contoh: Kaos BIXLINK hitam" className="form-input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}/></label>
          <label>Kategori<select className="form-input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>{SHOP_CATEGORIES.map(c => <option key={c} value={c}>{catLabel(c)}</option>)}</select></label>
        </fieldset>
        <fieldset><legend><i>3</i>Deskripsi &amp; harga</legend>
          <label>Deskripsi <small className="numeric">{form.description.trim().length}/600 · min. 20</small><textarea required minLength={20} maxLength={600} placeholder="Jelaskan ukuran, bahan, kondisi, dan isi paket" className="form-input min-h-28" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}/></label>
          <label>Harga (USD) <small className="numeric">{rate && Number(form.price) > 0 ? `pembeli membayar ${rp(mallTotalIdr(Number(form.price), 1, rate))}` : 'ditampilkan ke pembeli dalam Rupiah'}</small><input required type="number" inputMode="decimal" min="1" step="0.01" placeholder="0.00" className="form-input numeric" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })}/></label>
          <details className="mall-more"><summary>Opsi lanjutan</summary><label>Link toko sendiri di luar BIXMALL <small>opsional</small><input type="url" pattern="https://.*" placeholder="https://…" className="form-input" value={form.orderUrl} onChange={e => setForm({ ...form, orderUrl: e.target.value })}/></label></details>
        </fieldset>
        <p className="mall-note">Foto jelas, nama, deskripsi 20+ karakter, dan harga wajar akan langsung tayang. Barang palsu, judi, senjata, obat terlarang, dan janji keuntungan tidak diperbolehkan.</p>
        {editing === 'new' && <label className="mall-terms"><input type="checkbox" checked={form.terms} onChange={e => setForm({ ...form, terms: e.target.checked })}/> Saya setuju dengan ketentuan penjual dan barang ini asli milik saya.</label>}
        {msg && <p role="alert" className="text-xs text-destructive">{msg}</p>}
        <div className="mall-form-actions"><button type="button" className="mall-ghost" onClick={closeForm}>Batal</button><button className="mall-primary" disabled={busy || !form.terms || !form.image || (editing === 'new' && used >= slots)}>{busy ? 'Menyimpan…' : editing === 'new' ? 'Terbitkan barang' : 'Simpan perubahan'}</button></div>
      </form>}
      {!editing && <div className="mall-items">{(mine.data?.items ?? []).map(p => { const [label, cls] = STATUS[p.status] ?? [p.status, '']; return <article key={p.id} className="mall-item">
        <div className={`${STUDIOS[p.studio] ?? STUDIOS['obsidian']} mall-item-art`}>{p.image_url && <img src={p.image_url} alt={p.title} loading="lazy"/>}</div>
        <div className="min-w-0"><b className="block truncate">{p.title}</b><span className="numeric block text-primary">{money(Number(p.price_usd))}</span><span className="mt-1 flex flex-wrap gap-1"><em className={`mall-pill ${cls}`}>{label}</em><em className="mall-pill">{catLabel(p.category ?? 'General')}</em></span>{p.status !== 'approved' && p.review_note && <small className="mt-1 block text-muted-foreground">{p.review_note}</small>}</div>
        <div className="mall-item-actions">{confirmDel === p.id ? <><button type="button" className="mall-danger" onClick={() => remove(p.id)}>Ya, hapus</button><button type="button" className="mall-ghost" onClick={() => setConfirmDel(null)}>Batal</button></> : <><button type="button" className="mall-ghost" aria-label={`Edit ${p.title}`} onClick={() => startEdit(p)}><Pencil size={13}/><span>Edit</span></button><button type="button" className="mall-ghost is-danger" aria-label={`Hapus ${p.title}`} onClick={() => setConfirmDel(p.id)}><Trash2 size={13}/><span>Hapus</span></button></>}</div>
      </article>; })}
        {mine.isLoading && <div className="skeleton-shimmer h-24 rounded-2xl"/>}
        {!mine.isLoading && slots > 0 && !mine.data?.items.length && <div className="mall-empty"><Store size={22}/>Belum ada barang. Ketuk “Tambah barang” untuk mulai berjualan.</div>}
      </div>}
    </div>}
  </section>;
}

export function AdminMemberShop({ initial, onMessage }: { initial?: MemberShopConfig | undefined; onMessage: (m: string) => void }) {
  const [cfg, setCfg] = useState<MemberShopConfig>({ ...defaultMemberShop, ...initial });
  const [ov, setOv] = useState({ user: '', slots: '' });
  const change = useServerFn(updateSetting);
  const pending = useQuery({ queryKey: ['member-products', 'admin'], queryFn: async () => { const { data, error } = await supabase.from('bix_member_products').select('*').order('created_at', { ascending: false }).limit(100); if (error) throw error; return data as Product[]; } });
  const save = async (next: MemberShopConfig) => { try { await change({ data: { key: 'member_shop', value: next } }); setCfg(next); onMessage('Member store settings saved.'); } catch (e) { onMessage(e instanceof Error ? e.message : 'Could not save.'); } };
  const review = async (id: string, status: 'approved' | 'rejected') => { const { error } = await supabase.from('bix_member_products').update({ status, reviewed_at: new Date().toISOString() }).eq('id', id); onMessage(error ? error.message : `Product ${status}.`); await pending.refetch(); };
  return <div className="mt-8 space-y-6">
    <section className="rounded-[20px] border border-border bg-card p-5">
      <div className="flex items-center justify-between"><h3 className="font-display text-lg font-black">Member store · slot quotas</h3><Button size="sm" variant="outline" onClick={() => save({ ...cfg, enabled: !cfg.enabled })}>{cfg.enabled ? 'OPEN' : 'CLOSED'}</Button></div>
      <p className="mt-1 text-xs text-muted-foreground">Slots by total active stake (USD). The highest tier reached applies.</p>
      <div className="mt-4 space-y-2">{cfg.tiers.map((t, i) => <div key={i} className="flex items-center gap-2 text-xs">From $<input type="number" min="0" className="form-input w-28" value={t.min} onChange={e => setCfg({ ...cfg, tiers: cfg.tiers.map((x, j) => j === i ? { ...x, min: Number(e.target.value) } : x) })}/> stake →<input type="number" min="0" className="form-input w-20" value={t.slots} onChange={e => setCfg({ ...cfg, tiers: cfg.tiers.map((x, j) => j === i ? { ...x, slots: Number(e.target.value) } : x) })}/> slots<button onClick={() => setCfg({ ...cfg, tiers: cfg.tiers.filter((_, j) => j !== i) })}><X size={14}/></button></div>)}</div>
      <div className="mt-3 flex gap-2"><Button size="sm" variant="outline" disabled={cfg.tiers.length >= 10} onClick={() => setCfg({ ...cfg, tiers: [...cfg.tiers, { min: 0, slots: 1 }] })}>+ Tier</Button><Button size="sm" onClick={() => save(cfg)}>Save quotas</Button></div>
      <h4 className="mt-6 text-sm font-bold">Automatic approval</h4>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={cfg.autoApprove ?? true} onChange={e => setCfg({ ...cfg, autoApprove: e.target.checked })}/> Auto-approve listings that pass the rules</label> · Max price $<input type="number" min="1" className="form-input w-28" value={cfg.autoMaxPrice ?? 5000} onChange={e => setCfg({ ...cfg, autoMaxPrice: Number(e.target.value) })}/><Button size="sm" onClick={() => save(cfg)}>Save rules</Button></div>
      <h4 className="mt-6 text-sm font-bold">Per-member override</h4>
      <div className="mt-2 flex flex-wrap gap-2"><input placeholder="Member user ID" className="form-input w-72" value={ov.user} onChange={e => setOv({ ...ov, user: e.target.value })}/><input type="number" min="0" placeholder="Slots" className="form-input w-24" value={ov.slots} onChange={e => setOv({ ...ov, slots: e.target.value })}/><Button size="sm" onClick={() => ov.user && save({ ...cfg, overrides: { ...cfg.overrides, [ov.user.trim()]: Number(ov.slots) } })}>Set</Button></div>
      <div className="mt-2 space-y-1 text-xs">{Object.entries(cfg.overrides ?? {}).map(([u, n]) => <div key={u} className="flex items-center gap-2"><code>{u.slice(0, 8)}…</code> {n} slots <button onClick={() => { const o = { ...cfg.overrides }; delete o[u]; save({ ...cfg, overrides: o }); }}><X size={12}/></button></div>)}</div>
    </section>
    <section><h3 className="font-display text-lg font-black">Product review</h3>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{(pending.data ?? []).map(p => <ProductCard key={p.id} p={p}>{p.status === 'approved' && <Button size="sm" variant="outline" className="mt-2 h-7 rounded-full" onClick={() => review(p.id, 'rejected')}><X/> Remove</Button>}{p.status === 'pending' && <div className="mt-2 flex gap-1"><Button size="sm" className="h-7 rounded-full" onClick={() => review(p.id, 'approved')}><Check/> Approve</Button><Button size="sm" variant="destructive" className="h-7 rounded-full" onClick={() => review(p.id, 'rejected')}><X/></Button></div>}</ProductCard>)}</div>
      {!pending.data?.length && <p className="text-sm text-muted-foreground">No member products submitted yet.</p>}</section>
  </div>;
}
