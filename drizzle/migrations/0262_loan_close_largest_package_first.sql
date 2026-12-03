CREATE OR REPLACE FUNCTION public.bix_loan_close(p_user uuid, p_capital numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE r record; v_left numeric := COALESCE(p_capital,0); v_n int := 0; v_sum numeric := 0; v_first uuid; v_claimed numeric := 0; v_bal numeric; v_forfeit numeric := 0;
BEGIN
 IF p_user IS NULL OR v_left <= 0 THEN RETURN jsonb_build_object('closed',0,'usd',0,'forfeit',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||p_user::text));
 -- Largest package first: the loan package itself is closed before any small support stake.
 FOR r IN SELECT id, amount_usd FROM public.stakes WHERE user_id=p_user AND status='active' AND funded_vusdt AND NOT wallet_auto_debit AND NOT wallet_debit_preserved AND payment_mode='usdt' ORDER BY amount_usd DESC, created_at, id FOR UPDATE LOOP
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
REVOKE ALL ON FUNCTION public.bix_loan_close(uuid, numeric) FROM PUBLIC, anon, authenticated;

DO $fix$
DECLARE v_user uuid; v_small uuid; n int; v_bal numeric; v_cash numeric; v_claimed numeric;
BEGIN
 SELECT l.user_id INTO v_user FROM public.bix_leaders l JOIN public.profiles p ON p.user_id=l.user_id
  WHERE p.username='fighter88' AND l.status='rejected' AND l.expired_at IS NOT NULL AND l.virtual_usd=500;
 IF v_user IS NULL THEN RAISE EXCEPTION 'FAIL: account not in the expected state'; END IF;
 SELECT id INTO v_small FROM public.stakes WHERE user_id=v_user AND loan_closed_at IS NOT NULL AND amount_usd=10 AND status='unstaked';
 IF v_small IS NULL OR NOT EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_user AND status='active' AND funded_vusdt AND amount_usd=500 AND loan_closed_at IS NULL) THEN
  RAISE EXCEPTION 'FAIL: stakes not in the expected state';
 END IF;
 UPDATE public.stakes SET status='active', unstaked_at=NULL, refund_usd=0, penalty_pct=0, loan_closed_at=NULL, loan_forfeit_usd=0 WHERE id=v_small;
 UPDATE public.bix_nft_cards SET status='minted' WHERE stake_id=v_small AND status='burned';
 PERFORM public.bix_loan_close(v_user, 500);
 SELECT count(*) INTO n FROM public.stakes WHERE user_id=v_user AND loan_closed_at IS NOT NULL AND amount_usd=500 AND status='unstaked';
 IF n <> 1 OR EXISTS (SELECT 1 FROM public.stakes WHERE user_id=v_user AND loan_closed_at IS NOT NULL AND amount_usd<>500) THEN RAISE EXCEPTION 'FAIL: loan package not closed correctly'; END IF;
 IF public.bix_loan_shortfall(v_user) <> 0 OR public.bix_assist_pocket(v_user,0) <> 0 THEN RAISE EXCEPTION 'FAIL: support pocket not settled'; END IF;
 v_bal := public.bix_wallet_balance_internal(v_user);
 SELECT COALESCE(SUM(usdt_amount),0) INTO v_claimed FROM public.bix_profit_claims c JOIN public.stakes s ON s.id=c.stake_id WHERE s.user_id=v_user AND s.loan_closed_at IS NOT NULL AND NOT c.forfeited;
 SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','reward') AND status='approved' THEN net_usd WHEN type='withdraw' AND status IN ('approved','pending') THEN -amount_usd ELSE 0 END),0) INTO v_cash FROM public.wallet_transactions WHERE user_id=v_user;
 IF v_bal < -0.01 OR v_bal > GREATEST(v_cash - v_claimed, 0) + 0.01 THEN RAISE EXCEPTION 'FAIL: balance % (cash %, loan profit %)', v_bal, v_cash, v_claimed; END IF;
END $fix$;