ALTER TABLE public.bix_vip_rewards ADD COLUMN IF NOT EXISTS revoked_at timestamptz, ADD COLUMN IF NOT EXISTS revoke_reason text;

CREATE OR REPLACE FUNCTION public.bix_vip_leader_locked(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=p_user AND l.status='approved' AND l.require_turnover)
  AND public.bix_lock_exempt_reason(p_user) IS NULL
  AND NOT COALESCE((
   WITH base AS (SELECT COALESCE(NULLIF((SELECT virtual_usd FROM public.bix_leaders WHERE user_id=p_user AND status='approved'),0),0) v),
   own_real AS (SELECT COALESCE(sum(amount_usd),0) v FROM public.stakes WHERE user_id=p_user AND status='active' AND NOT funded_vusdt),
   turn AS (SELECT COALESCE(sum(s.amount_usd),0) v FROM public.stakes s JOIN public.referral_codes r ON r.user_id=s.user_id
     WHERE r.referred_by=p_user AND s.status='active' AND NOT s.funded_vusdt
     AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=s.user_id)
     AND NOT EXISTS(SELECT 1 FROM public.bix_leaders bl WHERE bl.user_id=s.user_id AND bl.status='approved' AND bl.virtual_usd>0))
   SELECT (SELECT v FROM base)>0 AND ((SELECT v FROM own_real)>=(SELECT v FROM base)*3 OR (SELECT v FROM turn)>=(SELECT v FROM base)*5)
  ),false)
