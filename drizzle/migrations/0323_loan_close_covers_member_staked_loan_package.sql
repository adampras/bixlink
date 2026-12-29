-- A loan package staked by the member through self-service staking carries the automatic-debit flag.
-- The loan pocket and the loan closure skipped such stakes, so an expired loan kept debiting real funds.
CREATE OR REPLACE FUNCTION public.bix_assist_pocket(p_user uuid, p_capital numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
 SELECT COALESCE(p_capital,0)
  + COALESCE((SELECT SUM(CASE WHEN recipient_id=p_user THEN amount_usd ELSE -amount_usd END) FROM public.vusdt_transfers WHERE sender_id=p_user OR recipient_id=p_user),0)
  - COALESCE((SELECT SUM(s.amount_usd - CASE WHEN s.status='unstaked' THEN s.refund_usd ELSE 0 END) FROM public.stakes s
      WHERE s.user_id=p_user AND s.funded_vusdt AND NOT s.wallet_debit_preserved
        AND (NOT s.wallet_auto_debit OR (s.payment_mode='usdt' AND EXISTS (
              SELECT 1 FROM public.bix_leaders l WHERE l.user_id=p_user AND l.support_kind='loan'
                AND s.amount_usd=l.virtual_usd AND s.created_at>=l.created_at)))),0)
$fn$;

CREATE OR REPLACE FUNCTION public.bix_loan_close(p_user uuid, p_capital numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE r record; v_left numeric := COALESCE(p_capital,0); v_n int := 0; v_sum numeric := 0; v_first uuid; v_claimed numeric := 0; v_bal numeric; v_forfeit numeric := 0; v_since timestamptz;
BEGIN
 IF p_user IS NULL OR v_left <= 0 THEN RETURN jsonb_build_object('closed',0,'usd',0,'forfeit',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||p_user::text));
 SELECT created_at INTO v_since FROM public.bix_leaders WHERE user_id=p_user AND support_kind='loan';
 -- Largest package first: the loan package itself is closed before any small support stake.
 -- An automatic-debit stake counts only when it is the exact loan package taken after the loan was granted;
 -- any other automatic-debit stake is the member's own money and is never closed here.
 FOR r IN SELECT id, amount_usd FROM public.stakes WHERE user_id=p_user AND status='active' AND funded_vusdt AND NOT wallet_debit_preserved AND payment_mode='usdt'
            AND (NOT wallet_auto_debit OR (v_since IS NOT NULL AND amount_usd = p_capital AND created_at >= v_since))
          ORDER BY amount_usd DESC, created_at, id FOR UPDATE LOOP
  CONTINUE WHEN r.amount_usd > v_left;
  UPDATE public.stakes SET status='unstaked', unstaked_at=now(), penalty_pct=0, refund_usd=r.amount_usd, loan_closed_at=now() WHERE id=r.id;
  UPDATE public.bix_nft_cards SET status='burned' WHERE stake_id=r.id AND status='minted';
  v_left := v_left - r.amount_usd; v_sum := v_sum + r.amount_usd; v_n := v_n + 1; v_first := COALESCE(v_first, r.id);
  v_claimed := v_claimed + COALESCE((SELECT SUM(usdt_amount) FROM public.bix_profit_claims WHERE stake_id=r.id AND NOT forfeited),0);
 END LOOP;
 IF v_first IS NOT NULL AND v_claimed > 0 AND NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=p_user AND owner_access='open') THEN
  v_bal := public.bix_wallet_balance_internal(p_user);
  v_forfeit := round(LEAST(v_claimed, GREATEST(v_bal,0)),6);
  IF v_forfeit > 0 THEN UPDATE public.stakes SET loan_forfeit_usd = v_forfeit WHERE id=v_first; END IF;
 END IF;
 RETURN jsonb_build_object('closed',v_n,'usd',v_sum,'forfeit',v_forfeit);
END $fn$;

-- Same correction for every loan that already expired while its member-staked package stayed open.
DO $m$
DECLARE r record; n int := 0; v_bad int; v_bal numeric; v_u uuid;
BEGIN
 FOR r IN SELECT l.user_id, l.virtual_usd FROM public.bix_leaders l
          WHERE l.status<>'approved' AND l.expired_at IS NOT NULL AND l.support_kind='loan' AND l.virtual_usd>0
            AND EXISTS (SELECT 1 FROM public.stakes s WHERE s.user_id=l.user_id AND s.status='active' AND s.funded_vusdt AND s.wallet_auto_debit
                          AND NOT s.wallet_debit_preserved AND s.payment_mode='usdt' AND s.amount_usd=l.virtual_usd AND s.created_at>=l.created_at)
          ORDER BY l.user_id LOOP
  PERFORM public.bix_loan_close(r.user_id, r.virtual_usd);
  n := n + 1;
  IF public.bix_wallet_balance_internal(r.user_id) < -0.000001 THEN
   RAISE EXCEPTION 'FAIL: corrected account % still has a negative balance', r.user_id;
  END IF;
 END LOOP;
 RAISE NOTICE 'loan packages closed for % expired accounts', n;

 SELECT count(*) INTO v_bad FROM public.bix_leaders l
  WHERE l.status<>'approved' AND l.expired_at IS NOT NULL AND l.support_kind='loan'
    AND EXISTS (SELECT 1 FROM public.stakes s WHERE s.user_id=l.user_id AND s.status='active' AND s.funded_vusdt AND s.wallet_auto_debit
                  AND NOT s.wallet_debit_preserved AND s.payment_mode='usdt' AND s.amount_usd=l.virtual_usd AND s.created_at>=l.created_at);
 IF v_bad > 0 THEN RAISE EXCEPTION 'FAIL: % expired loans still hold an open loan package', v_bad; END IF;

 -- Reported account: real deposit stake untouched, loan package closed, balance = real profit + bonuses.
 SELECT user_id INTO v_u FROM public.referral_codes WHERE code='BIX-310568';
 IF v_u IS NOT NULL AND EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=v_u AND expired_at IS NOT NULL) THEN
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_u AND status='active' AND NOT funded_vusdt AND amount_usd=10) THEN
   RAISE EXCEPTION 'FAIL: the real deposit stake must stay active and real';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_u AND status='unstaked' AND loan_closed_at IS NOT NULL AND amount_usd=500) THEN
   RAISE EXCEPTION 'FAIL: the expired loan package must be closed';
  END IF;
  v_bal := public.bix_wallet_balance_internal(v_u);
  IF v_bal < 1.85 OR v_bal > 1.86 THEN RAISE EXCEPTION 'FAIL: unexpected balance % for the reported account', v_bal; END IF;
 END IF;
END $m$;