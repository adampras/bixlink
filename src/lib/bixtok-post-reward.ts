import { supabase } from '@/integrations/supabase/client';
import { rewardNote, type RewardItem } from '@/lib/bixtok-promo-verify';

type Reply = { items: RewardItem[]; min: number; retry?: boolean };
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Asks the server to review the member's fresh posts and record their reward; returns the line to show (empty when nothing was recorded). */
export async function reviewPostReward(): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token ?? '';
      if (!token) return '';
      const res = await fetch('/api/bixtok-post-reward', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      if (res.ok) {
        const r = (await res.json()) as Reply;
        if (!r.retry || r.items.length) return rewardNote(r.items, r.min);
      }
    } catch { /* retried once below */ }
    if (attempt === 0) await wait(20_000);
  }
  return 'Penilaian AI sedang sibuk · hadiah konten ini belum tercatat';
}
