CREATE OR REPLACE FUNCTION public.bix_vip_counted_sales(p_level integer, p_target numeric, p_total numeric, p_strong numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
 SELECT CASE WHEN p_level < 4 THEN COALESCE(p_total,0)
   ELSE LEAST(COALESCE(p_strong,0), p_target*0.6) + GREATEST(COALESCE(p_total,0)-COALESCE(p_strong,0),0) END
$$;

CREATE OR REPLACE FUNCTION public.bix_vip_leg_sales(p_user uuid)
RETURNS TABLE(leg uuid, sales numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
WITH RECURSIVE tree AS (
 SELECT r.user_id, r.user_id AS leg, ARRAY[p_user,r.user_id] AS path FROM public.referral_codes r WHERE r.referred_by=p_user AND r.user_id<>p_user
 UNION ALL SELECT r.user_id, t.leg, t.path||r.user_id FROM public.referral_codes r JOIN tree t ON r.referred_by=t.user_id WHERE NOT r.user_id=ANY(t.path)
), members AS (SELECT DISTINCT ON (user_id) user_id, leg FROM tree ORDER BY user_id)
SELECT m.leg, COALESCE(SUM(s.amount_usd),0) FROM members m JOIN public.stakes s ON s.user_id=m.user_id AND s.status='active'
WHERE NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=s.user_id)
  AND NOT (s.attributed_owner1 AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=p_user AND ur.role='reviewer'))
