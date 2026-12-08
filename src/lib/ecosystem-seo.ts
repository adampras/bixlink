const origin = 'https://bixlink.com';

export function ecosystemHead(path: string, title: string, description: string) {
  const url = `${origin}${path}`;
  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:url', content: url },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: url }],
  };
}

export const ecosystemDescription = 'BIXLINK adalah ekosistem teknologi digital: BIX CALL untuk komunikasi real-time, BIXGO untuk mobilitas berbasis peta, BIXTOK untuk video komunitas, BIXCARE, BIX GOLD dan BIX PAY dalam satu akun.';

/** Services shown on /ecosystem and mirrored in structured data — keep both in sync. */
export const ecosystemServices = [
  { name: 'BIX CALL', description: 'Chat, panggilan suara, video call dan ruang rapat grup real-time antaranggota.' },
  { name: 'BIXGO', description: 'Pemesanan perjalanan, pengantaran dan Jastip dengan peta, GPS dan rute nyata sesuai ketersediaan mitra.' },
  { name: 'BIXMALL', description: 'Marketplace antaranggota dengan pembayaran langsung ke penjual; BIXLINK tidak menahan dana.' },
  { name: 'BIXTOK', description: 'Video pendek dan siaran langsung komunitas untuk anggota.' },
  { name: 'BIXCARE', description: 'Pemesanan servis bengkel, cuci kendaraan, laundry dan rental dari mitra.' },
  { name: 'BIX GOLD', description: 'Referensi harga emas per gram, kalkulator dan pratinjau rencana layanan emas.' },
  { name: 'BIX PAY', description: 'Transfer BIX antaranggota dalam ledger internal, bukan jaringan pembayaran eksternal.' },
] as const;

/** Technology facts shown on /ecosystem; every line must describe something the app actually runs. */
export const ecosystemTechnology = [
  { title: 'Komunikasi real-time', body: 'BIX CALL memakai teknologi WebRTC untuk suara dan video langsung, ruang rapat grup, serta notifikasi panggilan saat aplikasi tertutup pada perangkat yang mengaktifkannya.' },
  { title: 'Peta dan rute nyata', body: 'BIXGO memakai peta OpenStreetMap, lokasi GPS perangkat dan perhitungan jarak rute jalan untuk estimasi tarif.' },
  { title: 'Verifikasi on-chain', body: 'Setoran USDT BEP-20 dicocokkan dengan transaksi di BNB Smart Chain; satu TxID hanya dicatat satu kali.' },
  { title: 'Satu akun, banyak layanan', body: 'Seluruh layanan berjalan sebagai aplikasi web yang dapat dipasang di layar utama ponsel, dengan antarmuka multibahasa.' },
  { title: 'Perlindungan akun berlapis', body: 'Email wajib diverifikasi, transaksi dilindungi PIN, dan hak akses pengelola diperiksa di server.' },
] as const;

export const ecosystemSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: 'BIXLINK',
      url: `${origin}/`,
      description: ecosystemDescription,
      knowsAbout: ['Komunikasi real-time WebRTC', 'Layanan mobilitas berbasis peta', 'Video komunitas dan siaran langsung', 'Verifikasi transaksi BNB Smart Chain', 'Aplikasi web progresif'],
    },
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: 'BIXLINK',
      url: `${origin}/`,
      description: ecosystemDescription,
      publisher: { '@id': `${origin}/#organization` },
      about: ecosystemServices.map(s => ({ '@type': 'Thing', name: s.name, description: s.description })),
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${origin}/#app`,
      name: 'BIXLINK',
      url: `${origin}/ecosystem`,
      applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Web, Android, iOS (browser)',
      description: ecosystemDescription,
      publisher: { '@id': `${origin}/#organization` },
      featureList: [...ecosystemServices.map(s => `${s.name}: ${s.description}`), ...ecosystemTechnology.map(t => `${t.title}: ${t.body}`)],
    },
  ],
};
