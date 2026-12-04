CREATE OR REPLACE FUNCTION public.bix_leader_extend_30d_core(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v timestamptz; r record;
BEGIN
 UPDATE public.bix_leaders SET status='approved', expired_at=NULL, reviewed_at=now()
  WHERE user_id=p_user AND (status='approved' OR expired_at IS NOT NULL) RETURNING reviewed_at INTO v;
 IF v IS NULL THEN RAISE EXCEPTION 'Sponsored account not found or rejected manually'; END IF;
 FOR r IN SELECT id FROM public.stakes WHERE user_id=p_user AND loan_closed_at IS NOT NULL AND status='unstaked' FOR UPDATE LOOP
  UPDATE public.stakes SET status='active', unstaked_at=NULL, refund_usd=0, penalty_pct=0, loan_closed_at=NULL, loan_forfeit_usd=0 WHERE id=r.id;
  UPDATE public.bix_nft_cards SET status='minted' WHERE stake_id=r.id AND status='burned';
  PERFORM public.bix_profit_forfeit_open(r.id);
 END LOOP;
 RETURN jsonb_build_object('user_id',p_user,'deadline',v+interval '30 days');
END $function$;
REVOKE ALL ON FUNCTION public.bix_leader_extend_30d_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_leader_extend_30d_core(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_leader_extend_30d(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 RETURN public.bix_leader_extend_30d_core(p_user);
END $function$;
REVOKE ALL ON FUNCTION public.bix_leader_extend_30d(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_leader_extend_30d(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_leader_lanes()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v jsonb;
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 SELECT COALESCE(jsonb_object_agg(l.user_id::text, CASE WHEN public.bix_growth_excluded(l.user_id) THEN 'owner2' ELSE 'owner1' END), '{}'::jsonb)
   INTO v FROM public.bix_leaders l;
 RETURN v;
END $function$;
REVOKE ALL ON FUNCTION public.bix_leader_lanes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_leader_lanes() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_leader_restore_expired(p_users uuid[])
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; n int := 0;
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 IF p_users IS NULL OR cardinality(p_users) = 0 THEN RETURN jsonb_build_object('restored', 0); END IF;
 IF cardinality(p_users) > 500 THEN RAISE EXCEPTION 'Too many accounts in one request'; END IF;
 FOR r IN SELECT user_id FROM public.bix_leaders
          WHERE user_id = ANY(p_users) AND status='rejected' AND expired_at IS NOT NULL ORDER BY user_id FOR UPDATE LOOP
  PERFORM public.bix_leader_extend_30d_core(r.user_id);
  n := n + 1;
 END LOOP;
 RETURN jsonb_build_object('restored', n);
END $function$;
REVOKE ALL ON FUNCTION public.bix_leader_restore_expired(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_leader_restore_expired(uuid[]) TO authenticated, service_role;

DO $$
DECLARE v_user uuid := 'd6d3214c-3283-4fe3-b6f6-47599b798266';
BEGIN
 IF EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=v_user AND status='rejected' AND expired_at IS NOT NULL) THEN
  PERFORM public.bix_leader_extend_30d_core(v_user);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=v_user AND status='approved' AND expired_at IS NULL) THEN
  RAISE EXCEPTION 'BIX-623580 loan record was not restored';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_user AND status='active' AND amount_usd=500 AND loan_closed_at IS NULL) THEN
  RAISE EXCEPTION 'BIX-623580 loan package was not reopened';
 END IF;
END $$;