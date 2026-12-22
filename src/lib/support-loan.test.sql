-- Privileged rollback regression: RESULT means every assertion passed and changes were rolled back.
DO $t$
DECLARE owner uuid; op uuid; a1 uuid; a2 uuid; rejected boolean; w0 numeric; w1 numeric; b0 record; b1 record; n0 int; n1 int; s jsonb; r jsonb;
BEGIN
  SELECT id INTO owner FROM auth.users WHERE lower(email)='bixdevpras@gmail.com';
  SELECT user_id INTO op FROM public.bix_support_operators LIMIT 1;
  SELECT rc.user_id INTO a1 FROM public.referral_codes rc WHERE public.bix_support_loan_block(rc.user_id) IS NULL AND rc.user_id<>owner
    AND NOT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=rc.user_id) LIMIT 1;
  SELECT rc.user_id INTO a2 FROM public.referral_codes rc WHERE public.bix_growth_excluded(rc.user_id) AND NOT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=rc.user_id) LIMIT 1;
  IF owner IS NULL OR op IS NULL OR a1 IS NULL OR a2 IS NULL THEN RAISE EXCEPTION 'FAIL subjects'; END IF;
  INSERT INTO public.bix_messages(sender_id,recipient_id,body) VALUES (a1,op,'test loan request'),(a2,op,'test loan request');
  w0:=public.bix_wallet_balance(a1); SELECT * INTO b0 FROM public.bix_asset_balances(a1);
  SELECT count(*) INTO n0 FROM public.stakes WHERE user_id=a1;

  PERFORM set_config('request.jwt.claims',json_build_object('sub',a1,'role','authenticated')::text,true);
  rejected:=false; BEGIN PERFORM public.bix_support_loan_grant(op,a1,100); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Owner 1 only'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL member self-approve'; END IF;
  rejected:=false; BEGIN PERFORM public.bix_support_loan_state(a1); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Owner 1 only'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL member state'; END IF;

  PERFORM set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  IF public.bix_support_loan_state(a2)->>'reason' IS DISTINCT FROM 'network' THEN RAISE EXCEPTION 'FAIL admin2 state'; END IF;
  rejected:=false; BEGIN PERFORM public.bix_support_loan_grant(op,a2,100); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Akun pinjaman hanya untuk jaringan Admin 1'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL admin2 grant'; END IF;
  rejected:=false; BEGIN PERFORM public.bix_support_loan_grant(op,a1,250); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Nilai pinjaman tidak tersedia'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL odd amount'; END IF;
  s:=public.bix_support_loan_state(a1);
  IF NOT (s->>'eligible')::boolean OR jsonb_array_length(s->'amounts')<>4 THEN RAISE EXCEPTION 'FAIL eligible state %', s; END IF;

  r:=public.bix_support_loan_grant(op,a1,500);
  SELECT count(*) INTO n1 FROM public.stakes WHERE user_id=a1;
  IF n1<>n0+1 OR NOT EXISTS(SELECT 1 FROM public.stakes WHERE id=(r->>'stake_id')::uuid AND user_id=a1 AND status='active' AND lock_days=360 AND amount_usd=500 AND funded_vusdt) THEN RAISE EXCEPTION 'FAIL stake'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.bix_leaders WHERE user_id=a1 AND status='approved' AND virtual_usd=500 AND support_kind='loan' AND turnover_multiple=5) THEN RAISE EXCEPTION 'FAIL loan record'; END IF;
  w1:=public.bix_wallet_balance(a1); SELECT * INTO b1 FROM public.bix_asset_balances(a1);
  IF w1 IS DISTINCT FROM w0 OR b1.usdt_balance IS DISTINCT FROM b0.usdt_balance OR b1.bix_balance IS DISTINCT FROM b0.bix_balance THEN
    RAISE EXCEPTION 'FAIL wallet moved: % -> %, % -> %', w0, w1, b0, b1; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.bix_messages WHERE sender_id=op AND recipient_id=a1 AND meta->>'loan_usd'='500') THEN RAISE EXCEPTION 'FAIL chat notice'; END IF;
  IF public.bix_support_loan_state(a1)->>'reason' IS DISTINCT FROM 'exists' THEN RAISE EXCEPTION 'FAIL state after'; END IF;
  rejected:=false; BEGIN PERFORM public.bix_support_loan_grant(op,a1,100); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Member ini sudah memiliki akun pinjaman'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL double loan'; END IF;
  RAISE EXCEPTION 'RESULT: member and Admin 2 network refused, odd amount refused, $500 became one active 360-day stake with wallet % unchanged, chat notice sent, second loan refused; rollback', w1;
END $t$;
