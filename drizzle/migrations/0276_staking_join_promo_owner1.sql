CREATE TABLE public.bix_stake_promo_config (
 id boolean PRIMARY KEY DEFAULT true CHECK (id), enabled boolean NOT NULL DEFAULT false,
 amounts jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT ON public.bix_stake_promo_config TO authenticated;
GRANT ALL ON public.bix_stake_promo_config TO service_role;
ALTER TABLE public.bix_stake_promo_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY stake_promo_owner_read ON public.bix_stake_promo_config FOR SELECT TO authenticated USING ((SELECT public.bix_is_owner1()));
INSERT INTO public.bix_stake_promo_config(id) VALUES(true);
CREATE TABLE public.bix_stake_promo_rewards (
 stake_id uuid PRIMARY KEY REFERENCES public.stakes(id), user_id uuid NOT NULL, package_id text NOT NULL,
 amount_bix numeric(20,6) NOT NULL CHECK(amount_bix > 0), allocation_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT ON public.bix_stake_promo_rewards TO authenticated;
GRANT ALL ON public.bix_stake_promo_rewards TO service_role;
ALTER TABLE public.bix_stake_promo_rewards ENABLE ROW LEVEL SECURITY;
CREATE POLICY stake_promo_reward_read ON public.bix_stake_promo_rewards FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()) OR (SELECT public.bix_is_owner1()));
CREATE INDEX stake_promo_reward_user ON public.bix_stake_promo_rewards(user_id,created_at DESC);
CREATE FUNCTION public.bix_stake_promo_eligible(p_enabled boolean,p_owner2 boolean,p_assistance boolean,p_clone boolean,p_verified boolean,p_active boolean) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT COALESCE(p_enabled AND NOT p_owner2 AND NOT p_assistance AND NOT p_clone AND p_verified AND p_active,false) $$;
CREATE FUNCTION public.bix_stake_promo_admin() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.bix_stake_promo_config%ROWTYPE; ps jsonb;
BEGIN
 IF NOT COALESCE(public.bix_is_owner1(),false) THEN RAISE EXCEPTION 'Hanya Admin 1'; END IF;
 SELECT * INTO c FROM public.bix_stake_promo_config WHERE id;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',p.id,'price',p.price_usd,'enabled',p.enabled,'bix',COALESCE((c.amounts->>p.id)::numeric,0)) ORDER BY p.price_usd,p.id),'[]'::jsonb) INTO ps FROM public.packages p WHERE NOT p.retired;
 RETURN jsonb_build_object('enabled',c.enabled,'amounts',c.amounts,'packages',ps,'updatedAt',c.updated_at);
END $$;
CREATE FUNCTION public.bix_stake_promo_save(p_enabled boolean,p_amounts jsonb,p_expected timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.bix_stake_promo_config%ROWTYPE; k text; val jsonb; n numeric; cleaned jsonb := '{}'::jsonb;
BEGIN
 IF NOT COALESCE(public.bix_is_owner1(),false) THEN RAISE EXCEPTION 'Hanya Admin 1'; END IF;
 IF p_enabled IS NULL OR jsonb_typeof(p_amounts) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Pengaturan promo tidak valid'; END IF;
 SELECT * INTO c FROM public.bix_stake_promo_config WHERE id FOR UPDATE;
 IF p_expected IS DISTINCT FROM c.updated_at THEN RAISE EXCEPTION 'Pengaturan berubah; muat ulang sebelum menyimpan'; END IF;
 FOR k,val IN SELECT * FROM jsonb_each(p_amounts) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.packages WHERE id=k AND NOT retired) OR jsonb_typeof(val)<>'number' THEN RAISE EXCEPTION 'Nilai paket tidak valid: %',k; END IF;
  n := val::text::numeric;
  IF n<0 OR n<>round(n,6) OR n>=100000000000000 THEN RAISE EXCEPTION 'Hadiah BIX harus non-negatif, maksimal 6 desimal'; END IF;
  cleaned:=cleaned||jsonb_build_object(k,n);
 END LOOP;
 IF p_enabled AND NOT EXISTS(SELECT 1 FROM public.packages p WHERE p.enabled AND NOT p.retired AND COALESCE((cleaned->>p.id)::numeric,0)>0) THEN RAISE EXCEPTION 'Isi hadiah minimal satu paket sebelum membuka promo'; END IF;
 UPDATE public.bix_stake_promo_config SET enabled=p_enabled,amounts=cleaned,updated_at=clock_timestamp() WHERE id;
 RETURN public.bix_stake_promo_admin();
