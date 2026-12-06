import { captionParts } from '@/lib/bixtok-social';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages, ShoppingBag, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useI18n } from '@/lib/i18n';
import { captionIsLong, looksForeign, rewardSources, type RewardCfg } from '@/lib/bixtok-caption';
import './bixtok-commerce.css';

type Product = { id: string; title: string; price_usd: number; image_url: string | null; user_id: string };
const COLS = 'id,title,price_usd,image_url,user_id';
const usd = (v: number) => `$${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** Caption folded to two lines with a "banyak" toggle and an on-demand translation. */
export function BixtokCaption({ text, onTag }: { text: string; onTag?: (tag: string) => void }) {
  const { language } = useI18n();
  const [open, setOpen] = useState(false);
  const [tr, setTr] = useState<{ state: 'idle' | 'busy' | 'done' | 'same' | 'fail'; text: string; show: boolean }>({ state: 'idle', text: '', show: false });
  const long = captionIsLong(text); const foreign = useMemo(() => looksForeign(text, language), [text, language]);
  if (!text) return null;
  const translate = async () => {
    if (tr.state === 'done') return setTr(s => ({ ...s, show: !s.show }));
    if (tr.state === 'busy') return;
    setTr({ state: 'busy', text: '', show: false });
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token ?? '';
      const res = await fetch('/api/bixtok-translate', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ text, lang: language }) });
      if (!res.ok) throw new Error('busy');
      const r = (await res.json()) as { same: boolean; text: string };
      setTr(r.same ? { state: 'same', text: '', show: false } : { state: 'done', text: r.text, show: true });
      if (!r.same) setOpen(true);
    } catch { setTr({ state: 'fail', text: '', show: false }); }
  };
  const shown = tr.show ? tr.text : text;
  return <>
    <p className={`bxt-cap${open ? ' open' : long ? ' line-clamp-2' : ''}`} onClick={long ? () => setOpen(o => !o) : undefined}>{tr.show || !onTag ? shown : captionParts(text).map((p, i) => p.tag ? <button type="button" key={i} className="bxt-tag" onClick={e => { e.stopPropagation(); onTag(p.tag!); }}>{p.text}</button> : p.text)}{tr.show && <span className="bxt-cap-tr">Diterjemahkan otomatis oleh AI</span>}</p>
    {(long || foreign) && <div className="bxt-cap-row">
      {long && <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'tutup ▴' : '…banyak'}</button>}
      {foreign && <button type="button" className="tr" onClick={() => void translate()}><Languages size={12} className="mr-1 inline"/>{tr.state === 'busy' ? 'Menerjemahkan…' : tr.state === 'done' ? (tr.show ? 'Lihat teks asli' : 'Lihat terjemahan') : tr.state === 'same' ? 'Sudah dalam bahasa Anda' : tr.state === 'fail' ? 'Gagal, coba lagi' : 'Lihat terjemahan'}</button>}
    </div>}
  </>;
}

/** Approved BIXMALL goods tagged on the visible videos. */
export function useVideoProducts(ids: (string | null | undefined)[]) {
  const key = [...new Set(ids.filter((x): x is string => !!x))].sort();
  const q = useQuery({ queryKey: ['bixtok-products', key.join(',')], enabled: key.length > 0, staleTime: 120_000, queryFn: async () => {
    const { data } = await supabase.from('bix_member_products').select(COLS).eq('status', 'approved').in('id', key);
    return new Map(((data ?? []) as Product[]).map(p => [p.id, p]));
  } });
  return q.data ?? new Map<string, Product>();
}

/** Yellow cart: opens the tagged product; the creator can tag or remove one. Buying happens in BIXMALL (direct to seller). */
export function BixtokCart({ videoId, product, mine, me, onNote }: { videoId: string; product: Product | undefined; mine: boolean; me: string; onNote: (m: string) => void }) {
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<'none' | 'view' | 'pick'>('none'); const [find, setFind] = useState(''); const [busy, setBusy] = useState(false);
  const list = useQuery({ queryKey: ['bixtok-cart-pick'], enabled: sheet === 'pick', staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.from('bix_member_products').select(COLS).eq('status', 'approved').order('created_at', { ascending: false }).limit(100);
    if (error) throw error; return (data ?? []) as Product[];
  } });
  if (!product && !mine) return null;
  const set = async (id: string | null) => {
    setBusy(true);
    const { error } = await supabase.rpc('bixtok_video_set_product', { p_video: videoId, p_product: id } as never);
    setBusy(false);
    if (error) return onNote(error.message);
    setSheet('none'); onNote(id ? 'Barang terpasang di video' : 'Barang dilepas dari video');
    void qc.invalidateQueries({ queryKey: ['bixtok'] });
  };
  const f = find.trim().toLowerCase();
  const rows = (list.data ?? []).filter(p => !f || p.title.toLowerCase().includes(f)).sort((a, b) => Number(b.user_id === me) - Number(a.user_id === me));
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return <>
    {product
      ? <button type="button" className="bxt-cart" aria-label={`Keranjang: ${product.title}`} onClick={() => setSheet('view')}><i><ShoppingBag size={14}/></i><span>{product.title}</span><b>{usd(product.price_usd)}</b></button>
      : <button type="button" className="bxt-cart add" onClick={() => setSheet('pick')}><i><ShoppingBag size={14}/></i><span>Pasang barang</span></button>}
    {sheet !== 'none' && typeof document !== 'undefined' && createPortal(<div className="bxt-cmt-wrap" onClick={() => setSheet('none')} onPointerUp={stop}>
      <div className="bxt-cmt" role="dialog" aria-label={sheet === 'view' ? 'Keranjang belanja' : 'Pilih barang'} onClick={stop}>
        <header><b>{sheet === 'view' ? '🛒 Keranjang Belanja' : 'Pilih barang BIXMALL'}</b><button type="button" aria-label="Tutup" onClick={() => setSheet('none')}><X size={18}/></button></header>
        {sheet === 'view' && product && <>
          <div className="bxt-shop-body">{product.image_url ? <img src={product.image_url} alt={product.title}/> : <div className="bxt-shop-ph"><ShoppingBag/></div>}
            <div className="min-w-0"><h3>{product.title}</h3><b>{usd(product.price_usd)}</b><p>Pembayaran langsung ke penjual lewat BIXMALL (QR / transfer bank).</p></div></div>
          <div className="bxt-shop-act">
            <Link to="/nft-marketplace" hash={`mall-p-${product.id}`} className="bxt-shop-buy"><ShoppingBag size={16}/> Beli di BIXMALL</Link>
            {mine && <><button type="button" className="bxt-shop-off" disabled={busy} onClick={() => setSheet('pick')}>Ganti barang</button><button type="button" className="bxt-shop-off" disabled={busy} onClick={() => void set(null)}>Lepas barang dari video</button></>}
          </div></>}
        {sheet === 'pick' && <>
          <input className="bxt-shop-find" placeholder="Cari nama barang…" value={find} onChange={e => setFind(e.target.value)} aria-label="Cari barang"/>
          <div className="bxt-shop-list">
            {list.isLoading ? <p className="py-6 text-center text-sm opacity-70">Memuat barang…</p> : rows.length === 0 ? <p className="py-6 text-center text-sm opacity-70">Belum ada barang. Tambahkan barang di BIXMALL → Toko Saya.</p>
              : rows.map(p => <button key={p.id} type="button" disabled={busy} onClick={() => void set(p.id)}>{p.image_url ? <img src={p.image_url} alt=""/> : <i><ShoppingBag size={16}/></i>}<span>{p.title}{p.user_id === me ? ' · Toko saya' : ''}</span><em>{usd(p.price_usd)}</em></button>)}
          </div></>}
      </div></div>, document.body)}
  </>;
}

/** Where BIXTOK rewards come from, with the amounts the server pays right now. */
export function BixtokRewardGuide() {
  const q = useQuery({ queryKey: ['bixtok-reward-cfg'], staleTime: 300_000, queryFn: async () => (await supabase.from('bixtok_config').select('post_reward_bix,post_reward_promo_bix,post_reward_daily,post_reward_daily_staker,post_reward_min_score,creator_share_pct,withdraw_min_bix,features,challenge_enabled,challenge_title,challenge_prize,challenge_tag').eq('id', 1).maybeSingle()).data as RewardCfg | null });
  const h = useQuery({ queryKey: ['bixtok-post-rewards'], queryFn: async () => ((await supabase.from('bixtok_post_rewards').select('id,promo,amount_vbix,score,verdict,created_at').order('created_at', { ascending: false }).limit(5)).data ?? []) });
  if (!q.data) return null;
  return <div className="bxt-src"><h4>Sumber hadiah BIXTOK</h4><ul className="grid gap-1.5">{rewardSources(q.data).map(s => <li key={s.key}><span aria-hidden>{s.icon}</span><div><b>{s.title}</b><small>{s.detail}</small></div></li>)}</ul>
    {(h.data ?? []).length > 0 && <><h4 className="mt-3">Hadiah unggah terakhir</h4><ul className="grid gap-1.5">{h.data!.map(r => <li key={r.id}><span aria-hidden>{r.promo ? '✅' : '🎬'}</span><div><b>{r.promo ? 'Hadiah promosi' : 'Hadiah unggah'} · +{Number(r.amount_vbix).toLocaleString('en-US', { maximumFractionDigits: 4 })} BIX</b><small>{r.verdict || (r.promo ? 'Iklan BIXLINK terverifikasi' : 'Hadiah unggah biasa')} · {new Date(r.created_at).toLocaleDateString()}</small></div></li>)}</ul></>}
  </div>;
}
