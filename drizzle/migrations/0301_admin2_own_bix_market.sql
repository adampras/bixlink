-- Admin 2 network: own internal BIX reference price and own display-only chart, separate from Admin 1.
CREATE TABLE public.bix_market_o2 (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  price_usd numeric CHECK (price_usd IS NULL OR (price_usd > 0 AND price_usd <= 1000000)),
  movement jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_market_o2 TO service_role;
ALTER TABLE public.bix_market_o2 ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_market_o2 IS 'Admin 2 network market: reference price for USD to BIX conversions and display-only chart settings. Read and written only through bix_o2_market_* functions.';

-- Starts on the price and chart the Admin 2 network sees today, so nothing changes until Admin 2 saves.
INSERT INTO public.bix_market_o2 (id, price_usd, movement)
SELECT 1, COALESCE(NULLIF((s.value->>'priceUsd')::numeric, 0), 0.84291), NULLIF(s.value->'movement', 'null'::jsonb)
FROM (SELECT 1) one LEFT JOIN public.app_settings s ON s.key = 'bix_market';

CREATE FUNCTION public.bix_o2_market_price(p_user uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT m.price_usd FROM public.bix_market_o2 m
  WHERE m.id = 1 AND m.price_usd > 0 AND p_user IS NOT NULL AND public.bix_growth_excluded(p_user)
$f$;
REVOKE ALL ON FUNCTION public.bix_o2_market_price(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_ref_price(p_user uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_base numeric; v numeric;
BEGIN
  v := public.bix_o2_market_price(p_user);
  IF v IS NOT NULL THEN RETURN v; END IF;
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  v_base := COALESCE(v_base, 0.84291);
  IF public.bix_price_in_scope(p_user) THEN
    v := (public.bix_price_plan_state()->>'price')::numeric;
    IF v IS NOT NULL AND v > 0 THEN RETURN v; END IF;
  END IF;
  RETURN v_base;
END $f$;

CREATE OR REPLACE FUNCTION public.bix_price_me()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_scope boolean; v_base numeric; s jsonb; v_own numeric := public.bix_o2_market_price(auth.uid());
BEGIN
  IF v_own IS NOT NULL THEN
    RETURN jsonb_build_object('in_scope', true, 'own_market', true, 'price', v_own, 'base', v_own,
      'movement', (SELECT movement FROM public.bix_market_o2 WHERE id = 1));
  END IF;
  v_scope := public.bix_price_in_scope(auth.uid());
  SELECT NULLIF((value->>'priceUsd')::numeric,0) INTO v_base FROM public.app_settings WHERE key='bix_market';
  v_base := COALESCE(v_base, 0.84291);
  IF NOT v_scope THEN RETURN jsonb_build_object('in_scope', false, 'price', v_base, 'base', v_base); END IF;
  s := public.bix_price_plan_state();
  RETURN s || jsonb_build_object('in_scope', true, 'base', v_base, 'price', public.bix_ref_price(auth.uid()));
END $f$;

-- NULL for everyone except Admin 1 and the Admin 2 reviewer holding the Market permission.
CREATE FUNCTION public.bix_o2_market_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_o1 boolean; v_o2 boolean; r public.bix_market_o2%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  v_o1 := public.bix_is_owner1();
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('market') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.bix_market_o2 WHERE id = 1;
  RETURN jsonb_build_object('role', CASE WHEN v_o1 THEN 'owner1' ELSE 'owner2' END, 'price', r.price_usd, 'movement', r.movement, 'updated_at', r.updated_at);
END $f$;
REVOKE ALL ON FUNCTION public.bix_o2_market_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_o2_market_state() TO authenticated;

CREATE FUNCTION public.bix_o2_market_save(p_price numeric, p_movement jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE m jsonb := NULLIF(p_movement, 'null'::jsonb);
BEGIN
  IF auth.uid() IS NULL OR NOT (public.bix_is_owner1() OR (public.bix_reviewer_can('market') AND public.bix_growth_excluded(auth.uid()))) THEN RAISE EXCEPTION 'Akses Market Admin 2 diperlukan'; END IF;
  IF p_price IS NULL OR p_price <= 0 OR p_price > 1000000 THEN RAISE EXCEPTION 'Invalid reference price'; END IF;
  IF m IS NOT NULL THEN
    IF jsonb_typeof(m) <> 'object' OR jsonb_typeof(m->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(m->'lower') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'upper') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intervalSeconds') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intensity') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'base') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'startedAt') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid movement'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(m) k WHERE k NOT IN ('enabled','lower','upper','intervalSeconds','intensity','bias','base','startedAt','pausedAt')) THEN RAISE EXCEPTION 'Invalid movement'; END IF;
    IF (m->>'lower')::numeric <= 0 OR (m->>'upper')::numeric > 1000000 OR (m->>'upper')::numeric <= (m->>'lower')::numeric OR (m->>'intervalSeconds')::numeric NOT BETWEEN 2 AND 300 OR (m->>'intensity')::numeric NOT BETWEEN 1 AND 100 OR COALESCE(m->>'bias','') NOT IN ('balanced','up','down') OR (m->>'base')::numeric NOT BETWEEN (m->>'lower')::numeric AND (m->>'upper')::numeric THEN RAISE EXCEPTION 'Invalid movement limits'; END IF;
  END IF;
  UPDATE public.bix_market_o2 SET price_usd = p_price, movement = m, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_o2_market_state();
END $f$;
REVOKE ALL ON FUNCTION public.bix_o2_market_save(numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_o2_market_save(numeric, jsonb) TO authenticated;

-- Admin 2 can no longer change Admin 1's market through the shared setting.
CREATE OR REPLACE FUNCTION public.bix_reviewer_update_setting(p_key text, p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE current_value jsonb; next_value jsonb; m jsonb; n numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='reviewer') THEN RAISE EXCEPTION 'Owner 2 access required'; END IF;
  IF p_key NOT IN ('bix_market','referrals') OR jsonb_typeof(p_value) <> 'object' THEN RAISE EXCEPTION 'Setting unavailable'; END IF;
  IF p_key='bix_market' AND public.bix_growth_excluded(auth.uid()) THEN RAISE EXCEPTION 'Market jaringan Admin 2 diatur lewat pengaturannya sendiri'; END IF;
  SELECT value INTO current_value FROM public.app_settings WHERE key=p_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Setting unavailable'; END IF;
  IF p_key='bix_market' THEN
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_value) k WHERE k NOT IN ('priceUsd','movement')) THEN RAISE EXCEPTION 'Invalid market fields'; END IF;
    IF jsonb_typeof(p_value->'priceUsd') IS DISTINCT FROM 'number' OR (p_value->>'priceUsd')::numeric <= 0 OR (p_value->>'priceUsd')::numeric > 1000000 THEN RAISE EXCEPTION 'Invalid reference price'; END IF;
    m := p_value->'movement';
    IF m IS NOT NULL AND m <> 'null'::jsonb THEN
      IF jsonb_typeof(m) <> 'object' OR jsonb_typeof(m->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(m->'lower') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'upper') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intervalSeconds') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intensity') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'base') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'startedAt') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid movement'; END IF;
      IF (m->>'lower')::numeric <= 0 OR (m->>'upper')::numeric > 1000000 OR (m->>'upper')::numeric <= (m->>'lower')::numeric OR (m->>'intervalSeconds')::numeric NOT BETWEEN 2 AND 300 OR (m->>'intensity')::numeric NOT BETWEEN 1 AND 100 OR COALESCE(m->>'bias','') NOT IN ('balanced','up','down') OR (m->>'base')::numeric NOT BETWEEN (m->>'lower')::numeric AND (m->>'upper')::numeric THEN RAISE EXCEPTION 'Invalid movement limits'; END IF;
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_value) k WHERE k NOT IN ('direct','levels','rewardPlus','minimumDirect','splitUsdt','splitBix','bixDirectPct','bixDirectEnabled')) THEN RAISE EXCEPTION 'Invalid referral fields'; END IF;
    IF jsonb_typeof(p_value->'levels') IS DISTINCT FROM 'array' OR jsonb_array_length(p_value->'levels') <> 5 THEN RAISE EXCEPTION 'Five referral levels required'; END IF;
    FOR n IN SELECT value::numeric FROM jsonb_array_elements_text(p_value->'levels') LOOP IF n NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'Invalid referral rate'; END IF; END LOOP;
    IF jsonb_typeof(p_value->'direct') IS DISTINCT FROM 'number' OR jsonb_typeof(p_value->'rewardPlus') IS DISTINCT FROM 'number' OR jsonb_typeof(p_value->'minimumDirect') IS DISTINCT FROM 'number' OR jsonb_typeof(p_value->'splitUsdt') IS DISTINCT FROM 'number' OR jsonb_typeof(p_value->'splitBix') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid referral values'; END IF;
    IF (p_value->>'direct')::numeric NOT BETWEEN 0 AND 100 OR (p_value->>'rewardPlus')::numeric NOT BETWEEN 0 AND 100 OR (p_value->>'minimumDirect')::numeric < 1 OR (p_value->>'minimumDirect')::numeric <> trunc((p_value->>'minimumDirect')::numeric) OR (p_value->>'splitUsdt')::numeric NOT BETWEEN 0 AND 100 OR (p_value->>'splitBix')::numeric NOT BETWEEN 0 AND 100 OR (p_value->>'splitUsdt')::numeric + (p_value->>'splitBix')::numeric <> 100 THEN RAISE EXCEPTION 'Invalid referral limits'; END IF;
    IF p_value ? 'bixDirectPct' AND (jsonb_typeof(p_value->'bixDirectPct') <> 'number' OR (p_value->>'bixDirectPct')::numeric NOT BETWEEN 0 AND 100) THEN RAISE EXCEPTION 'Invalid BIX referral rate'; END IF;
    IF p_value ? 'bixDirectEnabled' AND jsonb_typeof(p_value->'bixDirectEnabled') <> 'boolean' THEN RAISE EXCEPTION 'Invalid BIX referral switch'; END IF;
  END IF;
  next_value := current_value || p_value;
  UPDATE public.app_settings SET value=next_value WHERE key=p_key;
