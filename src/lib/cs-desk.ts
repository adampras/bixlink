/** Official CS desks: every member chat starts with a focused AI triage, then hands one tidy ticket to the human operator. */
export type DeskId = 'cs1' | 'cs2' | 'cs3';
export type DeskLang = 'id' | 'en';
export const deskLang = (language: string): DeskLang => (language === 'id' || language === 'ms' ? 'id' : 'en');

type Text = Record<DeskLang, string>;
export type DeskChip = { id: string; label: Text; answer: Text; lookup?: 'deposit' | 'withdraw'; askTxid?: boolean };
export type Desk = { id: DeskId; code: string; title: Text; scope: Text; hello: Text; chips: DeskChip[] };

export const CS_DESKS: Desk[] = [
  {
    id: 'cs1', code: 'CS1',
    title: { id: 'Transaksi & Keuangan', en: 'Transactions & Finance' },
    scope: { id: 'Deposit · Penarikan · Staking · Profit', en: 'Deposit · Withdrawal · Staking · Profit' },
    hello: { id: 'Halo! Saya asisten otomatis **CS1 · Transaksi**. Pilih kendala di bawah atau tulis keluhan Anda. Untuk deposit, siapkan TxID.', en: 'Hi! I am the automated **CS1 · Transactions** assistant. Pick an issue below or describe it. For deposits, have your TxID ready.' },
    chips: [
      { id: 'deposit', lookup: 'deposit', askTxid: true,
        label: { id: 'Deposit belum masuk', en: 'Deposit not credited' },
        answer: { id: 'Deposit dikreditkan otomatis setelah TxID terverifikasi di jaringan, satu kali per TxID. Tempel **TxID** Anda (diawali `0x`, 66 karakter) di kolom pesan supaya saya cek catatannya.', en: 'Deposits are credited automatically once the TxID is verified on-chain, once per TxID. Paste your **TxID** (starts with `0x`, 66 characters) in the message box so I can check the record.' } },
      { id: 'withdraw', lookup: 'withdraw',
        label: { id: 'Status penarikan', en: 'Withdrawal status' },
        answer: { id: 'Penarikan ditinjau admin sebelum dikirim. Berikut catatan penarikan terakhir di akun Anda:', en: 'Withdrawals are reviewed by an admin before being sent. Here are the latest withdrawal records on your account:' } },
      { id: 'profit',
        label: { id: 'Profit / bonus tertahan', en: 'Profit / bonus on hold' },
        answer: { id: 'Profit dan bonus dari staking **riil** bisa ditarik ke dompet utama. Yang berasal dari staking **bantuan** tetap terkunci sampai target omzet leader tercapai. Rinciannya ada di menu **Profit** dan **Jaringan**. Jika angka Anda terlihat tidak sesuai, teruskan ke CS.', en: '**Real** staking profit and bonuses can be withdrawn to the main wallet. Those from **assistance** staking stay locked until the leader turnover target is reached. Details are in **Profit** and **Network**. If your figures look wrong, forward this to CS.' } },
    ],
  },
  {
    id: 'cs2', code: 'CS2',
    title: { id: 'Akun, Keamanan & Jaringan', en: 'Account, Security & Network' },
    scope: { id: 'Masuk · Email · PIN · Sponsor', en: 'Sign-in · Email · PIN · Sponsor' },
    hello: { id: 'Halo! Saya asisten otomatis **CS2 · Akun**. Pilih kendala di bawah atau tulis keluhan Anda. Jangan pernah membagikan kata sandi atau PIN.', en: 'Hi! I am the automated **CS2 · Account** assistant. Pick an issue below or describe it. Never share your password or PIN.' },
    chips: [
      { id: 'email',
        label: { id: 'Email belum terverifikasi', en: 'Email not verified' },
        answer: { id: 'Akun baru wajib dikonfirmasi lewat email. Periksa kotak masuk dan folder spam, lalu gunakan tombol **kirim ulang** di halaman masuk (jeda 60 detik). Jika email tetap tidak datang, teruskan ke CS dengan alamat email pendaftaran Anda.', en: 'New accounts must be confirmed by email. Check your inbox and spam folder, then use **resend** on the sign-in page (60-second wait). If it still does not arrive, forward this to CS with your registration email.' } },
      { id: 'pin',
        label: { id: 'PIN transaksi', en: 'Transaction PIN' },
        answer: { id: 'PIN transaksi 6 angka diatur di **Pengaturan → PIN**. PIN tersimpan di perangkat ini, jadi di perangkat baru Anda perlu membuatnya lagi. CS tidak pernah meminta PIN Anda.', en: 'The 6-digit transaction PIN is set in **Settings → PIN**. It is stored on this device, so a new device needs a new PIN. CS never asks for your PIN.' } },
      { id: 'sponsor',
        label: { id: 'Sponsor / jaringan', en: 'Sponsor / network' },
        answer: { id: 'Sponsor dan susunan jaringan Anda terlihat di menu **Jaringan**. Perubahan sponsor hanya dilakukan oleh admin setelah ditinjau. Tulis username sponsor yang benar, lalu teruskan ke CS.', en: 'Your sponsor and network tree are shown in **Network**. Sponsor changes are made only by an admin after review. Write the correct sponsor username, then forward this to CS.' } },
    ],
  },
  {
    id: 'cs3', code: 'CS3',
    title: { id: 'Panduan Ekosistem', en: 'Ecosystem Guide' },
    scope: { id: 'BIXGO · BIX CALL · BIXCARE · Presale', en: 'BIXGO · BIX CALL · BIXCARE · Presale' },
    hello: { id: 'Halo! Saya asisten otomatis **CS3 · Panduan**. Tanyakan cara memakai layanan BIXLINK, atau pilih topik di bawah.', en: 'Hi! I am the automated **CS3 · Guide** assistant. Ask how to use any BIXLINK service, or pick a topic below.' },
    chips: [
      { id: 'bixgo',
        label: { id: 'Cara pesan BIXGO', en: 'How to book BIXGO' },
        answer: { id: 'Buka **BIXGO** dari HUB, izinkan lokasi, pilih layanan (motor, mobil, makanan atau kirim barang), tentukan titik jemput dan tujuan di peta, lalu pilih cara bayar dan kirim pesanan. Pengemudi terdekat yang menerima akan tampil di peta.', en: 'Open **BIXGO** from the HUB, allow location, choose a service (bike, car, food or delivery), set pickup and destination on the map, then choose a payment type and send the order. The nearby driver who accepts appears on the map.' } },
      { id: 'call',
        label: { id: 'BIX CALL tidak berdering', en: 'BIX CALL does not ring' },
        answer: { id: 'Buka **BIX CALL** sekali setelah pembaruan, lalu ketuk **Aktifkan** dering latar belakang dan izinkan notifikasi. Pastikan mode hemat baterai tidak membatasi aplikasi. Jika masih tidak berdering, teruskan ke CS dengan tipe HP Anda.', en: 'Open **BIX CALL** once after an update, tap **Enable** background ringing and allow notifications. Make sure battery saver is not restricting the app. If it still does not ring, forward this to CS with your phone model.' } },
      { id: 'presale',
        label: { id: 'Cara ikut presale', en: 'How to join the presale' },
        answer: { id: 'Buka **Presale**, pilih jumlah, periksa ringkasan di jendela konfirmasi, lalu bayar ke alamat resmi yang tampil di halaman itu dan masukkan TxID. Pembelian tercatat setelah TxID terverifikasi di jaringan. Harga adalah referensi internal, bukan jaminan hasil.', en: 'Open **Presale**, choose an amount, review the confirmation summary, then pay to the official address shown on that page and enter the TxID. The purchase is recorded once the TxID is verified on-chain. The price is an internal reference, not a promise of returns.' } },
    ],
  },
];
export const deskOf = (id: string): Desk => CS_DESKS.find(d => d.id === id) ?? CS_DESKS[0]!;

