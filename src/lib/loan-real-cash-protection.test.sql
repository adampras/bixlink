-- Loan rules: an ended loan never reduces real cash; a met target settles the loan and restarts its profit from zero.
-- Self-check with temporary accounts; everything inside rolls back.
DO $test$
DECLARE a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); d uuid := gen_random_uuid(); pkg text; s_a uuid; s_b uuid; denied boolean := false; v numeric;
BEGIN
 BEGIN
  SELECT id INTO pkg FROM public.packages WHERE enabled AND NOT retired LIMIT 1;
  IF pkg IS NULL THEN RAISE EXCEPTION 'FAIL: package fixture required'; END IF;
  -- A) ended loan never eats real cash; claimed loan profit is forfeited, not released.
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,created_at,support_kind,owner_access)
   VALUES (a,'approved',1000,true,5,now()-interval '40 days','loan','normal'),(b,'approved',100,true,5,now()-interval '5 days','loan','normal');
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (a,pkg,1000,36.5,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',false) RETURNING id INTO s_a;
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,created_at) VALUES (a,'reward',550,550,'approved',now()-interval '2 days');
  INSERT INTO public.bix_profit_claims(user_id,stake_id,profit_usd,usdt_amount,bix_amount,price_usd,source) VALUES (a,s_a,7,5,2,1,'bantuan'),(a,s_a,60,45,15,1,'bantuan');
  v := public.bix_wallet_balance_internal(a);
  IF v <> 550 THEN RAISE EXCEPTION 'FAIL: fixture balance %', v; END IF;
  BEGIN UPDATE public.bix_leaders SET virtual_usd=500 WHERE user_id=a; EXCEPTION WHEN OTHERS THEN denied := true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: loan capital reduced below its running package'; END IF;
  UPDATE public.bix_leaders SET status='rejected', expired_at=now(), reviewed_at=now() WHERE user_id=a;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=s_a AND status='unstaked' AND loan_closed_at IS NOT NULL AND refund_usd=1000) THEN RAISE EXCEPTION 'FAIL: ended loan package still open'; END IF;
  v := public.bix_wallet_balance_internal(a);
  IF v <> 500 THEN RAISE EXCEPTION 'FAIL: balance after ended loan is % instead of 500 (550 - 50 loan profit)', v; END IF;
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,created_at) VALUES (a,'reward',1000,1000,'approved',now());
  v := public.bix_wallet_balance_internal(a);
  IF v <> 1500 THEN RAISE EXCEPTION 'FAIL: new cash after ended loan shows % instead of 1500', v; END IF;
  -- B) target met: loan settled once, locked loan profit restarts from zero and stays qualified.
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (b,pkg,100,36.5,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',false) RETURNING id INTO s_b;
  IF public.bix_loan_settle(b) THEN RAISE EXCEPTION 'FAIL: settled without turnover'; END IF;
  INSERT INTO public.referral_codes(user_id,code,referred_by) VALUES (d,'TST-'||left(d::text,8),b);
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (d,pkg,500,36.5,360,'active',now(),now(),false,'usdt',false);
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=b AND qualified_at IS NOT NULL) THEN
   PERFORM public.bix_loan_settle(b);
   RAISE EXCEPTION 'FAIL: 5x turnover did not settle the loan on staking';
  END IF;
  SELECT profit_usd INTO v FROM public.bix_profit_claims WHERE stake_id=s_b AND forfeited AND usdt_amount=0 AND bix_amount=0;
  IF v IS NULL OR abs(v-1) > 0.01 THEN RAISE EXCEPTION 'FAIL: locked loan profit not reset (%)', v; END IF;
  IF public.bix_profit_forfeit_open(s_b) > 0.001 THEN RAISE EXCEPTION 'FAIL: profit did not restart from zero'; END IF;
  IF NOT (public.bix_leader_status_raw(b)->>'qualified')::boolean THEN RAISE EXCEPTION 'FAIL: settled loan not qualified'; END IF;
  UPDATE public.stakes SET status='unstaked', unstaked_at=now() WHERE user_id=d;
  IF NOT (public.bix_leader_status_raw(b)->>'qualified')::boolean THEN RAISE EXCEPTION 'FAIL: settlement was not permanent'; END IF;
  IF public.bix_loan_settle(b) THEN RAISE EXCEPTION 'FAIL: loan settled twice'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX002', MESSAGE='Rollback temporary loan fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
END $test$;
