/**
 * Bell notifications: only a member's own deposits, staking, BIX/USDT transfers and withdrawals.
 * Rewards, swaps, announcements and BIXTOK LIVE never appear here. Display only — nothing here moves a balance.
 */
type Num = number | string | null | undefined;
type Str = string | null | undefined;
export type NoticeLang = 'id' | 'en';
export type Notice = { id: string; title: string; body: string; time: number };
export type NoticeWalletRow = { id: string; type?: Str; status?: Str; amount_usd?: Num; created_at: string; reviewed_at?: Str };
export type NoticeStakeRow = { id: string; package_id: string; status: string; amount_usd: Num; created_at: string; activated_at?: Str; unstaked_at?: Str };
export type NoticeBixTransfer = { id: string; sender_id: string; sender_code?: Str; recipient_code?: Str; amount_bix: Num; status?: Str; created_at: string; reversed_at?: Str };
export type NoticeUsdtTransfer = { id: string; sender_id: string; sender_code?: Str; recipient_code?: Str; amount_usd: Num; created_at: string };

const TEXT = {
  en: { deposit: 'USDT deposit', withdraw: 'USDT withdrawal', stake: 'Staking', bixOut: 'BIX sent to', bixIn: 'BIX received from', usdtOut: 'USDT sent to', usdtIn: 'USDT received from', member: 'a member',
    status: { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', active: 'Active', completed: 'Completed', unstaked: 'Unstaked', reversed: 'Reversed' } as Record<string, string> },
  id: { deposit: 'Deposit USDT', withdraw: 'Penarikan USDT', stake: 'Staking', bixOut: 'Kirim BIX ke', bixIn: 'Terima BIX dari', usdtOut: 'Kirim USDT ke', usdtIn: 'Terima USDT dari', member: 'anggota',
    status: { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', active: 'Aktif', completed: 'Selesai', unstaked: 'Unstake', reversed: 'Dibatalkan' } as Record<string, string> },
} as const;

export const NOTICE_LIMIT = 20;
const ms = (s: Str) => { const n = s ? Date.parse(s) : NaN; return Number.isFinite(n) ? n : 0; };
const usd = (v: Num) => `$${Number(v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const bix = (v: Num) => `${Number(v ?? 0).toLocaleString('en-US', { maximumFractionDigits: 4 })} BIX`;
const when = (time: number) => (time ? new Date(time).toLocaleString() : '');

export function memberNotices(input: { userId: string; lang: NoticeLang; stakes: NoticeStakeRow[]; wallet: NoticeWalletRow[]; bix: NoticeBixTransfer[]; usdt: NoticeUsdtTransfer[] }): Notice[] {
  const t = TEXT[input.lang];
  const label = (s: Str) => t.status[String(s ?? '')] ?? String(s ?? '').toUpperCase();
  const row = (id: string, title: string, amount: string, time: number): Notice => ({ id, title, body: [amount, when(time)].filter(Boolean).join(' · '), time });
  const items: Notice[] = [];
  for (const w of input.wallet) {
    if (w.type !== 'deposit' && w.type !== 'withdraw') continue;
    items.push(row(`tx:${w.id}:${w.status ?? ''}`, `${t[w.type]} · ${label(w.status)}`, usd(w.amount_usd), Math.max(ms(w.created_at), ms(w.reviewed_at))));
  }
  for (const s of input.stakes) items.push(row(`stake:${s.id}:${s.status}`, `${t.stake} ${s.package_id} · ${label(s.status)}`, usd(s.amount_usd), Math.max(ms(s.created_at), ms(s.activated_at), ms(s.unstaked_at))));
  for (const b of input.bix) {
    const out = b.sender_id === input.userId; const reversed = b.status === 'reversed';
    items.push(row(`bix:${b.id}:${b.status ?? ''}`, `${out ? t.bixOut : t.bixIn} ${(out ? b.recipient_code : b.sender_code) ?? t.member}${reversed ? ` · ${label('reversed')}` : ''}`, bix(b.amount_bix), Math.max(ms(b.created_at), ms(b.reversed_at))));
  }
  for (const u of input.usdt) {
    const out = u.sender_id === input.userId;
    items.push(row(`usdt:${u.id}`, `${out ? t.usdtOut : t.usdtIn} ${(out ? u.recipient_code : u.sender_code) ?? t.member}`, usd(u.amount_usd), ms(u.created_at)));
  }
  return items.sort((a, b) => b.time - a.time).slice(0, NOTICE_LIMIT);
}

/** Newest activity time in the list; 1 when the list is empty, so the first real activity later counts as new. */
export const latestNoticeTime = (items: Notice[]) => items.reduce((n, i) => Math.max(n, i.time), 1);
/** Unread = activity newer than what this account last saw on this device. No saved mark yet = nothing unread. */
export const unreadNotices = (items: Notice[], seen: number | null) => (seen === null ? 0 : items.filter(i => i.time > seen).length);
