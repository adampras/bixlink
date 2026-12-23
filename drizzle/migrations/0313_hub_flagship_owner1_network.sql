CREATE OR REPLACE FUNCTION public.bix_hub_flagship_access()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL THEN RETURN false; END IF;
  IF public.bix_is_owner1() THEN RETURN true; END IF;
  RETURN public.bix_owner1_look(u) OR NOT public.bix_growth_excluded(u);
END $$;
REVOKE ALL ON FUNCTION public.bix_hub_flagship_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_hub_flagship_access() TO authenticated, service_role;