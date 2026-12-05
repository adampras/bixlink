-- Loan allowance is one-time: once the loan package is staked, a later stake is never booked as assistance;
-- an unused allowance is still granted. Privileged connection only; the granted case rolls back.
DO $t$
DECLARE u uuid; u2 uuid; msg text; granted boolean := false;
BEGIN
 SELECT l.user_id INTO u FROM public.bix_leaders l
  WHERE l.status='approved' AND l.virtual_usd>0 AND NOT l.sponsored_stake_used AND l.owner_access='normal'
    AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND public.bix_loan_capital_staked(l.user_id, l.virtual_usd) LIMIT 1;
 IF u IS NOT NULL THEN
  BEGIN
   PERFORM public.bix_assert_real_stake_funds(u, 10);
   granted := COALESCE(current_setting('bix.loan_stake', true),'') = u::text;
   PERFORM set_config('bix.loan_stake','',true);
  EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  IF granted THEN RAISE EXCEPTION 'FAIL: allowance granted although the loan package is already staked'; END IF;
  IF msg IS NOT NULL AND msg NOT LIKE 'Sponsored / virtual balance%' THEN RAISE EXCEPTION 'FAIL: unexpected error %', msg; END IF;
 END IF;
 SELECT l.user_id INTO u2 FROM public.bix_leaders l
  WHERE l.status='approved' AND l.virtual_usd>=1 AND NOT l.sponsored_stake_used AND l.owner_access='normal'
    AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND NOT public.bix_loan_capital_staked(l.user_id, l.virtual_usd) LIMIT 1;
 IF u2 IS NOT NULL THEN
  msg := NULL;
  BEGIN
   PERFORM public.bix_assert_real_stake_funds(u2, (SELECT virtual_usd FROM public.bix_leaders WHERE user_id = u2));
   RAISE EXCEPTION 'ROLLBACK %', (COALESCE(current_setting('bix.loan_stake', true),'') = u2::text);
  EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  IF msg IS DISTINCT FROM 'ROLLBACK t' THEN RAISE EXCEPTION 'FAIL: unused allowance no longer granted (%)', msg; END IF;
 END IF;
END $t$;
