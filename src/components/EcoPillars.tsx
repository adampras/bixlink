import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Store, Wrench } from 'lucide-react';
import { LuxTilt } from '@/components/LuxTilt';
import callImage from '@/assets/eco/call.webp';
import goImage from '@/assets/eco/go.webp';
import tokImage from '@/assets/eco/tok.webp';
import goldImage from '@/assets/eco/gold.webp';
import payImage from '@/assets/eco/pay.webp';
import './eco-pillars.css';

/** The seven public pillars. `tag` names the category only — never a live/earnings claim. */
export const ECO_PILLARS = [
  { name: 'BIX CALL', tag: 'Komunikasi', hue: 303, image: callImage, icon: null, path: '/call' as const, lead: 'Chat, panggilan suara, video call dan grup dalam satu ruang.', body: 'Chat, panggilan suara, video call dan grup untuk berkomunikasi antaranggota BIXLINK. Percakapan membutuhkan akun; akses fitur mengikuti ketentuan layanan. Kualitas panggilan bergantung pada perangkat dan koneksi kedua pihak.' },
  { name: 'BIXGO', tag: 'Mobilitas', hue: 150, image: goImage, icon: null, path: '/bixgo' as const, lead: 'Perjalanan, pengantaran dan Jastip dengan peta nyata.', body: 'Perjalanan motor dan mobil, pengantaran serta Jastip. Lihat perkiraan tarif dan pilih layanan sesuai kebutuhan. Pemesanan membutuhkan akun; ketersediaan perjalanan bergantung pada mitra yang disetujui, online dan beroperasi di kota yang sama.' },
  { name: 'BIXMALL', tag: 'Marketplace', hue: 55, image: null, icon: Store, path: '/nft-marketplace' as const, lead: 'Pasar antaranggota, bayar langsung ke penjual.', body: 'Marketplace antaranggota BIXLINK. Pembeli membayar langsung ke rekening atau QR penjual; BIXLINK tidak menahan dana dan tidak menjamin transaksi. Membuka toko dan memesan membutuhkan akun.' },
  { name: 'BIXTOK', tag: 'Video komunitas', hue: 350, image: tokImage, icon: null, path: '/bixtok' as const, lead: 'Video pendek dan siaran langsung komunitas.', body: 'Ruang video pendek dan siaran langsung komunitas BIXLINK. Menonton, berinteraksi dan menjadi host mengikuti akses anggota serta pengaturan layanan. Aktivitas video tidak menjamin pendapatan atau imbal hasil.' },
  { name: 'BIXCARE', tag: 'Layanan harian', hue: 200, image: null, icon: Wrench, path: '/care' as const, lead: 'Bengkel, cuci kendaraan, laundry dan rental dari mitra.', body: 'Pemesanan servis bengkel, cuci kendaraan, laundry dan rental motor atau mobil dari mitra BIXLINK. Pilih outlet, layanan dan jadwal dari satu halaman; ketersediaan mengikuti mitra yang terdaftar di kota Anda.' },
  { name: 'BIX GOLD', tag: 'Referensi emas · Pratinjau', hue: 92, image: goldImage, icon: null, path: '/gold' as const, lead: 'Harga emas per gram dan kalkulator.', body: 'Informasi harga spot emas per gram dalam USD, IDR dan MYR, kalkulator serta pratinjau rencana layanan emas. Harga referensi dapat berbeda dari harga jual-beli dealer. Halaman ini bukan bukti kepemilikan emas, penitipan, sertifikasi atau tersedianya pencetakan fisik.' },
  { name: 'BIX PAY', tag: 'Transfer internal', hue: 265, image: payImage, icon: null, path: '/pay' as const, lead: 'Kirim BIX antaranggota lewat kode atau QR.', body: 'Transfer BIX antaranggota melalui kode anggota atau QR ketika layanan diaktifkan. BIX PAY bekerja dalam ledger internal BIXLINK, bukan pembayaran kartu, transfer bank atau bukti aset on-chain. Login dan konfirmasi diperlukan untuk transfer.' },
];

/** Obsidian-gold pillar grid for the public ecosystem page. Presentation only: every card is a plain link. */
export function EcoPillars() {
  return <section aria-labelledby="eco-pillars-title" className="mx-auto max-w-5xl px-4 pb-10 sm:px-5">
    <h2 id="eco-pillars-title" className="font-display text-xl font-bold sm:text-2xl">7 Pilar Ekosistem</h2>
    <p className="mt-1 text-xs text-muted-foreground sm:text-sm">Sentuh kartu untuk membuka layanan.</p>
    <ul className="ecp-grid mt-5">
      {ECO_PILLARS.map((p, i) => <li key={p.name} className={i === 0 ? 'ecp-cell ecp-cell--lead' : 'ecp-cell'} style={{ '--ecp-h': p.hue, '--ecp-i': i } as React.CSSProperties}>
        <LuxTilt className="ecp-card" max={6}>
          <Link to={p.path} className="ecp-link" aria-label={`Buka ${p.name}`}>
            <span className="ecp-tag">{p.tag}</span>
            <span className="ecp-art" aria-hidden="true">{p.image
              ? <img src={p.image} alt="" width={160} height={160} loading="lazy" decoding="async"/>
              : p.icon ? <p.icon strokeWidth={1.4}/> : null}</span>
            <span className="ecp-text">
              <span className="ecp-name">{p.name}</span>
              <span className="ecp-lead">{p.lead}</span>
            </span>
            <span className="ecp-go" aria-hidden="true">Buka <ArrowUpRight/></span>
          </Link>
        </LuxTilt>
      </li>)}
    </ul>
  </section>;
}
