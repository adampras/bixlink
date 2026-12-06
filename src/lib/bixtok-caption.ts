/** Pure BIXTOK caption + reward-guide helpers (no balances are computed here; amounts come from bixtok_config). */
export type RewardCfg = {
  post_reward_bix?: number | null; post_reward_promo_bix?: number | null; post_reward_daily?: number | null; post_reward_daily_staker?: number | null; post_reward_min_score?: number | null;
  creator_share_pct?: number | null; withdraw_min_bix?: number | null; features?: Record<string, boolean> | null;
  challenge_enabled?: boolean | null; challenge_title?: string | null; challenge_prize?: string | null; challenge_tag?: string | null;
};
export type RewardSource = { key: string; icon: string; title: string; detail: string };

const n = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('en-US', { maximumFractionDigits: 4 });

/** Lists only reward sources that the server currently pays, with the server's own amounts. */
export function rewardSources(c: RewardCfg): RewardSource[] {
  const f = c.features ?? {}; const out: RewardSource[] = [];
  if (f['post_rewards'] && Number(c.post_reward_bix ?? 0) > 0) {
    out.push({ key: 'post', icon: '🎬', title: `Upload video / foto: +${n(c.post_reward_bix)} BIX per konten`, detail: `Maks. ${n(c.post_reward_daily)} konten berhadiah per hari (${n(c.post_reward_daily_staker)} bila staking aktif ≥ $100). Email harus terverifikasi, konten ganda tidak dihitung. Masuk langsung ke saldo BIX di Wallet.` });
    if (Number(c.post_reward_promo_bix ?? 0) > Number(c.post_reward_bix ?? 0)) out.push({ key: 'promo', icon: '📣', title: `Iklan BIXLINK terverifikasi AI: +${n(c.post_reward_promo_bix)} BIX per konten`, detail: `Berlaku bila AI menilai isi video/foto benar-benar mengiklankan BIXLINK dengan skor ${n(c.post_reward_min_score ?? 70)}–100%. Tagar atau caption saja tidak dihitung; video unggahan ditonton AI sampai habis.` });
  }
  if (f['bix_gifts'] !== false || f['bixp_gifts'] !== false) out.push({ key: 'gift', icon: '🎁', title: `Gift dari penonton: ${n(c.creator_share_pct ?? 100)}% untuk kreator`, detail: 'Gift di video dan LIVE terkumpul di Reward Balance ini.' });
  if (f['watch_rewards']) out.push({ key: 'watch', icon: '👀', title: 'Watch & Earn: BIXP dari menonton', detail: 'Kuota harian tampil di pojok layar video. BIXP dipakai untuk memberi gift.' });
  if (c.challenge_enabled && c.challenge_title) out.push({ key: 'challenge', icon: '🏆', title: `Challenge: ${c.challenge_title}`, detail: `${c.challenge_prize ? `Hadiah: ${c.challenge_prize}. ` : ''}${c.challenge_tag ? `Pakai #${String(c.challenge_tag).replace(/^#/, '')} di caption.` : ''}`.trim() });
  out.push({ key: 'cart', icon: '🛒', title: 'Keranjang kuning: jual barang lewat video', detail: 'Pasang barang BIXMALL di video Anda. Pembeli membayar langsung ke penjual.' });
  return out;
}

export const captionIsLong = (text: string) => text.length > 70 || text.includes('\n');

const LATIN_APP = new Set(['en', 'id', 'ms', 'vi', 'es', 'pt', 'tr', 'tl']);
const MALAY_WORDS = new Set(['yang', 'dan', 'di', 'ini', 'itu', 'untuk', 'dengan', 'tidak', 'ada', 'saya', 'kami', 'kita', 'bisa', 'juga', 'dari', 'ke', 'aku', 'kamu', 'anda', 'akan', 'sudah', 'lagi', 'buat', 'yuk', 'ayo', 'nya', 'banget', 'dalam', 'pada', 'atau', 'boleh', 'jadi']);

/** Cheap guess whether a caption is in another language than the reader's; the server makes the final call. */
export function looksForeign(caption: string, lang: string): boolean {
  const text = caption.replace(/[#@][\p{L}\d_]+/gu, ' ').replace(/https?:\S+/g, ' ');
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.join('').length < 6) return false;
  const nonLatin = /[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}\p{M}\p{C}]/u.test(text);
  if (LATIN_APP.has(lang)) {
    if (nonLatin) return true;
    if (lang === 'id' || lang === 'ms') return words.length >= 3 && !words.some(w => MALAY_WORDS.has(w));
    return words.length >= 3;
  }
  return !nonLatin || words.length >= 2;
}
