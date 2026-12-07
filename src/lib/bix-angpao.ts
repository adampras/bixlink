/** Angpao BIX (group red packet) limits — mirrored by bix_group_packet_send, which stays the authority. */
export const ANGPAO_MAX_COUNT = 100;
export const ANGPAO_MIN_SHARE = 0.01;
export const ANGPAO_MAX_TOTAL = 10000;
export type AngpaoMode = 'equal' | 'lucky';
export type Angpao = {
  id: string; message_id: string | null; sender_id: string; total: number; count: number; mode: AngpaoMode; note: string | null;
  claimed: number; claimed_bix: number; expires_at: string; open: boolean; mine: number | null;
  claims: { name: string; amount: number; at: string }[];
};
export type AngpaoStatus = 'claim' | 'mine' | 'sender' | 'empty' | 'expired';

/** Up to four decimals, no trailing zeros. */
export const bixText = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(n);

/** Why a packet cannot be sent, or null when the form is valid. */
export function angpaoError(total: number, count: number, balance?: number | null): string | null {
  if (!Number.isInteger(count) || count < 1 || count > ANGPAO_MAX_COUNT) return `Jumlah penerima 1 sampai ${ANGPAO_MAX_COUNT} orang.`;
  if (!(total > 0)) return 'Masukkan total BIX.';
  if (total > ANGPAO_MAX_TOTAL) return 'Maksimal 10.000 BIX per Angpao.';
  if (Math.round(total * 1e4) < Math.round(ANGPAO_MIN_SHARE * count * 1e4)) return 'Minimal 0,01 BIX untuk setiap penerima.';
  if (balance != null && total > balance) return 'Saldo BIX tidak cukup.';
  return null;
}

/** What the member sees on a packet card. */
export function angpaoStatus(p: Pick<Angpao, 'mine' | 'sender_id' | 'open' | 'claimed' | 'count'>, me: string): AngpaoStatus {
  if (p.mine != null) return 'mine';
  if (p.sender_id === me) return 'sender';
  if (p.open) return 'claim';
  return p.claimed >= p.count ? 'empty' : 'expired';
}
