ALTER TABLE public.bixtok_config
  ADD COLUMN IF NOT EXISTS comm_o1_paid boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS comm_o1_voice_min_usd numeric NOT NULL DEFAULT 10 CHECK (comm_o1_voice_min_usd >= 0),
  ADD COLUMN IF NOT EXISTS comm_o1_video_min_usd numeric NOT NULL DEFAULT 10 CHECK (comm_o1_video_min_usd >= 0),
  ADD COLUMN IF NOT EXISTS comm_o2_paid boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS comm_o2_voice_min_usd numeric NOT NULL DEFAULT 10 CHECK (comm_o2_voice_min_usd >= 0),
  ADD COLUMN IF NOT EXISTS comm_o2_video_min_usd numeric NOT NULL DEFAULT 10 CHECK (comm_o2_video_min_usd >= 0);
COMMENT ON COLUMN public.bixtok_config.comm_voice_min_usd IS 'DEPRECATED: replaced by comm_o1_voice_min_usd / comm_o2_voice_min_usd (per-network call rules)';
COMMENT ON COLUMN public.bixtok_config.comm_video_min_usd IS 'DEPRECATED: replaced by comm_o1_video_min_usd / comm_o2_video_min_usd (per-network call rules)';

CREATE OR REPLACE FUNCTION public.bix_comm_lane_allows(p_paid boolean, p_min numeric, p_stake numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT NOT COALESCE(p_paid, false) OR COALESCE(p_min, 0) <= 0 OR COALESCE(p_stake, 0) >= p_min
$$;
REVOKE ALL ON FUNCTION public.bix_comm_lane_allows(boolean, numeric, numeric) FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF NOT public.bix_comm_lane_allows(false, 10, 0) THEN RAISE EXCEPTION 'FAIL: free network must call without staking'; END IF;
  IF public.bix_comm_lane_allows(true, 10, 0) THEN RAISE EXCEPTION 'FAIL: paid network without staking must be locked'; END IF;
  IF public.bix_comm_lane_allows(true, 10, 9.99) THEN RAISE EXCEPTION 'FAIL: below minimum must be locked'; END IF;
  IF NOT public.bix_comm_lane_allows(true, 10, 10) THEN RAISE EXCEPTION 'FAIL: exactly the minimum must unlock'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.bix_comm_tier(p_uid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.bixtok_config%ROWTYPE; usd numeric; o2 boolean := false; paid boolean := false; vmin numeric := 0; dmin numeric := 0; v boolean; d boolean; vip boolean;
BEGIN
  IF p_uid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM bixtok_config WHERE id = 1;
  IF c.id IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(amount_usd), 0) INTO usd FROM stakes WHERE user_id = p_uid AND status = 'active';
  IF NOT public.bix_is_owner1_user(p_uid) THEN
    IF c.comm_o1_paid OR c.comm_o2_paid THEN o2 := public.bix_growth_excluded(p_uid); END IF;
    IF o2 THEN paid := c.comm_o2_paid; vmin := c.comm_o2_voice_min_usd; dmin := c.comm_o2_video_min_usd;
    ELSE paid := c.comm_o1_paid; vmin := c.comm_o1_voice_min_usd; dmin := c.comm_o1_video_min_usd; END IF;
  END IF;
  IF NOT paid THEN vmin := 0; dmin := 0; END IF;
  v := public.bix_comm_lane_allows(paid, vmin, usd);
  d := public.bix_comm_lane_allows(paid, dmin, usd);
  vip := usd >= c.comm_vip_min_usd AND usd > 0;
  RETURN jsonb_build_object(
    'stake', usd,
    'chat', c.comm_chat_enabled AND usd >= c.comm_chat_min_usd,
    'voice', v, 'video', d, 'vip', vip,
    'tier', CASE WHEN vip THEN 'vip' WHEN d AND usd > 0 THEN 'video' WHEN v AND usd > 0 THEN 'voice' ELSE 'free' END,
    'min', jsonb_build_object('chat', c.comm_chat_min_usd, 'voice', vmin, 'video', dmin, 'vip', c.comm_vip_min_usd),
    'chat_enabled', c.comm_chat_enabled);
END $$;

CREATE OR REPLACE FUNCTION public.bix_call_start(p_callee uuid, p_kind text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE me uuid := auth.uid(); cid uuid; t jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_callee IS NULL OR p_callee = me THEN RAISE EXCEPTION 'Invalid contact'; END IF;
  IF p_kind NOT IN ('voice','video') THEN RAISE EXCEPTION 'Invalid call type'; END IF;
  t := bix_comm_tier(me);
  IF p_kind = 'voice' AND NOT COALESCE((t->>'voice')::boolean, false) THEN RAISE EXCEPTION 'Panggilan suara memerlukan staking aktif minimal $%', t->'min'->>'voice'; END IF;
  IF p_kind = 'video' AND NOT COALESCE((t->>'video')::boolean, false) THEN RAISE EXCEPTION 'Panggilan video memerlukan staking aktif minimal $%', t->'min'->>'video'; END IF;
  IF NOT bix_call_allowed(me, p_callee) THEN RAISE EXCEPTION 'This member does not accept calls from you'; END IF;
  IF (SELECT count(*) FROM bix_calls WHERE caller_id = me AND created_at > now() - interval '1 hour') >= 30 THEN RAISE EXCEPTION 'Too many calls, try again later'; END IF;
  UPDATE bix_calls SET status = 'missed', ended_at = now() WHERE status = 'ringing' AND created_at < now() - interval '45 seconds';
  INSERT INTO bix_calls (caller_id, callee_id, kind) VALUES (me, p_callee, p_kind) RETURNING id INTO cid;
  RETURN cid;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_comm_lane_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND ROW(NEW.comm_o1_paid, NEW.comm_o1_voice_min_usd, NEW.comm_o1_video_min_usd, NEW.comm_o2_paid, NEW.comm_o2_voice_min_usd, NEW.comm_o2_video_min_usd)
         IS DISTINCT FROM ROW(OLD.comm_o1_paid, OLD.comm_o1_voice_min_usd, OLD.comm_o1_video_min_usd, OLD.comm_o2_paid, OLD.comm_o2_voice_min_usd, OLD.comm_o2_video_min_usd)
     AND NOT public.bix_is_owner1() THEN
    RAISE EXCEPTION 'Hanya Admin 1 yang dapat mengubah aturan panggilan per jaringan';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bix_comm_lane_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bix_comm_lane_guard ON public.bixtok_config;
CREATE TRIGGER bix_comm_lane_guard BEFORE UPDATE ON public.bixtok_config FOR EACH ROW EXECUTE FUNCTION public.bix_comm_lane_guard();

CREATE OR REPLACE FUNCTION public.bix_group_join(p_code text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE g public.bix_groups%ROWTYPE; n int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  SELECT * INTO g FROM public.bix_groups WHERE code = upper(trim(p_code)) FOR UPDATE;
  IF g.id IS NULL THEN RAISE EXCEPTION 'Group code not found'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_group_members WHERE group_id=g.id AND user_id=auth.uid()) THEN RETURN g.id; END IF;
  IF g.invite_expires_at IS NOT NULL AND g.invite_expires_at < now() THEN RAISE EXCEPTION 'Invite link expired'; END IF;
  IF g.invite_limit IS NOT NULL AND g.invite_uses >= g.invite_limit THEN RAISE EXCEPTION 'Invite link quota is full'; END IF;
  IF (SELECT count(*) FROM public.bix_group_members WHERE group_id = g.id) >= 5000 THEN RAISE EXCEPTION 'Grup sudah penuh (5.000 anggota)'; END IF;
  INSERT INTO public.bix_group_members (group_id, user_id, last_seen_at) VALUES (g.id, auth.uid(), now()) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN UPDATE public.bix_groups SET invite_uses = invite_uses + 1 WHERE id = g.id; END IF;
  RETURN g.id;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_group_add_member(p_group uuid, p_query text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE uid uuid; nm text; q text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT public.bix_group_can_manage(p_group) THEN RAISE EXCEPTION 'Only the group host or admins can add members'; END IF;
  q := trim(p_query);
  IF q ~ '^[0-9]+$' THEN q := 'BIX-' || q; END IF;
  SELECT user_id INTO uid FROM referral_codes WHERE upper(code) = upper(q) LIMIT 1;
  IF uid IS NULL THEN SELECT user_id INTO uid FROM profiles WHERE lower(username) = lower(trim(both '@' from trim(p_query))) LIMIT 1; END IF;
  IF uid IS NULL THEN RAISE EXCEPTION 'Member ID not found'; END IF;
  IF (SELECT count(*) FROM bix_group_members WHERE group_id = p_group) >= 5000 THEN RAISE EXCEPTION 'Grup sudah penuh (5.000 anggota)'; END IF;
  INSERT INTO bix_group_members (group_id, user_id) VALUES (p_group, uid) ON CONFLICT DO NOTHING;
  SELECT coalesce(username, 'member') INTO nm FROM profiles WHERE user_id = uid;
  RETURN coalesce(nm, 'member');
END $function$;

CREATE OR REPLACE FUNCTION public.bix_group_invite_reset(p_group uuid, p_limit integer, p_days integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE c text;
BEGIN
  IF NOT public.bix_group_can_manage(p_group) THEN RAISE EXCEPTION 'Only Founder or Moderators'; END IF;
  IF p_limit IS NOT NULL AND (p_limit < 1 OR p_limit > 5000) THEN RAISE EXCEPTION 'Limit 1-5000'; END IF;
  IF p_days IS NOT NULL AND (p_days < 1 OR p_days > 90) THEN RAISE EXCEPTION 'Days 1-90'; END IF;
  c := upper(substr(replace(gen_random_uuid()::text,'-',''),1,7));
  UPDATE public.bix_groups SET code=c, invite_limit=p_limit, invite_uses=0,
    invite_expires_at = CASE WHEN p_days IS NULL THEN NULL ELSE now() + make_interval(days => p_days) END WHERE id=p_group;
  RETURN jsonb_build_object('code', c);
END $function$;

DROP POLICY IF EXISTS "bixtok comment likes read" ON public.bixtok_comment_likes;
CREATE POLICY "bixtok comment likes read own" ON public.bixtok_comment_likes FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE OR REPLACE FUNCTION public.bixtok_comment_like_counts(p_ids uuid[]) RETURNS TABLE(comment_id uuid, likes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.comment_id, count(*) FROM public.bixtok_comment_likes l
  WHERE auth.uid() IS NOT NULL AND cardinality(p_ids) <= 500 AND l.comment_id = ANY(p_ids) GROUP BY l.comment_id
$$;
REVOKE ALL ON FUNCTION public.bixtok_comment_like_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bixtok_comment_like_counts(uuid[]) TO authenticated;