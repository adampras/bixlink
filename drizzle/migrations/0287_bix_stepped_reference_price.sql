CREATE TABLE public.bix_price_plan (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  mode text NOT NULL DEFAULT 'step' CHECK (mode IN ('step','custom')),
  start_at timestamptz NOT NULL DEFAULT now(),
  start_price numeric NOT NULL DEFAULT 0.5,
  step_usd numeric NOT NULL DEFAULT 0.1,
  target_usd numeric NOT NULL DEFAULT 5,
  custom_prices jsonb NOT NULL DEFAULT '[]'::jsonb,
  owner2_open boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.bix_price_plan TO service_role;
ALTER TABLE public.bix_price_plan ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_price_plan IS 'Singleton: scheduled monthly internal BIX reference price. Private; read and written only through Owner 1 RPCs.';

CREATE TABLE public.bix_price_plan_ids (
  user_id uuid PRIMARY KEY,
  added_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.bix_price_plan_ids TO service_role;
ALTER TABLE public.bix_price_plan_ids ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_price_plan_ids IS 'Accounts chosen by Owner 1 whose whole tree follows the scheduled BIX price even inside the Admin 2 network. Private.';

INSERT INTO public.bix_price_plan(id, start_at)
VALUES (true, date_trunc('day', now() AT TIME ZONE 'Asia/Makassar') AT TIME ZONE 'Asia/Makassar');

CREATE FUNCTION public.bix_price_plan_stage_price(c public.bix_price_plan, n integer)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN c.mode='custom' AND jsonb_array_length(c.custom_prices) > 0
    THEN (c.custom_prices->>LEAST(GREATEST(n,0), jsonb_array_length(c.custom_prices)-1))::numeric
    ELSE LEAST(c.target_usd, c.start_price + c.step_usd * GREATEST(n,0)) END
$$;

CREATE FUNCTION public.bix_price_plan_state(p_at timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_price_plan%ROWTYPE; n integer := 0; v_last integer;
BEGIN
  SELECT * INTO c FROM public.bix_price_plan LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('enabled', false); END IF;
  v_last := CASE WHEN c.mode='custom' AND jsonb_array_length(c.custom_prices) > 0 THEN jsonb_array_length(c.custom_prices)-1
                 ELSE GREATEST(0, ceil((c.target_usd - c.start_price) / c.step_usd)::integer) END;
  WHILE n < v_last AND c.start_at + make_interval(months => n+1) <= p_at LOOP n := n+1; END LOOP;
  RETURN jsonb_build_object('enabled', c.enabled, 'mode', c.mode, 'stage', n, 'last_stage', v_last,
    'price', public.bix_price_plan_stage_price(c, n),
    'next_price', CASE WHEN n < v_last THEN public.bix_price_plan_stage_price(c, n+1) END,
    'next_at', CASE WHEN n < v_last THEN c.start_at + make_interval(months => n+1) END,
    'target', public.bix_price_plan_stage_price(c, v_last), 'start_at', c.start_at);
END $$;

CREATE FUNCTION public.bix_price_in_scope(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL
    AND COALESCE((SELECT enabled FROM public.bix_price_plan LIMIT 1), false)
    AND (NOT public.bix_growth_excluded(p_user)
      OR COALESCE((SELECT owner2_open FROM public.bix_price_plan LIMIT 1), false)
      OR EXISTS (
        WITH RECURSIVE anc AS (
          SELECT p_user AS uid, ARRAY[p_user] AS path, 0 AS d
          UNION ALL
          SELECT r.referred_by, a.path || r.referred_by, a.d+1 FROM anc a JOIN public.referral_codes r ON r.user_id=a.uid
          WHERE r.referred_by IS NOT NULL AND NOT r.referred_by=ANY(a.path) AND a.d < 200)
        SELECT 1 FROM anc JOIN public.bix_price_plan_ids w ON w.user_id = anc.uid))
$$;

CREATE FUNCTION public.bix_ref_price(p_user uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_base numeric; v numeric;
BEGIN
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  v_base := COALESCE(v_base, 0.84291);
  IF public.bix_price_in_scope(p_user) THEN
    v := (public.bix_price_plan_state()->>'price')::numeric;
    IF v IS NOT NULL AND v > 0 THEN RETURN v; END IF;
  END IF;
  RETURN v_base;
END $$;

CREATE FUNCTION public.bix_network_bonus_split_for(p_user uuid, p_total numeric, OUT usdt numeric, OUT bix numeric, OUT price numeric)
RETURNS record LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_ref jsonb; v_split numeric;
BEGIN
  SELECT value INTO v_ref FROM public.app_settings WHERE key='referrals';
  v_split := LEAST(100, GREATEST(0, COALESCE((v_ref->>'splitUsdt')::numeric, 70)));
  price := public.bix_ref_price(p_user);
  usdt := round(p_total * v_split / 100, 4);
  bix := round((p_total - p_total * v_split / 100) / price, 8);
END $$;

REVOKE ALL ON FUNCTION public.bix_price_plan_stage_price(public.bix_price_plan, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_price_plan_state(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_price_in_scope(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_ref_price(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_network_bonus_split_for(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_price_me()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_scope boolean := public.bix_price_in_scope(auth.uid()); v_base numeric; s jsonb;
BEGIN
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  v_base := COALESCE(v_base, 0.84291);
  IF NOT v_scope THEN RETURN jsonb_build_object('in_scope', false, 'price', v_base, 'base', v_base); END IF;
  s := public.bix_price_plan_state();
  RETURN s || jsonb_build_object('in_scope', true, 'base', v_base, 'price', public.bix_ref_price(auth.uid()));
END $$;
REVOKE ALL ON FUNCTION public.bix_price_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_price_me() TO authenticated;

CREATE FUNCTION public.bix_price_plan_admin()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_price_plan%ROWTYPE; v_base numeric;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  SELECT * INTO c FROM public.bix_price_plan LIMIT 1;
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  RETURN jsonb_build_object(
    'config', jsonb_build_object('enabled', c.enabled, 'mode', c.mode, 'start_at', c.start_at, 'start_price', c.start_price,
      'step_usd', c.step_usd, 'target_usd', c.target_usd, 'custom_prices', c.custom_prices, 'owner2_open', c.owner2_open),
    'state', public.bix_price_plan_state(), 'base', COALESCE(v_base, 0.84291),
    'whitelist', COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', w.user_id, 'code', r.code, 'name', p.username) ORDER BY w.added_at)
      FROM public.bix_price_plan_ids w LEFT JOIN public.referral_codes r ON r.user_id=w.user_id LEFT JOIN public.profiles p ON p.user_id=w.user_id), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.bix_price_plan_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_price_plan_admin() TO authenticated;

CREATE FUNCTION public.bix_price_plan_save(p_enabled boolean, p_mode text, p_start_price numeric, p_step numeric, p_target numeric, p_custom jsonb, p_owner2_open boolean, p_restart boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_custom jsonb := COALESCE(p_custom, '[]'::jsonb);
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_mode NOT IN ('step','custom') THEN RAISE EXCEPTION 'Invalid pattern'; END IF;
  IF p_start_price IS NULL OR p_start_price < 0.01 OR p_start_price > 1000 THEN RAISE EXCEPTION 'Start price must be between 0.01 and 1000'; END IF;
  IF p_step IS NULL OR p_step < 0.01 OR p_step > 100 THEN RAISE EXCEPTION 'Monthly increase must be between 0.01 and 100'; END IF;
  IF p_target IS NULL OR p_target < p_start_price OR p_target > 1000 THEN RAISE EXCEPTION 'Target must be at least the start price and at most 1000'; END IF;
  IF (p_target - p_start_price) / p_step > 600 THEN RAISE EXCEPTION 'Too many stages'; END IF;
  IF jsonb_typeof(v_custom) <> 'array' THEN RAISE EXCEPTION 'Custom prices must be a list'; END IF;
  IF p_mode = 'custom' AND (jsonb_array_length(v_custom) < 1 OR jsonb_array_length(v_custom) > 120) THEN RAISE EXCEPTION 'Custom pattern needs 1 to 120 prices'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_custom) e WHERE jsonb_typeof(e) <> 'number' OR (e#>>'{}')::numeric < 0.01 OR (e#>>'{}')::numeric > 1000) THEN RAISE EXCEPTION 'Each custom price must be between 0.01 and 1000'; END IF;
  UPDATE public.bix_price_plan SET enabled = COALESCE(p_enabled, enabled), mode = p_mode, start_price = p_start_price, step_usd = p_step,
    target_usd = p_target, custom_prices = v_custom, owner2_open = COALESCE(p_owner2_open, owner2_open),
    start_at = CASE WHEN p_restart THEN date_trunc('day', now() AT TIME ZONE 'Asia/Makassar') AT TIME ZONE 'Asia/Makassar' ELSE start_at END,
    updated_at = now() WHERE id;
  RETURN public.bix_price_plan_admin();
END $$;
REVOKE ALL ON FUNCTION public.bix_price_plan_save(boolean, text, numeric, numeric, numeric, jsonb, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_price_plan_save(boolean, text, numeric, numeric, numeric, jsonb, boolean, boolean) TO authenticated;

CREATE FUNCTION public.bix_price_plan_id_set(p_query text, p_on boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v uuid; q text := upper(trim(regexp_replace(COALESCE(p_query,''),'^@','')));
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  SELECT r.user_id INTO v FROM public.referral_codes r LEFT JOIN public.profiles p ON p.user_id=r.user_id
   WHERE upper(r.code)=q OR upper(r.code)='BIX-'||q OR upper(COALESCE(p.username,''))=q OR r.user_id::text=lower(q) LIMIT 1;
  IF v IS NULL THEN RAISE EXCEPTION 'ID not found'; END IF;
  IF p_on THEN INSERT INTO public.bix_price_plan_ids(user_id) VALUES (v) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM public.bix_price_plan_ids WHERE user_id = v; END IF;
  RETURN public.bix_price_plan_admin();
END $$;
REVOKE ALL ON FUNCTION public.bix_price_plan_id_set(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_price_plan_id_set(text, boolean) TO authenticated;

-- Point the USD -> BIX conversions at the member's own reference price.
DO $do$
DECLARE d text; o oid; a text; b text;
BEGIN
  SELECT p.oid INTO STRICT o FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='bix_profit_claim_core';
  d := pg_get_functiondef(o);
  a := $a$SELECT COALESCE(NULLIF((value->>'priceUsd')::numeric,0),0.84291) INTO v_price FROM app_settings WHERE key='bix_market';$a$;
  IF strpos(d, a) = 0 THEN RAISE EXCEPTION 'profit claim: price read not found'; END IF;
  EXECUTE replace(d, a, 'v_price := public.bix_ref_price(p_user);');

  SELECT p.oid INTO STRICT o FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='bix_request_stake_mode_core';
  d := pg_get_functiondef(o);
  a := $a$SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_price FROM public.app_settings WHERE key='bix_market';$a$;
  IF strpos(d, a) = 0 THEN RAISE EXCEPTION 'hybrid stake: price read not found'; END IF;
  EXECUTE replace(d, a, 'v_price := public.bix_ref_price(auth.uid());');

  SELECT p.oid INTO STRICT o FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='bix_credit_usdt_direct_bonus';
  d := pg_get_functiondef(o);
  a := 'bix_network_bonus_split(v_total)'; b := 'public.bix_network_bonus_split_for(v_sponsor, v_total)';
  IF strpos(d, a) = 0 THEN RAISE EXCEPTION 'direct bonus: split call not found'; END IF;
  EXECUTE replace(d, a, b);

  SELECT p.oid INTO STRICT o FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='bix_settle_matching_daily';
  d := pg_get_functiondef(o);
  a := 'bix_network_bonus_split(v_total)'; b := 'public.bix_network_bonus_split_for(v_anc, v_total)';
  IF strpos(d, a) = 0 THEN RAISE EXCEPTION 'daily matching: split call not found'; END IF;
  EXECUTE replace(d, a, b);
END $do$;

-- Rule checks: +0.10 per month to 5.00, Admin 2 tree stays on the base price until opened or chosen.
DO $do$
DECLARE c public.bix_price_plan%ROWTYPE; o2 uuid := 'd247372c-9970-4068-a872-85ff24270cbb'; o1 uuid; v_base numeric;
BEGIN
  SELECT * INTO c FROM public.bix_price_plan;
  IF (public.bix_price_plan_state(c.start_at)->>'price')::numeric <> 0.5 THEN RAISE EXCEPTION 'FAIL stage 0'; END IF;
  IF (public.bix_price_plan_state(c.start_at + interval '1 month')->>'price')::numeric <> 0.6 THEN RAISE EXCEPTION 'FAIL month 1'; END IF;
  IF (public.bix_price_plan_state(c.start_at + interval '2 months' + interval '3 days')->>'price')::numeric <> 0.7 THEN RAISE EXCEPTION 'FAIL month 2'; END IF;
  IF (public.bix_price_plan_state(c.start_at + interval '45 months')->>'price')::numeric <> 5 THEN RAISE EXCEPTION 'FAIL month 45'; END IF;
  IF (public.bix_price_plan_state(c.start_at + interval '90 months')->>'price')::numeric <> 5 THEN RAISE EXCEPTION 'FAIL cap'; END IF;
  IF (public.bix_price_plan_state(c.start_at + interval '90 months')->>'next_at') IS NOT NULL THEN RAISE EXCEPTION 'FAIL final stage has a next step'; END IF;
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  IF public.bix_price_in_scope(o2) THEN RAISE EXCEPTION 'FAIL Admin 2 in scope while closed'; END IF;
  IF public.bix_ref_price(o2) <> COALESCE(v_base, 0.84291) THEN RAISE EXCEPTION 'FAIL Admin 2 not on base price'; END IF;
  IF public.bix_price_in_scope(NULL) THEN RAISE EXCEPTION 'FAIL anonymous in scope'; END IF;
  SELECT r.user_id INTO o1 FROM public.referral_codes r WHERE NOT public.bix_growth_excluded(r.user_id) LIMIT 1;
  IF o1 IS NOT NULL AND NOT public.bix_price_in_scope(o1) THEN RAISE EXCEPTION 'FAIL Admin 1 network out of scope'; END IF;
  INSERT INTO public.bix_price_plan_ids(user_id) VALUES (o2);
  IF NOT public.bix_price_in_scope(o2) THEN RAISE EXCEPTION 'FAIL chosen account out of scope'; END IF;
  DELETE FROM public.bix_price_plan_ids WHERE user_id = o2;
  UPDATE public.bix_price_plan SET owner2_open = true WHERE id;
  IF NOT public.bix_price_in_scope(o2) THEN RAISE EXCEPTION 'FAIL Admin 2 switch'; END IF;
  UPDATE public.bix_price_plan SET owner2_open = false, enabled = false WHERE id;
  IF o1 IS NOT NULL AND public.bix_price_in_scope(o1) THEN RAISE EXCEPTION 'FAIL disabled plan still in scope'; END IF;
  UPDATE public.bix_price_plan SET enabled = true WHERE id;
END $do$;