END;
$function$;

-- Self-check: Admin 2's network follows its own price, Admin 1's network does not, and strangers cannot save.
DO $t$
DECLARE v_o2 uuid := public.bix_owner2_id(); v_o1 uuid; v_down uuid; v_seed numeric; v_o1p numeric; v_refused boolean := false;
BEGIN
  SELECT price_usd INTO v_seed FROM public.bix_market_o2 WHERE id = 1;
  IF v_seed IS NULL OR v_seed <= 0 THEN RAISE EXCEPTION 'FAIL: seed price missing'; END IF;
  BEGIN PERFORM public.bix_o2_market_save(1, NULL); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
  IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: save allowed without Admin access'; END IF;
  IF (SELECT price_usd FROM public.bix_market_o2 WHERE id = 1) <> v_seed THEN RAISE EXCEPTION 'FAIL: refused save changed the price'; END IF;
  IF NOT public.bix_growth_excluded(v_o2) THEN RETURN; END IF;
  SELECT r.user_id INTO v_o1 FROM public.referral_codes r WHERE NOT public.bix_growth_excluded(r.user_id) LIMIT 1;
  SELECT r.user_id INTO v_down FROM public.referral_codes r WHERE r.referred_by = v_o2 LIMIT 1;
  IF public.bix_ref_price(v_o2) <> v_seed THEN RAISE EXCEPTION 'FAIL: Admin 2 price changed by the seed'; END IF;
  v_o1p := public.bix_ref_price(v_o1);
  UPDATE public.bix_market_o2 SET price_usd = 1.2345 WHERE id = 1;
  IF public.bix_ref_price(v_o2) <> 1.2345 THEN RAISE EXCEPTION 'FAIL: Admin 2 does not follow its own price'; END IF;
  IF v_down IS NOT NULL AND public.bix_ref_price(v_down) <> 1.2345 THEN RAISE EXCEPTION 'FAIL: Admin 2 downline does not follow its price'; END IF;
  IF v_o1 IS NOT NULL AND public.bix_ref_price(v_o1) <> v_o1p THEN RAISE EXCEPTION 'FAIL: Admin 1 network moved with the Admin 2 price'; END IF;
  IF (public.bix_network_bonus_split_for(v_o2, 100)).price <> 1.2345 THEN RAISE EXCEPTION 'FAIL: bonus BIX share ignores the Admin 2 price'; END IF;
  UPDATE public.bix_market_o2 SET price_usd = v_seed WHERE id = 1;
END $t$;
