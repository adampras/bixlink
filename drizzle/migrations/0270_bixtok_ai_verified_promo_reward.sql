ALTER TABLE public.bixtok_config ADD COLUMN IF NOT EXISTS post_reward_min_score int NOT NULL DEFAULT 70 CHECK (post_reward_min_score BETWEEN 70 AND 100);
ALTER TABLE public.bixtok_post_rewards ADD COLUMN IF NOT EXISTS score int, ADD COLUMN IF NOT EXISTS verdict text;

-- Rewarded posts the member may still receive today (0 when the feature is off or the account is not eligible).
CREATE OR REPLACE FUNCTION public.bixtok_post_reward_left(p_user uuid) RETURNS int
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.bixtok_config; v_stake numeric; v_limit int; v_today int;
BEGIN
  SELECT * INTO c FROM public.bixtok_config WHERE id = 1;
  IF NOT COALESCE((c.features->>'post_rewards')::boolean, false) THEN RETURN 0; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user AND email_confirmed_at IS NOT NULL) THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_user) THEN RETURN 0; END IF;
  SELECT COALESCE(SUM(amount_usd), 0) INTO v_stake FROM public.stakes WHERE user_id = p_user AND status = 'active';
  v_limit := CASE WHEN v_stake >= 100 THEN c.post_reward_daily_staker ELSE c.post_reward_daily END;
  SELECT count(*) INTO v_today FROM public.bixtok_post_rewards WHERE user_id = p_user AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  RETURN GREATEST(v_limit - v_today, 0);
END $$;
REVOKE ALL ON FUNCTION public.bixtok_post_reward_left(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bixtok_post_reward_left(uuid) TO service_role;

-- A pasted link that an earlier post already used earns nothing.
CREATE OR REPLACE FUNCTION public.bixtok_post_is_repeat(p_video uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bixtok_videos v JOIN public.bixtok_videos o ON o.video_url = v.video_url AND o.id <> v.id AND o.created_at < v.created_at AND o.media_path IS NULL
    WHERE v.id = p_video AND v.media_path IS NULL);
$$;
REVOKE ALL ON FUNCTION public.bixtok_post_is_repeat(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bixtok_post_is_repeat(uuid) TO service_role;

-- Fresh posts of one member that still wait for the server's content review.
CREATE OR REPLACE FUNCTION public.bixtok_post_reward_pending(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_left int := public.bixtok_post_reward_left(p_user); v_rows jsonb;
BEGIN
  IF v_left <= 0 THEN RETURN jsonb_build_object('left', 0, 'videos', '[]'::jsonb); END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO v_rows FROM (
    SELECT v.id, v.caption, v.overlay, v.media_path, v.media_kind, v.video_url, v.source_kind
    FROM public.bixtok_videos v
    WHERE v.creator_id = p_user AND v.created_at > now() - interval '15 minutes'
      AND NOT EXISTS (SELECT 1 FROM public.bixtok_post_rewards r WHERE r.video_id = v.id)
      AND NOT public.bixtok_post_is_repeat(v.id)
    ORDER BY v.created_at LIMIT LEAST(v_left, 3)) x;
  RETURN jsonb_build_object('left', v_left, 'videos', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.bixtok_post_reward_pending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bixtok_post_reward_pending(uuid) TO service_role;

-- Records one reviewed post. p_score is the reviewer's 0-100 confidence that the content advertises BIXLINK; NULL = could not be reviewed.
CREATE OR REPLACE FUNCTION public.bixtok_post_reward_settle(p_user uuid, p_video uuid, p_score int, p_verdict text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.bixtok_config; v_score int; v_promo boolean; v_amt numeric;
BEGIN
  IF p_user IS NULL OR p_video IS NULL THEN RAISE EXCEPTION 'Missing post'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bixtok_post_reward:' || p_user::text));
  SELECT * INTO c FROM public.bixtok_config WHERE id = 1;
  IF public.bixtok_post_reward_left(p_user) <= 0 THEN RETURN jsonb_build_object('amount', 0, 'promo', false, 'skipped', 'limit'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bixtok_videos v WHERE v.id = p_video AND v.creator_id = p_user AND v.created_at > now() - interval '60 minutes')
     OR EXISTS (SELECT 1 FROM public.bixtok_post_rewards r WHERE r.video_id = p_video)
     OR public.bixtok_post_is_repeat(p_video) THEN
    RETURN jsonb_build_object('amount', 0, 'promo', false, 'skipped', 'post');
  END IF;
  v_score := CASE WHEN p_score IS NULL THEN NULL ELSE LEAST(100, GREATEST(0, p_score)) END;
  v_promo := v_score IS NOT NULL AND v_score >= c.post_reward_min_score;
  v_amt := round(GREATEST(CASE WHEN v_promo THEN c.post_reward_promo_bix ELSE c.post_reward_bix END, 0), 6);
  INSERT INTO public.bixtok_post_rewards(user_id, video_id, promo, amount_vbix, score, verdict) VALUES (p_user, p_video, v_promo, v_amt, v_score, left(COALESCE(p_verdict, ''), 200));
  IF v_amt > 0 THEN
    INSERT INTO public.bix_allocations(user_id, amount_bix, note, created_by)
    VALUES (p_user, v_amt, CASE WHEN v_promo THEN 'BIXTOK verified promo reward' ELSE 'BIXTOK creator post reward' END, p_user);
  END IF;
  RETURN jsonb_build_object('amount', v_amt, 'promo', v_promo, 'score', v_score, 'asset', 'BIX');
END $$;
REVOKE ALL ON FUNCTION public.bixtok_post_reward_settle(uuid, uuid, int, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bixtok_post_reward_settle(uuid, uuid, int, text) TO service_role;

-- Members can no longer pay themselves from a caption: the reward is recorded only after the server's review.
CREATE OR REPLACE FUNCTION public.bixtok_post_reward_claim() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT jsonb_build_object('amount', 0, 'server_review', true) $$;