-- Privileged rollback-only regression. Run with an ephemeral verified test account.
DO $test$
DECLARE
 u uuid := '271010e3-9ad7-499c-a486-05b0bc52fbe3'; owner_id uuid; owner2 uuid; sid uuid; sid2 uuid; d integer; c jsonb; msg text; count_before bigint;
BEGIN
 BEGIN
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=u AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Verified ephemeral test account required'; END IF;
  SELECT user_id INTO owner_id FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
  SELECT user_id INTO owner2 FROM public.user_roles WHERE role='reviewer' AND public.bix_growth_excluded(user_id) LIMIT 1;
  SELECT key::integer INTO d FROM public.packages p,jsonb_each_text(p.duration_apys) WHERE p.id='SEED' AND p.enabled AND NOT p.retired AND value::numeric>0 LIMIT 1;
  IF owner_id IS NULL OR owner2 IS NULL OR d IS NULL THEN RAISE EXCEPTION 'Owner lanes and an open SEED duration required'; END IF;

  -- Each explicit access rule is exercised against the actual server helper.
  IF NOT public.bix_stake_promo_eligible(true,false,false,false,true,true) THEN RAISE EXCEPTION 'FAIL: real active Admin 1 stake excluded'; END IF;
  IF public.bix_stake_promo_eligible(false,false,false,false,true,true) THEN RAISE EXCEPTION 'FAIL: closed promo pays'; END IF;
  IF public.bix_stake_promo_eligible(true,true,false,false,true,true) THEN RAISE EXCEPTION 'FAIL: Admin 2 receives reward'; END IF;
  IF public.bix_stake_promo_eligible(true,false,true,false,true,true) THEN RAISE EXCEPTION 'FAIL: assistance receives reward'; END IF;
  IF public.bix_stake_promo_eligible(true,false,false,true,true,true) THEN RAISE EXCEPTION 'FAIL: clone receives reward'; END IF;
  IF public.bix_stake_promo_eligible(true,false,false,false,false,true) THEN RAISE EXCEPTION 'FAIL: unverified email receives reward'; END IF;
  IF public.bix_stake_promo_eligible(true,false,false,false,true,false) THEN RAISE EXCEPTION 'FAIL: pending stake pays'; END IF;

  INSERT INTO public.referral_codes(user_id,code,referred_by) VALUES(u,'TEST-'||u::text,owner_id);
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  msg:=NULL;
  BEGIN PERFORM public.bix_stake_promo_save(true,'{"SEED":2.5}',now()); EXCEPTION WHEN OTHERS THEN msg:=SQLERRM; END;
  IF msg IS DISTINCT FROM 'Hanya Admin 1' THEN RAISE EXCEPTION 'FAIL: member can change promo (%)',msg; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  c:=public.bix_stake_promo_admin();
  c:=public.bix_stake_promo_save(true,'{"SEED":2.5,"SPARK":7.25}',(c->>'updatedAt')::timestamptz);
  IF NOT(c->>'enabled')::boolean OR (c->'amounts'->>'SEED')::numeric<>2.5 THEN RAISE EXCEPTION 'FAIL: canonical configuration mismatch'; END IF;
  msg:=NULL;
  BEGIN PERFORM public.bix_stake_promo_save(true,'{"SEED":-1}',(c->>'updatedAt')::timestamptz); EXCEPTION WHEN OTHERS THEN msg:=SQLERRM; END;
  IF msg IS NULL THEN RAISE EXCEPTION 'FAIL: negative reward accepted'; END IF;

  -- Temporary verified-inflow fixture: never persists or claims to be a real deposit.
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,verified_at,tx_hash)
   VALUES(u,'deposit',100,100,'approved',now(),'0x'||repeat('b',64));
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  sid:=public.request_bix_duration_stake_mode('SEED',d,'usdt');
  IF NOT EXISTS(SELECT 1 FROM public.bix_stake_promo_rewards r JOIN public.bix_allocations a ON a.id=r.allocation_id WHERE r.stake_id=sid AND r.amount_bix=2.5 AND a.amount_bix=2.5 AND a.user_id=u) THEN RAISE EXCEPTION 'FAIL: successful stake did not credit exactly 2.5 BIX'; END IF;
  UPDATE public.stakes SET status='active' WHERE id=sid;
  IF (SELECT count(*) FROM public.bix_allocations WHERE user_id=u AND note LIKE 'Promo staking %')<>1 THEN RAISE EXCEPTION 'FAIL: repeated status update pays twice'; END IF;

  -- Every separate successful stake receives its package reward.
  sid2:=public.request_bix_duration_stake_mode('SEED',d,'usdt');
  IF (SELECT count(*) FROM public.bix_stake_promo_rewards WHERE user_id=u)<>2 THEN RAISE EXCEPTION 'FAIL: second successful stake did not receive promo'; END IF;
  SELECT count(*) INTO count_before FROM public.bix_allocations WHERE user_id=u;
  PERFORM public.bix_stake_tier_award(u);
  IF (SELECT count(*) FROM public.bix_allocations WHERE user_id=u)<>count_before THEN RAISE EXCEPTION 'FAIL: old tier award still credits BIX'; END IF;

  -- Actual ancestry, not a client label, decides exclusion.
  UPDATE public.referral_codes SET referred_by=owner2 WHERE user_id=u;
  IF NOT public.bix_growth_excluded(u) OR (public.bix_stake_promo_me()->>'enabled')::boolean THEN RAISE EXCEPTION 'FAIL: Admin 2 ancestry does not hide promo'; END IF;
  sid2:=public.request_bix_duration_stake_mode('SEED',d,'usdt');
  IF EXISTS(SELECT 1 FROM public.bix_stake_promo_rewards WHERE stake_id=sid2) THEN RAISE EXCEPTION 'FAIL: Admin 2 stake paid'; END IF;

  UPDATE public.referral_codes SET referred_by=owner_id WHERE user_id=u;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  c:=public.bix_stake_promo_save(false,'{"SEED":2.5}',(c->>'updatedAt')::timestamptz);
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  sid2:=public.request_bix_duration_stake_mode('SEED',d,'usdt');
  IF EXISTS(SELECT 1 FROM public.bix_stake_promo_rewards WHERE stake_id=sid2) THEN RAISE EXCEPTION 'FAIL: closed promo credited a reward'; END IF;
  IF (SELECT sum(amount_bix) FROM public.bix_stake_promo_rewards WHERE user_id=u)<>5 THEN RAISE EXCEPTION 'FAIL: previous rewards changed when closing'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX003',MESSAGE='Rollback all promo fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX003' THEN NULL;
 END;
END $test$;
