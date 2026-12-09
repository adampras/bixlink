DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.bixgo_map_points'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%category%' LOOP
    EXECUTE format('ALTER TABLE public.bixgo_map_points DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE public.bixgo_map_points ADD CONSTRAINT bixgo_map_points_category_check CHECK (category IN ('entrance','motor_lane','home','store','public','food','mall'));

CREATE OR REPLACE FUNCTION public.bixgo_map_submit(p_name text, p_category text, p_lat double precision, p_lng double precision, p_detail text, p_note text, p_photo text, p_public boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE cfg jsonb; point_id uuid; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid') OR EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Verify your real email first'; END IF;
cfg:=public.bixgo_map_settings(); IF NOT (cfg->>'enabled')::boolean THEN RAISE EXCEPTION 'Community mapping is closed'; END IF;
IF p_name IS NULL OR length(trim(p_name))<3 OR length(trim(p_name))>100 OR p_category IS NULL OR p_category NOT IN ('entrance','motor_lane','home','store','public','food','mall') OR p_lat IS NULL OR p_lng IS NULL OR p_lat::text IN ('NaN','Infinity','-Infinity') OR p_lng::text IN ('NaN','Infinity','-Infinity') OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 OR length(coalesce(p_detail,''))>200 OR length(coalesce(p_note,''))>120 OR p_public IS NULL THEN RAISE EXCEPTION 'Invalid location details'; END IF;
IF nullif(p_photo,'') IS NOT NULL AND (split_part(p_photo,'/',1)<>auth.uid()::text OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='bixgo-map' AND name=p_photo)) THEN RAISE EXCEPTION 'Invalid location photo'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bixgo_map_submit')); 
IF (SELECT count(*) FROM public.bixgo_map_points WHERE user_id=auth.uid() AND (created_at AT TIME ZONE 'UTC')::date=(now() AT TIME ZONE 'UTC')::date)>=(cfg->>'daily_limit')::integer THEN RAISE EXCEPTION 'Daily contribution limit reached'; END IF;
IF EXISTS(SELECT 1 FROM public.bixgo_map_points WHERE status IN ('pending','approved') AND lower(trim(name))=lower(trim(p_name)) AND abs(lat-p_lat)<0.0003 AND abs(lng-p_lng)<0.0003) THEN RAISE EXCEPTION 'A similar point already exists nearby'; END IF;
INSERT INTO public.bixgo_map_points(user_id,name,category,lat,lng,detail,driver_note,photo_path,is_public,reward_bix) VALUES(auth.uid(),trim(p_name),p_category,p_lat,p_lng,coalesce(p_detail,''),coalesce(p_note,''),nullif(p_photo,''),p_public,(cfg->>'reward_bix')::numeric) RETURNING id INTO point_id; RETURN point_id; END $function$;