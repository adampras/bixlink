ALTER TABLE public.bixgo_driver_licenses
  ADD COLUMN IF NOT EXISTS trial_gas_bix numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS trial_gas_at timestamptz;
ALTER TABLE public.bixgo_bookings
  ADD COLUMN IF NOT EXISTS gas_trial_bix numeric NOT NULL DEFAULT 0;

-- Trial gas is server-granted once, on the first approval; no caller can write it.
CREATE OR REPLACE FUNCTION public.bixgo_license_trial_gas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE amt numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN NEW.trial_gas_bix := 0; NEW.trial_gas_at := NULL;
  ELSE NEW.trial_gas_bix := OLD.trial_gas_bix; NEW.trial_gas_at := OLD.trial_gas_at; END IF;
  IF NEW.status = 'approved' AND NEW.trial_gas_at IS NULL AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    SELECT NULLIF(value->>'trialGasBix','')::numeric INTO amt FROM public.app_settings WHERE key = 'bixgo';
    NEW.trial_gas_bix := LEAST(100, GREATEST(0, COALESCE(amt, 10)));
    NEW.trial_gas_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bixgo_license_trial_gas ON public.bixgo_driver_licenses;
CREATE TRIGGER bixgo_license_trial_gas BEFORE INSERT OR UPDATE ON public.bixgo_driver_licenses
  FOR EACH ROW EXECUTE FUNCTION public.bixgo_license_trial_gas();

CREATE OR REPLACE FUNCTION public.bixgo_trial_gas_left(p_user uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT GREATEST(0, COALESCE((SELECT trial_gas_bix FROM public.bixgo_driver_licenses WHERE user_id = p_user), 0)
    - COALESCE((SELECT SUM(gas_trial_bix) FROM public.bixgo_bookings WHERE driver_user_id = p_user AND held_at IS NOT NULL AND status IN ('assigned','in_transit','completed')), 0))
$$;
REVOKE ALL ON FUNCTION public.bixgo_trial_gas_left(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bixgo_trial_gas() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'granted', COALESCE((SELECT trial_gas_bix FROM public.bixgo_driver_licenses WHERE user_id = auth.uid()), 0),
    'left', public.bixgo_trial_gas_left(auth.uid()),
    'at', (SELECT trial_gas_at FROM public.bixgo_driver_licenses WHERE user_id = auth.uid()))
$$;
REVOKE ALL ON FUNCTION public.bixgo_trial_gas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bixgo_trial_gas() TO authenticated;

-- Only the part of the fee paid with real BIX moves BIX; the coupon part is a waived fee.
CREATE OR REPLACE FUNCTION public.bix_bixgo_bix_delta(p_user uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT -SUM(fare_bix) FROM public.bixgo_bookings WHERE user_id = p_user AND held_at IS NOT NULL AND status IN ('assigned','in_transit','completed')),0)
       + COALESCE((SELECT SUM(driver_bix) FROM public.bixgo_bookings WHERE driver_user_id = p_user AND status = 'completed'),0)
       + COALESCE((SELECT SUM(owner_bix - ref_driver_bix - ref_rider_bix) FROM public.bixgo_bookings WHERE owner_user_id = p_user AND status = 'completed'),0)
       - COALESCE((SELECT SUM(gas_bix - gas_trial_bix) FROM public.bixgo_bookings WHERE driver_user_id = p_user AND held_at IS NOT NULL AND status IN ('assigned','in_transit','completed')),0)
       + COALESCE((SELECT SUM(gas_bix - gas_trial_bix) FROM public.bixgo_bookings WHERE owner_user_id = p_user AND held_at IS NOT NULL AND status IN ('assigned','in_transit','completed')),0)
       + COALESCE((SELECT SUM(ref_driver_bix) FROM public.bixgo_bookings WHERE ref_driver_user = p_user AND status = 'completed'),0)
       + COALESCE((SELECT SUM(ref_rider_bix) FROM public.bixgo_bookings WHERE ref_rider_user = p_user AND status = 'completed'),0)
       + public.bixcare_bix_delta(p_user)
$$;

