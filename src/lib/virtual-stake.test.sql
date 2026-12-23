-- Privileged rollback regression: RESULT means every assertion passed and changes were rolled back.
-- Owner 1 and an account it selected stake with virtual balance (booked funded_vusdt, wallet debited, no real-stake promo);
-- a member cannot select itself or read the list; an empty balance is still refused.
DO $t$
DECLARE o uuid; pk text; sid uuid; f boolean; b0 numeric; b1 numeric; m uuid; mcode text; rejected boolean := false; sid2 uuid; f2 boolean; mb0 numeric; mb1 numeric;
BEGIN
  SELECT user_id INTO o FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
  SELECT id INTO pk FROM public.packages WHERE enabled AND NOT retired AND price_usd=500 AND (duration_apys->>'360')::numeric>0 LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',o,'role','authenticated')::text, true);
  b0 := public.bix_vusdt_balance(o);
  sid := public.request_bix_duration_stake_mode(pk, 360, 'usdt');
  SELECT funded_vusdt INTO f FROM public.stakes WHERE id=sid;
  b1 := public.bix_vusdt_balance(o);
  IF sid IS NULL OR NOT f OR b0-b1 <> 500 THEN RAISE EXCEPTION 'FAIL owner stake'; END IF;
  SELECT r.user_id, r.code INTO m, mcode FROM public.referral_codes r
   WHERE NOT public.bix_growth_excluded(r.user_id) AND r.user_id<>o
     AND NOT EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id=r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=r.user_id)
     AND NOT EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=r.user_id) LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',m,'role','authenticated')::text, true);
  BEGIN PERFORM public.bix_virtual_stake_allow_set(mcode,true); EXCEPTION WHEN OTHERS THEN rejected := SQLERRM LIKE 'Hanya Admin 1%'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL self allow'; END IF;
  IF public.bix_virtual_stake_state(0) IS NOT NULL THEN RAISE EXCEPTION 'FAIL member reads list'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',o,'role','authenticated')::text, true);
  PERFORM public.bix_virtual_stake_allow_set(mcode,true);
  INSERT INTO public.vusdt_transfers(sender_id,recipient_id,sender_code,recipient_code,amount_usd) VALUES (o,m,(SELECT code FROM public.referral_codes WHERE user_id=o),mcode,500);
  PERFORM set_config('request.jwt.claims', json_build_object('sub',m,'role','authenticated')::text, true);
  mb0 := public.bix_vusdt_balance(m);
  sid2 := public.request_bix_duration_stake_mode(pk, 360, 'usdt');
  SELECT funded_vusdt INTO f2 FROM public.stakes WHERE id=sid2;
  mb1 := public.bix_vusdt_balance(m);
  IF sid2 IS NULL OR NOT f2 OR mb0-mb1 <> 500 THEN RAISE EXCEPTION 'FAIL selected stake'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_stake_promo_rewards WHERE stake_id IN (sid,sid2)) THEN RAISE EXCEPTION 'FAIL promo paid on virtual stake'; END IF;
  rejected := false;
  BEGIN PERFORM public.request_bix_duration_stake_mode(pk, 360, 'usdt'); EXCEPTION WHEN OTHERS THEN rejected := SQLERRM = 'Insufficient USDT balance'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL empty balance not refused'; END IF;
  RAISE EXCEPTION 'RESULT: owner and selected account stake virtual with a 500 debit, self-select and empty balance refused; rollback';
END $t$;
