REVOKE EXECUTE ON FUNCTION public.bix_merchant_tier(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_member_shop_slots(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_locked_bonus_bix(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_active_bonus_real_source(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_comm_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_merchant_tier(uuid), public.bix_member_shop_slots(uuid), public.bix_locked_bonus_bix(uuid), public.bix_active_bonus_real_source(uuid, uuid), public.bix_comm_tier(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_my_shop_slots()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT CASE WHEN auth.uid() IS NULL THEN 0 ELSE public.bix_member_shop_slots(auth.uid()) END $$;
REVOKE EXECUTE ON FUNCTION public.bix_my_shop_slots() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_my_shop_slots() TO authenticated, service_role;

DROP POLICY IF EXISTS map_config_read ON public.bixgo_map_config;
CREATE POLICY map_config_owner_read ON public.bixgo_map_config FOR SELECT TO authenticated USING (public.bix_is_owner1());

CREATE OR REPLACE FUNCTION public.bixgo_booking_settle_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cfg jsonb; svc jsonb; v_base numeric; v_per numeric; v_km numeric; v_line numeric; v_disc numeric := 1; v_floor numeric;
BEGIN
  IF current_setting('role', true) = 'authenticated' AND pg_trigger_depth() = 1 AND NOT public.bix_is_owner1() AND COALESCE(current_setting('bixgo.rpc', true),'') <> '1' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.fare_usdt := 0; NEW.driver_usdt := 0; NEW.owner_usdt := 0; NEW.owner_user_id := NULL; NEW.held_at := NULL; NEW.completed_at := NULL;
      NEW.fare_idr := 0; NEW.fare_bix := 0; NEW.driver_bix := 0; NEW.owner_bix := 0; NEW.gas_bix := 0;
      -- The fare is caller-supplied: refuse anything below the official tariff for the stated trip.
      IF NEW.total_idr IS NULL OR NOT (NEW.total_idr > 0 AND NEW.total_idr < 1000000000) OR NEW.km IS NULL OR NOT (NEW.km >= 0 AND NEW.km <= 5000) THEN
        RAISE EXCEPTION 'Invalid fare';
      END IF;
      SELECT value INTO cfg FROM public.app_settings WHERE key = 'bixgo';
      svc := cfg->'services'->NEW.service;
      CASE NEW.service
        WHEN 'ride' THEN v_base := 9000; v_per := 2300;
        WHEN 'car' THEN v_base := 15000; v_per := 3800;
        WHEN 'food' THEN v_base := 8000; v_per := 1800;
        WHEN 'send' THEN v_base := 9000; v_per := 2200;
        WHEN 'mart' THEN v_base := 8000; v_per := 1800;
        ELSE RAISE EXCEPTION 'Unknown service';
      END CASE;
      v_base := GREATEST(0, COALESCE(NULLIF(svc->>'baseIdr','')::numeric, v_base));
      v_per := GREATEST(0, COALESCE(NULLIF(svc->>'perKmIdr','')::numeric, v_per));
      v_km := NEW.km;
      IF NEW.pickup_lat IS NOT NULL AND NEW.pickup_lng IS NOT NULL AND NEW.dropoff_lat IS NOT NULL AND NEW.dropoff_lng IS NOT NULL THEN
        v_line := 2 * 6371 * asin(LEAST(1, sqrt(
          power(sin(radians(NEW.dropoff_lat - NEW.pickup_lat) / 2), 2)
          + cos(radians(NEW.pickup_lat)) * cos(radians(NEW.dropoff_lat)) * power(sin(radians(NEW.dropoff_lng - NEW.pickup_lng) / 2), 2))));
        v_km := GREATEST(v_km, v_line * 0.95);
      END IF;
      IF lower(COALESCE(NEW.pay_method, '')) LIKE 'bix%' THEN
        v_disc := 1 - LEAST(50, GREATEST(0, COALESCE(NULLIF(cfg->>'bixDiscountPct','')::numeric, 10))) / 100;
      END IF;
      -- 0.9 = the cheapest published option (Saver); 1% and Rp50 absorb client rounding.
      v_floor := floor(0.9 * (v_base + v_per * v_km) * v_disc * 0.99) - 50;
      IF NEW.total_idr < v_floor THEN
        RAISE EXCEPTION 'Fare is below the official BIXGO rate. Refresh the page and book again.';
      END IF;
    ELSIF (NEW.fare_usdt, NEW.driver_usdt, NEW.owner_usdt, NEW.held_at, NEW.completed_at, NEW.fare_bix, NEW.driver_bix, NEW.owner_bix, NEW.gas_bix, NEW.fare_idr)
          IS DISTINCT FROM (OLD.fare_usdt, OLD.driver_usdt, OLD.owner_usdt, OLD.held_at, OLD.completed_at, OLD.fare_bix, OLD.driver_bix, OLD.owner_bix, OLD.gas_bix, OLD.fare_idr)
       OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.total_idr IS DISTINCT FROM OLD.total_idr OR NEW.pay_method IS DISTINCT FROM OLD.pay_method
       OR (OLD.held_at IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled') THEN
      RAISE EXCEPTION 'Settlement fields are server-controlled';
    END IF;
  END IF;
  RETURN NEW;
END $function$;