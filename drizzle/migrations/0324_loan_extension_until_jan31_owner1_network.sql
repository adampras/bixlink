-- A one-off extension needs a deadline that is independent of the 30-day window start,
-- so the turnover window keeps its start while the check date moves.
ALTER TABLE public.bix_leaders ADD COLUMN IF NOT EXISTS check_deadline timestamptz;
COMMENT ON COLUMN public.bix_leaders.check_deadline IS 'Optional override of the 30-day turnover check date; NULL = window start + 30 days.';

CREATE OR REPLACE FUNCTION public.bix_leader_30d_progress(p_user uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH l AS (SELECT * FROM bix_leaders WHERE user_id = p_user),
  start AS (SELECT COALESCE(reviewed_at, created_at) t FROM l),
  pers AS (SELECT COALESCE(sum(amount_usd - public.bix_deposit_promo_stake_subsidy(id)),0) v FROM stakes WHERE user_id=p_user AND status IN ('active','completed') AND NOT funded_vusdt AND created_at >= (SELECT t FROM start)),
  team AS (SELECT COALESCE(sum(s.amount_usd - public.bix_deposit_promo_stake_subsidy(s.id)),0) v FROM stakes s JOIN referral_codes r ON r.user_id=s.user_id
    WHERE r.referred_by=p_user AND s.status IN ('active','completed') AND NOT s.funded_vusdt AND s.created_at >= (SELECT t FROM start)
      AND NOT EXISTS (SELECT 1 FROM bix_clone_accounts c WHERE c.user_id=s.user_id)
      AND NOT EXISTS (SELECT 1 FROM bix_leaders bl WHERE bl.user_id=s.user_id AND bl.status='approved' AND bl.virtual_usd>0))
  SELECT CASE WHEN p_user = auth.uid() OR public.bix_is_owner1() OR (auth.uid() IS NULL AND current_user='postgres') THEN
    jsonb_build_object('start', (SELECT t FROM start),
      'deadline', COALESCE((SELECT check_deadline FROM l), (SELECT t FROM start) + interval '30 days'),
      'kind', (SELECT support_kind FROM l), 'base', (SELECT virtual_usd FROM l),
      'required', round((SELECT virtual_usd FROM l) * 0.10, 2),
      'achieved', CASE WHEN (SELECT support_kind FROM l)='loan' THEN (SELECT v FROM team) ELSE (SELECT v FROM pers) END,
      'expired_at', (SELECT expired_at FROM l)) ELSE NULL END
$function$;

CREATE OR REPLACE FUNCTION public.bix_expire_conditional_leaders()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; p jsonb; n int := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
  FOR r IN SELECT user_id FROM bix_leaders WHERE status='approved' AND support_kind='loan' AND require_turnover AND qualified_at IS NULL LOOP
    PERFORM public.bix_loan_settle(r.user_id);
  END LOOP;
  FOR r IN SELECT user_id FROM bix_leaders WHERE status='approved' AND require_turnover AND expired_at IS NULL AND qualified_at IS NULL
           AND COALESCE(check_deadline, COALESCE(reviewed_at, created_at) + interval '30 days') < now() LOOP
    SELECT jsonb_build_object('a', x->'achieved', 'q', x->'required') INTO p FROM (SELECT public.bix_leader_30d_progress(r.user_id) x) s;
    IF p IS NOT NULL AND (p->>'a')::numeric < (p->>'q')::numeric THEN
      UPDATE bix_leaders SET status='rejected', expired_at=now(), reviewed_at=now() WHERE user_id=r.user_id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $function$;

-- A later manual 30-day extension starts a fresh window, so the one-off date no longer applies.
CREATE OR REPLACE FUNCTION public.bix_leader_extend_30d_core(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v timestamptz; r record;
BEGIN
 UPDATE public.bix_leaders SET status='approved', expired_at=NULL, reviewed_at=now(), check_deadline=NULL
  WHERE user_id=p_user AND (status='approved' OR expired_at IS NOT NULL) RETURNING reviewed_at INTO v;
 IF v IS NULL THEN RAISE EXCEPTION 'Sponsored account not found or rejected manually'; END IF;
 FOR r IN SELECT id FROM public.stakes WHERE user_id=p_user AND loan_closed_at IS NOT NULL AND status='unstaked' FOR UPDATE LOOP
  UPDATE public.stakes SET status='active', unstaked_at=NULL, refund_usd=0, penalty_pct=0, loan_closed_at=NULL, loan_forfeit_usd=0 WHERE id=r.id;
  UPDATE public.bix_nft_cards SET status='minted' WHERE stake_id=r.id AND status='burned';
  PERFORM public.bix_profit_forfeit_open(r.id);
 END LOOP;
 RETURN jsonb_build_object('user_id',p_user,'deadline',v+interval '30 days');
END $function$;

-- One-off: Admin 1 network loan accounts get until 31 January 2027 (end of day, UTC+8).
DO $m$
DECLARE D constant timestamptz := '2027-01-31 23:59:59+08';
  r record; n int := 0; m int := 0; v_o2_before int; v_o2_after int; v_admin_before text; v_admin_after text; v_bad int; v_u uuid;
BEGIN
 SELECT count(*) INTO v_o2_before FROM public.bix_leaders l WHERE l.status='rejected' AND public.bix_growth_excluded(l.user_id);
 SELECT md5(string_agg(l::text, '|' ORDER BY l.user_id)) INTO v_admin_before FROM public.bix_leaders l
  WHERE EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=l.user_id AND u.role='admin');

 FOR r IN SELECT l.user_id FROM public.bix_leaders l
          WHERE l.support_kind='loan' AND l.status='rejected' AND l.expired_at IS NOT NULL AND l.cancel_reason IS NULL AND l.virtual_usd>0
            AND NOT public.bix_growth_excluded(l.user_id)
            AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=l.user_id AND u.role='admin')
            AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=l.user_id)
          ORDER BY l.user_id LOOP
  PERFORM public.bix_leader_extend_30d_core(r.user_id);
  IF public.bix_wallet_balance_internal(r.user_id) < -0.000001 THEN
   RAISE EXCEPTION 'FAIL: reactivated account % has a negative balance', r.user_id;
  END IF;
  n := n + 1;
 END LOOP;

 UPDATE public.bix_leaders l SET check_deadline = D
  WHERE l.support_kind='loan' AND l.status='approved' AND l.require_turnover AND l.qualified_at IS NULL AND l.expired_at IS NULL
    AND COALESCE(l.reviewed_at, l.created_at) + interval '30 days' < D
    AND NOT public.bix_growth_excluded(l.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=l.user_id AND u.role='admin')
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=l.user_id);
 GET DIAGNOSTICS m = ROW_COUNT;
 IF n = 0 OR m < n THEN RAISE EXCEPTION 'FAIL: nothing extended (reactivated %, dated %)', n, m; END IF;

 -- Admin 2 network and the Admin 1 account itself are untouched.
 SELECT count(*) INTO v_o2_after FROM public.bix_leaders l WHERE l.status='rejected' AND public.bix_growth_excluded(l.user_id);
 IF v_o2_after <> v_o2_before THEN RAISE EXCEPTION 'FAIL: Admin 2 network changed (% -> %)', v_o2_before, v_o2_after; END IF;
 IF EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.check_deadline IS NOT NULL AND public.bix_growth_excluded(l.user_id)) THEN
  RAISE EXCEPTION 'FAIL: Admin 2 network received the extension'; END IF;
 SELECT md5(string_agg(l::text, '|' ORDER BY l.user_id)) INTO v_admin_after FROM public.bix_leaders l
  WHERE EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=l.user_id AND u.role='admin');
 IF v_admin_after IS DISTINCT FROM v_admin_before THEN RAISE EXCEPTION 'FAIL: the Admin 1 account changed'; END IF;

 -- Nobody in scope is left expired, and the next check cannot fire before the new date.
 SELECT count(*) INTO v_bad FROM public.bix_leaders l
  WHERE l.support_kind='loan' AND l.cancel_reason IS NULL AND l.virtual_usd>0 AND NOT public.bix_growth_excluded(l.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=l.user_id)
    AND ((l.status='rejected' AND l.expired_at IS NOT NULL)
      OR (l.status='approved' AND l.require_turnover AND l.qualified_at IS NULL AND l.expired_at IS NULL
          AND COALESCE(l.check_deadline, COALESCE(l.reviewed_at,l.created_at)+interval '30 days') < D));
 IF v_bad > 0 THEN RAISE EXCEPTION 'FAIL: % loan accounts were not extended', v_bad; END IF;

 -- Reported account from the previous fix: loan back on, real stake still real, no negative balance.
 SELECT user_id INTO v_u FROM public.referral_codes WHERE code='BIX-310568';
 IF v_u IS NOT NULL AND NOT public.bix_growth_excluded(v_u) THEN
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=v_u AND status='approved' AND expired_at IS NULL AND check_deadline=D) THEN
   RAISE EXCEPTION 'FAIL: reported account not reactivated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_u AND status='active' AND funded_vusdt AND amount_usd=500 AND loan_closed_at IS NULL) THEN
   RAISE EXCEPTION 'FAIL: reported loan package not reopened'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_u AND status='active' AND NOT funded_vusdt AND amount_usd=10) THEN
   RAISE EXCEPTION 'FAIL: reported real stake changed'; END IF;
  IF public.bix_wallet_balance_internal(v_u) < 0 THEN RAISE EXCEPTION 'FAIL: reported account balance is negative'; END IF;
 END IF;
 RAISE NOTICE 'loan extension: % reactivated, % dated', n, m;
END $m$;