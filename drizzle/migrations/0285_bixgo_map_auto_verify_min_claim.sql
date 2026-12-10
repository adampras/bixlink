ALTER TABLE public.bixgo_map_config
  ADD COLUMN auto_approve boolean NOT NULL DEFAULT true,
  ADD COLUMN min_claim_bix numeric(18,6) NOT NULL DEFAULT 100 CHECK (min_claim_bix BETWEEN 0 AND 100000);

CREATE OR REPLACE FUNCTION public.bixgo_map_settings() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
SELECT coalesce((SELECT to_jsonb(c) FROM public.bixgo_map_config c WHERE id),'{"enabled":false,"reward_bix":0,"daily_limit":5,"budget_bix":0,"auto_approve":true,"min_claim_bix":100}'::jsonb) $function$;

CREATE FUNCTION public.bixgo_map_save(p_enabled boolean, p_reward numeric, p_limit integer, p_budget numeric, p_auto boolean, p_min numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ BEGIN
IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
IF p_enabled IS NULL OR p_reward IS NULL OR p_budget IS NULL OR p_limit IS NULL OR p_auto IS NULL OR p_min IS NULL OR p_reward::text IN ('NaN','Infinity','-Infinity') OR p_budget::text IN ('NaN','Infinity','-Infinity') OR p_min::text IN ('NaN','Infinity','-Infinity') OR p_reward<0 OR p_reward>1000 OR p_budget<0 OR p_budget>1000000 OR p_limit<1 OR p_limit>20 OR p_min<0 OR p_min>100000 THEN RAISE EXCEPTION 'Invalid map settings'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix_mining_marketing_pool'));
IF p_budget < coalesce((SELECT sum(reward_bix) FROM public.bixgo_map_points WHERE status IN ('approved','archived')),0) THEN RAISE EXCEPTION 'Budget is below reserved rewards'; END IF;
IF p_enabled AND p_reward>0 AND p_budget<p_reward THEN RAISE EXCEPTION 'Set a reward budget first'; END IF;
INSERT INTO public.bixgo_map_config(id,enabled,reward_bix,daily_limit,budget_bix,auto_approve,min_claim_bix) VALUES(true,p_enabled,p_reward,p_limit,p_budget,p_auto,p_min) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,reward_bix=excluded.reward_bix,daily_limit=excluded.daily_limit,budget_bix=excluded.budget_bix,auto_approve=excluded.auto_approve,min_claim_bix=excluded.min_claim_bix;
RETURN public.bixgo_map_settings(); END $function$;
REVOKE ALL ON FUNCTION public.bixgo_map_save(boolean,numeric,integer,numeric,boolean,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bixgo_map_save(boolean,numeric,integer,numeric,boolean,numeric) TO authenticated, service_role;
COMMENT ON FUNCTION public.bixgo_map_save(boolean,numeric,integer,numeric) IS 'DEPRECATED: use the six-argument bixgo_map_save, which also stores auto_approve and min_claim_bix.';

CREATE OR REPLACE FUNCTION public.bixgo_map_submit(p_name text, p_category text, p_lat double precision, p_lng double precision, p_detail text, p_note text, p_photo text, p_public boolean)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE cfg jsonb; point_id uuid; auto boolean; reward numeric; used numeric; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid') OR EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Verify your real email first'; END IF;
cfg:=public.bixgo_map_settings(); IF NOT (cfg->>'enabled')::boolean THEN RAISE EXCEPTION 'Community mapping is closed'; END IF;
IF p_name IS NULL OR length(trim(p_name))<3 OR length(trim(p_name))>100 OR p_category IS NULL OR p_category NOT IN ('entrance','motor_lane','home','store','public','food','mall') OR p_lat IS NULL OR p_lng IS NULL OR p_lat::text IN ('NaN','Infinity','-Infinity') OR p_lng::text IN ('NaN','Infinity','-Infinity') OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 OR length(coalesce(p_detail,''))>200 OR length(coalesce(p_note,''))>120 OR p_public IS NULL THEN RAISE EXCEPTION 'Invalid location details'; END IF;
IF nullif(p_photo,'') IS NOT NULL AND (split_part(p_photo,'/',1)<>auth.uid()::text OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='bixgo-map' AND name=p_photo)) THEN RAISE EXCEPTION 'Invalid location photo'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bixgo_map_submit'));
IF (SELECT count(*) FROM public.bixgo_map_points WHERE user_id=auth.uid() AND (created_at AT TIME ZONE 'UTC')::date=(now() AT TIME ZONE 'UTC')::date)>=(cfg->>'daily_limit')::integer THEN RAISE EXCEPTION 'Daily contribution limit reached'; END IF;
IF EXISTS(SELECT 1 FROM public.bixgo_map_points WHERE status IN ('pending','approved') AND lower(trim(name))=lower(trim(p_name)) AND abs(lat-p_lat)<0.0003 AND abs(lng-p_lng)<0.0003) THEN RAISE EXCEPTION 'A similar point already exists nearby'; END IF;
IF EXISTS(SELECT 1 FROM public.bixgo_map_points WHERE user_id=auth.uid() AND status IN ('pending','approved') AND abs(lat-p_lat)<0.0001 AND abs(lng-p_lng)<0.0001) THEN RAISE EXCEPTION 'You already mapped this spot'; END IF;
reward:=(cfg->>'reward_bix')::numeric; auto:=coalesce((cfg->>'auto_approve')::boolean,false);
IF auto THEN
  PERFORM pg_advisory_xact_lock(hashtext('bix_mining_marketing_pool'));
  SELECT coalesce(sum(reward_bix),0) INTO used FROM public.bixgo_map_points WHERE status IN ('approved','archived');
  IF used+reward>(cfg->>'budget_bix')::numeric OR public.bixgo_map_pool_used()+reward>1000000 THEN auto:=false; END IF;
END IF;
INSERT INTO public.bixgo_map_points(user_id,name,category,lat,lng,detail,driver_note,photo_path,is_public,reward_bix,status,review_note,reviewed_at)
VALUES(auth.uid(),trim(p_name),p_category,p_lat,p_lng,coalesce(p_detail,''),coalesce(p_note,''),nullif(p_photo,''),p_public,reward,CASE WHEN auto THEN 'approved' ELSE 'pending' END,CASE WHEN auto THEN 'Auto-verified' ELSE '' END,CASE WHEN auto THEN now() END) RETURNING id INTO point_id; RETURN point_id; END $function$;

CREATE OR REPLACE FUNCTION public.bixgo_map_review(p_id uuid, p_action text, p_note text DEFAULT ''::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE r public.bixgo_map_points; cfg jsonb; used numeric; BEGIN
IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
IF p_action IS NULL OR p_action NOT IN ('approved','rejected','archived') OR length(coalesce(p_note,''))>240 THEN RAISE EXCEPTION 'Invalid review'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix_mining_marketing_pool')); SELECT * INTO r FROM public.bixgo_map_points WHERE id=p_id FOR UPDATE;
IF r.id IS NULL THEN RAISE EXCEPTION 'Point not found'; END IF;
IF r.status=p_action THEN RETURN to_jsonb(r); END IF;
IF p_action='archived' AND r.status<>'approved' OR p_action='approved' AND r.status<>'pending' OR p_action='rejected' AND NOT (r.status='pending' OR r.status='approved' AND r.claimed_at IS NULL) THEN RAISE EXCEPTION 'Point was already reviewed'; END IF;
IF p_action='approved' THEN
cfg:=public.bixgo_map_settings(); SELECT coalesce(sum(reward_bix),0) INTO used FROM public.bixgo_map_points WHERE status IN ('approved','archived');
IF used+r.reward_bix>(cfg->>'budget_bix')::numeric OR public.bixgo_map_pool_used()+r.reward_bix>1000000 THEN RAISE EXCEPTION 'Marketing reward budget exhausted'; END IF;
END IF;
UPDATE public.bixgo_map_points SET status=p_action,review_note=coalesce(p_note,''),reviewed_at=now(),reviewed_by=auth.uid() WHERE id=p_id RETURNING * INTO r; RETURN to_jsonb(r); END $function$;

CREATE OR REPLACE FUNCTION public.bixgo_map_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE total numeric:=0; alloc uuid; claim uuid; floor_bix numeric; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bixgo_map_claim:'||auth.uid()::text));
PERFORM 1 FROM public.bixgo_map_points WHERE user_id=auth.uid() AND status IN ('approved','archived') AND claimed_at IS NULL FOR UPDATE;
SELECT coalesce(sum(reward_bix),0) INTO total FROM public.bixgo_map_points WHERE user_id=auth.uid() AND status IN ('approved','archived') AND claimed_at IS NULL;
IF total<=0 THEN RETURN jsonb_build_object('claimed',0); END IF;
floor_bix:=coalesce((public.bixgo_map_settings()->>'min_claim_bix')::numeric,100);
IF total<floor_bix THEN RAISE EXCEPTION 'Minimum transfer is % BIX', trim_scale(floor_bix); END IF;
INSERT INTO public.bix_allocations(user_id,amount_bix,note,created_by) VALUES(auth.uid(),total,'Marketing & Community: BIXGO map rewards',auth.uid()) RETURNING id INTO alloc;
INSERT INTO public.bixgo_map_claims(user_id,amount_bix,allocation_id) VALUES(auth.uid(),total,alloc) RETURNING id INTO claim;
UPDATE public.bixgo_map_points SET claimed_at=now(),claim_id=claim WHERE user_id=auth.uid() AND status IN ('approved','archived') AND claimed_at IS NULL;
RETURN jsonb_build_object('claimed',total); END $function$;

-- Rule check: runs inside a sub-transaction that is always rolled back, so no row, setting or balance changes.
DO $$
DECLARE owner_id uuid; member_id uuid; a uuid; b uuid; c uuid; d uuid; e uuid; result jsonb; failed boolean; before_balance numeric; after_balance numeric; tag text:=substr(gen_random_uuid()::text,1,8);
BEGIN
 BEGIN
  SELECT u.id INTO owner_id FROM auth.users u WHERE lower(email)='bixdevpras@gmail.com';
  SELECT u.id INTO member_id FROM auth.users u WHERE email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid' AND id<>owner_id AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=u.id) AND NOT EXISTS(SELECT 1 FROM public.bixgo_map_points p WHERE p.user_id=u.id) ORDER BY created_at LIMIT 1;
  IF owner_id IS NULL OR member_id IS NULL THEN RAISE EXCEPTION 'Verified owner and member fixtures required'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.bixgo_map_save(true,2,20,500000,true,5);
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  failed:=false; BEGIN PERFORM public.bixgo_map_save(true,1000,20,1000000,true,0); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: non-owner settings access'; END IF;
  a:=public.bixgo_map_submit('Map Rule A '||tag,'entrance',0,0,'Test','Gate','',true);
  IF (SELECT status FROM public.bixgo_map_points WHERE id=a)<>'approved' THEN RAISE EXCEPTION 'FAIL: point not verified on submit'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.bixgo_map_search('Map Rule A '||tag,NULL,NULL) WHERE id=a) THEN RAISE EXCEPTION 'FAIL: verified point missing from search'; END IF;
  failed:=false; BEGIN PERFORM public.bixgo_map_submit('Map Rule Same Spot '||tag,'store',0.00001,0.00001,'','','',false); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: same spot mapped twice'; END IF;
  failed:=false; BEGIN PERFORM public.bixgo_map_claim(); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: transfer below minimum allowed'; END IF;
  b:=public.bixgo_map_submit('Map Rule B '||tag,'entrance',0.001,0.001,'Test','Gate','',false);
  c:=public.bixgo_map_submit('Map Rule C '||tag,'entrance',0.002,0.002,'Test','Gate','',false);
  SELECT bix_balance INTO before_balance FROM public.bix_asset_balances(member_id);
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>6 THEN RAISE EXCEPTION 'FAIL: expected 6 BIX transfer, got %', result; END IF;
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: repeated transfer credited'; END IF;
  SELECT bix_balance INTO after_balance FROM public.bix_asset_balances(member_id);
  IF after_balance-before_balance<>6 THEN RAISE EXCEPTION 'FAIL: wallet credit delta %', after_balance-before_balance; END IF;
  e:=public.bixgo_map_submit('Map Rule E '||tag,'entrance',0.004,0.004,'Test','Gate','',false);
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.bixgo_map_review(e,'rejected','Fake point');
  failed:=false; BEGIN PERFORM public.bixgo_map_review(a,'rejected','Already paid'); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: paid point rejected'; END IF;
  PERFORM public.bixgo_map_save(true,2,20,500000,false,5);
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: rejected reward transferred'; END IF;
  d:=public.bixgo_map_submit('Map Rule D '||tag,'entrance',0.003,0.003,'Test','Gate','',false);
  IF (SELECT status FROM public.bixgo_map_points WHERE id=d)<>'pending' THEN RAISE EXCEPTION 'FAIL: manual review switch ignored'; END IF;
  RAISE EXCEPTION 'MAP_RULE_ROLLBACK';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MAP_RULE_ROLLBACK' THEN RAISE; END IF; END;
END $$;