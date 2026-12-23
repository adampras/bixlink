CREATE TABLE public.bix_owner1_look_ids (
  user_id uuid PRIMARY KEY,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bix_owner1_look_ids ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bix_owner1_look_ids FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bix_owner1_look_ids TO service_role;

CREATE OR REPLACE FUNCTION public.bix_owner1_look(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH RECURSIVE ancestors AS (
    SELECT p_user AS uid, ARRAY[p_user] AS path
    UNION ALL
    SELECT r.referred_by, a.path || r.referred_by
    FROM ancestors a JOIN public.referral_codes r ON r.user_id = a.uid
    WHERE r.referred_by IS NOT NULL AND NOT r.referred_by = ANY(a.path)
  )
  SELECT p_user IS NOT NULL AND EXISTS (SELECT 1 FROM ancestors a JOIN public.bix_owner1_look_ids l ON l.user_id = a.uid)
$$;
REVOKE ALL ON FUNCTION public.bix_owner1_look(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_owner1_look(uuid) TO service_role;

INSERT INTO public.bix_owner1_look_ids (user_id, note)
SELECT user_id, code FROM public.referral_codes WHERE upper(code) IN ('BIX-945521','BIX-623580');

CREATE OR REPLACE FUNCTION public.bix_design_access()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c jsonb := public.bix_design_cfg(); u uuid := auth.uid(); o2 boolean; wl boolean := false; nextgen boolean := false; ch boolean := COALESCE((c->>'chrono')::boolean,false); card text := COALESCE(c->>'card','obsidian');
BEGIN
  IF u IS NULL THEN RETURN jsonb_build_object('next_gen', c->>'mode'='public', 'owner2', false, 'chrono', false, 'locked','[]'::jsonb); END IF;
  IF public.bix_is_owner1() THEN RETURN jsonb_build_object('next_gen', c->>'mode'<>'off', 'owner2', false, 'owner1', true, 'chrono', ch AND c->>'mode'<>'off', 'card', card, 'locked','[]'::jsonb); END IF;
  wl := public.bix_design_in_scope(u);
  o2 := public.bix_growth_excluded(u);
  IF public.bix_owner1_look(u) THEN wl := true; o2 := false; END IF;
  IF o2 AND NOT wl THEN
    nextgen := c->>'mode'<>'off' AND COALESCE((c->>'owner2_design')::boolean,false);
    RETURN jsonb_build_object('next_gen', nextgen, 'owner2', true, 'chrono', false, 'locked', COALESCE(c->'owner2_locked','[]'::jsonb));
  END IF;
  IF c->>'mode'='public' THEN nextgen := true; ELSIF c->>'mode'='scoped' THEN nextgen := wl; END IF;
  RETURN jsonb_build_object('next_gen', nextgen, 'owner2', o2, 'chrono', ch AND nextgen, 'card', CASE WHEN ch AND nextgen THEN card END, 'locked','[]'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.bix_package_open_for(p_user uuid, p_package text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT network_scope = 'all' FROM public.packages WHERE id = p_package), false)
      OR (p_user IS NOT NULL AND NOT public.bix_growth_excluded(p_user))
      OR COALESCE((SELECT owner2_open FROM public.bix_package_scope_control WHERE id = 1), false)
      OR public.bix_owner1_look(p_user)
$function$;

CREATE OR REPLACE FUNCTION public.bix_sovereign_ref(p_code text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT NOT public.bix_growth_excluded(r.user_id) OR public.bix_owner1_look(r.user_id)
  FROM public.referral_codes r
  WHERE upper(r.code) = upper(trim(COALESCE(p_code, '')))
  LIMIT 1
$function$;

DO $$
DECLARE a uuid; b uuid; k uuid; r jsonb;
BEGIN
  SELECT user_id INTO a FROM public.referral_codes WHERE upper(code)='BIX-945521';
  SELECT user_id INTO b FROM public.referral_codes WHERE upper(code)='BIX-623580';
  SELECT user_id INTO k FROM public.referral_codes WHERE upper(code)='BIX-421325';
  IF a IS NULL OR b IS NULL OR (SELECT count(*) FROM public.bix_owner1_look_ids) <> 2 THEN RAISE EXCEPTION 'look ids missing'; END IF;
  IF NOT public.bix_owner1_look(a) OR NOT public.bix_owner1_look(b) THEN RAISE EXCEPTION 'look not applied'; END IF;
  IF k IS NOT NULL AND public.bix_owner1_look(k) THEN RAISE EXCEPTION 'sponsor must stay outside'; END IF;
  IF NOT public.bix_package_open_for(b, 'STARTER') AND EXISTS (SELECT 1 FROM public.packages WHERE id='STARTER') THEN RAISE EXCEPTION 'package closed'; END IF;
  IF k IS NOT NULL AND EXISTS (SELECT 1 FROM public.packages WHERE id='STARTER') AND public.bix_package_open_for(k, 'STARTER') THEN RAISE EXCEPTION 'package leaked'; END IF;
  IF NOT public.bix_sovereign_ref('BIX-623580') THEN RAISE EXCEPTION 'sovereign ref closed'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role','authenticated')::text, true);
  r := public.bix_design_access();
  IF (r->>'owner2')::boolean OR NOT (r->>'next_gen')::boolean THEN RAISE EXCEPTION 'design access %', r; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
END $$;