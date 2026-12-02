CREATE OR REPLACE FUNCTION public.bix_edit_duration_package(p_id text, p_price numeric, p_apys jsonb, p_enabled boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE d integer; v numeric;
BEGIN
 IF NOT public.bix_can_manage_packages() THEN RAISE EXCEPTION 'Package editor access required'; END IF;
 IF p_price IS NULL OR p_price<=0 OR p_price>10000000 OR p_enabled IS NULL OR p_apys IS NULL OR jsonb_typeof(p_apys)<>'object' THEN RAISE EXCEPTION 'Invalid package values'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_apys))<>5 THEN RAISE EXCEPTION 'Five duration rates required'; END IF;
 FOREACH d IN ARRAY ARRAY[30,60,90,180,360] LOOP
  IF NOT (p_apys ? d::text) OR jsonb_typeof(p_apys->d::text)<>'number' THEN RAISE EXCEPTION 'Invalid duration rate'; END IF;
  v := (p_apys->>d::text)::numeric;
  -- 0 closes the duration for new staking; open durations run up to 1.2% per day (438 annual).
  IF v < 0 OR v > 438 + 0.001 THEN RAISE EXCEPTION 'Daily profit must be between 0%% and 1.2%% per day'; END IF;
 END LOOP;
 UPDATE public.packages SET price_usd=p_price,duration_apys=p_apys,enabled=p_enabled WHERE id=p_id AND NOT retired AND clone_of IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Package unavailable'; END IF;
END $function$;

-- A 0 rate means the duration is closed: refuse new stakes on it in every stake path.
-- The bodies are patched in place so the rest of each function stays byte-identical.
DO $mig$
DECLARE f record; v_def text; v_new text;
BEGIN
 FOR f IN SELECT * FROM (VALUES
   ('public.request_bix_duration_stake(text,integer)'::regprocedure, 'IF v_apy IS NULL THEN RAISE EXCEPTION ''Duration unavailable''; END IF;', 'IF v_apy IS NULL OR v_apy<=0 THEN RAISE EXCEPTION ''This duration is closed for new staking''; END IF;'),
   ('public.request_bix_duration_stake_mode(text,integer,text)'::regprocedure, 'IF v_apy IS NULL THEN RAISE EXCEPTION ''Duration unavailable''; END IF;', 'IF v_apy IS NULL OR v_apy<=0 THEN RAISE EXCEPTION ''This duration is closed for new staking''; END IF;'),
   ('public.bix_claim_conditional_leader(text,integer)'::regprocedure, 'IF p.id IS NULL OR v_apy IS NULL THEN RAISE EXCEPTION ''Loan duration unavailable''; END IF;', 'IF p.id IS NULL OR v_apy IS NULL OR v_apy<=0 THEN RAISE EXCEPTION ''Loan duration unavailable''; END IF;')
 ) AS t(fn, old_txt, new_txt) LOOP
  v_def := pg_get_functiondef(f.fn);
  v_new := replace(v_def, f.old_txt, f.new_txt);
  IF v_new = v_def THEN RAISE EXCEPTION 'Expected guard not found in %', f.fn; END IF;
  EXECUTE v_new;
 END LOOP;
END $mig$;