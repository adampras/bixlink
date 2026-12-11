import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { callFcmData } from './native-capabilities';

const UUID = /^[0-9a-f-]{36}$/i;

/** Saves this device's push subscription for the signed-in member (moves it if the device changed account). */
export const savePushSubscription = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { endpoint: string; p256dh: string; auth: string }) => {
    if (!i || typeof i.endpoint !== 'string' || !i.endpoint.startsWith('https://') || i.endpoint.length > 1000) throw new Error('Invalid subscription');
    if (typeof i.p256dh !== 'string' || typeof i.auth !== 'string' || i.p256dh.length > 200 || i.auth.length > 100) throw new Error('Invalid subscription');
    return i;
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    await supabaseAdmin.from('bix_push_subscriptions').upsert({ endpoint: data.endpoint, user_id: context.userId, p256dh: data.p256dh, auth: data.auth }, { onConflict: 'endpoint' });
    return { ok: true };
  });

/** Sends a closed-app push to the other participant of a chat message or call the caller just created. */
export const notifyBixPush = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { type: 'chat' | 'call' | 'order' | 'call_end'; id: string }) => {
    if (!i || (i.type !== 'chat' && i.type !== 'call' && i.type !== 'order' && i.type !== 'call_end') || typeof i.id !== 'string' || !UUID.test(i.id)) throw new Error('Invalid');
    return i;
  })
  .handler(async ({ data, context }) => {
    const jwk = process.env['VAPID_PRIVATE_JWK'];
    let callCreated = '';
    let callKind = '';
    let to = ''; let payload: Record<string, string>;
    if (data.type === 'call_end') {
      // The caller hung up before an answer: tell the callee's APK to stop ringing. Only the caller of a recent, no longer ringing call may send it.
      const { data: c } = await context.supabase.from('bix_calls').select('caller_id, callee_id, status, created_at').eq('id', data.id).maybeSingle();
      if (!c || c.caller_id !== context.userId || c.status === 'ringing' || Date.now() - new Date(c.created_at).getTime() > 180000) return { sent: 0 };
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { sendFcmToUser } = await import('./fcm.server');
      return { sent: await sendFcmToUser(supabaseAdmin as never, c.callee_id, { type: 'call_end', callId: data.id }, 60) };
    }
    if (data.type === 'order') {
      const { data: b } = await context.supabase.from('bixgo_bookings').select('user_id, status, pickup, vehicle, created_at').eq('id', data.id).maybeSingle();
      if (!b || b.user_id !== context.userId || b.status !== 'pending' || Date.now() - new Date(b.created_at).getTime() > 120000) return { sent: 0 };
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { data: targets } = await supabaseAdmin.rpc('bixgo_order_alert_targets', { p_booking: data.id });
      const ids = ((targets ?? []) as { user_id: string }[]).map(t => t.user_id);
      if (!ids.length) return { sent: 0 };
      const msg = { type: 'order', title: 'BIXGO · New order nearby', body: `${b.vehicle} · ${String(b.pickup).slice(0, 100)}`, tag: `order-${data.id}`, url: '/bixgo' };
      const { sendFcmToUser } = await import('./fcm.server');
      let sent = 0;
      for (const uid of ids) sent += await sendFcmToUser(supabaseAdmin as never, uid, { ...msg, path: msg.url }, 120);
      if (!jwk) return { sent };
      const { data: subs } = await supabaseAdmin.from('bix_push_subscriptions').select('endpoint, p256dh, auth').in('user_id', ids).limit(60);
      const { buildPushHTTPRequest } = await import('@pushforge/builder');
      await Promise.all((subs ?? []).map(async s => {
        try {
          const req = await buildPushHTTPRequest({ privateJWK: jwk, subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message: { payload: msg, adminContact: 'mailto:support@bixlink.com', options: { ttl: 120, urgency: 'high' } } });
          const r = await fetch(req.endpoint, { method: 'POST', headers: req.headers, body: req.body });
          if (r.status === 404 || r.status === 410) await supabaseAdmin.from('bix_push_subscriptions').delete().eq('endpoint', s.endpoint);
          else if (r.ok) sent++;
        } catch (e) { console.error('push failed', e); }
      }));
      return { sent };
    }
    if (data.type === 'chat') {
      const { data: m } = await context.supabase.from('bix_messages').select('sender_id, recipient_id, body, kind, created_at').eq('id', data.id).maybeSingle();
      if (!m || m.sender_id !== context.userId || Date.now() - new Date(m.created_at).getTime() > 120000) return { sent: 0 };
      to = m.recipient_id; payload = { type: 'chat', body: m.body.slice(0, 140), tag: `chat-${m.sender_id}`, url: `/call?chat=${m.sender_id}` };
    } else {
      const { data: c } = await context.supabase.from('bix_calls').select('caller_id, callee_id, kind, status, created_at').eq('id', data.id).maybeSingle();
      if (!c || c.caller_id !== context.userId || c.status !== 'ringing' || Date.now() - new Date(c.created_at).getTime() > 90000) return { sent: 0 };
      to = c.callee_id; callCreated = c.created_at; callKind = c.kind; payload = { type: 'call', body: c.kind === 'video' ? '📹 Incoming video call — tap to answer' : '📞 Incoming voice call — tap to answer', tag: `call-${data.id}`, url: '/call' };
    }
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: prof } = await supabaseAdmin.from('profiles').select('username, full_name').eq('user_id', context.userId).maybeSingle();
    const who = `@${prof?.username || prof?.full_name || 'Member'}`;
    payload['title'] = data.type === 'call' ? `BIX CALL · ${who}` : `BIX CHAT · ${who}`;
    if (data.type === 'chat') payload['url'] += `&n=${encodeURIComponent(prof?.username || 'Member')}`;
    const { sendFcmToUser } = await import('./fcm.server');
    const fcmData: Record<string, string> = data.type === 'call'
      ? { ...callFcmData(data.id, callKind, callCreated), title: payload['title']!, body: payload['body']! }
      : { type: 'chat', title: payload['title']!, body: payload['body']!, path: payload['url']! };
    const native = await sendFcmToUser(supabaseAdmin as never, to, fcmData, data.type === 'call' ? 75 : 86400);
    if (!jwk) return { sent: native };
    const { data: subs } = await supabaseAdmin.from('bix_push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', to).limit(10);
    if (!subs?.length) return { sent: native };
    const { buildPushHTTPRequest } = await import('@pushforge/builder');
    let sent = native;
    await Promise.all(subs.map(async s => {
      try {
        const req = await buildPushHTTPRequest({ privateJWK: jwk, subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message: { payload, adminContact: 'mailto:support@bixlink.com', options: { ttl: data.type === 'call' ? 45 : 86400, urgency: 'high' } } });
        const r = await fetch(req.endpoint, { method: 'POST', headers: req.headers, body: req.body });
        if (r.status === 404 || r.status === 410) await supabaseAdmin.from('bix_push_subscriptions').delete().eq('endpoint', s.endpoint);
        else if (r.ok) sent++;
      } catch (e) { console.error('push failed', e); }
    }));
    return { sent };
  });
