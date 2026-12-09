CREATE OR REPLACE FUNCTION public.bixgo_license_trial_gas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE amt numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN NEW.trial_gas_bix := 0; NEW.trial_gas_at := NULL;
  ELSE NEW.trial_gas_bix := OLD.trial_gas_bix; NEW.trial_gas_at := OLD.trial_gas_at; END IF;
  -- Approved legacy accounts with no grant are eligible too; the timestamp prevents repeat grants.
  IF NEW.status = 'approved' AND NEW.trial_gas_at IS NULL THEN
    SELECT NULLIF(value->>'trialGasBix','')::numeric INTO amt FROM public.app_settings WHERE key = 'bixgo';
    NEW.trial_gas_bix := LEAST(100, GREATEST(0, COALESCE(amt, 10)));
    NEW.trial_gas_at := now();
  END IF;
  RETURN NEW;
END $$;

UPDATE public.bixgo_driver_licenses SET status = 'approved'
WHERE status = 'approved' AND trial_gas_at IS NULL
AND user_id IN ('004e02dd-f38a-44d2-8e4d-cde4d7748776','30152dbe-71c5-4e20-9892-eea80e4d85da','34594c0b-5e22-476d-9428-79328040e34f','6fd1c04c-447b-4bb7-8398-5efb12bc6f40','91bdf2dd-2f01-4c42-b167-7373e4d821d0','aa258723-df2c-4f7d-85d0-3089e8eacb9b','bd386831-6bb3-461c-911f-b6638e9b0297','c8c4b0cf-4b0e-479c-88b9-f49916c0d038');

-- Regression: all eight approved legacy drivers receive exactly 10 BIX once.
DO $$
DECLARE n integer; before_grants jsonb; after_grants jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.bixgo_driver_licenses
  WHERE user_id IN ('004e02dd-f38a-44d2-8e4d-cde4d7748776','30152dbe-71c5-4e20-9892-eea80e4d85da','34594c0b-5e22-476d-9428-79328040e34f','6fd1c04c-447b-4bb7-8398-5efb12bc6f40','91bdf2dd-2f01-4c42-b167-7373e4d821d0','aa258723-df2c-4f7d-85d0-3089e8eacb9b','bd386831-6bb3-461c-911f-b6638e9b0297','c8c4b0cf-4b0e-479c-88b9-f49916c0d038')
  AND status = 'approved' AND trial_gas_bix = 10 AND trial_gas_at IS NOT NULL;
  IF n <> 8 THEN RAISE EXCEPTION 'Expected eight legacy approved drivers with 10 BIX coupons, got %', n; END IF;
  SELECT jsonb_agg(jsonb_build_array(user_id,trial_gas_bix,trial_gas_at) ORDER BY user_id) INTO before_grants FROM public.bixgo_driver_licenses;
  UPDATE public.bixgo_driver_licenses SET status = 'approved' WHERE status = 'approved';
  SELECT jsonb_agg(jsonb_build_array(user_id,trial_gas_bix,trial_gas_at) ORDER BY user_id) INTO after_grants FROM public.bixgo_driver_licenses;
  IF before_grants IS DISTINCT FROM after_grants THEN RAISE EXCEPTION 'Repeat approval changed existing gas coupons'; END IF;
END $$;