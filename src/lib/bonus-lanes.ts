export type BonusHoldReason = 'closed' | 'target' | 'review' | 'deposit' | 'source' | null;
export type BonusLanes = {
  real: { usdt: number; bix: number; n: number; locked: boolean };
  assist: { usdt: number; bix: number; n: number };
  held: { usdt: number; bix: number; n: number };
  reason: BonusHoldReason; is_leader: boolean; qualified: boolean;
  turnover: number; target: number; personal_turnover: number; personal_target: number;
};

/** The conditional (assistance) lane is shown only to accounts that have something in it: a supported leader, or any assistance-sourced or held bonus. */
export function showsConditionalLane(d: Pick<BonusLanes, 'is_leader' | 'assist' | 'held'>): boolean {
  return d.is_leader || d.assist.n > 0 || d.held.n > 0;
}

/** Progress towards the leader target: the better of team (5×) and personal (3×) real turnover, 0–100. Display only. */
export function targetProgress(d: Pick<BonusLanes, 'turnover' | 'target' | 'personal_turnover' | 'personal_target'>): number {
  const pct = (v: number, t: number) => (t > 0 ? (v / t) * 100 : 0);
  return Math.max(0, Math.min(100, Math.floor(Math.max(pct(d.turnover, d.target), pct(d.personal_turnover, d.personal_target)))));
}

/** Why the conditional lane is locked, in the member's words. The server decides the reason. */
export function holdNote(reason: BonusHoldReason): string {
  switch (reason) {
    case 'closed': return 'Akun ini ditutup oleh Owner 1. Bonus tertahan sampai dibuka kembali.';
    case 'target': return 'Otomatis cair setelah target omzet riil tercapai (5× tim atau 3× pribadi) atau dibuka oleh Owner 1.';
    case 'review': return 'Menunggu peninjauan akun support oleh Owner 1.';
    case 'deposit': return 'Bonus tertahan otomatis masuk setelah deposit pertama Anda disetujui.';
    case 'source': return 'Bersumber dari staking bantuan: tercatat terpisah dan tidak dapat ditarik.';
    default: return 'Syarat terpenuhi — bonus bantuan sudah terbuka.';
  }
}
