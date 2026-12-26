DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.bix_stake_auto_funding_guard()'::regprocedure);
  n := replace(d, $a$required_usdt:=NEW.amount_usd*CASE WHEN NEW.payment_mode='hybrid' THEN 0.7 ELSE 1 END;$a$,
    $b$required_usdt:=NEW.amount_usd*CASE WHEN NEW.payment_mode='hybrid' THEN 0.7 ELSE 1 END;
 -- Deposit promo: the grant written just before this stake covers its subsidy, so only the member's own share must be verified money.
 IF NEW.payment_mode='usdt' THEN required_usdt:=required_usdt-COALESCE((SELECT subsidy_usd FROM public.bix_deposit_promo_grants WHERE user_id=NEW.user_id AND stake_id IS NULL),0); END IF;$b$);
  IF n = d THEN RAISE EXCEPTION 'guard anchor missing'; END IF;
  EXECUTE n;
END $do$;

DO $do$
DECLARE u uuid; sid uuid; b0 numeric; b1 numeric; b2 numeric; f1 numeric; v_funded boolean; v_backed boolean; v_src text; v_second boolean := false; v_ref numeric; v_pen numeric; v_msg text := '';
BEGIN
  SELECT r.user_id INTO u FROM public.referral_codes r JOIN auth.users a ON a.id = r.user_id AND a.email_confirmed_at IS NOT NULL
   WHERE NOT public.bix_growth_excluded(r.user_id) AND NOT EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id = r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = r.user_id) AND NOT public.bix_virtual_stake_ok(r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.stakes s WHERE s.user_id = r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id = r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.vusdt_transfers v WHERE v.recipient_id = r.user_id OR v.sender_id = r.user_id)
     AND public.bix_wallet_balance_internal(r.user_id) = 0
     AND COALESCE((public.bix_stake_modes_for(r.user_id)->>'usdt')::boolean, false) LIMIT 1;
  IF u IS NULL OR NOT EXISTS (SELECT 1 FROM public.packages WHERE id = 'SPARK' AND enabled AND NOT retired AND price_usd = 30 AND (duration_apys->>'360')::numeric > 0) THEN
    RAISE NOTICE 'deposit promo selftest skipped'; RETURN;
  END IF;
  BEGIN
    UPDATE public.bix_deposit_promo_control SET enabled = true, budget_usd = 100;
    INSERT INTO public.wallet_transactions (user_id, type, amount_usd, fee_usd, net_usd, status, tx_hash, verified_at, network)
      VALUES (u, 'deposit', 15, 0, 15, 'approved', '0x' || repeat('ab', 32), now(), 'bep20');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    b0 := public.bix_wallet_balance_internal(u);
    sid := public.bix_deposit_promo_stake('SPARK', 360);
    SELECT funded_vusdt INTO v_funded FROM public.stakes WHERE id = sid;
    b1 := public.bix_wallet_balance_internal(u); f1 := public.bix_verified_stake_funds(u);
    v_backed := public.bix_stake_onchain_backed(u, sid);
    SELECT source INTO v_src FROM public.bix_profit_sources(u) LIMIT 1;
    BEGIN PERFORM public.bix_deposit_promo_stake('SPARK', 360); v_second := true; EXCEPTION WHEN OTHERS THEN v_second := false; END;
    PERFORM public.bix_unstake(sid);
    SELECT refund_usd, penalty_pct INTO v_ref, v_pen FROM public.stakes WHERE id = sid;
    b2 := public.bix_wallet_balance_internal(u);
    RAISE EXCEPTION 'SELFTEST_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'SELFTEST_ROLLBACK' THEN v_msg := SQLERRM; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_msg <> '' THEN RAISE EXCEPTION 'selftest error: %', v_msg; END IF;
  IF b0 <> 15 OR b1 <> 0 OR f1 <> 0 OR v_funded OR NOT v_backed OR v_src <> 'real' OR v_second
     OR v_ref <> round(15 * (1 - v_pen / 100), 2) OR b2 <> v_ref THEN
    RAISE EXCEPTION 'selftest failed: b0=% b1=% f1=% funded=% backed=% src=% second=% ref=% pen=% b2=%', b0, b1, f1, v_funded, v_backed, v_src, v_second, v_ref, v_pen, b2;
  END IF;
  IF EXISTS (SELECT 1 FROM public.bix_deposit_promo_grants) OR (SELECT enabled FROM public.bix_deposit_promo_control WHERE id = 1) THEN RAISE EXCEPTION 'selftest left data behind'; END IF;
END $do$;