/** A BSC transaction hash: 0x followed by exactly 64 hex characters. */
export const TXID_RE = /^0x[0-9a-fA-F]{64}$/;
/** Finds a hash-looking token in free text and says whether it is a complete TxID. */
export function findTxid(text: string): { state: 'none' } | { state: 'valid' | 'invalid'; value: string } {
  const token = text.split(/\s+/).map(t => t.replace(/[.,;:()"']+$/g, '').replace(/^[("']+/, '')).find(t => /^(0x)?[0-9a-fA-F]{20,}$/.test(t));
  if (!token) return { state: 'none' };
  return { state: TXID_RE.test(token) ? 'valid' : 'invalid', value: token };
}

export type DeskOperator = { id: string; code: string | null; name: string; active: boolean };
/** CS1/CS2/CS3 map to the operator of the same name; otherwise by position, so a desk is never left without an inbox while any operator is on duty. */
export function deskOperator(desk: DeskId, ops: DeskOperator[]): DeskOperator | null {
  const live = ops.filter(o => o.active);
  if (!live.length) return null;
  const named = live.find(o => o.name.toLowerCase().replace(/[^a-z0-9]/g, '') === desk);
  if (named) return named;
  const index = CS_DESKS.findIndex(d => d.id === desk);
  return live[index % live.length] ?? live[0]!;
}

/** The desk a member lands on when opening a chat with an official operator directly. */
export function deskForOperator(operatorId: string, ops: DeskOperator[]): Desk | null {
  const index = ops.findIndex(o => o.id === operatorId);
  if (index < 0) return null;
  const key = ops[index]!.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return CS_DESKS.find(d => d.id === key) ?? CS_DESKS[index % CS_DESKS.length]!;
}

export type Ticket = { desk: DeskId; topic: string; username: string; memberCode: string; txid?: string; notes: string[] };
/** One message the operator can act on without asking the member to repeat anything. */
export function buildTicket(t: Ticket): string {
  const desk = deskOf(t.desk);
  const detail = t.notes.map(n => n.trim()).filter(Boolean).join(' | ').slice(0, 500);
  return [
    `🎫 TIKET ${desk.code} · ${desk.title.id}`,
    `Member: @${t.username || '-'} · ${t.memberCode || '-'}`,
    `Kendala: ${t.topic || 'Umum'}`,
    ...(t.txid ? [`TxID: ${t.txid}`] : []),
    `Keterangan: ${detail || '-'}`,
  ].join('\n');
}

export type OwnRecord = { type: string; status: string; amount_usd: number; created_at: string; tx_hash: string | null };
const STATUS: Record<string, Text> = {
  pending: { id: 'menunggu ditinjau', en: 'waiting for review' },
  approved: { id: 'disetujui', en: 'approved' },
  rejected: { id: 'ditolak', en: 'rejected' },
};
/** Plain list of the member's own records, straight from the ledger: no status is ever inferred. */
export function describeRecords(rows: OwnRecord[], lang: DeskLang): string {
  if (!rows.length) return lang === 'id' ? '_Belum ada catatan di akun Anda._' : '_No records on your account yet._';
  return rows.map(r => `- **$${Number(r.amount_usd).toFixed(2)}** · ${STATUS[r.status]?.[lang] ?? r.status} · ${r.created_at.slice(0, 10)}`).join('\n');
}

/** One-tap operator answers per desk; they only fill the reply box, the operator still reviews and sends. */
export const CS_QUICK_REPLIES: Record<DeskId, Text[]> = {
  cs1: [
    { id: 'Mohon kirim TxID deposit Anda (diawali 0x, 66 karakter) agar kami cek di jaringan.', en: 'Please send your deposit TxID (starts with 0x, 66 characters) so we can check it on-chain.' },
    { id: 'Deposit dikreditkan otomatis setelah TxID terverifikasi di jaringan. Mohon tunggu sebentar lalu muat ulang Wallet.', en: 'Deposits are credited automatically once the TxID is verified on-chain. Please wait a moment, then reload your Wallet.' },
    { id: 'Penarikan Anda sedang ditinjau admin. Statusnya bisa dilihat di riwayat Wallet.', en: 'Your withdrawal is being reviewed by an admin. You can follow its status in your Wallet history.' },
    { id: 'Mohon kirim tangkapan layar halaman yang bermasalah supaya kami bisa memeriksanya.', en: 'Please send a screenshot of the page with the issue so we can check it.' },
  ],
  cs2: [
    { id: 'Mohon periksa kotak masuk dan folder spam email pendaftaran Anda, lalu gunakan tombol kirim ulang di halaman masuk.', en: 'Please check the inbox and spam folder of your registration email, then use the resend button on the sign-in page.' },
    { id: 'PIN transaksi diatur di Pengaturan → PIN. CS tidak pernah meminta kata sandi atau PIN Anda.', en: 'The transaction PIN is set in Settings → PIN. CS never asks for your password or PIN.' },
    { id: 'Mohon tulis username sponsor yang benar. Perubahan sponsor ditinjau admin terlebih dahulu.', en: 'Please write the correct sponsor username. Sponsor changes are reviewed by an admin first.' },
    { id: 'Mohon kirim tangkapan layar halaman yang bermasalah supaya kami bisa memeriksanya.', en: 'Please send a screenshot of the page with the issue so we can check it.' },
  ],
  cs3: [
    { id: 'Buka BIXGO dari HUB, izinkan lokasi, pilih layanan, lalu tentukan titik jemput dan tujuan di peta.', en: 'Open BIXGO from the HUB, allow location, choose a service, then set pickup and destination on the map.' },
    { id: 'Buka BIX CALL sekali, ketuk Aktifkan dering latar belakang dan izinkan notifikasi. Mohon sebutkan tipe HP Anda jika masih tidak berdering.', en: 'Open BIX CALL once, tap Enable background ringing and allow notifications. Please tell us your phone model if it still does not ring.' },
    { id: 'Mohon kirim tangkapan layar halaman yang bermasalah supaya kami bisa memeriksanya.', en: 'Please send a screenshot of the page with the issue so we can check it.' },
  ],
};

/** Inbox search: username (with or without @), member code or the last message; an empty search keeps every chat. */
export function threadMatches(t: { name: string; code?: string | null; last: string }, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^@/, '');
  if (!q) return true;
  return [t.name, t.code ?? '', t.last].some(v => v.toLowerCase().includes(q));
}
