CREATE OR REPLACE FUNCTION public.bix_network_bonus_can_release(p_user uuid,p_member uuid,p_stake uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE l record;
BEGIN
 IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN true; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id=p_user;
 IF FOUND THEN
  IF l.owner_access='closed' THEN RETURN false; END IF;
  IF l.status='approved' THEN
   IF COALESCE((public.bix_leader_status(p_user)->>'qualified')::boolean,false) THEN RETURN true; END IF;
   RETURN public.bix_active_bonus_access(p_user) AND public.bix_active_bonus_real_source(p_member,p_stake);
  END IF;
  IF l.virtual_usd>0 THEN RETURN false; END IF;
 END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $$;
REVOKE ALL ON FUNCTION public.bix_network_bonus_can_release(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
COMMENT ON FUNCTION public.bix_network_bonus_can_release(uuid,uuid,uuid) IS 'Shared bonus insert/release gate: a recipient deposit never qualifies unqualified sponsored-source bonuses. Existing qualification and owner exceptions preserved.';
CREATE OR REPLACE FUNCTION public.bix_hold_network_bonus()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.bix_network_bonus_can_release(NEW.user_id,NEW.member_id,NEW.source_stake_id) THEN RETURN NEW; END IF;
 INSERT INTO public.bix_pending_network_bonuses(id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
 VALUES(NEW.id,NEW.user_id,NEW.member_id,NEW.source_stake_id,NEW.kind,NEW.level,NEW.bonus_date,NEW.base_usd,NEW.rate_pct,NEW.total_usd,NEW.usdt_amount,NEW.bix_amount,NEW.bix_price_usd,COALESCE(NEW.created_at,now())) ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.bix_release_pending_bonuses(p_user uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('bonus-release'||p_user::text));
 WITH eligible AS MATERIALIZED (
  SELECT b.* FROM public.bix_pending_network_bonuses b
  WHERE b.user_id=p_user AND public.bix_network_bonus_can_release(b.user_id,b.member_id,b.source_stake_id) FOR UPDATE
 ), inserted AS (
  INSERT INTO public.bix_usdt_network_bonuses(id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
  SELECT id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at FROM eligible
  ON CONFLICT DO NOTHING RETURNING id
 )
 DELETE FROM public.bix_pending_network_bonuses b USING inserted i WHERE b.id=i.id;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.bix_release_pending_bonuses(uuid) FROM PUBLIC,anon,authenticated;