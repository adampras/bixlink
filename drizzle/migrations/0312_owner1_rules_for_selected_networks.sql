CREATE OR REPLACE FUNCTION public.bix_growth_excluded(p_user uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH RECURSIVE ancestors AS (
    SELECT p_user AS uid, ARRAY[p_user] AS path
    UNION ALL
    SELECT r.referred_by, a.path || r.referred_by
    FROM ancestors a JOIN public.referral_codes r ON r.user_id = a.uid
    WHERE r.referred_by IS NOT NULL AND NOT r.referred_by = ANY(a.path)
  )
  SELECT EXISTS (SELECT 1 FROM ancestors a JOIN public.user_roles u ON u.user_id = a.uid
                 WHERE u.role = 'reviewer' AND u.user_id = 'd247372c-9970-4068-a872-85ff24270cbb'::uuid)
     AND NOT EXISTS (SELECT 1 FROM ancestors a JOIN public.bix_owner1_look_ids l ON l.user_id = a.uid)
$function$;

CREATE OR REPLACE FUNCTION public.bix_reviewer_downline(p_reviewer uuid)
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 WITH RECURSIVE tree(uid) AS (
   SELECT user_id FROM public.referral_codes
   WHERE referred_by = p_reviewer AND user_id <> p_reviewer
     AND NOT EXISTS (SELECT 1 FROM public.bix_owner1_look_ids l WHERE l.user_id = referral_codes.user_id)
   UNION
   SELECT r.user_id FROM public.referral_codes r JOIN tree t ON r.referred_by = t.uid
   WHERE r.user_id <> p_reviewer
     AND NOT EXISTS (SELECT 1 FROM public.bix_owner1_look_ids l WHERE l.user_id = r.user_id)
 ) SELECT uid FROM tree WHERE NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = uid)
$function$;

CREATE OR REPLACE FUNCTION public.bix_in_owner1_network()
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_cur uuid := auth.uid(); v_i int := 0;
BEGIN
  IF v_cur IS NULL THEN RETURN false; END IF;
  IF public.is_bix_admin() THEN RETURN true; END IF;
  WHILE v_cur IS NOT NULL AND v_i < 200 LOOP
    IF EXISTS (SELECT 1 FROM public.bix_owner1_look_ids WHERE user_id = v_cur) THEN RETURN true; END IF;
    IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_cur AND role = 'reviewer') THEN RETURN false; END IF;
    SELECT referred_by INTO v_cur FROM public.referral_codes WHERE user_id = v_cur;
    v_i := v_i + 1;
  END LOOP;
  RETURN true;
END $function$;

DO $$
DECLARE a uuid; b uuid; k uuid; o2 uuid := 'd247372c-9970-4068-a872-85ff24270cbb';
BEGIN
  SELECT user_id INTO a FROM public.referral_codes WHERE upper(code)='BIX-945521';
  SELECT user_id INTO b FROM public.referral_codes WHERE upper(code)='BIX-623580';
  SELECT user_id INTO k FROM public.referral_codes WHERE upper(code)='BIX-421325';
  IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'accounts missing'; END IF;
  IF public.bix_growth_excluded(a) OR public.bix_growth_excluded(b) THEN RAISE EXCEPTION 'still Admin 2 rules'; END IF;
  IF k IS NOT NULL AND NOT public.bix_growth_excluded(k) THEN RAISE EXCEPTION 'sponsor must stay Admin 2'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_reviewer_downline(o2) d WHERE d IN (a, b)) THEN RAISE EXCEPTION 'still in Admin 2 panel'; END IF;
  IF k IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bix_reviewer_downline(o2) d WHERE d = k) THEN RAISE EXCEPTION 'sponsor lost from Admin 2 panel'; END IF;
  IF public.bix_cap_enforced(b) IS TRUE AND NOT public.bix_cap_enforced(a) IS NOT DISTINCT FROM false THEN NULL; END IF;
END $$;