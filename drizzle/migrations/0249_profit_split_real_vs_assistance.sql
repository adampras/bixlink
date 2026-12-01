ALTER TABLE public.bix_profit_claims ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'bantuan';
ALTER TABLE public.bix_profit_claims ADD CONSTRAINT bix_profit_claims_source_chk CHECK (source IN ('real','bantuan'));
COMMENT ON COLUMN public.bix_profit_claims.source IS 'Profit source at claim time: real (own verified deposit) or bantuan (sponsored / vUSDT).';

-- Profit-only classification. Never changes stakes.funded_vusdt, so bonuses, leader targets and tier awards are untouched.
CREATE OR REPLACE FUNCTION public.bix_profit_sources(p_user uuid)
RETURNS TABLE(stake_id uuid, source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE r record; v_sponsored boolean; v_out numeric := 0; v_used numeric := 0; v_dep numeric; v_req numeric; v_consume numeric;
BEGIN
  v_sponsored := EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_user AND status = 'approved' AND virtual_usd > 0)
             AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_user);
  IF v_sponsored THEN
    v_out := COALESCE((SELECT SUM(amount_usd) FROM public.wallet_transactions WHERE user_id = p_user AND type = 'withdraw' AND status IN ('approved','pending')), 0)
           + COALESCE(public.bix_presale_paid(p_user), 0)
           - LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_usdt_member_delta(p_user), 0), 0);
  END IF;
  FOR r IN SELECT s.id, s.funded_vusdt, s.wallet_auto_debit, s.amount_usd, s.payment_mode, s.status, s.refund_usd, s.created_at
           FROM public.stakes s WHERE s.user_id = p_user AND s.status <> 'rejected' ORDER BY s.created_at, s.id LOOP
    v_req := r.amount_usd * CASE WHEN r.payment_mode = 'hybrid' THEN 0.7 ELSE 1 END;
    v_consume := GREATEST(v_req - CASE WHEN r.status = 'unstaked' THEN COALESCE(r.refund_usd, 0) ELSE 0 END, 0);
    stake_id := r.id;
    IF NOT r.funded_vusdt THEN
      source := 'real'; v_used := v_used + v_consume;
    ELSIF v_sponsored AND r.wallet_auto_debit THEN
      SELECT COALESCE(SUM(net_usd), 0) INTO v_dep FROM public.wallet_transactions
        WHERE user_id = p_user AND type = 'deposit' AND status = 'approved' AND verified_at IS NOT NULL
          AND tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND created_at <= r.created_at;
      IF v_req > 0 AND v_dep - v_out - v_used >= v_req THEN source := 'real'; v_used := v_used + v_consume;
      ELSE source := 'bantuan'; END IF;
    ELSE
      source := 'bantuan';
    END IF;
    RETURN NEXT;
  END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_profit_sources(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_profit_overview()
RETURNS TABLE(stake_id uuid, source text, claimed_usd numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT src.stake_id, src.source, COALESCE((SELECT SUM(c.profit_usd) FROM public.bix_profit_claims c WHERE c.stake_id = src.stake_id), 0)
  FROM public.bix_profit_sources(auth.uid()) src
$fn$;
REVOKE ALL ON FUNCTION public.bix_profit_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_profit_overview() TO authenticated;

-- Internal settlement step: callers must apply their own gate first.
CREATE OR REPLACE FUNCTION public.bix_profit_claim_core(p_user uuid, p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE r record; v_price numeric; v_split numeric; v_earned numeric; v_taken numeric; v_avail numeric; v_u numeric; v_b numeric;
  v_total numeric := 0; v_usdt_real numeric := 0; v_usdt_ban numeric := 0; v_bix_real numeric := 0; v_bix_ban numeric := 0;
  v_owner uuid; v_vault numeric;
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('profit'||p_user::text));
  SELECT COALESCE(NULLIF((value->>'priceUsd')::numeric,0),0.84291) INTO v_price FROM app_settings WHERE key='bix_market';
  v_price := COALESCE(v_price,0.84291);
  SELECT COALESCE(NULLIF((value->>'splitUsdt')::numeric,0),70)/100 INTO v_split FROM app_settings WHERE key='referrals';
  v_split := LEAST(GREATEST(COALESCE(v_split,0.7),0),1);
  FOR r IN SELECT s.id, s.amount_usd, s.apy, s.activated_at, s.lock_days, src.source AS profit_source
           FROM stakes s JOIN public.bix_profit_sources(p_user) src ON src.stake_id = s.id
           WHERE s.user_id = p_user AND s.status = 'active' AND s.activated_at IS NOT NULL
             AND (p_source IS NULL OR src.source = p_source) LOOP
    v_earned := r.amount_usd * r.apy / 100 * LEAST(EXTRACT(EPOCH FROM (now()-r.activated_at))/86400, r.lock_days) / 365;
    SELECT COALESCE(sum(profit_usd),0) INTO v_taken FROM bix_profit_claims WHERE stake_id = r.id;
    v_avail := round(v_earned - v_taken, 6);
    IF v_avail > 0.000001 THEN
      v_u := round(v_avail*v_split,6); v_b := round(v_avail*(1-v_split)/v_price,6);
      INSERT INTO bix_profit_claims(user_id, stake_id, profit_usd, usdt_amount, bix_amount, price_usd, source)
        VALUES (p_user, r.id, v_avail, v_u, v_b, v_price, r.profit_source);
      v_total := v_total + v_avail;
      IF r.profit_source = 'real' THEN v_usdt_real := v_usdt_real + v_u; v_bix_real := v_bix_real + v_b;
      ELSE v_usdt_ban := v_usdt_ban + v_u; v_bix_ban := v_bix_ban + v_b; END IF;
    END IF;
  END LOOP;
  IF v_total < 0.01 THEN RAISE EXCEPTION 'Minimum withdraw is $0.01 profit'; END IF;
  IF v_usdt_real > 0 THEN
    INSERT INTO wallet_transactions(user_id, type, amount_usd, fee_usd, net_usd, status, note, reviewed_at)
      VALUES (p_user, 'reward', v_usdt_real, 0, v_usdt_real, 'approved', 'Staking profit withdraw (USDT) · Riil', now());
  END IF;
  IF v_usdt_ban > 0 THEN
    INSERT INTO wallet_transactions(user_id, type, amount_usd, fee_usd, net_usd, status, note, reviewed_at)
      VALUES (p_user, 'reward', v_usdt_ban, 0, v_usdt_ban, 'approved', 'Staking profit withdraw (USDT) · Bantuan', now());
  END IF;
  IF v_bix_real + v_bix_ban > 0 THEN
    SELECT owner_id, balance_bix INTO v_owner, v_vault FROM owner_bix_vault ORDER BY generated_at LIMIT 1 FOR UPDATE;
    IF v_owner IS NULL OR v_vault < v_bix_real + v_bix_ban THEN RAISE EXCEPTION 'Owner reserve unavailable'; END IF;
    UPDATE owner_bix_vault SET balance_bix = balance_bix - (v_bix_real + v_bix_ban), updated_at = now() WHERE owner_id = v_owner;
    IF v_bix_real > 0 THEN INSERT INTO bix_allocations(user_id, amount_bix, note, created_by) VALUES (p_user, v_bix_real, 'Staking profit withdraw (BIX) · Riil', v_owner); END IF;
    IF v_bix_ban > 0 THEN INSERT INTO bix_allocations(user_id, amount_bix, note, created_by) VALUES (p_user, v_bix_ban, 'Staking profit withdraw (BIX) · Bantuan', v_owner); END IF;
  END IF;
  RETURN jsonb_build_object('profit_usd', v_total, 'usdt', v_usdt_real + v_usdt_ban, 'bix', v_bix_real + v_bix_ban, 'source', COALESCE(p_source,'all'));
END $fn$;
REVOKE ALL ON FUNCTION public.bix_profit_claim_core(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_claim_stake_profit_src(p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE v_status jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_source IS NULL OR p_source NOT IN ('real','bantuan') THEN RAISE EXCEPTION 'Invalid profit source'; END IF;
  IF public.bix_lock_exempt_reason(auth.uid()) IS NULL THEN
    IF EXISTS (SELECT 1 FROM bix_leaders WHERE user_id = auth.uid() AND owner_access = 'closed') THEN RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
    IF p_source = 'bantuan' THEN
      v_status := public.bix_leader_status(auth.uid());
      IF NOT COALESCE((v_status->>'qualified')::boolean, true) THEN RAISE EXCEPTION 'Profit bantuan terkunci sampai target omzet leader tercapai'; END IF;
    END IF;
  END IF;
  RETURN public.bix_profit_claim_core(auth.uid(), p_source);
END $fn$;
REVOKE ALL ON FUNCTION public.bix_claim_stake_profit_src(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_claim_stake_profit_src(text) TO authenticated;

-- Legacy single button keeps its strict gate; it now records the source of every claim.
CREATE OR REPLACE FUNCTION public.bix_claim_stake_profit()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE v_status jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF public.bix_lock_exempt_reason(auth.uid()) IS NULL THEN
    IF EXISTS (SELECT 1 FROM bix_leaders WHERE user_id = auth.uid() AND owner_access = 'closed') THEN RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
    v_status := public.bix_leader_status(auth.uid());
    IF NOT COALESCE((v_status->>'qualified')::boolean, true) THEN RAISE EXCEPTION 'Leader withdraw locked until turnover target is reached'; END IF;
  END IF;
  RETURN public.bix_profit_claim_core(auth.uid(), NULL);
END $fn$;
REVOKE ALL ON FUNCTION public.bix_claim_stake_profit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_claim_stake_profit() TO authenticated;

-- Label earlier claims with the source their stake has today.
UPDATE public.bix_profit_claims c SET source = s.source
FROM (SELECT DISTINCT user_id FROM public.bix_profit_claims) u
CROSS JOIN LATERAL public.bix_profit_sources(u.user_id) s
WHERE c.user_id = u.user_id AND c.stake_id = s.stake_id AND c.source IS DISTINCT FROM s.source;

-- Self-check with temporary accounts; everything inside rolls back.
DO $test$
DECLARE a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); pkg text; s_spon uuid; s_dep uuid; s_bonus uuid; res jsonb; denied boolean;
BEGIN
 BEGIN
  SELECT id INTO pkg FROM public.packages WHERE enabled AND NOT retired LIMIT 1;
  IF pkg IS NULL THEN RAISE EXCEPTION 'FAIL: package fixture required'; END IF;
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,created_at,support_kind,owner_access)
   VALUES (a,'approved',1000,true,now()-interval '20 days','loan','normal'),(b,'approved',1000,true,now()-interval '20 days','loan','normal');
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,verified_at,tx_hash,created_at)
   VALUES (a,'deposit',100,100,'approved',now()-interval '11 days','0x'||repeat('a',64),now()-interval '11 days');
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,created_at) VALUES (b,'reward',500,500,'approved',now()-interval '11 days');
  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (a,pkg,1000,365,360,'active',now()-interval '12 days',now()-interval '12 days',true,'usdt',false) RETURNING id INTO s_spon;
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (a,pkg,100,365,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',true) RETURNING id INTO s_dep;
  IF NOT (SELECT funded_vusdt FROM public.stakes WHERE id=s_dep) THEN RAISE EXCEPTION 'FAIL: stake classification changed'; END IF;
  IF (SELECT source FROM public.bix_profit_sources(a) WHERE stake_id=s_spon)<>'bantuan' THEN RAISE EXCEPTION 'FAIL: sponsored stake not bantuan'; END IF;
  IF (SELECT source FROM public.bix_profit_sources(a) WHERE stake_id=s_dep)<>'real' THEN RAISE EXCEPTION 'FAIL: deposit-backed stake not real'; END IF;
  IF (SELECT count(*) FROM public.bix_profit_overview())<>2 THEN RAISE EXCEPTION 'FAIL: overview rows'; END IF;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit_src('bantuan'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: unqualified leader withdrew assistance profit'; END IF;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit(); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: legacy button bypassed leader lock'; END IF;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit_src('semua'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: invalid source accepted'; END IF;
  res := public.bix_claim_stake_profit_src('real');
  IF round((res->>'profit_usd')::numeric,2)<>10.00 THEN RAISE EXCEPTION 'FAIL: real profit amount %',res; END IF;
  IF EXISTS(SELECT 1 FROM public.bix_profit_claims WHERE user_id=a AND (stake_id<>s_dep OR source<>'real')) OR NOT EXISTS(SELECT 1 FROM public.bix_profit_claims WHERE stake_id=s_dep) THEN RAISE EXCEPTION 'FAIL: claim rows mixed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.wallet_transactions WHERE user_id=a AND type='reward' AND note='Staking profit withdraw (USDT) · Riil') OR EXISTS(SELECT 1 FROM public.wallet_transactions WHERE user_id=a AND note LIKE '%Bantuan') THEN RAISE EXCEPTION 'FAIL: wallet record mixed'; END IF;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit_src('real'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: real profit claimed twice'; END IF;
  UPDATE public.bix_leaders SET owner_access='closed' WHERE user_id=a;
  UPDATE public.bix_profit_claims SET profit_usd=0 WHERE user_id=a;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit_src('real'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: closed account withdrew real profit'; END IF;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (b,pkg,100,365,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',true) RETURNING id INTO s_bonus;
  IF (SELECT source FROM public.bix_profit_sources(b) WHERE stake_id=s_bonus)<>'bantuan' THEN RAISE EXCEPTION 'FAIL: stake without verified deposit treated as real'; END IF;
  denied:=false; BEGIN PERFORM public.bix_claim_stake_profit_src('real'); EXCEPTION WHEN OTHERS THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: bonus-funded stake paid as real profit'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX002', MESSAGE='Rollback temporary profit fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
END $test$;