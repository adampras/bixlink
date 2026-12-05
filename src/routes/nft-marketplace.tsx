import { ModuleGate } from '@/components/ModuleGate';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { X, Search, ArrowUpRight, Layers, LayoutGrid, ShoppingBag, SlidersHorizontal, Store, Lock, Package } from 'lucide-react';
import foxEmblem from '@/assets/marketplace-fox-emblem.jpg.asset.json';
import vaultHero from '@/assets/marketplace-vault-hero.jpg.asset.json';
import { BixShell } from '@/components/BixShell';
import { Button } from '@/components/ui/button';
import { ContentImage } from '@/components/ContentImage';
import { MyNftCollection } from '@/components/MyNftCollection';
import { useNftCatalog } from '@/lib/useNftCatalog';
import { useShopCatalog } from '@/lib/useShopCatalog';
import { useMember, usePublicConfig } from '@/lib/useMember';
import { MemberShop, SHOP_CATEGORIES } from '@/components/MemberShop';
import { catalogImage, visibleCatalog, type CatalogItem } from '@/lib/nft-catalog';
import { SHOP_IMAGES, publishedProducts, type ShopProduct } from '@/lib/shop';
import { NFT_TIERS } from '@/lib/nft';
import { money, number } from '@/lib/bixlink';
import { AuricCardShowcase } from '@/components/AuricCardShowcase';
import { MarketShowcase } from '@/components/MarketShowcase';
import { ShopCart } from '@/components/ShopCart';
import { ShopPromoBanner } from '@/components/ShopPromoBanner';
import { ShopOrders, shopOrdersKey } from '@/components/ShopOrders';
import { MallOrders, MallSellerPay, useMallOrders } from '@/components/MallPay';
import { mallWaiting } from '@/lib/mall';
import { cartUnits, type CartLine } from '@/lib/shipping';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
const localPrice=(usd:number)=>`≈ IDR ${number(usd*16250,{maximumFractionDigits:0})} · MYR ${number(usd*4.45,{maximumFractionDigits:2})}`;
export const Route = createFileRoute('/nft-marketplace')({validateSearch:(s:Record<string,unknown>):{tab?:'orders'|'store'}=>s['tab']==='orders'||s['tab']==='store'?{tab:s['tab']}:{},head:()=>({meta:[{title:'BIXMALL — BIXLINK Marketplace, Member Stores & Merchandise'},{name:'description',content:'Shop member stores and official BIXLINK merchandise. Pay sellers directly by QR or bank transfer and track every order.'},{property:'og:title',content:'BIXMALL — BIXLINK Marketplace'},{property:'og:description',content:'Member stores and official BIXLINK merchandise with direct QR and bank transfer payment to sellers.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <ModuleGate module="nft"><Marketplace/></ModuleGate>});
type Mode='shop'|'orders'|'store';
type Selection={kind:'nft';item:CatalogItem}|{kind:'product';item:ShopProduct};
function Marketplace(){
 const tab=Route.useSearch().tab,navigate=Route.useNavigate(),mode:Mode=tab??'shop';
 const setMode=(t:Mode)=>{void navigate({to:'.',search:t==='shop'?{}:{tab:t},replace:true});window.scrollTo({top:0,behavior:'smooth'});};
 const q=useNftCatalog(),shop=useShopCatalog(),{user}=useMember(),{data:cfg}=usePublicConfig();
 const [view,setView]=useState('ALL'),[tier,setTier]=useState('ALL'),[category,setCategory]=useState('ALL'),[search,setSearch]=useState(''),[sort,setSort]=useState('featured'),[selected,setSelected]=useState<Selection|null>(null),[desk,setDesk]=useState<'products'|'orders'|'pay'>('products');
 useEffect(()=>{if(!selected)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setSelected(null);};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close);},[selected]);
 const [cart,setCart]=useState<CartLine[]>([]),[cartOpen,setCartOpen]=useState(false),qc=useQueryClient();
 const addToCart=(p:ShopProduct)=>{if(p.priceUsd===null)return;setCart(c=>c.some(l=>l.id===p.id)?c.map(l=>l.id===p.id?{...l,qty:Math.min(99,l.qty+1)}:l):[...c,{id:p.id,name:p.name,priceUsd:p.priceUsd!,qty:1}]);toast.success(`${p.name} added to cart`);};
 const mall=useMallOrders(user?.id),buyerWait=user?mallWaiting(mall.data??[],user.id,'buyer'):0,sellerWait=user?mallWaiting(mall.data??[],user.id,'seller'):0;
 const signIn=<div className="mall-empty"><Store size={22}/>Sign in to continue<Button asChild size="sm"><Link to="/auth">Sign in</Link></Button></div>;
 const artworks=visibleCatalog(q.data??[]),products=publishedProducts(shop.data??[]);
  const matching=(s:string)=>s.toLowerCase().includes(search.toLowerCase());
 const nfts=artworks.filter(i=>matching(i.name)&&(tier==='ALL'||i.tier===tier));
 const merch=products.filter(i=>matching(i.name)&&(category==='ALL'||i.category===category)).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='price'?(a.priceUsd??Infinity)-(b.priceUsd??Infinity):0);
 const nftShown=view==='ALL'||view==='REACTOR',merchShown=view==='ALL'||view==='MERCHANDISE';
 const jump=(id:string)=>requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'}));
 const units=cartUnits(cart);
 const dock=[['shop','Pasar',Store,0,()=>setMode('shop')],['cats','Kategori',LayoutGrid,0,()=>{setView('ALL');if(mode!=='shop')void navigate({to:'.',search:{},replace:true});setTimeout(()=>jump('mall-cats'),60);}],['cart','Keranjang',ShoppingBag,units,()=>setCartOpen(true)],['orders','Pesanan',Package,buyerWait,()=>setMode('orders')],['store','Toko Saya',Layers,sellerWait,()=>setMode('store')]] as const;
 return <BixShell>
 <header className="mall-bar" data-no-translate>
  <button type="button" className="mall-brand" aria-label="BIXMALL beranda" onClick={()=>setMode('shop')}><img src={foxEmblem.url} alt="" width={36} height={36}/><b>BIX<span>MALL</span></b></button>
  <label className="mall-bar-search"><Search size={16}/><input aria-label="Cari di BIXMALL" placeholder="Cari produk" value={search} onChange={e=>{setSearch(e.target.value);if(mode!=='shop')void navigate({to:'.',search:{},replace:true});}}/></label>
  <button type="button" className="mall-bar-btn" aria-label="Buka keranjang" onClick={()=>setCartOpen(true)}><ShoppingBag size={18}/>{units>0&&<i className="numeric">{units}</i>}</button>
  <Link to="/" className="mall-bar-btn" aria-label="Kembali ke BIXLINK"><X size={18}/></Link>
 </header>
 <main className="lux-shop mall-main mx-auto max-w-7xl px-4 py-3 md:px-8 md:py-5">
{mode==='shop'&&<section aria-label="BIXMALL" className="mall-hero">
  <img src={vaultHero.url} alt="" aria-hidden className="mall-hero-bg" fetchPriority="high"/>
  <p className="mall-hero-eyebrow"><Store size={13}/>MARKETPLACE MEMBER BIXLINK</p>
  <h1>Belanja &amp; jual <span>langsung antar member</span></h1>
  <p className="mall-hero-sub">Bayar ke penjual lewat QR atau transfer bank, lalu pantau pesanan sampai tiba.</p>
  <div className="mall-hero-actions"><button type="button" className="mall-primary" onClick={()=>jump('member-store')}><ShoppingBag size={16}/>Mulai belanja</button><button type="button" className="mall-hero-ghost" onClick={()=>setMode('store')}><Store size={16}/>Buka toko saya</button></div>
  <div className="mall-hero-tiles">
    <button type="button" onClick={()=>jump('member-store')}><Store size={18}/><b>Toko Member</b><span>Barang dari member</span></button>
    <button type="button" onClick={()=>{setView('MERCHANDISE');jump('market-grid');}}><ShoppingBag size={18}/><b>Produk Resmi</b><span>Merchandise BIXLINK</span></button>
    <button type="button" onClick={()=>{setView('OWNED');jump('market-grid');}}><Lock size={18}/><b>Sertifikat</b><span>Koleksi saya</span></button>
  </div>
</section>}
{mode==='shop'&&<>
<MarketShowcase onOrder={()=>{setView('MERCHANDISE');requestAnimationFrame(()=>document.getElementById('market-grid')?.scrollIntoView({behavior:'smooth'}));}}/>
 <ShopPromoBanner/>
   <div className="shop-tabs atelier-tabs" id="market-grid" role="tablist" aria-label="Marketplace categories">{[['ALL','All collections'],['REACTOR','Reactor NFTs'],['MERCHANDISE','Official products'],['OWNED','My certificates']].map(([id,label])=><Button key={id} role="tab" aria-selected={view===id} variant="ghost" onClick={()=>setView(id??'ALL')}>{label}</Button>)}</div>
 {view==='OWNED'?user?<MyNftCollection userId={user.id} bixPrice={cfg?.bixMarket.priceUsd??.84291}/>:<Button asChild className="mt-8"><Link to="/auth">Sign in to view certificates</Link></Button>:<>
 <div className="shop-toolbar"><label className="shop-search"><Search size={17}/><input aria-label="Search marketplace" placeholder="Search the collection" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="flex flex-wrap items-center gap-2"><SlidersHorizontal size={15}/>{nftShown&&<select className="form-input" aria-label="Reactor rarity" value={tier} onChange={e=>setTier(e.target.value)}>{['ALL',...NFT_TIERS].map(t=><option key={t} value={t}>{t==='ALL'?'All rarities':t}</option>)}</select>}{merchShown&&<><select className="form-input" aria-label="Sort products" value={sort} onChange={e=>setSort(e.target.value)}><option value="featured">Featured</option><option value="name">Name A–Z</option><option value="price">Price: low to high</option></select></>}</div></div>
 {merchShown&&<div id="mall-cats" className="mall-cats" role="group" aria-label="Kategori BIXMALL">{['ALL',...new Set([...products.map(p=>p.category),...SHOP_CATEGORIES])].map(c=><button key={c} type="button" aria-pressed={category===c} onClick={()=>setCategory(c)}>{c==='ALL'?'Semua':c}</button>)}</div>}
 {nftShown&&<section className="shop-section"><div className="shop-section-title"><div><p className="shop-eyebrow">01 / CRYSTAL ENGINEERING</p><h2>Reactor collection</h2></div><span>{nfts.length} designs</span></div>{q.isError?<p role="alert" className="py-6 text-destructive">Collection unavailable.</p>:q.isPending?<p className="py-6 text-muted-foreground">Loading collection…</p>:<div className="shop-grid">{nfts.map(i=><article className="shop-item" key={i.id}><div className="shop-image-stage"><ContentImage path={i.imagePath} fallbackSrc={catalogImage(i.id)} alt={i.name} className="shop-product-image"/><span className="shop-image-tag">{i.tier}</span></div><div className="shop-item-meta"><p>STAKING CERTIFICATE</p><h3>{i.name}</h3><Button variant="ghost" className="shop-detail" aria-label={`View ${i.name}`} onClick={()=>setSelected({kind:'nft',item:i})}>View certificate<ArrowUpRight size={15}/></Button></div></article>)}</div>}{!q.isPending&&!nfts.length&&<p className="py-8 text-muted-foreground">No matching reactors.</p>}</section>}
 {merchShown&&<section className="shop-section"><div className="shop-section-title"><div><p className="shop-eyebrow">02 / SIGNATURE OBJECTS</p><h2>Merchandise</h2></div><ShoppingBag size={20}/></div>{shop.isError?<p role="alert" className="py-6 text-destructive">Products unavailable.</p>:shop.isPending?<p className="py-6 text-muted-foreground">Loading products…</p>:<div className="shop-grid shop-grid-merch">{merch.map(i=><article className="shop-item" key={i.id}><div className="shop-image-stage"><ContentImage path={i.imagePath} fallbackSrc={SHOP_IMAGES[i.id]} alt={i.name} className="shop-product-image"/>{!i.imagePath&&!SHOP_IMAGES[i.id]&&<ShoppingBag className="shop-placeholder"/>}<span className="shop-image-tag">{i.category}</span></div><div className="shop-item-meta"><p>{i.inquiryUrl?'MERCHANDISE':'MERCHANDISE PREVIEW'}</p><h3>{i.name}</h3><span className="inline-block w-fit rounded-full border border-chart-3/60 px-2 py-0.5 text-[9px] font-bold tracking-widest text-chart-3">{i.inquiryUrl?'OFFICIAL MERCHANDISE':'LIMITED EDITION'}</span>{i.priceUsd!==null&&<><b className="numeric">{money(i.priceUsd)}</b><small className="numeric block text-[10px] text-muted-foreground">{localPrice(i.priceUsd)}</small></>}<Button variant="ghost" className="shop-detail" aria-label={`View ${i.name}`} onClick={()=>setSelected({kind:'product',item:i})}>View product<ArrowUpRight size={15}/></Button>{i.priceUsd!==null&&<Button className="shop-buy" onClick={()=>addToCart(i)}><ShoppingBag size={14}/>Add to cart</Button>}</div></article>)}</div>}{!shop.isPending&&!merch.length&&<p className="py-8 text-muted-foreground">No matching products.</p>}</section>}
 </>}
 <aside className="shop-disclosure">Reactor NFTs are in-app staking certificates, not on-chain tokens. Package value and duration determine the tier. Completion and BIX buybacks follow contract terms and owner review, not public trading. Official merchandise orders use owner-provided contact links. Member store orders are paid directly from buyer to seller by QR or bank transfer; BIXLINK does not hold, process or refund that money.</aside>
 <MemberShop userId={user?.id} syncCategory={category} syncSearch={search} section="browse" onOrders={()=>setMode('orders')}/>
 {view!=='OWNED'&&<div className="mx-auto max-w-7xl"><AuricCardShowcase/></div>}
 </>}
 {mode==='orders'&&<section className="mall-mode-body" aria-label="My orders">{user?<>
  <div className="mall-section-head"><h2>Member store orders</h2><p>Pay the seller by QR or bank transfer, then confirm when the item arrives.</p></div>
  <MallOrders userId={user.id} role="buyer"/>
  <div className="mall-section-head"><h2>Official merchandise orders</h2><p>Orders from the BIXLINK merchandise cart.</p></div>
  <ShopOrders userId={user.id}/>
 </>:signIn}</section>}
 {mode==='store'&&<section className="mall-mode-body" aria-label="My store">{user?<>
  <div className="mall-section-head"><h1>Toko Saya</h1><p>Kelola barang, pesanan masuk, dan rekening pembayaran Anda.</p></div>
  <div className="mall-desk" role="tablist" aria-label="Menu toko">{([['products','Barang',0],['orders','Pesanan masuk',sellerWait],['pay','Pembayaran',0]] as const).map(([id,label,n])=><button key={id} type="button" role="tab" aria-selected={desk===id} onClick={()=>setDesk(id)}>{label}{n>0&&<i className="numeric">{n}</i>}</button>)}</div>
  {desk==='products'&&<MemberShop userId={user.id} section="sell"/>}
  {desk==='orders'&&<><p className="mall-note">Konfirmasi hanya setelah uang benar-benar masuk ke rekening Anda.</p><MallOrders userId={user.id} role="seller"/></>}
  {desk==='pay'&&<MallSellerPay userId={user.id}/>}
 </>:signIn}</section>}
 {selected&&<div className="modal-backdrop" onClick={()=>setSelected(null)}><div role="dialog" aria-modal="true" aria-label={selected.item.name} className="modal-panel shop-dialog" onClick={e=>e.stopPropagation()}><Button size="icon" variant="outline" className="shop-dialog-close" aria-label="Close product details" onClick={()=>setSelected(null)} autoFocus><X/></Button><ContentImage path={selected.item.imagePath} fallbackSrc={selected.kind==='nft'?catalogImage(selected.item.id):SHOP_IMAGES[selected.item.id]} alt={selected.item.name} className="shop-dialog-image"/><p className="shop-eyebrow mt-5">{selected.kind==='nft'?selected.item.tier:selected.item.category}</p><h2 className="mt-2 font-display text-2xl font-bold">{selected.item.name}</h2>{selected.kind==='nft'?<><p className="mt-3 text-sm text-muted-foreground">Your joined package and staking duration determine the certificate tier and principal value.</p><Button asChild className="shop-outline mt-5 w-full" variant="outline"><Link to="/stake">View staking packages<ArrowUpRight/></Link></Button></>:<><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{selected.item.description}</p>{selected.item.priceUsd!==null&&<><p className="numeric mt-3 text-xl font-bold">{money(selected.item.priceUsd)}</p><p className="numeric text-xs text-muted-foreground">{localPrice(selected.item.priceUsd)} · reference rate</p></>}{selected.item.inquiryUrl?<Button asChild className="shop-outline mt-5 w-full" variant="outline"><a href={selected.item.inquiryUrl} target="_blank" rel="noopener noreferrer">Buy now · contact seller<ArrowUpRight/></a></Button>:<p className="mt-4 text-sm text-muted-foreground">Not available to order yet.</p>}</>}</div></div>}
 <nav className="mall-dock" aria-label="Navigasi BIXMALL" data-no-translate>{dock.map(([id,label,Icon,n,go])=><button key={id} type="button" aria-current={mode===id?'page':undefined} onClick={go}><span><Icon size={21}/>{n>0&&<i className="numeric">{n}</i>}</span><b>{label}</b></button>)}</nav>
 <ShopCart open={cartOpen} onClose={()=>setCartOpen(false)} lines={cart} setLines={setCart} userId={user?.id} onOrdered={()=>{setCart([]);setCartOpen(false);qc.invalidateQueries({queryKey:shopOrdersKey(user?.id)});}}/>
 </main></BixShell>;
}