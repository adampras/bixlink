CREATE OR REPLACE FUNCTION public.bix_sovereign_ref(p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT public.bix_growth_excluded(r.user_id)
  FROM public.referral_codes r
  WHERE upper(r.code) = upper(trim(COALESCE(p_code, '')))
  LIMIT 1
$$;
COMMENT ON FUNCTION public.bix_sovereign_ref(text) IS 'Presentation only: true when the referral code belongs to the Owner 1 network, false for the Owner 2 tree, NULL when unknown.';
REVOKE ALL ON FUNCTION public.bix_sovereign_ref(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bix_sovereign_ref(text) TO anon, authenticated, service_role;

DO $$
DECLARE o2 text; o1 text;
BEGIN
  SELECT code INTO o2 FROM public.referral_codes WHERE user_id = 'd247372c-9970-4068-a872-85ff24270cbb';
  IF o2 IS NOT NULL AND public.bix_sovereign_ref(o2) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Owner 2 code must not see the sovereign look'; END IF;
  IF o2 IS NOT NULL AND public.bix_sovereign_ref('  ' || lower(o2) || ' ') IS DISTINCT FROM false THEN RAISE EXCEPTION 'code match must ignore case and spaces'; END IF;
  IF public.bix_sovereign_ref('BIX-000000-NOPE') IS NOT NULL THEN RAISE EXCEPTION 'unknown code must be NULL'; END IF;
  SELECT r.code INTO o1 FROM public.referral_codes r WHERE r.referred_by IS NULL AND r.user_id <> 'd247372c-9970-4068-a872-85ff24270cbb' LIMIT 1;
  IF o1 IS NOT NULL AND public.bix_sovereign_ref(o1) IS DISTINCT FROM true THEN RAISE EXCEPTION 'a root code outside the Owner 2 tree must see the sovereign look'; END IF;
END $$;