CREATE OR REPLACE FUNCTION public.bix_leader_set_access(p_user uuid, p_access text, p_note text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE n integer := 0;
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 IF p_access IS NULL OR p_access NOT IN ('normal','active_bonus','open','closed') THEN RAISE EXCEPTION 'Invalid access mode'; END IF;
 UPDATE public.bix_leaders SET owner_access=p_access,owner_access_note=left(COALESCE(p_note,''),200),owner_access_at=now() WHERE user_id=p_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sponsored account not found'; END IF;
 IF p_access='active_bonus' AND EXISTS(SELECT 1 FROM public.bix_leaders WHERE user_id=p_user AND status='approved') THEN
  WITH moved AS (
   DELETE FROM public.bix_pending_network_bonuses WHERE user_id=p_user AND public.bix_active_bonus_real_source(member_id,source_stake_id) RETURNING *
  )
  INSERT INTO public.bix_usdt_network_bonuses(user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
  SELECT user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at FROM moved ON CONFLICT DO NOTHING;
 ELSIF p_access='open' THEN
  n := public.bix_release_pending_bonuses(p_user);
 END IF;
 RETURN jsonb_build_object('user_id',p_user,'owner_access',p_access,'released',n);
END $function$;

SELECT public.bix_release_pending_bonuses('44549769-267b-4de6-b1a5-1f05b5d72b7d'::uuid);