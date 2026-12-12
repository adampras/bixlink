CREATE OR REPLACE FUNCTION public.bix_pending_withdraw_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_me uuid:=auth.uid(); v_owner boolean; v_ids uuid[]; v_allowed boolean;
BEGIN
 IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 v_owner:=public.bix_is_owner1();
 IF NOT v_owner THEN
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=v_me AND role='reviewer') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 v_allowed:=public.bix_reviewer_can('wallet');
 IF NOT v_allowed THEN RETURN jsonb_build_object('allowed',false,'owner',false,'count',0,'items','[]'::jsonb); END IF;
 -- The reviewer's own withdrawal is visible to them (read-only); approval stays with Owner 1.
 SELECT COALESCE(array_agg(d),'{}'::uuid[])||v_me INTO v_ids FROM public.bix_reviewer_downline(v_me) d;
 END IF;
 RETURN jsonb_build_object('allowed',true,'owner',v_owner,'count',(SELECT count(*) FROM public.wallet_transactions WHERE type='withdraw' AND status='pending' AND (v_owner OR user_id=ANY(v_ids))),
 'items',COALESCE((SELECT jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC) FROM (
 SELECT w.id,w.created_at,w.amount_usd,COALESCE(NULLIF(p.username,''),r.code,'Member') AS member,(w.user_id=v_me) AS own
 FROM public.wallet_transactions w LEFT JOIN public.profiles p ON p.user_id=w.user_id LEFT JOIN public.referral_codes r ON r.user_id=w.user_id
 WHERE w.type='withdraw' AND w.status='pending' AND (v_owner OR w.user_id=ANY(v_ids)) ORDER BY w.created_at DESC,w.id DESC LIMIT 50
 ) x),'[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.bix_withdraw_identities(p_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_me uuid:=auth.uid(); v_owner boolean; v_scope uuid[];
BEGIN
 IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF p_ids IS NULL OR cardinality(p_ids)=0 THEN RETURN '{}'::jsonb; END IF;
 IF cardinality(p_ids)>300 THEN RAISE EXCEPTION 'Too many transactions'; END IF;
 v_owner:=public.bix_is_owner1();
 IF NOT v_owner THEN
  IF NOT public.bix_reviewer_can('wallet') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  SELECT COALESCE(array_agg(d),'{}'::uuid[])||v_me INTO v_scope FROM public.bix_reviewer_downline(v_me) d;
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
END $function$;