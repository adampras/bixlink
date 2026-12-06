CREATE OR REPLACE FUNCTION public.bix_fiat_lane_allows(p_cfg jsonb, p_admin2 boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT COALESCE((COALESCE(p_cfg, '{}'::jsonb) ->> (CASE WHEN COALESCE(p_admin2, false) THEN 'admin2' ELSE 'admin1' END))::boolean, true)
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_lane_open(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL AND public.bix_fiat_lane_allows(
    (SELECT value FROM public.app_settings WHERE key = 'fiat_gateway'),
    public.bix_growth_excluded(p_user))
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_me()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('open', public.bix_fiat_lane_open(auth.uid()))
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_admin()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  SELECT value INTO v FROM public.app_settings WHERE key = 'fiat_gateway';
  RETURN jsonb_build_object('admin1', public.bix_fiat_lane_allows(v, false), 'admin2', public.bix_fiat_lane_allows(v, true));
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_set(p_admin1 boolean, p_admin2 boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_admin1 IS NULL OR p_admin2 IS NULL THEN RAISE EXCEPTION 'Nilai saklar tidak lengkap'; END IF;
  v := jsonb_build_object('admin1', p_admin1, 'admin2', p_admin2);
  UPDATE public.app_settings SET value = v WHERE key = 'fiat_gateway';
  IF NOT FOUND THEN INSERT INTO public.app_settings(key, value) VALUES ('fiat_gateway', v); END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_lane_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'bix_p2p_fiat_ads' THEN
    IF NOT public.bix_fiat_lane_open(NEW.seller_id) THEN RAISE EXCEPTION 'Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda'; END IF;
  ELSE
    IF NOT public.bix_fiat_lane_open(NEW.buyer_id) THEN RAISE EXCEPTION 'Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda'; END IF;
    IF NOT public.bix_fiat_lane_open(NEW.seller_id) THEN RAISE EXCEPTION 'Penjual ini sedang tidak melayani Bank/QRIS'; END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bix_fiat_lane_guard_ads ON public.bix_p2p_fiat_ads;
CREATE TRIGGER bix_fiat_lane_guard_ads BEFORE INSERT ON public.bix_p2p_fiat_ads FOR EACH ROW EXECUTE FUNCTION public.bix_fiat_lane_guard();
DROP TRIGGER IF EXISTS bix_fiat_lane_guard_orders ON public.bix_p2p_fiat_orders;
CREATE TRIGGER bix_fiat_lane_guard_orders BEFORE INSERT ON public.bix_p2p_fiat_orders FOR EACH ROW EXECUTE FUNCTION public.bix_fiat_lane_guard();

REVOKE EXECUTE ON FUNCTION public.bix_fiat_lane_open(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_fiat_lane_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_fiat_gateway_me() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bix_fiat_gateway_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bix_fiat_gateway_set(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_fiat_gateway_me() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_fiat_gateway_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_fiat_gateway_set(boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_fiat_lane_open(uuid) TO service_role;

DO $$
BEGIN
  IF NOT public.bix_fiat_lane_allows(NULL, false) OR NOT public.bix_fiat_lane_allows(NULL, true) THEN RAISE EXCEPTION 'default must be open'; END IF;
  IF public.bix_fiat_lane_allows('{"admin1":true,"admin2":false}', true) THEN RAISE EXCEPTION 'admin2 closed must block admin2 lane'; END IF;
  IF NOT public.bix_fiat_lane_allows('{"admin1":true,"admin2":false}', false) THEN RAISE EXCEPTION 'admin2 closed must not block admin1 lane'; END IF;
  IF public.bix_fiat_lane_allows('{"admin1":false,"admin2":true}', false) THEN RAISE EXCEPTION 'admin1 closed must block admin1 lane'; END IF;
  IF NOT public.bix_fiat_lane_allows('{"admin1":false,"admin2":true}', true) THEN RAISE EXCEPTION 'admin1 closed must not block admin2 lane'; END IF;
END $$;