END $$;
CREATE FUNCTION public.bix_stake_promo_me() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.bix_growth_excluded(auth.uid()) THEN RETURN jsonb_build_object('enabled',false,'amounts','{}'::jsonb); END IF;
 RETURN (SELECT jsonb_build_object('enabled',enabled,'amounts',CASE WHEN enabled THEN amounts ELSE '{}'::jsonb END) FROM public.bix_stake_promo_config WHERE id);
END $$;
CREATE FUNCTION public.bix_stake_promo_trg() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.bix_stake_promo_config%ROWTYPE; reward numeric; inserted uuid; aid uuid; verified boolean;
BEGIN
 IF NEW.status<>'active' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN IF OLD.status='active' THEN RETURN NEW; END IF; END IF;
 SELECT * INTO c FROM public.bix_stake_promo_config WHERE id FOR SHARE;
 IF NEW.created_at<c.created_at THEN RETURN NEW; END IF;
 SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=NEW.user_id AND email_confirmed_at IS NOT NULL) INTO verified;
 IF NOT public.bix_stake_promo_eligible(c.enabled,public.bix_growth_excluded(NEW.user_id),NEW.funded_vusdt,EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=NEW.user_id),verified,NEW.status='active') THEN RETURN NEW; END IF;
 reward:=COALESCE((c.amounts->>NEW.package_id)::numeric,0);
 IF reward<=0 THEN RETURN NEW; END IF;
 INSERT INTO public.bix_stake_promo_rewards(stake_id,user_id,package_id,amount_bix) VALUES(NEW.id,NEW.user_id,NEW.package_id,reward) ON CONFLICT(stake_id) DO NOTHING RETURNING stake_id INTO inserted;
 IF inserted IS NULL THEN RETURN NEW; END IF;
 INSERT INTO public.bix_allocations(user_id,amount_bix,note,created_by) VALUES(NEW.user_id,reward,'Promo staking '||NEW.package_id||' · '||NEW.id::text,NEW.user_id) RETURNING id INTO aid;
 UPDATE public.bix_stake_promo_rewards SET allocation_id=aid WHERE stake_id=NEW.id;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.bix_stake_tier_award(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN; END $$;
CREATE OR REPLACE FUNCTION public.bix_stake_tier_trg() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RETURN NEW; END $$;
COMMENT ON TABLE public.bix_stake_tier_bonus IS 'DEPRECATED: historical awards retained; replaced by bix_stake_promo_rewards';
COMMENT ON FUNCTION public.bix_stake_tier_award(uuid) IS 'DEPRECATED: no-op; old awards preserved, new rewards use staking join promo';
CREATE TRIGGER bix_stake_join_promo AFTER INSERT OR UPDATE OF status ON public.stakes FOR EACH ROW EXECUTE FUNCTION public.bix_stake_promo_trg();
REVOKE ALL ON FUNCTION public.bix_stake_promo_admin(),public.bix_stake_promo_save(boolean,jsonb,timestamptz),public.bix_stake_promo_me(),public.bix_stake_promo_eligible(boolean,boolean,boolean,boolean,boolean,boolean),public.bix_stake_promo_trg() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bix_stake_promo_admin(),public.bix_stake_promo_save(boolean,jsonb,timestamptz),public.bix_stake_promo_me() TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bix_stake_promo_eligible(boolean,boolean,boolean,boolean,boolean,boolean) TO service_role;