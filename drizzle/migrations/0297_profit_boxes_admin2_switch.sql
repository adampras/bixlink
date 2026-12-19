CREATE TABLE public.bix_profit_boxes_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner2_open boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_profit_boxes_control TO service_role;
ALTER TABLE public.bix_profit_boxes_control ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_profit_boxes_control IS 'Single row: whether the Admin 2 network sees the classified bonus boxes on /profit. Read and written only through the bix_profit_boxes* functions.';
INSERT INTO public.bix_profit_boxes_control (id, owner2_open) VALUES (1, false);

-- One audience decision: Admin 1 network always, Admin 2 network only while opened.
CREATE FUNCTION public.bix_profit_boxes_visible(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT p_user IS NOT NULL AND (NOT public.bix_growth_excluded(p_user)
    OR COALESCE((SELECT owner2_open FROM public.bix_profit_boxes_control WHERE id = 1), false))
$f$;
REVOKE ALL ON FUNCTION public.bix_profit_boxes_visible(uuid) FROM PUBLIC, anon, authenticated;

-- The caller's own recorded bonuses per source. Read only.
CREATE FUNCTION public.bix_profit_boxes() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_user uuid := auth.uid(); s record; m record; w record; v record;
BEGIN
  IF v_user IS NULL THEN RETURN NULL; END IF;
  IF NOT public.bix_profit_boxes_visible(v_user) THEN RETURN jsonb_build_object('show', false); END IF;
  SELECT COALESCE(SUM(usdt_amount),0) usdt, COALESCE(SUM(bix_amount),0) bix, COALESCE(SUM(total_usd),0) usd, COUNT(*) n
    INTO s FROM public.bix_usdt_network_bonuses WHERE user_id = v_user AND kind = 'direct';
  SELECT COALESCE(SUM(usdt_amount),0) usdt, COALESCE(SUM(bix_amount),0) bix, COALESCE(SUM(total_usd),0) usd, COUNT(*) n,
         COALESCE(SUM(total_usd) FILTER (WHERE created_at >= now() - interval '24 hours'),0) day_usd
    INTO m FROM public.bix_usdt_network_bonuses WHERE user_id = v_user AND kind = 'matching';
  SELECT COALESCE(SUM(usdt_amount),0) usdt, COUNT(*) n INTO w FROM public.bix_wd_matching WHERE upline_id = v_user;
  SELECT COALESCE(SUM(amount_bix),0) bix, COALESCE(MAX(level),0) lvl, COUNT(*) n
    INTO v FROM public.bix_vip_rewards WHERE user_id = v_user AND status = 'approved' AND revoked_at IS NULL;
  RETURN jsonb_build_object('show', true,
    'sponsor', jsonb_build_object('usdt', round(s.usdt,4), 'bix', round(s.bix,4), 'usd', round(s.usd,4), 'n', s.n),
    'matching', jsonb_build_object('usdt', round(m.usdt,4), 'bix', round(m.bix,4), 'usd', round(m.usd,4), 'n', m.n, 'day_usd', round(m.day_usd,4)),
    'wd', jsonb_build_object('usdt', round(w.usdt,4), 'n', w.n),
    'vip', jsonb_build_object('bix', round(v.bix,4), 'level', v.lvl, 'n', v.n));
END $f$;
REVOKE ALL ON FUNCTION public.bix_profit_boxes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_profit_boxes() TO authenticated;

CREATE FUNCTION public.bix_profit_boxes_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  RETURN (SELECT jsonb_build_object('owner2_open', owner2_open, 'updated_at', updated_at) FROM public.bix_profit_boxes_control WHERE id = 1);
END $f$;
REVOKE ALL ON FUNCTION public.bix_profit_boxes_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_profit_boxes_state() TO authenticated;

CREATE FUNCTION public.bix_profit_boxes_set(p_open boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF;
  UPDATE public.bix_profit_boxes_control SET owner2_open = p_open, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_profit_boxes_state();
END $f$;
REVOKE ALL ON FUNCTION public.bix_profit_boxes_set(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_profit_boxes_set(boolean) TO authenticated;

-- Self-check: closed by default for the Admin 2 tree, open for everyone else; opening the switch includes them.
DO $t$
DECLARE v_o2 uuid := 'd247372c-9970-4068-a872-85ff24270cbb'; v_o1 uuid;
BEGIN
  SELECT r.user_id INTO v_o1 FROM public.referral_codes r WHERE NOT public.bix_growth_excluded(r.user_id) LIMIT 1;
  IF v_o1 IS NULL OR NOT public.bix_profit_boxes_visible(v_o1) THEN RAISE EXCEPTION 'FAIL: Admin 1 network must see the boxes'; END IF;
  IF public.bix_growth_excluded(v_o2) THEN
    IF public.bix_profit_boxes_visible(v_o2) THEN RAISE EXCEPTION 'FAIL: Admin 2 network must be closed by default'; END IF;
    UPDATE public.bix_profit_boxes_control SET owner2_open = true WHERE id = 1;
    IF NOT public.bix_profit_boxes_visible(v_o2) THEN RAISE EXCEPTION 'FAIL: opening the switch must include the Admin 2 network'; END IF;
    UPDATE public.bix_profit_boxes_control SET owner2_open = false WHERE id = 1;
  END IF;
END $t$;