$$;
REVOKE ALL ON FUNCTION public.bix_vip_leader_locked(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bix_vip_leader_locked(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_vip_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_sales numeric; v_locked boolean;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
v_sales := public.bix_team_sales_usd(auth.uid());
v_locked := public.bix_vip_leader_locked(auth.uid());
RETURN jsonb_build_object('teamSalesUsd',v_sales,'leaderLocked',v_locked,'tiers',(SELECT jsonb_agg(jsonb_build_object('level',t.level,'targetUsd',t.target_usd,'rewardBix',t.reward_bix,'qualified',v_sales>=t.target_usd AND NOT v_locked,'salesReached',v_sales>=t.target_usd,'status',r.status) ORDER BY t.level) FROM public.bix_vip_tiers() t LEFT JOIN public.bix_vip_rewards r ON r.user_id=auth.uid() AND r.level=t.level));
END $$;

CREATE OR REPLACE FUNCTION public.bix_claim_vip(p_level integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t record; v_sales numeric; new_id uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
SELECT * INTO t FROM public.bix_vip_tiers() x WHERE x.level=p_level;
IF NOT FOUND THEN RAISE EXCEPTION 'Invalid VIP level'; END IF;
IF public.bix_vip_leader_locked(auth.uid()) THEN RAISE EXCEPTION 'Belum qualified: target omzet riil leader belum tercapai'; END IF;
IF EXISTS(SELECT 1 FROM public.bix_vip_rewards WHERE user_id=auth.uid() AND level=p_level AND status IN ('pending','approved')) THEN RAISE EXCEPTION 'VIP reward already claimed'; END IF;
v_sales := public.bix_team_sales_usd(auth.uid());
IF v_sales<t.target_usd THEN RAISE EXCEPTION 'Team sales target not reached'; END IF;
INSERT INTO public.bix_vip_rewards(user_id,level,target_usd,team_sales_usd,amount_bix) VALUES(auth.uid(),p_level,t.target_usd,v_sales,t.reward_bix)
 ON CONFLICT(user_id,level) DO UPDATE SET status='pending',team_sales_usd=EXCLUDED.team_sales_usd,created_at=now(),reviewed_at=NULL,reviewed_by=NULL,revoked_at=NULL,revoke_reason=NULL WHERE bix_vip_rewards.status='rejected'
 RETURNING id INTO new_id;
IF new_id IS NULL THEN RAISE EXCEPTION 'VIP reward already claimed'; END IF;
RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.bix_review_vip(p_reward uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bix_vip_rewards%ROWTYPE; v_owner uuid; v_balance numeric;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_bix_admin() THEN RAISE EXCEPTION 'Owner access required'; END IF;
SELECT * INTO b FROM public.bix_vip_rewards WHERE id=p_reward AND status='pending' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Reward already reviewed or unavailable'; END IF;
IF p_approve THEN
IF public.bix_vip_leader_locked(b.user_id) THEN RAISE EXCEPTION 'Belum qualified: leader bersponsor/loan belum mencapai target omzet riil'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
SELECT owner_id,balance_bix INTO v_owner,v_balance FROM public.owner_bix_vault WHERE owner_id=auth.uid() FOR UPDATE;
IF v_owner IS NULL THEN RAISE EXCEPTION 'Owner reserve unavailable'; END IF;
IF v_balance<b.amount_bix OR COALESCE((SELECT bix_balance FROM public.bix_asset_balances(v_owner)),0)<b.amount_bix THEN RAISE EXCEPTION 'Insufficient owner BIX reserve'; END IF;
UPDATE public.owner_bix_vault SET balance_bix=balance_bix-b.amount_bix,updated_at=now() WHERE owner_id=v_owner;
END IF;
UPDATE public.bix_vip_rewards SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,reviewed_at=now(),reviewed_by=auth.uid() WHERE id=b.id;
END $$;

-- Return VIP rewards already paid to unqualified sponsored/loan leaders to the vault that funded them.
WITH rev AS (
 UPDATE public.bix_vip_rewards SET status='rejected',revoked_at=now(),revoke_reason='Ditarik: leader bersponsor/loan belum qualified'
 WHERE status='approved' AND public.bix_vip_leader_locked(user_id)
 RETURNING reviewed_by,amount_bix
)
UPDATE public.owner_bix_vault v SET balance_bix=v.balance_bix+x.total,updated_at=now()
FROM (SELECT reviewed_by,sum(amount_bix) total FROM rev WHERE reviewed_by IS NOT NULL GROUP BY reviewed_by) x WHERE v.owner_id=x.reviewed_by;

UPDATE public.bix_vip_rewards SET status='rejected',reviewed_at=now(),revoke_reason='Belum qualified: target omzet riil leader belum tercapai'
WHERE status='pending' AND public.bix_vip_leader_locked(user_id);

CREATE OR REPLACE FUNCTION public.bix_withdraw_identities(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_me uuid:=auth.uid(); v_owner boolean; v_scope uuid[];
BEGIN
 IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF p_ids IS NULL OR cardinality(p_ids)=0 THEN RETURN '{}'::jsonb; END IF;
 IF cardinality(p_ids)>300 THEN RAISE EXCEPTION 'Too many transactions'; END IF;
 v_owner:=public.bix_is_owner1();
 IF NOT v_owner THEN
  IF NOT public.bix_reviewer_can('wallet') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT COALESCE(array_agg(d),'{}'::uuid[]) INTO v_scope FROM public.bix_reviewer_downline(v_me) d;
 END IF;
 RETURN COALESCE((SELECT jsonb_object_agg(w.id::text, jsonb_build_object(
  'userId',w.user_id,
  'username',p.username,'fullName',p.full_name,'whatsapp',p.whatsapp,
  'email',(SELECT u.email FROM auth.users u WHERE u.id=w.user_id),
  'code',rc.code,'joinedAt',rc.created_at,
  'sponsorCode',sc.code,'sponsorUsername',sp.username,
  'network',CASE WHEN EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.role='reviewer' AND w.user_id IN (SELECT public.bix_reviewer_downline(ur.user_id))) THEN 'Admin 2' ELSE 'Admin 1' END,
  'leaderStatus',l.status,'supportKind',l.support_kind,'virtualUsd',COALESCE(l.virtual_usd,0),
  'ownerAccess',COALESCE(l.owner_access,'normal'),
  'wdStatus',CASE
    WHEN l.owner_access='closed' THEN 'locked'
    WHEN l.status IS DISTINCT FROM 'approved' OR NOT l.require_turnover OR l.owner_access='open' THEN 'free'
    WHEN public.bix_vip_leader_locked(w.user_id) THEN 'limited'
    ELSE 'free' END,
  'wdNote',CASE
    WHEN l.owner_access='closed' THEN 'Terkunci: akun ditutup Admin 1'
    WHEN l.status IS DISTINCT FROM 'approved' THEN 'Bebas WD: member reguler'
    WHEN NOT l.require_turnover THEN 'Bebas WD: leader tanpa syarat target'
    WHEN l.owner_access='open' THEN 'Bebas WD: dibuka penuh oleh Admin 1'
    WHEN public.bix_vip_leader_locked(w.user_id) THEN 'WD terbatas: hanya deposit riil & bonus dari staking riil; modal dan profit bantuan terkunci'
    ELSE 'Bebas WD: target omzet riil tercapai' END))
  FROM public.wallet_transactions w
  LEFT JOIN public.profiles p ON p.user_id=w.user_id
  LEFT JOIN public.referral_codes rc ON rc.user_id=w.user_id
  LEFT JOIN public.referral_codes sc ON sc.user_id=rc.referred_by
  LEFT JOIN public.profiles sp ON sp.user_id=rc.referred_by
  LEFT JOIN public.bix_leaders l ON l.user_id=w.user_id
  WHERE w.id=ANY(p_ids) AND w.type IN('withdraw','deposit') AND (v_owner OR w.user_id=ANY(v_scope))),'{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.bix_withdraw_identities(uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bix_withdraw_identities(uuid[]) TO authenticated,service_role;