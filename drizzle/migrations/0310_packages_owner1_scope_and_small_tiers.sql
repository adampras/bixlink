ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS network_scope text NOT NULL DEFAULT 'all' CHECK (network_scope IN ('all','owner1'));

CREATE TABLE IF NOT EXISTS public.bix_package_scope_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner2_open boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.bix_package_scope_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_package_scope_control(id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.bix_package_open_for(p_user uuid, p_package text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT network_scope = 'all' FROM public.packages WHERE id = p_package), false)
      OR (p_user IS NOT NULL AND NOT public.bix_growth_excluded(p_user))
      OR COALESCE((SELECT owner2_open FROM public.bix_package_scope_control WHERE id = 1), false)
$$;
REVOKE ALL ON FUNCTION public.bix_package_open_for(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_package_open_for(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_stake_package_open()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.packages WHERE id=NEW.package_id AND enabled AND NOT retired) THEN RAISE EXCEPTION 'Package is closed'; END IF;
  IF NOT public.bix_package_open_for(NEW.user_id, NEW.package_id) THEN RAISE EXCEPTION 'Paket ini belum dibuka untuk jaringan Anda'; END IF;
  RETURN NEW;
END $$;

ALTER POLICY "Member package read" ON public.packages
  USING ((auth.uid() IS NOT NULL) AND (public.is_bix_admin() OR (enabled AND public.bix_package_open_for(auth.uid(), id))));
ALTER POLICY "Package editor read" ON public.packages
  USING ((NOT retired) AND public.bix_can_manage_packages() AND public.bix_package_open_for(auth.uid(), id));

CREATE OR REPLACE FUNCTION public.bix_package_scope_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.bix_is_owner1() THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('open', owner2_open, 'updated_at', updated_at,
    'packages', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'price_usd', price_usd) ORDER BY price_usd) FROM public.packages WHERE network_scope='owner1' AND NOT retired), '[]'::jsonb))
    FROM public.bix_package_scope_control WHERE id = 1);
END $$;

CREATE OR REPLACE FUNCTION public.bix_package_scope_set(p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Hanya Admin 1'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF;
  UPDATE public.bix_package_scope_control SET owner2_open = p_open, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_package_scope_state();
END $$;
REVOKE ALL ON FUNCTION public.bix_package_scope_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bix_package_scope_set(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_package_scope_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_package_scope_set(boolean) TO authenticated;

INSERT INTO public.packages (id, price_usd, apy, lock_days, daily_profit_enabled, enabled, duration_apys, retired, network_scope)
SELECT v.id, v.price, s.apy, s.lock_days, s.daily_profit_enabled, true, s.duration_apys, false, 'owner1'
FROM (VALUES ('STARTER', 5::numeric, 'SEED'), ('SCOUT', 50, 'SPARK'), ('VOYAGER', 200, 'EXPLORER')) v(id, price, src)
JOIN public.packages s ON s.id = v.src
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE v_o2 uuid; v_o1 uuid;
BEGIN
  IF (SELECT count(*) FROM public.packages WHERE network_scope='owner1') <> 3 THEN RAISE EXCEPTION 'self-check: packages'; END IF;
  SELECT user_id INTO v_o2 FROM public.profiles WHERE public.bix_growth_excluded(user_id) LIMIT 1;
  SELECT user_id INTO v_o1 FROM public.profiles WHERE NOT public.bix_growth_excluded(user_id) LIMIT 1;
  IF v_o2 IS NOT NULL AND public.bix_package_open_for(v_o2,'SCOUT') THEN RAISE EXCEPTION 'self-check: o2 closed'; END IF;
  IF v_o2 IS NOT NULL AND NOT public.bix_package_open_for(v_o2,'SEED') THEN RAISE EXCEPTION 'self-check: o2 old'; END IF;
  IF v_o1 IS NOT NULL AND NOT public.bix_package_open_for(v_o1,'SCOUT') THEN RAISE EXCEPTION 'self-check: o1'; END IF;
END $$;