DO $$
DECLARE o text; c text;
BEGIN
 o:=pg_get_functiondef('public.admin_review_bix_leader(uuid,text,numeric,boolean)'::regprocedure);
 c:=replace(o,'IF v_count >= 100 THEN RAISE EXCEPTION ''Leader limit (100) reached''; END IF;','');
 IF c=o THEN RAISE EXCEPTION 'review limit not found'; END IF; EXECUTE c;
 o:=pg_get_functiondef('public.bix_claim_conditional_leader(text,integer)'::regprocedure);
 c:=replace(o,'IF (SELECT count(*) FROM bix_leaders WHERE status=''approved'')>=100 THEN RAISE EXCEPTION ''Leader limit (100) reached''; END IF;','');
 IF c=o THEN RAISE EXCEPTION 'claim limit not found'; END IF; EXECUTE c;
END $$;

CREATE OR REPLACE FUNCTION public.bix_leader_extend_30d(p_user uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v timestamptz;
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 UPDATE public.bix_leaders SET status='approved', expired_at=NULL, reviewed_at=now()
  WHERE user_id=p_user AND (status='approved' OR expired_at IS NOT NULL) RETURNING reviewed_at INTO v;
 IF v IS NULL THEN RAISE EXCEPTION 'Sponsored account not found or rejected manually'; END IF;
 RETURN jsonb_build_object('user_id',p_user,'deadline',v+interval '30 days');
END $$;
REVOKE ALL ON FUNCTION public.bix_leader_extend_30d(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bix_leader_extend_30d(uuid) TO authenticated;