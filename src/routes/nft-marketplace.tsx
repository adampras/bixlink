import { ModuleGate } from '@/components/ModuleGate';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { X, Search, Layers, LayoutGrid, ShoppingBag, Store, Package, ShieldCheck } from 'lucide-react';
import foxEmblem from '@/assets/marketplace-fox-emblem.jpg.asset.json';
import vaultHero from '@/assets/marketplace-vault-hero.jpg.asset.json';
import { BixShell } from '@/components/BixShell';
import { Button } from '@/components/ui/button';
import { ContentImage } from '@/components/ContentImage';
import { MyNftCollection } from '@/components/MyNftCollection';
import { useShopCatalog } from '@/lib/useShopCatalog';
import { useMember, usePublicConfig } from '@/lib/useMember';
import { MemberShop, SHOP_CATEGORIES, catLabel } from '@/components/MemberShop';
import { SHOP_IMAGES, publishedProducts, type ShopProduct } from '@/lib/shop';
import { money, number } from '@/lib/bixlink';
import { ShopCart } from '@/components/ShopCart';
import { ShopPromoBanner } from '@/components/ShopPromoBanner';
import { ShopOrders, shopOrdersKey } from '@/components/ShopOrders';
import { MallOrders, MallSellerPay, useMallOrders } from '@/components/MallPay';
import { mallWaiting } from '@/lib/mall';
import { cartUnits, type CartLine } from '@/lib/shipping';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import '@/components/page-tidy.css';
import '@/components/mall-cobalt.css';
const localPrice=(usd:number)=>`≈ IDR ${number(usd*16250,{maximumFractionDigits:0})} · MYR ${number(usd*4.45,{maximumFractionDigits:2})}`;
export const Route = createFileRoute('/nft-marketplace')({validateSearch:(s:Record<string,unknown>):{tab?:'orders'|'store'}=>s['tab']==='orders'||s['tab']==='store'?{tab:s['tab']}:{},head:()=>({meta:[{title:'BIXMALL — BIXLINK Marketplace, Member Stores & Merchandise'},{name:'description',content:'Shop member stores and official BIXLINK merchandise. Pay sellers directly by QR or bank transfer and track every order.'},{property:'og:title',content:'BIXMALL — BIXLINK Marketplace'},{property:'og:description',content:'Member stores and official BIXLINK merchandise with direct QR and bank transfer payment to sellers.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <ModuleGate module="nft"><Marketplace/></ModuleGate>});
type Mode='shop'|'orders'|'store';
function Marketplace(){
 const tab=Route.useSearch().tab,navigate=Route.useNavigate(),mode:Mode=tab??'shop';
 const setMode=(t:Mode)=>{void navigate({to:'.',search:t==='shop'?{}:{tab:t},replace:true});window.scrollTo({top:0,behavior:'smooth'});};
 const shop=useShopCatalog(),{user}=useMember(),{data:cfg}=usePublicConfig();
 const [category,setCategory]=useState('ALL'),[search,setSearch]=useState(''),[selected,setSelected]=useState<ShopProduct|null>(null),[desk,setDesk]=useState<'products'|'orders'|'pay'>('products');
 useEffect(()=>{if(!selected)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setSelected(null);};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close);},[selected]);
 const [cart,setCart]=useState<CartLine[]>([]),[cartOpen,setCartOpen]=useState(false),qc=useQueryClient();
 const addToCart=(p:ShopProduct)=>{if(p.priceUsd===null)return;setCart(c=>c.some(l=>l.id===p.id)?c.map(l=>l.id===p.id?{...l,qty:Math.min(99,l.qty+1)}:l):[...c,{id:p.id,name:p.name,priceUsd:p.priceUsd!,qty:1}]);toast.success(`${p.name} added to cart`);};
 const mall=useMallOrders(user?.id),buyerWait=user?mallWaiting(mall.data??[],user.id,'buyer'):0,sellerWait=user?mallWaiting(mall.data??[],user.id,'seller'):0;
 const signIn=<div className="mall-empty"><Store size={22}/>Sign in to continue<Button asChild size="sm"><Link to="/auth">Sign in</Link></Button></div>;
 const products=publishedProducts(shop.data??[]);
 const merch=products.filter(i=>i.name.toLowerCase().includes(search.toLowerCase())&&(category==='ALL'||i.category===category));
 const jump=(id:string)=>requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'}));
 const units=cartUnits(cart);
 const dock=[['shop','Pasar',Store,0,()=>setMode('shop')],['cats','Kategori',LayoutGrid,0,()=>{if(mode!=='shop')void navigate({to:'.',search:{},replace:true});setTimeout(()=>jump('mall-cats'),60);}],['cart','Keranjang',ShoppingBag,units,()=>setCartOpen(true)],['orders','Pesanan',Package,buyerWait,()=>setMode('orders')],['store','Toko Saya',Layers,sellerWait,()=>setMode('store')]] as const;
 return <BixShell><div className="mall-cobalt">
 <header className="mall-bar" data-no-translate>
  <button type="button" className="mall-brand" aria-label="BIXMALL beranda" onClick={()=>setMode('shop')}><img src={foxEmblem.url} alt="" width={36} height={36}/><b>BIX<span>MALL</span></b></button>
  <label className="mall-bar-search"><Search size={16}/><input aria-label="Cari di BIXMALL" placeholder="Cari barang" value={search} onChange={e=>{setSearch(e.target.value);if(mode!=='shop')void navigate({to:'.',search:{},replace:true});}}/></label>
  <Link to="/" className="mall-bar-btn" aria-label="Kembali ke BIXLINK"><X size={18}/></Link>
 </header>
 <main className="mall-main mx-auto max-w-7xl px-3 py-3 md:px-8 md:py-5">
 {mode==='shop'&&<>
 <section aria-label="BIXMALL" className="mall-hero mall-hero--slim">
  <img src={vaultHero.url} alt="" aria-hidden className="mall-hero-bg" fetchPriority="high"/>
  <p className="mall-hero-eyebrow"><Store size={13}/>MEMBER MARKETPLACE</p>
  <h1>Belanja &amp; jual <span>langsung antar member</span></h1>
  <ol className="mall-how"><li>Choose an item</li><li>Pay the seller</li><li>Item is shipped</li></ol>
 </section>
 <ShopPromoBanner/>
 <div id="mall-cats" className="mall-cats" role="group" aria-label="Kategori BIXMALL">{['ALL',...new Set([...SHOP_CATEGORIES,...products.map(p=>p.category)])].map(c=><button key={c} type="button" aria-pressed={category===c} onClick={()=>setCategory(c)}>{catLabel(c)}</button>)}</div>
 <MemberShop userId={user?.id} syncCategory={category} syncSearch={search} section="browse" onOrders={()=>setMode('orders')}/>
 {(shop.isPending||merch.length>0)&&<section className="mall-sec" aria-label="Official BIXLINK products"><div className="mall-sec-head"><h2>Official BIXLINK products</h2><span className="numeric">{merch.length} items</span></div>
  {shop.isPending?<div className="mall-grid">{Array.from({length:2},(_,i)=><div key={i} className="skeleton-shimmer aspect-square rounded-2xl"/>)}</div>:<div className="mall-grid">{merch.map(i=><article className="mall-card" key={i.id}>
   <button type="button" className="mall-card-art" aria-label={`View ${i.name}`} onClick={()=>setSelected(i)}><ContentImage path={i.imagePath} fallbackSrc={SHOP_IMAGES[i.id]} alt={i.name} className="mall-card-img"/>{!i.imagePath&&!SHOP_IMAGES[i.id]&&<ShoppingBag className="mall-card-ph"/>}<span className="mall-card-tag"><ShieldCheck size={10}/>Official</span></button>
   <div className="mall-card-body"><h3>{i.name}</h3>{i.priceUsd!==null&&<><b className="numeric mall-card-price">{money(i.priceUsd)}</b><small className="numeric">{localPrice(i.priceUsd)}</small></>}
    <div className="mall-card-foot">{i.priceUsd!==null?<button type="button" className="mall-card-cta" onClick={()=>addToCart(i)}><ShoppingBag size={13}/>Add to cart</button>:<button type="button" className="mall-card-cta is-ghost" onClick={()=>setSelected(i)}>View details</button>}</div></div>
  </article>)}</div>}</section>}
 {shop.isError&&<p role="alert" className="py-4 text-sm text-destructive">Products unavailable.</p>}
 {user&&<MyNftCollection userId={user.id} bixPrice={cfg?.bixMarket.priceUsd??.84291}/>}
 <aside className="mall-disclosure"><ShieldCheck size={14}/><span>Member store orders are paid directly from buyer to seller by QR or bank transfer. BIXLINK does not hold, process or refund that money. Delivery cost is agreed with the seller.</span></aside>
 </>}
 {mode==='orders'&&<section className="mall-mode-body" aria-label="My orders">{user?<>
  <div className="mall-section-head"><h1>My orders</h1><p>Pay the seller by QR or bank transfer, then confirm when the item arrives.</p></div>
  <MallOrders userId={user.id} role="buyer"/>
  <div className="mall-section-head"><h2>Official merchandise orders</h2><p>Orders from the BIXLINK merchandise cart.</p></div>
  <ShopOrders userId={user.id}/>
 </>:signIn}</section>}
 {mode==='store'&&<section className="mall-mode-body" aria-label="Toko saya">{user?<>
  <div className="mall-section-head"><h1>Toko Saya</h1><p>Kelola barang, pesanan masuk, dan rekening pembayaran Anda.</p></div>
  <div className="mall-desk" role="tablist" aria-label="Menu toko">{([['products','Barang',0],['orders','Pesanan masuk',sellerWait],['pay','Pembayaran',0]] as const).map(([id,label,n])=><button key={id} type="button" role="tab" aria-selected={desk===id} onClick={()=>setDesk(id)}>{label}{n>0&&<i className="numeric">{n}</i>}</button>)}</div>
  {desk==='products'&&<MemberShop userId={user.id} section="sell" onPay={()=>setDesk('pay')}/>}
  {desk==='orders'&&<><p className="mall-note">Konfirmasi hanya setelah uang benar-benar masuk ke rekening Anda.</p><MallOrders userId={user.id} role="seller"/></>}
  {desk==='pay'&&<MallSellerPay userId={user.id}/>}
 </>:signIn}</section>}
 {selected&&<div className="modal-backdrop" onClick={()=>setSelected(null)}><div role="dialog" aria-modal="true" aria-label={selected.name} className="modal-panel shop-dialog" onClick={e=>e.stopPropagation()}><Button size="icon" variant="outline" className="shop-dialog-close" aria-label="Close product details" onClick={()=>setSelected(null)} autoFocus><X/></Button><ContentImage path={selected.imagePath} fallbackSrc={SHOP_IMAGES[selected.id]} alt={selected.name} className="shop-dialog-image"/><p className="mall-card-tag is-inline mt-4"><ShieldCheck size={10}/>Official</p><h2 className="mt-2 font-display text-xl font-bold">{selected.name}</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{selected.description}</p>{selected.priceUsd!==null&&<><p className="numeric mall-card-price mt-3 text-xl">{money(selected.priceUsd)}</p><p className="numeric text-xs text-muted-foreground">{localPrice(selected.priceUsd)} · reference rate</p><button type="button" className="mall-primary mt-4 w-full" onClick={()=>{addToCart(selected);setSelected(null);}}>Add to cart</button></>}{selected.inquiryUrl&&<Button asChild className="mt-3 w-full" variant="outline"><a href={selected.inquiryUrl} target="_blank" rel="noopener noreferrer">Contact the official store</a></Button>}{selected.priceUsd===null&&!selected.inquiryUrl&&<p className="mt-4 text-sm text-muted-foreground">Not available to order yet.</p>}</div></div>}
 <nav className="mall-dock" aria-label="Navigasi BIXMALL" data-no-translate>{dock.map(([id,label,Icon,n,go])=><button key={id} type="button" aria-current={mode===id?'page':undefined} onClick={go}><span><Icon size={21}/>{n>0&&<i className="numeric">{n}</i>}</span><b>{label}</b></button>)}</nav>
 <ShopCart open={cartOpen} onClose={()=>setCartOpen(false)} lines={cart} setLines={setCart} userId={user?.id} onOrdered={()=>{setCart([]);setCartOpen(false);qc.invalidateQueries({queryKey:shopOrdersKey(user?.id)});}}/>
 </main></div></BixShell>;
}
