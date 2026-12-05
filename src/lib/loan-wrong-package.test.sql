-- Assistance package rule: only the exact package (100% USDT, 360 days) spends it; another amount cancels it
-- (regular account) even when that request is refused; wrong duration is refused without cancelling.
-- Privileged connection only; fixtures roll back.
DO $t$
DECLARE owner_id uuid; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); msg text; sid uuid;
BEGIN
 BEGIN
  SELECT user_id INTO owner_id FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
  IF owner_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.packages WHERE id='EXPLORER' AND enabled AND NOT retired AND price_usd=100 AND (duration_apys->>'360')::numeric > 0)
     OR NOT EXISTS (SELECT 1 FROM public.packages WHERE id='SEED' AND enabled AND NOT retired AND price_usd=10 AND (duration_apys->>'360')::numeric > 0)
  THEN RAISE EXCEPTION 'Owner, SEED and EXPLORER fixtures required'; END IF;
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,scope,reviewed_at)
   VALUES (a,'approved',100,true,5,'global',now()),(b,'approved',100,true,5,'global',now()),(c,'approved',100,true,5,'global',now()),(d,'approved',100,true,5,'global',now());
  INSERT INTO public.referral_codes(user_id,code,referred_by) VALUES (a,'TEST-'||a::text,owner_id),(b,'TEST-'||b::text,owner_id),(c,'TEST-'||c::text,owner_id),(d,'TEST-'||d::text,owner_id);
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,verified_at,tx_hash)
   VALUES (b,'deposit',100,100,'approved',now(),'0x'||repeat('a',63)||'1'),(c,'deposit',100,100,'approved',now(),'0x'||repeat('a',63)||'2');

  -- 1. Wrong amount without own USDT: request refused (NULL), assistance cancelled, nothing staked.
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  IF (public.bix_my_loan_allowance()->>'usd')::numeric <> 100 THEN RAISE EXCEPTION 'FAIL 0: unused package not reported'; END IF;
  sid := public.request_bix_duration_stake_mode('SEED',30,'usdt');
  IF sid IS NOT NULL OR EXISTS (SELECT 1 FROM public.stakes WHERE user_id=a) THEN RAISE EXCEPTION 'FAIL 1: wrong amount without own USDT was staked'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=a AND status='rejected' AND cancel_reason='wrong_package' AND expired_at IS NULL) THEN RAISE EXCEPTION 'FAIL 1: assistance not cancelled on a refused wrong amount'; END IF;
  IF public.bix_wallet_balance_internal(a) <> 0 OR public.bix_requires_360(a) THEN RAISE EXCEPTION 'FAIL 1: account not regular (balance %)', public.bix_wallet_balance_internal(a); END IF;

  -- 2. Exact package: spends the assistance and stays an assistance account.
  PERFORM set_config('request.jwt.claim.sub', d::text, true);
  sid := public.request_bix_duration_stake_mode('EXPLORER',360,'usdt');
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=sid AND funded_vusdt AND amount_usd=100) THEN RAISE EXCEPTION 'FAIL 2: package stake not booked as assistance'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=d AND status='approved' AND sponsored_stake_used AND cancel_reason IS NULL) THEN RAISE EXCEPTION 'FAIL 2: assistance not kept after the right package'; END IF;
  IF (public.bix_my_loan_allowance()->>'usd')::numeric <> 0 THEN RAISE EXCEPTION 'FAIL 2: package still reported unused'; END IF;

  -- 3. Wrong amount paid with own verified deposit: assistance cancelled, regular account, real stake.
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  sid := public.request_bix_duration_stake_mode('SEED',360,'usdt');
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=b AND status='rejected' AND cancel_reason='wrong_package' AND expired_at IS NULL) THEN RAISE EXCEPTION 'FAIL 3: assistance not cancelled'; END IF;
  IF sid IS NULL OR NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=sid AND NOT funded_vusdt AND amount_usd=10) THEN RAISE EXCEPTION 'FAIL 3: own-USDT stake missing or booked as assistance'; END IF;
  IF public.bix_wallet_balance_internal(b) <> 90 THEN RAISE EXCEPTION 'FAIL 3: balance % instead of 90', public.bix_wallet_balance_internal(b); END IF;

  -- 4. Right amount, wrong duration: refused with an error, assistance untouched.
  IF EXISTS (SELECT 1 FROM public.packages WHERE id='EXPLORER' AND (duration_apys->>'30')::numeric > 0) THEN
   PERFORM set_config('request.jwt.claim.sub', c::text, true);
   msg := NULL;
   BEGIN PERFORM public.request_bix_duration_stake_mode('EXPLORER',30,'usdt'); EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
   IF msg IS NULL OR msg NOT LIKE '%360 hari%' THEN RAISE EXCEPTION 'FAIL 4: wrong duration not refused (%)', msg; END IF;
   IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=c AND status='approved' AND NOT sponsored_stake_used) THEN RAISE EXCEPTION 'FAIL 4: refused duration changed the assistance'; END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE='ZX002', MESSAGE='Rollback temporary wrong-package fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
END $t$;
