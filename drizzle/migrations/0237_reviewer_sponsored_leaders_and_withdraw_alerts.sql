ALTER TABLE public.bix_leaders ADD COLUMN IF NOT EXISTS created_by uuid;
COMMENT ON COLUMN public.bix_leaders.created_by IS 'Authenticated administrator who created the sponsored leader; existing rows remain unchanged.';

CREATE OR REPLACE FUNCTION public.bix_reviewer_downline(p_reviewer uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH RECURSIVE tree(uid) AS (
 SELECT user_id FROM public.referral_codes WHERE referred_by=p_reviewer AND user_id<>p_reviewer
 UNION
 SELECT r.user_id FROM public.referral_codes r JOIN tree t ON r.referred_by=t.uid WHERE r.user_id<>p_reviewer
 ) SELECT uid FROM tree WHERE NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=uid)
$$;
REVOKE ALL ON FUNCTION public.bix_reviewer_downline(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bix_reviewer_downline(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.reviewer_create_bix_leader(p_code text,p_virtual numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_me uuid:=auth.uid(); v_user uuid; v_pool numeric; v_used numeric; v_permitted boolean;
BEGIN
 IF v_me IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=v_me AND role='reviewer')
 OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=v_me AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Admin 2 terverifikasi diperlukan'; END IF;
 SELECT COALESCE((value->'users'->(v_me::text)->>'leaders')::boolean,(value->>'leaders')::boolean,false) INTO v_permitted FROM public.app_settings WHERE key='reviewer_permissions';
 IF NOT COALESCE(v_permitted,false) THEN RAISE EXCEPTION 'Akses Leader belum dibuka oleh Admin 1'; END IF;
 IF p_virtual IS NULL OR p_virtual NOT IN(100,500,1000,5000) THEN RAISE EXCEPTION 'Paket bantuan harus 100, 500, 1000 atau 5000'; END IF;
 SELECT user_id INTO v_user FROM public.referral_codes WHERE upper(code)=upper(trim(p_code));
 IF v_user IS NULL THEN SELECT user_id INTO v_user FROM public.profiles WHERE lower(username)=lower(ltrim(trim(p_code),'@')); END IF;
 IF v_user IS NULL OR NOT EXISTS(SELECT 1 FROM public.bix_reviewer_downline(v_me) d WHERE d=v_user)
 OR public.bix_is_owner1_user(v_user) OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=v_user AND role IN('admin','reviewer')) THEN RAISE EXCEPTION 'Member harus berada di jaringan Admin 2 sendiri'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('bix_leader_pool'));
 IF EXISTS(SELECT 1 FROM public.bix_leaders WHERE user_id=v_user) THEN RAISE EXCEPTION 'Akun ini sudah mempunyai data leader; perubahan tetap melalui Admin 1'; END IF;
 SELECT COALESCE((value->>'poolUsd')::numeric,1000000) INTO v_pool FROM public.app_settings WHERE key='leader_pool';
 v_pool:=COALESCE(v_pool,1000000);
 SELECT COALESCE(sum(virtual_usd),0) INTO v_used FROM public.bix_leaders WHERE status='approved';
 IF v_used+p_virtual>v_pool THEN RAISE EXCEPTION 'Dana bantuan leader tidak mencukupi'; END IF;
 INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,scope,support_kind,reviewed_at,created_by)
 VALUES(v_user,'approved',p_virtual,true,5,'local','loan',now(),v_me);
 RETURN (SELECT jsonb_build_object('userId',user_id,'status',status,'seedUsd',virtual_usd,'multiple',turnover_multiple,'requireTurnover',require_turnover,'reviewedAt',reviewed_at) FROM public.bix_leaders WHERE user_id=v_user);
END $$;
REVOKE ALL ON FUNCTION public.reviewer_create_bix_leader(text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reviewer_create_bix_leader(text,numeric) TO authenticated,service_role;

CREATE INDEX IF NOT EXISTS wallet_pending_withdraw_created_idx ON public.wallet_transactions(created_at DESC,user_id) WHERE type='withdraw' AND status='pending';
CREATE OR REPLACE FUNCTION public.bix_pending_withdraw_alerts()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_me uuid:=auth.uid(); v_owner boolean; v_ids uuid[]; v_allowed boolean;
BEGIN
 IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 v_owner:=public.bix_is_owner1();
 IF NOT v_owner THEN
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=v_me AND role='reviewer') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 v_allowed:=public.bix_reviewer_can('wallet');
 IF NOT v_allowed THEN RETURN jsonb_build_object('allowed',false,'owner',false,'count',0,'items','[]'::jsonb); END IF;
 SELECT COALESCE(array_agg(d),'{}'::uuid[]) INTO v_ids FROM public.bix_reviewer_downline(v_me) d;
 END IF;
 RETURN jsonb_build_object('allowed',true,'owner',v_owner,'count',(SELECT count(*) FROM public.wallet_transactions WHERE type='withdraw' AND status='pending' AND (v_owner OR user_id=ANY(v_ids))),
 'items',COALESCE((SELECT jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC) FROM (
 SELECT w.id,w.created_at,w.amount_usd,COALESCE(NULLIF(p.username,''),r.code,'Member') AS member
 FROM public.wallet_transactions w LEFT JOIN public.profiles p ON p.user_id=w.user_id LEFT JOIN public.referral_codes r ON r.user_id=w.user_id
 WHERE w.type='withdraw' AND w.status='pending' AND (v_owner OR w.user_id=ANY(v_ids)) ORDER BY w.created_at DESC,w.id DESC LIMIT 50
 ) x),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.bix_pending_withdraw_alerts() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bix_pending_withdraw_alerts() TO authenticated,service_role;