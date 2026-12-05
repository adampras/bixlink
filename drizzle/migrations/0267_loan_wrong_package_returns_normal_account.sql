ALTER TABLE public.bix_leaders ADD COLUMN IF NOT EXISTS cancel_reason text;
COMMENT ON COLUMN public.bix_leaders.cancel_reason IS 'Why the assistance ended without expiry: wrong_package = the member staked another amount with own USDT, so the account became a regular account.';

-- Unused assistance package of the signed-in member (0 when none); drives the staking warning.
CREATE OR REPLACE FUNCTION public.bix_my_loan_allowance()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
 SELECT jsonb_build_object('usd', COALESCE((SELECT l.virtual_usd FROM public.bix_leaders l
   WHERE l.user_id = auth.uid() AND l.status = 'approved' AND l.virtual_usd > 0 AND NOT l.sponsored_stake_used
     AND l.owner_access <> 'closed' AND public.bix_lock_exempt_reason(l.user_id) IS NULL
     AND NOT public.bix_loan_capital_staked(l.user_id, l.virtual_usd)), 0), 'days', 360)
$fn$;
REVOKE ALL ON FUNCTION public.bix_my_loan_allowance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_my_loan_allowance() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_assert_real_stake_funds(p_user uuid, p_usdt numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_led jsonb; l public.bix_leaders%ROWTYPE;
  v_mode text := COALESCE(current_setting('bix.stake_mode', true), '');
  v_days text := COALESCE(current_setting('bix.stake_days', true), '');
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
  IF NOT l.sponsored_stake_used THEN
    -- Right amount, wrong terms: refused, the assistance stays.
    IF v_mode = 'hybrid' AND round(p_usdt / 0.7, 2) = l.virtual_usd THEN
      RAISE EXCEPTION 'Paket bantuan % USDT harus dibayar 100%% USDT.', trim_scale(l.virtual_usd);
    END IF;
    IF v_mode <> 'hybrid' AND p_usdt = l.virtual_usd THEN
      IF v_days <> '' AND v_days <> '360' THEN
        RAISE EXCEPTION 'Paket bantuan % USDT hanya berlaku untuk durasi 360 hari.', trim_scale(l.virtual_usd);
      END IF;
      -- One-time allowance: the stake that equals the assistance package spends it.
      UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
      PERFORM set_config('bix.loan_stake', p_user::text, true);
      RETURN;
    END IF;
    -- Another amount: the assistance is cancelled and the account is a regular account from here on.
    UPDATE public.bix_leaders SET status = 'rejected', expired_at = NULL, reviewed_at = now(), cancel_reason = 'wrong_package' WHERE user_id = p_user;
    IF COALESCE(public.bix_vusdt_balance(p_user), 0) < p_usdt THEN
      RAISE EXCEPTION 'Nominal ini tidak sesuai paket bantuan Anda (% USDT). Pilih paket % USDT durasi 360 hari, atau gunakan saldo USDT milik sendiri untuk nominal lain.', trim_scale(l.virtual_usd), trim_scale(l.virtual_usd);
    END IF;
    RETURN;
  END IF;
  v_led := public.bix_balance_ledger(p_user);
  IF COALESCE((v_led->>'withdrawable_usdt')::numeric,0) < p_usdt THEN
    RAISE EXCEPTION 'Sponsored / virtual balance can only be staked once (your loan/conditional package). Further staking needs real USDT (deposit & real bonus).';
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public.bix_assert_real_stake_funds(uuid, numeric) FROM PUBLIC, anon, authenticated;

-- Staking requests tell the guard which duration and payment mode is being requested.
DO $patch$
DECLARE d text; n text;
BEGIN
 d := pg_get_functiondef('public.request_bix_duration_stake(text,integer)'::regprocedure);
 n := replace(d, 'PERFORM public.bix_assert_real_stake_funds(auth.uid(), p.price_usd);',
   'PERFORM set_config(''bix.stake_days'', p_days::text, true); PERFORM set_config(''bix.stake_mode'', ''usdt'', true); PERFORM public.bix_assert_real_stake_funds(auth.uid(), p.price_usd);');
 IF n = d THEN RAISE EXCEPTION 'Pattern not found in request_bix_duration_stake'; END IF;
 EXECUTE n;
 d := pg_get_functiondef('public.request_bix_duration_stake_mode(text,integer,text)'::regprocedure);
 n := replace(d, 'PERFORM public.bix_assert_real_stake_funds(auth.uid(), p.price_usd*0.7);',
   'PERFORM set_config(''bix.stake_days'', p_days::text, true); PERFORM set_config(''bix.stake_mode'', ''hybrid'', true); PERFORM public.bix_assert_real_stake_funds(auth.uid(), p.price_usd*0.7);');
 IF n = d THEN RAISE EXCEPTION 'Pattern not found in request_bix_duration_stake_mode'; END IF;
 EXECUTE n;
END $patch$;

-- Regression: every fixture rolls back.
DO $t$
DECLARE owner_id uuid; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); msg text; sid uuid;
BEGIN
 BEGIN
  SELECT user_id INTO owner_id FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
  IF owner_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.packages WHERE id='EXPLORER' AND enabled AND NOT retired AND price_usd=100 AND (duration_apys->>'360')::numeric > 0)
     OR NOT EXISTS (SELECT 1 FROM public.packages WHERE id='SEED' AND enabled AND NOT retired AND price_usd=10 AND (duration_apys->>'360')::numeric > 0)
  THEN RAISE EXCEPTION 'Owner, SEED and EXPLORER fixtures required'; END IF;
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,scope,reviewed_at)
   VALUES (a,'approved',100,true,5,'global',now()),(b,'approved',100,true,5,'global',now()),(c,'approved',100,true,5,'global',now());
  INSERT INTO public.referral_codes(user_id,code,referred_by) VALUES (a,'TEST-'||a::text,owner_id),(b,'TEST-'||b::text,owner_id),(c,'TEST-'||c::text,owner_id);
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,verified_at,tx_hash)
   VALUES (b,'deposit',100,100,'approved',now(),'0x'||repeat('a',63)||'1'),(c,'deposit',100,100,'approved',now(),'0x'||repeat('a',63)||'2');

  -- 1. Wrong amount without own USDT: refused, assistance untouched.
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  IF (public.bix_my_loan_allowance()->>'usd')::numeric <> 100 THEN RAISE EXCEPTION 'FAIL 0: unused package not reported'; END IF;
  msg := NULL;
  BEGIN PERFORM public.request_bix_duration_stake_mode('SEED',360,'usdt'); EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  IF msg IS NULL OR msg NOT LIKE 'Nominal ini tidak sesuai paket bantuan%' THEN RAISE EXCEPTION 'FAIL 1: wrong amount without own USDT not refused (%)', msg; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=a AND status='approved' AND cancel_reason IS NULL AND NOT sponsored_stake_used) THEN RAISE EXCEPTION 'FAIL 1: refused request changed the assistance'; END IF;

  -- 2. Exact package: spends the assistance and stays an assistance account.
  sid := public.request_bix_duration_stake_mode('EXPLORER',360,'usdt');
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=sid AND funded_vusdt AND amount_usd=100) THEN RAISE EXCEPTION 'FAIL 2: package stake not booked as assistance'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=a AND status='approved' AND sponsored_stake_used) THEN RAISE EXCEPTION 'FAIL 2: assistance not kept after the right package'; END IF;
  IF (public.bix_my_loan_allowance()->>'usd')::numeric <> 0 THEN RAISE EXCEPTION 'FAIL 2: package still reported unused'; END IF;

  -- 3. Wrong amount paid with own verified deposit: assistance cancelled, regular account, real stake.
  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  sid := public.request_bix_duration_stake_mode('SEED',360,'usdt');
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=b AND status='rejected' AND cancel_reason='wrong_package' AND expired_at IS NULL) THEN RAISE EXCEPTION 'FAIL 3: assistance not cancelled'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=sid AND NOT funded_vusdt AND amount_usd=10) THEN RAISE EXCEPTION 'FAIL 3: own-USDT stake booked as assistance'; END IF;
  IF public.bix_wallet_balance_internal(b) <> 90 THEN RAISE EXCEPTION 'FAIL 3: balance % instead of 90', public.bix_wallet_balance_internal(b); END IF;
  IF public.bix_requires_360(b) OR (public.bix_my_loan_allowance()->>'usd')::numeric <> 0 THEN RAISE EXCEPTION 'FAIL 3: account still treated as assistance'; END IF;

  -- 4. Right amount, wrong duration: refused, assistance untouched.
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