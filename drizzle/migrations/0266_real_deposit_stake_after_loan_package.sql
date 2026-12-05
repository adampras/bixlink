-- A loan/conditional package that is already staked has spent the one-time assistance allowance.
CREATE OR REPLACE FUNCTION public.bix_loan_capital_staked(p_user uuid, p_capital numeric)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
 SELECT COALESCE(p_capital,0) > 0
    AND COALESCE((SELECT SUM(amount_usd) FROM public.stakes WHERE user_id = p_user AND funded_vusdt AND status IN ('active','pending')),0) >= p_capital
$fn$;
REVOKE ALL ON FUNCTION public.bix_loan_capital_staked(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_assert_real_stake_funds(p_user uuid, p_usdt numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_led jsonb; l public.bix_leaders%ROWTYPE;
BEGIN
  IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO l FROM public.bix_leaders WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF l.owner_access = 'closed' THEN RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  IF NOT (l.status = 'approved' AND COALESCE(l.virtual_usd,0) > 0) THEN RETURN; END IF;
  -- The package claimed with the loan already spent the allowance: a later stake must never be booked as assistance.
  IF NOT l.sponsored_stake_used AND public.bix_loan_capital_staked(p_user, l.virtual_usd) THEN
    UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
    l.sponsored_stake_used := true;
  END IF;
  -- One-time allowance: the first staking after taking the loan/conditional package may use the sponsored balance.
  IF NOT l.sponsored_stake_used AND p_usdt <= COALESCE(l.virtual_usd,0) THEN
    UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
    -- Tell the funding guard that this very stake spends the assistance allowance.
    PERFORM set_config('bix.loan_stake', p_user::text, true);
    RETURN;
  END IF;
  v_led := public.bix_balance_ledger(p_user);
  IF COALESCE((v_led->>'withdrawable_usdt')::numeric,0) < p_usdt THEN
    RAISE EXCEPTION 'Sponsored / virtual balance can only be staked once (your loan/conditional package). Further staking needs real USDT (deposit & real bonus).';
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public.bix_assert_real_stake_funds(uuid, numeric) FROM PUBLIC, anon, authenticated;

-- Regression: allowance is refused once the package is staked, and still granted when it is not.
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
   PERFORM public.bix_assert_real_stake_funds(u2, 1);
   RAISE EXCEPTION 'ROLLBACK %', (COALESCE(current_setting('bix.loan_stake', true),'') = u2::text);
  EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  IF msg IS DISTINCT FROM 'ROLLBACK t' THEN RAISE EXCEPTION 'FAIL: unused allowance no longer granted (%)', msg; END IF;
 END IF;
END $t$;

-- Existing loan accounts whose package is already staked: allowance recorded as used.
UPDATE public.bix_leaders l SET sponsored_stake_used = true
 WHERE l.status='approved' AND l.virtual_usd>0 AND NOT l.sponsored_stake_used AND public.bix_loan_capital_staked(l.user_id, l.virtual_usd);

-- Stakes booked as assistance although a verified on-chain deposit paid for them. Balance-neutral.
DO $m$
DECLARE v_owner1 uuid; u uuid; r record; n int; v_after numeric;
BEGIN
 SELECT user_id INTO v_owner1 FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
 IF v_owner1 IS NULL THEN RAISE EXCEPTION 'FAIL: verified Owner 1 required'; END IF;

 CREATE TEMP TABLE _bix_fix ON COMMIT DROP AS
 -- a) loan account: package already staked, then a deposit-funded stake took the allowance flag
 SELECT s.id AS stake_id, s.user_id, 'loan_account'::text AS pattern,
   (SELECT w.id FROM public.wallet_transactions w WHERE w.user_id=s.user_id AND w.type='deposit' AND w.status='approved' AND w.verified_at IS NOT NULL
      AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<s.created_at ORDER BY w.created_at DESC LIMIT 1) AS dep_id,
   public.bix_wallet_balance_internal(s.user_id) AS bal_before
 FROM public.stakes s JOIN public.bix_leaders l ON l.user_id=s.user_id
 WHERE s.status='active' AND s.funded_vusdt AND s.wallet_auto_debit AND NOT s.wallet_debit_preserved AND s.payment_mode IN ('usdt','hybrid') AND s.amount_usd>0
   AND l.status='approved' AND l.virtual_usd>0
   AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=s.user_id)
   AND NOT EXISTS (SELECT 1 FROM public.vusdt_transfers v WHERE v.recipient_id=s.user_id)
   AND COALESCE((SELECT SUM(x.amount_usd) FROM public.stakes x WHERE x.user_id=s.user_id AND x.id<>s.id AND x.funded_vusdt AND x.status IN ('active','pending') AND x.created_at<s.created_at),0) >= l.virtual_usd
   AND COALESCE((SELECT SUM(w.net_usd) FROM public.wallet_transactions w WHERE w.user_id=s.user_id AND w.type='deposit' AND w.status='approved' AND w.verified_at IS NOT NULL
          AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<s.created_at),0)
     - COALESCE((SELECT SUM(w.amount_usd) FROM public.wallet_transactions w WHERE w.user_id=s.user_id AND w.type='withdraw' AND w.status IN ('approved','pending') AND w.created_at<=s.created_at),0)
     - GREATEST(COALESCE((SELECT SUM(x.amount_usd*CASE WHEN x.payment_mode='hybrid' THEN 0.7 ELSE 1 END) FROM public.stakes x
          WHERE x.user_id=s.user_id AND x.id<>s.id AND x.status<>'rejected' AND x.created_at<=s.created_at),0) - l.virtual_usd, 0)
     >= s.amount_usd*CASE WHEN s.payment_mode='hybrid' THEN 0.7 ELSE 1 END
 UNION ALL
 -- b) older stake of a member who never had assistance, fully covered by verified deposits, whose bonus is still held
 SELECT s.id, s.user_id, 'legacy_flag',
   (SELECT w.id FROM public.wallet_transactions w WHERE w.user_id=s.user_id AND w.type='deposit' AND w.status='approved' AND w.verified_at IS NOT NULL
      AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.net_usd>=s.amount_usd AND w.created_at<s.created_at
      AND NOT EXISTS (SELECT 1 FROM public.stakes x WHERE x.funding_reconciliation->>'verified_deposit_id'=w.id::text)
      ORDER BY w.created_at DESC LIMIT 1),
   public.bix_wallet_balance_internal(s.user_id)
 FROM public.stakes s
 WHERE s.status='active' AND s.funded_vusdt AND NOT s.wallet_auto_debit AND NOT s.wallet_debit_preserved AND s.payment_mode='usdt' AND s.amount_usd>0
   AND public.bix_stake_onchain_backed(s.user_id, s.id)
   AND NOT public.bix_is_sponsored_source(s.user_id, NULL)
   AND EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses b WHERE b.source_stake_id=s.id AND b.archived_at IS NULL);

 DELETE FROM _bix_fix WHERE dep_id IS NULL;

 IF NOT EXISTS (SELECT 1 FROM _bix_fix WHERE stake_id='6cf045db-2b0d-4a53-ac53-6eb0bb7b7530') THEN
  RAISE EXCEPTION 'FAIL: the reported stake is not recognised as deposit-funded';
 END IF;

 EXECUTE 'ALTER TABLE public.stakes DISABLE TRIGGER stakes_00_auto_funding';
 EXECUTE 'ALTER TABLE public.stakes DISABLE TRIGGER stakes_funding_reconciliation_guard';
 -- Automatic-debit stakes keep their debit by themselves; older stakes keep it through the preserved-debit record.
 UPDATE public.stakes s
  SET funded_vusdt=false, wallet_debit_preserved=(f.pattern='legacy_flag'),
      funding_reconciliation=CASE WHEN f.pattern='legacy_flag' THEN jsonb_build_object('original_funded_vusdt',true,
        'reason','Verified on-chain deposit preceded and covered the stake; historical debit preserved',
        'reviewed_at',now(),'reviewed_by',v_owner1,'verified_deposit_id',f.dep_id) END
  FROM _bix_fix f WHERE s.id=f.stake_id AND s.funded_vusdt;
 GET DIAGNOSTICS n = ROW_COUNT;
 EXECUTE 'ALTER TABLE public.stakes ENABLE TRIGGER stakes_00_auto_funding';
 EXECUTE 'ALTER TABLE public.stakes ENABLE TRIGGER stakes_funding_reconciliation_guard';
 IF n <> (SELECT count(*) FROM _bix_fix) THEN RAISE EXCEPTION 'FAIL: stake correction applied to % rows', n; END IF;

 FOR r IN SELECT * FROM _bix_fix LOOP
  v_after := public.bix_wallet_balance_internal(r.user_id);
  IF v_after IS DISTINCT FROM r.bal_before THEN RAISE EXCEPTION 'FAIL: balance of % changed from % to %', r.user_id, r.bal_before, v_after; END IF;
  IF NOT public.bix_active_bonus_real_source(r.user_id, r.stake_id) THEN RAISE EXCEPTION 'FAIL: stake % is not recognised as a real source', r.stake_id; END IF;
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id='a95fd1c0-8c60-4b69-b2a7-707704b69aab' AND funded_vusdt) THEN
  RAISE EXCEPTION 'FAIL: a loan package stake must stay an assistance source';
 END IF;

 FOR u IN SELECT DISTINCT b.user_id FROM public.bix_pending_network_bonuses b JOIN _bix_fix f ON f.stake_id=b.source_stake_id WHERE b.archived_at IS NULL LOOP
  PERFORM public.bix_release_pending_bonuses(u);
 END LOOP;

 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses b JOIN _bix_fix f ON f.stake_id=b.source_stake_id
            WHERE b.archived_at IS NULL AND public.bix_network_bonus_can_release(b.user_id,b.member_id,b.source_stake_id)) THEN
  RAISE EXCEPTION 'FAIL: a releasable bonus of a corrected stake is still held';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE id='d9dde491-8922-421e-8cc2-57d10200971b'
                 AND source_stake_id='6cf045db-2b0d-4a53-ac53-6eb0bb7b7530' AND kind='direct' AND usdt_amount=0.5 AND bix_amount=1 AND claimed_at IS NULL) THEN
  RAISE EXCEPTION 'FAIL: the sponsor bonus of the reported stake was not released to the bonus card';
 END IF;
 FOR r IN SELECT * FROM _bix_fix LOOP
  IF public.bix_wallet_balance_internal(r.user_id) IS DISTINCT FROM r.bal_before THEN RAISE EXCEPTION 'FAIL: balance of % changed after release', r.user_id; END IF;
 END LOOP;
END $m$;