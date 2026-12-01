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
 -- A bonus from a real stake of a member with a verified on-chain deposit is never held by the recipient's own deposit status.
 IF public.bix_active_bonus_real_source(p_member,p_stake) AND EXISTS(
   SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
     AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$') THEN RETURN true; END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $$;
REVOKE ALL ON FUNCTION public.bix_network_bonus_can_release(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;

DO $$
DECLARE u uuid; v_stake uuid := '67fd4eb1-9b78-4940-84cb-264b8276de5d'; v_member uuid := 'f0fa2f8e-605f-4c77-be05-653915db7c00'; v_sponsor uuid; s record;
BEGIN
 FOR u IN SELECT DISTINCT b.user_id FROM public.bix_pending_network_bonuses b JOIN public.stakes st ON st.id=b.source_stake_id WHERE NOT st.funded_vusdt LOOP
  PERFORM public.bix_release_pending_bonuses(u);
 END LOOP;
 -- Pitun's deposit-backed $100 stake was created before the sponsor link existed: record its one direct bonus.
 SELECT referred_by INTO v_sponsor FROM public.referral_codes WHERE user_id=v_member;
 IF v_sponsor IS NOT NULL AND (SELECT source FROM public.bix_profit_sources(v_member) WHERE stake_id=v_stake)='real'
    AND NOT EXISTS(SELECT 1 FROM public.bix_usdt_network_bonuses WHERE source_stake_id=v_stake AND kind='direct')
    AND NOT EXISTS(SELECT 1 FROM public.bix_pending_network_bonuses WHERE source_stake_id=v_stake AND kind='direct') THEN
  SELECT * INTO s FROM public.bix_network_bonus_split(10);
  INSERT INTO public.bix_usdt_network_bonuses(user_id,member_id,source_stake_id,kind,level,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd)
  VALUES(v_sponsor,v_member,v_stake,'direct',1,100,10,10,s.usdt,s.bix,s.price) ON CONFLICT DO NOTHING;
 END IF;
END $$;