CREATE OR REPLACE FUNCTION public.bix_deposit_promo_stake_subsidy(p_stake uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  -- Linked grant for later reads; the not-yet-linked grant for the stake being inserted, so insert-time triggers already see the subsidy.
  SELECT COALESCE((SELECT g.subsidy_usd FROM public.bix_deposit_promo_grants g JOIN public.stakes s ON s.id = p_stake
    WHERE g.stake_id = p_stake
       OR (g.stake_id IS NULL AND g.user_id = s.user_id AND s.created_at >= g.created_at AND s.wallet_auto_debit AND s.payment_mode = 'usdt' AND s.package_id = g.package_id)
    LIMIT 1), 0)
$fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_stake_subsidy(uuid) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('public.bix_deposit_promo_stake(text,integer)'::regprocedure);
  n := replace(d, $a$UPDATE public.bix_deposit_promo_grants SET stake_id = v_stake WHERE user_id = u;$a$,
    $b$UPDATE public.bix_deposit_promo_grants SET stake_id = v_stake WHERE user_id = u;
  -- The card of a promo package is worth the member's own share only, so the subsidy cannot leave through a card sale.
  UPDATE public.bix_nft_cards SET value_usd = p.price_usd - v_half WHERE stake_id = v_stake;$b$);
  IF n = d THEN RAISE EXCEPTION 'promo stake anchor missing'; END IF;
  EXECUTE n;
END $do$;

DO $do$
DECLARE u uuid; sid uuid; v_card numeric; v_cards int; v_linked numeric; v_unlinked numeric; v_msg text := '';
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
      VALUES (u, 'deposit', 15, 0, 15, 'approved', '0x' || repeat('cd', 32), now(), 'bep20');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    sid := public.bix_deposit_promo_stake('SPARK', 360);
    SELECT count(*), max(value_usd) INTO v_cards, v_card FROM public.bix_nft_cards WHERE stake_id = sid;
    v_linked := public.bix_deposit_promo_stake_subsidy(sid);
    UPDATE public.bix_deposit_promo_grants SET stake_id = NULL WHERE user_id = u;
    v_unlinked := public.bix_deposit_promo_stake_subsidy(sid);
    RAISE EXCEPTION 'SELFTEST_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'SELFTEST_ROLLBACK' THEN v_msg := SQLERRM; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_msg <> '' THEN RAISE EXCEPTION 'selftest error: %', v_msg; END IF;
  IF v_linked <> 15 OR v_unlinked <> 15 OR (v_cards > 0 AND v_card <> 15) THEN
    RAISE EXCEPTION 'selftest failed: linked=% unlinked=% cards=% card=%', v_linked, v_unlinked, v_cards, v_card;
  END IF;
  IF EXISTS (SELECT 1 FROM public.bix_deposit_promo_grants) OR (SELECT enabled FROM public.bix_deposit_promo_control WHERE id = 1) THEN RAISE EXCEPTION 'selftest left data behind'; END IF;
END $do$;