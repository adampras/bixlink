-- Only Admin 2 itself (with the Market permission) or Admin 1 may read or save the Admin 2 network market.
CREATE OR REPLACE FUNCTION public.bix_o2_market_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_o1 boolean; v_o2 boolean; r public.bix_market_o2%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  v_o1 := public.bix_is_owner1();
  v_o2 := NOT v_o1 AND auth.uid() = public.bix_owner2_id() AND public.bix_reviewer_can('market');
  IF NOT v_o1 AND NOT v_o2 THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.bix_market_o2 WHERE id = 1;
  RETURN jsonb_build_object('role', CASE WHEN v_o1 THEN 'owner1' ELSE 'owner2' END, 'price', r.price_usd, 'movement', r.movement, 'updated_at', r.updated_at);
END $f$;

CREATE OR REPLACE FUNCTION public.bix_o2_market_save(p_price numeric, p_movement jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE m jsonb := NULLIF(p_movement, 'null'::jsonb);
BEGIN
  IF auth.uid() IS NULL OR NOT (public.bix_is_owner1() OR (auth.uid() = public.bix_owner2_id() AND public.bix_reviewer_can('market'))) THEN RAISE EXCEPTION 'Akses Market Admin 2 diperlukan'; END IF;
  IF p_price IS NULL OR p_price <= 0 OR p_price > 1000000 THEN RAISE EXCEPTION 'Invalid reference price'; END IF;
  IF m IS NOT NULL THEN
    IF jsonb_typeof(m) <> 'object' OR jsonb_typeof(m->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(m->'lower') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'upper') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intervalSeconds') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'intensity') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'base') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'startedAt') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid movement'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(m) k WHERE k NOT IN ('enabled','lower','upper','intervalSeconds','intensity','bias','base','startedAt','pausedAt')) THEN RAISE EXCEPTION 'Invalid movement'; END IF;
    IF (m->>'lower')::numeric <= 0 OR (m->>'upper')::numeric > 1000000 OR (m->>'upper')::numeric <= (m->>'lower')::numeric OR (m->>'intervalSeconds')::numeric NOT BETWEEN 2 AND 300 OR (m->>'intensity')::numeric NOT BETWEEN 1 AND 100 OR COALESCE(m->>'bias','') NOT IN ('balanced','up','down') OR (m->>'base')::numeric NOT BETWEEN (m->>'lower')::numeric AND (m->>'upper')::numeric THEN RAISE EXCEPTION 'Invalid movement limits'; END IF;
  END IF;
  UPDATE public.bix_market_o2 SET price_usd = p_price, movement = m, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_o2_market_state();
END $f$;