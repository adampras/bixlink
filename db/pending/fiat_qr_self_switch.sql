-- Deposit & WD Fiat QR: each admin panel switches its own network and its own countries.
-- Staged while the hosted database is paused; apply unchanged once it is awake.
CREATE OR REPLACE FUNCTION public.bix_fiat_cur_allows(p_cfg jsonb, p_admin2 boolean, p_code text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT NOT (COALESCE(COALESCE(p_cfg, '{}'::jsonb) -> (CASE WHEN COALESCE(p_admin2, false) THEN 'closed_admin2' ELSE 'closed_admin1' END), '[]'::jsonb) ? upper(COALESCE(p_code, '')))
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_cur_open(p_user uuid, p_code text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL AND public.bix_fiat_cur_allows(
    (SELECT value FROM public.app_settings WHERE key = 'fiat_gateway'),
    public.bix_growth_excluded(p_user), p_code)
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_lane_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'bix_p2p_fiat_ads' THEN
    IF NOT public.bix_fiat_lane_open(NEW.seller_id) THEN RAISE EXCEPTION 'Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda'; END IF;
    IF NOT public.bix_fiat_cur_open(NEW.seller_id, NEW.currency) THEN RAISE EXCEPTION 'Mata uang % sedang ditutup untuk jaringan Anda', NEW.currency; END IF;
  ELSE
    IF NOT public.bix_fiat_lane_open(NEW.buyer_id) THEN RAISE EXCEPTION 'Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda'; END IF;
    IF NOT public.bix_fiat_lane_open(NEW.seller_id) THEN RAISE EXCEPTION 'Penjual ini sedang tidak melayani Bank/QRIS'; END IF;
    IF NOT public.bix_fiat_cur_open(NEW.buyer_id, NEW.currency) OR NOT public.bix_fiat_cur_open(NEW.seller_id, NEW.currency) THEN RAISE EXCEPTION 'Mata uang % sedang ditutup', NEW.currency; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_me()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('open', public.bix_fiat_lane_open(auth.uid())) || public.bix_fiat_rules()
    || jsonb_build_object('merchant', (SELECT jsonb_build_object('status', status, 'collateral_bix', collateral_bix, 'note', note) FROM public.bix_fiat_merchants WHERE user_id = auth.uid()))
    || jsonb_build_object('closed', COALESCE((SELECT value FROM public.app_settings WHERE key = 'fiat_gateway') -> (CASE WHEN public.bix_growth_excluded(auth.uid()) THEN 'closed_admin2' ELSE 'closed_admin1' END), '[]'::jsonb))
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_self_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_role text := public.bix_cap_control_role(); v jsonb; a2 boolean;
BEGIN
  IF v_role IS NULL THEN RETURN NULL; END IF;
  a2 := v_role <> 'owner1';
  SELECT value INTO v FROM public.app_settings WHERE key = 'fiat_gateway';
  RETURN jsonb_build_object('role', v_role, 'open', public.bix_fiat_lane_allows(v, a2),
    'closed', COALESCE(v -> (CASE WHEN a2 THEN 'closed_admin2' ELSE 'closed_admin1' END), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_self_set(p_open boolean, p_closed text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_role text := public.bix_cap_control_role(); a2 boolean; v_patch jsonb; v_codes jsonb;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Nilai saklar tidak lengkap'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(p_closed, '{}'::text[])) x WHERE NOT EXISTS (SELECT 1 FROM public.bix_fiat_currency(x))) THEN RAISE EXCEPTION 'Mata uang tidak dikenal'; END IF;
  a2 := v_role <> 'owner1';
  SELECT COALESCE(jsonb_agg(DISTINCT upper(x)), '[]'::jsonb) INTO v_codes FROM unnest(COALESCE(p_closed, '{}'::text[])) x;
  v_patch := jsonb_build_object(CASE WHEN a2 THEN 'admin2' ELSE 'admin1' END, p_open, CASE WHEN a2 THEN 'closed_admin2' ELSE 'closed_admin1' END, v_codes);
  UPDATE public.app_settings SET value = COALESCE(value, '{}'::jsonb) || v_patch WHERE key = 'fiat_gateway';
  IF NOT FOUND THEN INSERT INTO public.app_settings(key, value) VALUES ('fiat_gateway', v_patch); END IF;
  RETURN public.bix_fiat_self_state();
END $$;

REVOKE ALL ON FUNCTION public.bix_fiat_cur_open(uuid, text), public.bix_fiat_lane_guard(), public.bix_fiat_gateway_me(), public.bix_fiat_self_state(), public.bix_fiat_self_set(boolean, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_fiat_gateway_me(), public.bix_fiat_self_state(), public.bix_fiat_self_set(boolean, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_fiat_cur_open(uuid, text) TO service_role;

DO $$
BEGIN
  IF NOT public.bix_fiat_cur_allows(NULL, false, 'IDR') OR NOT public.bix_fiat_cur_allows(NULL, true, 'MYR') THEN RAISE EXCEPTION 'every country starts open'; END IF;
  IF public.bix_fiat_cur_allows('{"closed_admin2":["MYR"]}', true, 'myr') THEN RAISE EXCEPTION 'closed country must block its own network'; END IF;
  IF NOT public.bix_fiat_cur_allows('{"closed_admin2":["MYR"]}', false, 'MYR') THEN RAISE EXCEPTION 'one network closing a country must not close it for the other'; END IF;
  IF NOT public.bix_fiat_cur_allows('{"closed_admin1":["CNY"]}', false, 'IDR') THEN RAISE EXCEPTION 'other countries stay open'; END IF;
END $$;