GROUP BY m.leg
$$;
REVOKE EXECUTE ON FUNCTION public.bix_vip_leg_sales(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_vip_leg_sales(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_vip_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_sales numeric; v_strong numeric; v_locked boolean;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(auth.uid());
v_locked := public.bix_vip_leader_locked(auth.uid());
RETURN jsonb_build_object('teamSalesUsd',v_sales,'strongLegUsd',v_strong,'otherLegsUsd',v_sales-v_strong,'leaderLocked',v_locked,
 'tiers',(SELECT jsonb_agg(jsonb_build_object('level',t.level,'targetUsd',t.target_usd,'rewardBix',t.reward_bix,
   'balanced',t.level>=4,
   'strongCapUsd',CASE WHEN t.level>=4 THEN t.target_usd*0.6 END,
   'otherMinUsd',CASE WHEN t.level>=4 THEN t.target_usd*0.4 END,
   'countedUsd',public.bix_vip_counted_sales(t.level,t.target_usd,v_sales,v_strong),
   'salesReached',public.bix_vip_counted_sales(t.level,t.target_usd,v_sales,v_strong)>=t.target_usd,
   'qualified',public.bix_vip_counted_sales(t.level,t.target_usd,v_sales,v_strong)>=t.target_usd AND NOT v_locked,
   'status',r.status) ORDER BY t.level)
  FROM public.bix_vip_tiers() t LEFT JOIN public.bix_vip_rewards r ON r.user_id=auth.uid() AND r.level=t.level));
END $function$;

CREATE OR REPLACE FUNCTION public.bix_claim_vip(p_level integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE t record; v_sales numeric; v_strong numeric; new_id uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
SELECT * INTO t FROM public.bix_vip_tiers() x WHERE x.level=p_level;
IF NOT FOUND THEN RAISE EXCEPTION 'Invalid VIP level'; END IF;
IF public.bix_vip_leader_locked(auth.uid()) THEN RAISE EXCEPTION 'Belum qualified: target omzet riil leader belum tercapai'; END IF;
IF EXISTS(SELECT 1 FROM public.bix_vip_rewards WHERE user_id=auth.uid() AND level=p_level AND status IN ('pending','approved')) THEN RAISE EXCEPTION 'VIP reward already claimed'; END IF;
SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(auth.uid());
IF public.bix_vip_counted_sales(p_level,t.target_usd,v_sales,v_strong) < t.target_usd THEN
  IF p_level>=4 AND v_sales>=t.target_usd THEN RAISE EXCEPTION 'Belum qualified: VIP 4 ke atas wajib seimbang 60:40 (jalur terbesar maksimal 60%%, jalur lain minimal 40%%)'; END IF;
  RAISE EXCEPTION 'Team sales target not reached';
END IF;
INSERT INTO public.bix_vip_rewards(user_id,level,target_usd,team_sales_usd,amount_bix) VALUES(auth.uid(),p_level,t.target_usd,v_sales,t.reward_bix)
 ON CONFLICT(user_id,level) DO UPDATE SET status='pending',team_sales_usd=EXCLUDED.team_sales_usd,created_at=now(),reviewed_at=NULL,reviewed_by=NULL,revoked_at=NULL,revoke_reason=NULL WHERE bix_vip_rewards.status='rejected'
 RETURNING id INTO new_id;
IF new_id IS NULL THEN RAISE EXCEPTION 'VIP reward already claimed'; END IF;
RETURN new_id;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_review_vip(p_reward uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.bix_vip_rewards%ROWTYPE; v_owner uuid; v_balance numeric; v_sales numeric; v_strong numeric;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_bix_admin() THEN RAISE EXCEPTION 'Owner access required'; END IF;
SELECT * INTO b FROM public.bix_vip_rewards WHERE id=p_reward AND status='pending' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Reward already reviewed or unavailable'; END IF;
IF p_approve THEN
IF public.bix_vip_leader_locked(b.user_id) THEN RAISE EXCEPTION 'Belum qualified: leader bersponsor/loan belum mencapai target omzet riil'; END IF;
IF b.level>=4 THEN
  SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(b.user_id);
  IF public.bix_vip_counted_sales(b.level,b.target_usd,v_sales,v_strong) < b.target_usd THEN RAISE EXCEPTION 'Belum qualified: omzet VIP %s belum seimbang 60:40', b.level; END IF;
END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
SELECT owner_id,balance_bix INTO v_owner,v_balance FROM public.owner_bix_vault WHERE owner_id=auth.uid() FOR UPDATE;
IF v_owner IS NULL THEN RAISE EXCEPTION 'Owner reserve unavailable'; END IF;
IF v_balance<b.amount_bix OR COALESCE((SELECT bix_balance FROM public.bix_asset_balances(v_owner)),0)<b.amount_bix THEN RAISE EXCEPTION 'Insufficient owner BIX reserve'; END IF;
UPDATE public.owner_bix_vault SET balance_bix=balance_bix-b.amount_bix,updated_at=now() WHERE owner_id=v_owner;
END IF;
UPDATE public.bix_vip_rewards SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,reviewed_at=now(),reviewed_by=auth.uid() WHERE id=b.id;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_admin_scope_ids()
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_me uuid:=auth.uid(); v uuid[];
BEGIN
 IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF public.bix_is_owner1() THEN
  SELECT COALESCE(array_agg(p.user_id),'{}'::uuid[]) INTO v FROM public.profiles p WHERE NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=p.user_id);
  RETURN v;
 END IF;
 IF NOT public.bix_reviewer_can('wallet') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT COALESCE(array_agg(d),'{}'::uuid[]) INTO v FROM public.bix_reviewer_downline(v_me) d;
 RETURN v;
END $function$;
REVOKE EXECUTE ON FUNCTION public.bix_admin_scope_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_admin_scope_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_reviewer_finance()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v uuid[] := public.bix_admin_scope_ids();
BEGIN
 RETURN (SELECT jsonb_build_object(
  'members', cardinality(v),
  'depositsApprovedUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='deposit' AND w.status='approved'),0),
  'depositsPendingUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='deposit' AND w.status='pending'),0),
  'depositsPendingCount', COUNT(*) FILTER (WHERE w.type='deposit' AND w.status='pending'),
  'withdrawsApprovedUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='withdraw' AND w.status='approved'),0),
  'withdrawsPendingUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='withdraw' AND w.status='pending'),0),
  'withdrawsPendingCount', COUNT(*) FILTER (WHERE w.type='withdraw' AND w.status='pending'),
  'stakeRealUsd', (SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.status='active' AND NOT s.funded_vusdt AND s.user_id=ANY(v)),
  'stakeAssistedUsd', (SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.status='active' AND s.funded_vusdt AND s.user_id=ANY(v)),
  'leaders', (SELECT COUNT(*) FROM public.bix_leaders l WHERE l.status='approved' AND l.user_id=ANY(v)))
  FROM public.wallet_transactions w WHERE w.user_id=ANY(v) AND w.type IN ('deposit','withdraw'));
END $function$;
REVOKE EXECUTE ON FUNCTION public.bix_reviewer_finance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_reviewer_finance() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_reviewer_members(p_q text DEFAULT NULL, p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v uuid[] := public.bix_admin_scope_ids(); q text := NULLIF(btrim(COALESCE(p_q,'')),'');
BEGIN
 RETURN COALESCE((SELECT jsonb_agg(x ORDER BY x->>'joinedAt' DESC) FROM (
  SELECT jsonb_build_object('userId',p.user_id,'username',p.username,'fullName',p.full_name,'whatsapp',p.whatsapp,
   'code',rc.code,'joinedAt',rc.created_at,'sponsorUsername',sp.username,'sponsorCode',sc.code,
   'directCount',(SELECT COUNT(*) FROM public.referral_codes d WHERE d.referred_by=p.user_id),
   'realStakeUsd',(SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.user_id=p.user_id AND s.status='active' AND NOT s.funded_vusdt),
   'assistedStakeUsd',(SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.user_id=p.user_id AND s.status='active' AND s.funded_vusdt),
   'leaderStatus',l.status,'supportKind',l.support_kind,'virtualUsd',COALESCE(l.virtual_usd,0),'ownerAccess',COALESCE(l.owner_access,'normal')) x
  FROM public.profiles p
  LEFT JOIN public.referral_codes rc ON rc.user_id=p.user_id
  LEFT JOIN public.referral_codes sc ON sc.user_id=rc.referred_by
  LEFT JOIN public.profiles sp ON sp.user_id=rc.referred_by
  LEFT JOIN public.bix_leaders l ON l.user_id=p.user_id
  WHERE p.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR p.full_name ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%' OR p.whatsapp ILIKE '%'||q||'%')
  ORDER BY rc.created_at DESC NULLS LAST LIMIT LEAST(GREATEST(COALESCE(p_limit,100),1),300)) s),'[]'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.bix_reviewer_members(text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_reviewer_members(text,integer) TO authenticated, service_role;