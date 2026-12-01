CREATE OR REPLACE FUNCTION public.bix_stake_onchain_backed(p_member uuid, p_stake uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.stakes s
  WHERE s.id=p_stake AND s.user_id=p_member AND s.amount_usd>0 AND s.status<>'rejected' AND s.payment_mode IN ('usdt','hybrid')
   AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=p_member)
   AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_member AND r.role='admin')
   AND NOT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=p_member AND l.virtual_usd>0)
   AND NOT EXISTS(SELECT 1 FROM public.vusdt_transfers v WHERE v.recipient_id=p_member)
   AND COALESCE((SELECT SUM(w.net_usd) FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
        AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<=s.created_at),0)
     - COALESCE((SELECT SUM(w.amount_usd) FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='withdraw'
        AND w.status IN ('approved','pending') AND w.created_at<=s.created_at),0)
     - COALESCE((SELECT SUM(x.amount_usd*CASE WHEN x.payment_mode='hybrid' THEN 0.7 ELSE 1 END) FROM public.stakes x
        WHERE x.user_id=p_member AND x.status<>'rejected' AND x.id<>s.id AND x.created_at<=s.created_at),0)
     >= s.amount_usd*CASE WHEN s.payment_mode='hybrid' THEN 0.7 ELSE 1 END)
$$;
REVOKE ALL ON FUNCTION public.bix_stake_onchain_backed(uuid,uuid) FROM PUBLIC,anon,authenticated;
COMMENT ON FUNCTION public.bix_stake_onchain_backed(uuid,uuid) IS 'Bonus gate only: a legacy funded_vusdt-flagged stake of a member who never received assistance and whose verified on-chain deposits covered it at stake time. Does not reclassify the stake.';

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
 -- Same for a legacy-flagged stake that the member's own verified on-chain deposits fully covered.
 IF public.bix_stake_onchain_backed(p_member,p_stake) THEN RETURN true; END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $$;
REVOKE ALL ON FUNCTION public.bix_network_bonus_can_release(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;

DO $$
DECLARE u uuid;
BEGIN
 FOR u IN SELECT DISTINCT b.user_id FROM public.bix_pending_network_bonuses b WHERE public.bix_stake_onchain_backed(b.member_id,b.source_stake_id) LOOP
  PERFORM public.bix_release_pending_bonuses(u);
 END LOOP;
END $$;