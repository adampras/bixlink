CREATE TABLE public.bix_network_design_control (id integer PRIMARY KEY CHECK(id=1), owner2_open boolean NOT NULL DEFAULT false);
GRANT SELECT ON public.bix_network_design_control TO authenticated;
GRANT ALL ON public.bix_network_design_control TO service_role;
ALTER TABLE public.bix_network_design_control ENABLE ROW LEVEL SECURITY;
CREATE POLICY network_design_owner_read ON public.bix_network_design_control FOR SELECT TO authenticated USING(public.bix_is_owner1());
INSERT INTO public.bix_network_design_control(id) VALUES(1);
CREATE FUNCTION public.bix_network_design_state() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ BEGIN IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF; RETURN (SELECT jsonb_build_object('owner2_open',owner2_open) FROM public.bix_network_design_control WHERE id=1); END $$;
CREATE FUNCTION public.bix_network_design_set(p_open boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF; IF p_open IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF; UPDATE public.bix_network_design_control SET owner2_open=p_open WHERE id=1; RETURN public.bix_network_design_state(); END $$;
CREATE FUNCTION public.bix_network_design() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ DECLARE v_show boolean; v_nodes jsonb; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
v_show := NOT public.bix_growth_excluded(auth.uid()) OR COALESCE((SELECT owner2_open FROM public.bix_network_design_control WHERE id=1),false);
IF NOT v_show THEN RETURN jsonb_build_object('show',false,'nodes','[]'::jsonb); END IF;
WITH allowed AS MATERIALIZED (SELECT user_id FROM public.bix_referral_tree_metrics()), stakes_summary AS (SELECT s.user_id, SUM(s.amount_usd) FILTER(WHERE NOT s.funded_vusdt) AS real_usd, SUM(s.amount_usd) FILTER(WHERE s.funded_vusdt) AS milestone_usd FROM public.stakes s JOIN allowed a ON a.user_id=s.user_id WHERE s.status='active' GROUP BY s.user_id), ranks AS (SELECT r.user_id, MAX(r.level) AS vip FROM public.bix_vip_rewards r JOIN allowed a ON a.user_id=r.user_id WHERE r.status='approved' AND r.revoked_at IS NULL GROUP BY r.user_id)
SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id',a.user_id,'real_usd',COALESCE(s.real_usd,0),'milestone_usd',COALESCE(s.milestone_usd,0),'loan',EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=a.user_id AND l.status='approved' AND l.support_kind='loan'),'vip',COALESCE(r.vip,0))), '[]'::jsonb) INTO v_nodes FROM allowed a LEFT JOIN stakes_summary s ON s.user_id=a.user_id LEFT JOIN ranks r ON r.user_id=a.user_id;
RETURN jsonb_build_object('show',v_show,'nodes',v_nodes); END $$;
REVOKE ALL ON FUNCTION public.bix_network_design_state(), public.bix_network_design_set(boolean), public.bix_network_design() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_network_design_state(), public.bix_network_design_set(boolean), public.bix_network_design() TO authenticated;