CREATE OR REPLACE FUNCTION public.bixgo_driver_accept(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE lic record; b record; rate numeric; commission numeric; v_idr numeric; usd numeric; owner uuid; pm text; bix numeric := 0; gas numeric := 0; fare numeric := 0; v_trial numeric := 0;
BEGIN
  PERFORM set_config('bixgo.rpc','1',true);
  SELECT * INTO lic FROM public.bixgo_driver_licenses WHERE user_id = auth.uid() AND status = 'approved' AND online;
  IF NOT FOUND THEN RAISE EXCEPTION 'Go online with an approved license first'; END IF;
  SELECT * INTO b FROM public.bixgo_bookings WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR b.status <> 'pending' OR b.driver_user_id IS NOT NULL THEN RAISE EXCEPTION 'Order is no longer available'; END IF;
  IF b.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot accept your own order'; END IF;
  SELECT COALESCE(NULLIF(value->>'usdtIdr','')::numeric, 16000), COALESCE(NULLIF(value->>'commissionPct','')::numeric, 15) INTO rate, commission FROM public.app_settings WHERE key = 'bixgo';
  rate := COALESCE(rate, 16000); commission := LEAST(50, GREATEST(0, COALESCE(commission, 15)));
  v_idr := round(b.total_idr * (1 + lic.rate_adj_pct / 100));
  usd := round(v_idr / rate, 2);
  IF usd <= 0 THEN RAISE EXCEPTION 'Invalid fare'; END IF;
  pm := lower(COALESCE(b.pay_method, 'USDT'));
  SELECT user_id INTO owner FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
  IF pm LIKE 'bix%' THEN
    IF NOT lic.accept_bix THEN RAISE EXCEPTION 'You turned off BIX orders'; END IF;
    bix := round(usd / 0.5, 2);
    PERFORM pg_advisory_xact_lock(hashtext('bixgo_bix:' || b.user_id::text));
    IF public.bixgo_bix_balance_internal(b.user_id) < bix THEN RAISE EXCEPTION 'Passenger BIX balance is not enough for this trip'; END IF;
  ELSIF pm IN ('cash','qris','bank') THEN
    IF pm = 'cash' AND NOT lic.accept_cash THEN RAISE EXCEPTION 'You turned off cash orders'; END IF;
    IF pm = 'qris' AND (NOT lic.accept_qris OR lic.qris_path IS NULL) THEN RAISE EXCEPTION 'Add your QR in Payment settings to take QR orders'; END IF;
    IF pm = 'bank' AND (NOT lic.accept_bank OR lic.bank_account = '') THEN RAISE EXCEPTION 'Add your bank account in Payment settings to take transfer orders'; END IF;
    gas := round(usd * commission / 100 / 0.5, 2);
    PERFORM pg_advisory_xact_lock(hashtext('bixgo_bix:' || auth.uid()::text));
    -- Trial gas coupon first; only the remainder needs real BIX.
    v_trial := LEAST(gas, public.bixgo_trial_gas_left(auth.uid()));
    IF public.bixgo_bix_balance_internal(auth.uid()) < gas - v_trial THEN RAISE EXCEPTION 'Top up % BIX gas fee before taking this order', gas - v_trial; END IF;
  ELSE
    fare := usd;
    PERFORM pg_advisory_xact_lock(hashtext('bixgo_hold:' || b.user_id::text));
    IF public.bix_wallet_balance_internal(b.user_id) < fare THEN RAISE EXCEPTION 'Passenger USDT balance is not enough for this trip'; END IF;
  END IF;
  UPDATE public.bixgo_bookings SET status = 'assigned', driver_user_id = auth.uid(), driver_name = lic.full_name, driver_phone = lic.phone,
    plate = lic.plate, fare_idr = v_idr, fare_usdt = fare, fare_bix = bix, gas_bix = gas, gas_trial_bix = v_trial, held_at = now(), owner_user_id = owner, updated_at = now() WHERE id = p_id;
  RETURN jsonb_build_object('id', p_id, 'fare_usdt', fare, 'fare_bix', bix, 'gas_bix', gas, 'gas_trial_bix', v_trial, 'fare_idr', v_idr);
END $$;

CREATE OR REPLACE FUNCTION public.bixgo_driver_advance(p_id uuid, p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b record; d numeric; db numeric; rd uuid; rr uuid; base_u numeric; base_b numeric;
BEGIN
  PERFORM set_config('bixgo.rpc','1',true);
  SELECT * INTO b FROM public.bixgo_bookings WHERE id = p_id AND driver_user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF p_status = 'in_transit' AND b.status = 'assigned' THEN
    UPDATE public.bixgo_bookings SET status = 'in_transit', updated_at = now() WHERE id = p_id;
  ELSIF p_status = 'completed' AND b.status = 'in_transit' THEN
    d := round(b.fare_usdt * 0.85, 2); db := round(b.fare_bix * 0.85, 2);
    -- Referral plan: paid from the 15% platform share. Base = fare (BIX/USDT trips) or paid gas/0.15 (cash trips); coupon-paid gas earns nothing.
    base_u := b.fare_usdt; base_b := CASE WHEN b.fare_bix > 0 THEN b.fare_bix ELSE GREATEST(0, COALESCE(b.gas_bix,0) - COALESCE(b.gas_trial_bix,0)) / 0.15 END;
    IF b.owner_user_id IS NOT NULL THEN
      SELECT referred_by INTO rd FROM public.referral_codes WHERE user_id = b.driver_user_id;
      SELECT referred_by INTO rr FROM public.referral_codes WHERE user_id = b.user_id;
      IF rd = b.driver_user_id OR rd = b.owner_user_id THEN rd := NULL; END IF;
      IF rr = b.user_id OR rr = b.owner_user_id THEN rr := NULL; END IF;
    END IF;
    UPDATE public.bixgo_bookings SET status = 'completed', completed_at = now(), driver_usdt = d, driver_bix = db,
      owner_usdt = CASE WHEN b.owner_user_id IS NULL THEN 0 ELSE b.fare_usdt - d END,
      owner_bix = CASE WHEN b.owner_user_id IS NULL THEN 0 ELSE b.fare_bix - db END,
      ref_driver_user = rd, ref_driver_usdt = CASE WHEN rd IS NULL THEN 0 ELSE round(base_u*0.02,4) END, ref_driver_bix = CASE WHEN rd IS NULL THEN 0 ELSE round(base_b*0.02,4) END,
      ref_rider_user = rr, ref_rider_usdt = CASE WHEN rr IS NULL THEN 0 ELSE round(base_u*0.01,4) END, ref_rider_bix = CASE WHEN rr IS NULL THEN 0 ELSE round(base_b*0.01,4) END,
      updated_at = now() WHERE id = p_id;
  ELSIF p_status = 'cancelled' AND b.status IN ('assigned') THEN
    UPDATE public.bixgo_bookings SET status = 'pending', driver_user_id = NULL, driver_name = NULL, driver_phone = NULL, plate = NULL,
      held_at = NULL, fare_usdt = 0, fare_bix = 0, gas_bix = 0, gas_trial_bix = 0, fare_idr = 0, updated_at = now() WHERE id = p_id;
  ELSE RAISE EXCEPTION 'Invalid status change'; END IF;
  RETURN jsonb_build_object('id', p_id, 'status', p_status);
END $$;

CREATE OR REPLACE FUNCTION public.bixgo_booking_settle_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cfg jsonb; svc jsonb; v_base numeric; v_per numeric; v_km numeric; v_line numeric; v_disc numeric := 1; v_floor numeric;
BEGIN
  IF current_setting('role', true) = 'authenticated' AND pg_trigger_depth() = 1 AND NOT public.bix_is_owner1() AND COALESCE(current_setting('bixgo.rpc', true),'') <> '1' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.fare_usdt := 0; NEW.driver_usdt := 0; NEW.owner_usdt := 0; NEW.owner_user_id := NULL; NEW.held_at := NULL; NEW.completed_at := NULL;
      NEW.fare_idr := 0; NEW.fare_bix := 0; NEW.driver_bix := 0; NEW.owner_bix := 0; NEW.gas_bix := 0; NEW.gas_trial_bix := 0;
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
    ELSIF (NEW.fare_usdt, NEW.driver_usdt, NEW.owner_usdt, NEW.held_at, NEW.completed_at, NEW.fare_bix, NEW.driver_bix, NEW.owner_bix, NEW.gas_bix, NEW.gas_trial_bix, NEW.fare_idr)
          IS DISTINCT FROM (OLD.fare_usdt, OLD.driver_usdt, OLD.owner_usdt, OLD.held_at, OLD.completed_at, OLD.fare_bix, OLD.driver_bix, OLD.owner_bix, OLD.gas_bix, OLD.gas_trial_bix, OLD.fare_idr)
       OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.total_idr IS DISTINCT FROM OLD.total_idr OR NEW.pay_method IS DISTINCT FROM OLD.pay_method
       OR (OLD.held_at IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled') THEN
      RAISE EXCEPTION 'Settlement fields are server-controlled';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Self-check with throwaway rows; any failure rolls the whole change back.
DO $$
DECLARE d uuid := gen_random_uuid(); r uuid := gen_random_uuid(); bk uuid; bk2 uuid; res jsonb; g numeric; t timestamptz; gas numeric; refused boolean := false;
        prev text := current_setting('request.jwt.claims', true);
BEGIN
  INSERT INTO public.bixgo_driver_licenses(user_id, full_name, phone, vehicle_type, vehicle_model, plate, city, status, trial_gas_bix)
    VALUES (d, 'Trial check', '0', 'moto', 'x', 'X', 'mataram', 'pending', 999);
  SELECT trial_gas_bix INTO g FROM public.bixgo_driver_licenses WHERE user_id = d;
  IF g <> 0 THEN RAISE EXCEPTION 'trial check: pending application holds % coupon', g; END IF;
  UPDATE public.bixgo_driver_licenses SET status = 'approved', online = true WHERE user_id = d;
  SELECT trial_gas_bix, trial_gas_at INTO g, t FROM public.bixgo_driver_licenses WHERE user_id = d;
  IF g <> 10 OR t IS NULL THEN RAISE EXCEPTION 'trial check: approval granted %', g; END IF;
  UPDATE public.bixgo_driver_licenses SET status = 'suspended', online = false WHERE user_id = d;
  UPDATE public.bixgo_driver_licenses SET status = 'approved', online = true, trial_gas_bix = 500 WHERE user_id = d;
  SELECT trial_gas_bix INTO g FROM public.bixgo_driver_licenses WHERE user_id = d;
  IF g <> 10 THEN RAISE EXCEPTION 'trial check: re-approval changed coupon to %', g; END IF;

  INSERT INTO public.bixgo_dispatch_positions(user_id, lat, lng, accuracy, updated_at) VALUES (d, -8.58, 116.11, 10, now());
  INSERT INTO public.bixgo_bookings(user_id, city, service, vehicle, pickup, dropoff, km, total_idr, pay_method, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng)
    VALUES (r, 'mataram', 'ride', 'BIX Moto', 'a', 'b', 5, 160000, 'Cash', -8.58, 116.11, -8.6, 116.12) RETURNING id INTO bk;
  INSERT INTO public.bixgo_bookings(user_id, city, service, vehicle, pickup, dropoff, km, total_idr, pay_method, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng)
    VALUES (r, 'mataram', 'ride', 'BIX Moto', 'a', 'b', 5, 9000000, 'Cash', -8.58, 116.11, -8.6, 116.12) RETURNING id INTO bk2;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', d::text, 'role', 'authenticated')::text, true);

  res := public.bixgo_driver_accept(bk);
  gas := (res->>'gas_bix')::numeric;
  IF gas <= 0 OR gas > 10 OR (res->>'gas_trial_bix')::numeric <> gas THEN RAISE EXCEPTION 'trial check: accept gave %', res; END IF;
  IF public.bixgo_trial_gas_left(d) <> 10 - gas THEN RAISE EXCEPTION 'trial check: left % after gas %', public.bixgo_trial_gas_left(d), gas; END IF;
  IF public.bix_bixgo_bix_delta(d) <> 0 THEN RAISE EXCEPTION 'trial check: coupon trip moved % real BIX', public.bix_bixgo_bix_delta(d); END IF;

  BEGIN PERFORM public.bixgo_driver_accept(bk2);
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'Top up%' THEN refused := true; ELSE RAISE; END IF; END;
  IF NOT refused THEN RAISE EXCEPTION 'trial check: order above coupon was accepted without BIX'; END IF;

  PERFORM public.bixgo_driver_advance(bk, 'in_transit');
  PERFORM public.bixgo_driver_advance(bk, 'completed');
  IF (SELECT ref_driver_bix + ref_rider_bix FROM public.bixgo_bookings WHERE id = bk) <> 0 THEN RAISE EXCEPTION 'trial check: coupon fee paid a referral'; END IF;
  IF public.bix_bixgo_bix_delta(d) <> 0 OR public.bixgo_trial_gas_left(d) <> 10 - gas THEN RAISE EXCEPTION 'trial check: completion changed balances'; END IF;

  PERFORM set_config('request.jwt.claims', COALESCE(prev, ''), true);
  DELETE FROM public.bixgo_bookings WHERE id IN (bk, bk2);
  DELETE FROM public.bixgo_dispatch_positions WHERE user_id = d;
  DELETE FROM public.bixgo_driver_licenses WHERE user_id = d;
END $$;