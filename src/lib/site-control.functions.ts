import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { SNAPSHOT_KEYS, PUBLIC_SNAPSHOT_KEYS, type MaintenanceNetwork } from '@/lib/site-control';

const siteControlInput = z.object({ maintenance: z.boolean(), staging: z.boolean(), message: z.string().trim().max(240).optional(), maintenanceAdmin1: z.boolean().optional(), maintenanceAdmin2: z.boolean().optional(), messageAdmin1: z.string().trim().max(240).optional(), messageAdmin2: z.string().trim().max(240).optional(), landingClosed: z.boolean().optional(), landingMessage: z.string().trim().max(240).optional() }).strict();

// Operator roles use caller RLS; service-only ancestry accepts only the validated caller ID.
export const getMaintenanceAccess = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [owner, roles] = await Promise.all([
      context.supabase.rpc('is_bix_admin'),
      context.supabase.from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'reviewer').maybeSingle(),
    ]);
    if (owner.error || roles.error) throw new Error('Tidak dapat memeriksa akses pemeliharaan. Coba kembali.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const network = await supabaseAdmin.rpc('bix_growth_excluded', { p_user: context.userId });
    if (network.error || typeof network.data !== 'boolean') throw new Error('Tidak dapat memeriksa akses pemeliharaan. Coba kembali.');
    return { isOperator: Boolean(owner.data || roles.data), network: (network.data ? 'admin2' : 'admin1') as MaintenanceNetwork };
  });

// Owner-only switch. When staging turns ON the current public settings are
// frozen into a snapshot that non-admins keep seeing; turning it OFF publishes.
export const saveSiteControl = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof siteControlInput>) => siteControlInput.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const [admin, owner] = await Promise.all([sb.rpc('is_bix_admin'), sb.rpc('bix_is_owner1')]);
    if (admin.error || owner.error || !admin.data || !owner.data) throw new Error('Hanya Admin 1 yang dapat mengubah kontrol sistem.');
    const prev = await sb.from('app_settings').select('value').eq('key', 'site_control').maybeSingle();
    if (prev.error) throw prev.error;
    const before = (prev.data?.value ?? {}) as { staging?: boolean; publicSnapshot?: Record<string, unknown> };
    let publicSnapshot = before.staging ? before.publicSnapshot ?? {} : {};
    if (data.staging && !before.staging) {
      const rows = await sb.from('app_settings').select('key,value').in('key', [...SNAPSHOT_KEYS]);
      if (rows.error) throw rows.error;
      const snap = Object.fromEntries((rows.data ?? []).map((r: any) => [r.key, r.value]));
      publicSnapshot = Object.fromEntries(PUBLIC_SNAPSHOT_KEYS.filter(k => k in snap).map(k => [k, snap[k]]));
      const s = await sb.from('app_settings').upsert({ key: 'site_snapshot', value: snap });
      if (s.error) throw s.error;
    }
    const value = { ...(prev.data?.value ?? {}), maintenance: data.maintenance, staging: data.staging, message: data.message ?? '', maintenanceAdmin1: data.maintenanceAdmin1 ?? prev.data?.value?.maintenanceAdmin1 ?? false, maintenanceAdmin2: data.maintenanceAdmin2 ?? prev.data?.value?.maintenanceAdmin2 ?? false, messageAdmin1: data.messageAdmin1 ?? prev.data?.value?.messageAdmin1 ?? '', messageAdmin2: data.messageAdmin2 ?? prev.data?.value?.messageAdmin2 ?? '', landingClosed: data.landingClosed ?? false, landingMessage: data.landingMessage ?? '', publicSnapshot: data.staging ? publicSnapshot : {} };
    const r = await sb.from('app_settings').upsert({ key: 'site_control', value });
    if (r.error) throw r.error;
    const stored = await sb.from('app_settings').select('value').eq('key', 'site_control').single();
    if (stored.error) throw stored.error;
    return { ok: true, value: stored.data.value };
  });
