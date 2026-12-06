import { resolveBixCallTheme, applyBixCallTheme, type BixCallTheme } from '@/lib/bix-call-theme';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { laneLabel } from '@/lib/bix-comm-access';

type C = { comm_chat_enabled: boolean; comm_chat_min_usd: number; comm_vip_min_usd: number; comm_o1_paid: boolean; comm_o1_voice_min_usd: number; comm_o1_video_min_usd: number; comm_o2_paid: boolean; comm_o2_voice_min_usd: number; comm_o2_video_min_usd: number };
const COLS = 'comm_chat_enabled, comm_chat_min_usd, comm_vip_min_usd, comm_o1_paid, comm_o1_voice_min_usd, comm_o1_video_min_usd, comm_o2_paid, comm_o2_voice_min_usd, comm_o2_video_min_usd';

/** Overview: staking tiers that unlock BIX CHAT / voice / video / VIP (enforced in the DB RPCs). */
export function AdminBixComm({ onMessage }: { onMessage: (m: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-bix-comm'], queryFn: async () => {
    const { data, error } = await supabase.from('bixtok_config').select(COLS).eq('id', 1).single();
    if (error) throw error; return data as C;
  } });
  const [c, setC] = useState<C | null>(null);
  useEffect(() => { if (q.data) setC(q.data); }, [q.data]);
  if (!c) return null;
  const n = (v: number) => Math.max(0, Number(v) || 0);
  async function save() {
    if (!c) return;
    const v = { comm_chat_enabled: c.comm_chat_enabled, comm_chat_min_usd: n(c.comm_chat_min_usd), comm_vip_min_usd: n(c.comm_vip_min_usd), comm_o1_paid: c.comm_o1_paid, comm_o1_voice_min_usd: n(c.comm_o1_voice_min_usd), comm_o1_video_min_usd: n(c.comm_o1_video_min_usd), comm_o2_paid: c.comm_o2_paid, comm_o2_voice_min_usd: n(c.comm_o2_voice_min_usd), comm_o2_video_min_usd: n(c.comm_o2_video_min_usd) };
    const { error } = await supabase.from('bixtok_config').update({ ...v, updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) return onMessage(error.message);
    onMessage('Aturan BIX CALL tersimpan dan langsung berlaku.');
    await qc.invalidateQueries({ queryKey: ['admin-bix-comm'] });
  }
  const field = (k: keyof C, label: string) => <label className="text-xs text-muted-foreground">{label}<input className="form-input mt-1" type="number" min={0} step="1" value={Number(c[k])} onChange={e => setC({ ...c, [k]: Number(e.target.value) })}/></label>;
  const lane = (title: string, paid: 'comm_o1_paid' | 'comm_o2_paid', voice: keyof C, video: keyof C) => <div className="rounded-lg border border-border bg-muted/40 p-3">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div className="min-w-0"><strong className="block text-sm">{title}</strong>
      <small className="text-xs text-muted-foreground">{laneLabel({ paid: c[paid], voiceMin: n(Number(c[voice])), videoMin: n(Number(c[video])) })}</small></div>
      <button type="button" role="switch" aria-checked={c[paid]} aria-label={`${title} berbayar`} onClick={() => setC({ ...c, [paid]: !c[paid] })} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${c[paid] ? 'bg-primary' : 'bg-muted'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-background transition-all ${c[paid] ? 'left-[22px]' : 'left-0.5'}`}/></button></div>
    <div className="mt-3 grid grid-cols-2 gap-3">{field(voice, 'Min. staking telepon ($)')}{field(video, 'Min. staking video call ($)')}</div>
  </div>;
  return <><MatchaToggle onMessage={onMessage}/><section className="mt-6 rounded-xl border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-3"><div><strong className="text-sm">BIX CALL & CHAT · Fasilitas per paket staking</strong>
      <p className="text-xs text-muted-foreground">Minimum active total staking (USD). Checked on the server every time a member chats or calls.</p></div>
      <button type="button" role="switch" aria-checked={c.comm_chat_enabled} aria-label="BIX CHAT active" onClick={() => setC({ ...c, comm_chat_enabled: !c.comm_chat_enabled })} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${c.comm_chat_enabled ? 'bg-primary' : 'bg-muted'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-background transition-all ${c.comm_chat_enabled ? 'left-[22px]' : 'left-0.5'}`}/></button>
    </div>
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {field('comm_chat_min_usd', 'Chat (0 = gratis)')}{field('comm_vip_min_usd', '👑 VIP Caller')}
    </div>
    <div className="mt-4"><strong className="text-sm">Telepon & video call per jaringan</strong>
      <p className="text-xs text-muted-foreground">Saklar mati = gratis. Saklar hidup = hanya member dengan staking aktif minimal sesuai nilai di bawah. Akun Admin 1 selalu bebas.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {lane('Jaringan Admin 1', 'comm_o1_paid', 'comm_o1_voice_min_usd', 'comm_o1_video_min_usd')}
        {lane('Jaringan Admin 2', 'comm_o2_paid', 'comm_o2_voice_min_usd', 'comm_o2_video_min_usd')}
      </div></div>
    <button type="button" onClick={() => void save()} className="mt-3 rounded-lg border border-primary px-4 py-2 text-xs font-bold text-primary">Save requirements</button>
  </section></>;
}

/** Owner selector: BIX CALL colour model (stored in bixtok_config.features.call_theme). */
function MatchaToggle({ onMessage }: { onMessage: (m: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-bix-call-theme'], queryFn: async () => {
    const { data, error } = await supabase.from('bixtok_config').select('features').eq('id', 1).single();
    if (error) throw error; return ((data as { features?: Record<string, unknown> }).features ?? {}) as Record<string, unknown>;
  } });
  const cur = resolveBixCallTheme(q.data);
  async function pick(t: BixCallTheme) {
    const { error } = await supabase.from('bixtok_config').update({ features: { ...(q.data ?? {}), call_theme: t, call_matcha: t === 'matcha' }, updated_at: new Date().toISOString() } as never).eq('id', 1);
    if (error) return onMessage(error.message);
    applyBixCallTheme(t);
    onMessage(`BIX CALL theme: ${t === 'toska' ? 'Cyber-Toska Obsidian' : t === 'matcha' ? 'Black Matcha Lux' : 'Obsidian Gold-Purple'} ACTIVE.`);
    await qc.invalidateQueries({ queryKey: ['admin-bix-call-theme'] });
  }
  if (!q.data) return null;
  const opts: [BixCallTheme, string][] = [['default', 'Gold-Purple'], ['matcha', 'Black Matcha'], ['toska', 'Cyber-Toska']];
  return <section className="mt-6 rounded-xl border border-border bg-card p-4">
    <strong className="text-sm">BIX CALL · Colour theme</strong><p className="text-xs text-muted-foreground">Applies to the whole BIX CALL screen: chats, keyboard bar, and call view.</p>
    <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="BIX CALL theme">{opts.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={cur === v} onClick={() => void pick(v)} className={`rounded-lg border px-2 py-2 text-xs font-bold ${cur === v ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-muted'}`}>{l}</button>)}</div>
  </section>;
}
