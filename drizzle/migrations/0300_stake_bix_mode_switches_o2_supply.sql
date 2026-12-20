-- Third staking method: 100% BIX. The member first buys BIX with USDT at the member's reference price, then stakes that BIX.
-- Admin 1 opens/closes the three methods per admin network and may let Admin 2 switch its own network.
-- The Admin 2 network draws its BIX from an allotted supply (default 1,000,000 BIX).
ALTER TABLE public.stakes DROP CONSTRAINT stakes_payment_mode_chk;
ALTER TABLE public.stakes ADD CONSTRAINT stakes_payment_mode_chk CHECK (payment_mode IN ('usdt','hybrid','bix'));

CREATE TABLE public.bix_stake_mode_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  o1_usdt boolean NOT NULL DEFAULT true, o1_hybrid boolean NOT NULL DEFAULT true, o1_bix boolean NOT NULL DEFAULT false,
  o2_usdt boolean NOT NULL DEFAULT true, o2_hybrid boolean NOT NULL DEFAULT true, o2_bix boolean NOT NULL DEFAULT false,
  owner2_delegated boolean NOT NULL DEFAULT false,
  owner2_supply_bix numeric NOT NULL DEFAULT 1000000 CHECK (owner2_supply_bix >= 0 AND owner2_supply_bix <= 21000000),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
GRANT ALL ON public.bix_stake_mode_control TO service_role;
ALTER TABLE public.bix_stake_mode_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_stake_mode_control(id) VALUES (1);

CREATE TABLE public.bix_stake_buys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  usd numeric NOT NULL CHECK (usd > 0), bix numeric NOT NULL CHECK (bix > 0), price_usd numeric NOT NULL CHECK (price_usd > 0),
  is_real boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX bix_stake_buys_user_idx ON public.bix_stake_buys (user_id, created_at DESC);
GRANT SELECT ON public.bix_stake_buys TO authenticated;
GRANT ALL ON public.bix_stake_buys TO service_role;
ALTER TABLE public.bix_stake_buys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own BIX purchases" ON public.bix_stake_buys FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.is_bix_admin()));

-- BIX a member bought for staking and has not staked yet (an unstaked 100% BIX stake gives its returned share back).
CREATE FUNCTION public.bix_stake_bix_left(p_user uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(bix) FROM public.bix_stake_buys WHERE user_id = p_user), 0)
       - COALESCE((SELECT SUM(CASE WHEN status='unstaked' AND amount_usd>0 THEN bix_paid*(1-COALESCE(refund_usd,0)/amount_usd) ELSE bix_paid END)
                   FROM public.stakes WHERE user_id = p_user AND payment_mode = 'bix'), 0)
$$;
REVOKE ALL ON FUNCTION public.bix_stake_bix_left(uuid) FROM PUBLIC, anon, authenticated;
-- The share of it bought with verified deposit money: a stake it fully covers counts as a real stake.
CREATE FUNCTION public.bix_stake_bix_real_left(p_user uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(bix) FROM public.bix_stake_buys WHERE user_id = p_user AND is_real), 0)
       - COALESCE((SELECT SUM(CASE WHEN status='unstaked' AND amount_usd>0 THEN bix_paid*(1-COALESCE(refund_usd,0)/amount_usd) ELSE bix_paid END)
                   FROM public.stakes WHERE user_id = p_user AND payment_mode = 'bix' AND NOT funded_vusdt), 0)
$$;
REVOKE ALL ON FUNCTION public.bix_stake_bix_real_left(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_owner2_id() RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT 'd247372c-9970-4068-a872-85ff24270cbb'::uuid $$;

CREATE FUNCTION public.bix_stake_modes_for(p_user uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN public.bix_growth_excluded(p_user)
    THEN jsonb_build_object('usdt', o2_usdt, 'hybrid', o2_hybrid, 'bix', o2_bix)
    ELSE jsonb_build_object('usdt', o1_usdt, 'hybrid', o1_hybrid, 'bix', o1_bix) END
  FROM public.bix_stake_mode_control WHERE id = 1
$$;
REVOKE ALL ON FUNCTION public.bix_stake_modes_for(uuid) FROM PUBLIC, anon, authenticated;

-- BIX bought for staking by the Admin 2 network, drawn from its allotted supply.
CREATE FUNCTION public.bix_o2_bix_sold() RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(SUM(b.bix), 0) FROM public.bix_stake_buys b WHERE public.bix_growth_excluded(b.user_id)
$$;
REVOKE ALL ON FUNCTION public.bix_o2_bix_sold() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_stake_modes() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); v_o2 boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  v_o2 := public.bix_growth_excluded(v_uid);
  RETURN public.bix_stake_modes_for(v_uid) || jsonb_build_object('price', public.bix_ref_price(v_uid), 'stakable_bix', GREATEST(public.bix_stake_bix_left(v_uid), 0),
    'supply_left', CASE WHEN v_o2 THEN (SELECT GREATEST(owner2_supply_bix - public.bix_o2_bix_sold(), 0) FROM public.bix_stake_mode_control WHERE id = 1) END);
END $$;
REVOKE ALL ON FUNCTION public.bix_stake_modes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_stake_modes() TO authenticated;

CREATE FUNCTION public.bix_stake_modes_state() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_stake_mode_control%ROWTYPE; v_o1 boolean := public.bix_is_owner1(); v_o2 boolean; v_net jsonb;
BEGIN
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('apy') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  SELECT * INTO c FROM public.bix_stake_mode_control WHERE id = 1;
  v_net := jsonb_build_object('owner2', jsonb_build_object('usdt', c.o2_usdt, 'hybrid', c.o2_hybrid, 'bix', c.o2_bix),
    'owner2_delegated', c.owner2_delegated, 'supply', c.owner2_supply_bix, 'sold', public.bix_o2_bix_sold());
  IF v_o1 THEN RETURN v_net || jsonb_build_object('role', 'owner1', 'owner1', jsonb_build_object('usdt', c.o1_usdt, 'hybrid', c.o1_hybrid, 'bix', c.o1_bix)); END IF;
  RETURN v_net || jsonb_build_object('role', 'owner2');
END $$;
REVOKE ALL ON FUNCTION public.bix_stake_modes_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_stake_modes_state() TO authenticated;

CREATE FUNCTION public.bix_stake_modes_set(p_target text, p_mode text, p_on boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_stake_mode_control%ROWTYPE; v_o1 boolean := public.bix_is_owner1(); v_o2 boolean;
BEGIN
  IF p_on IS NULL OR p_target IS NULL OR p_target NOT IN ('owner1','owner2','delegate') THEN RAISE EXCEPTION 'Invalid switch'; END IF;
  IF p_target <> 'delegate' AND (p_mode IS NULL OR p_mode NOT IN ('usdt','hybrid','bix')) THEN RAISE EXCEPTION 'Invalid staking method'; END IF;
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('apy') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  SELECT * INTO c FROM public.bix_stake_mode_control WHERE id = 1 FOR UPDATE;
  IF NOT v_o1 AND (p_target <> 'owner2' OR NOT c.owner2_delegated) THEN RAISE EXCEPTION 'Saklar ini belum dibuka oleh Admin 1'; END IF;
  UPDATE public.bix_stake_mode_control SET
    o1_usdt = CASE WHEN p_target = 'owner1' AND p_mode = 'usdt' THEN p_on ELSE o1_usdt END,
    o1_hybrid = CASE WHEN p_target = 'owner1' AND p_mode = 'hybrid' THEN p_on ELSE o1_hybrid END,
    o1_bix = CASE WHEN p_target = 'owner1' AND p_mode = 'bix' THEN p_on ELSE o1_bix END,
    o2_usdt = CASE WHEN p_target = 'owner2' AND p_mode = 'usdt' THEN p_on ELSE o2_usdt END,
    o2_hybrid = CASE WHEN p_target = 'owner2' AND p_mode = 'hybrid' THEN p_on ELSE o2_hybrid END,
    o2_bix = CASE WHEN p_target = 'owner2' AND p_mode = 'bix' THEN p_on ELSE o2_bix END,
    owner2_delegated = CASE WHEN p_target = 'delegate' THEN p_on ELSE owner2_delegated END,
    updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_stake_modes_state();
END $$;
REVOKE ALL ON FUNCTION public.bix_stake_modes_set(text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_stake_modes_set(text, text, boolean) TO authenticated;

CREATE FUNCTION public.bix_stake_supply_set(p_bix numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_bix IS NULL OR p_bix::text IN ('NaN','Infinity','-Infinity') OR p_bix < 0 OR p_bix > 21000000 THEN RAISE EXCEPTION 'Suplai harus 0 – 21.000.000 BIX'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bix_o2_supply'));
  IF p_bix < public.bix_o2_bix_sold() THEN RAISE EXCEPTION 'Suplai tidak boleh di bawah BIX yang sudah terjual (% BIX)', trim_scale(round(public.bix_o2_bix_sold(), 2)); END IF;
  UPDATE public.bix_stake_mode_control SET owner2_supply_bix = round(p_bix, 6), updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_stake_modes_state();
END $$;
REVOKE ALL ON FUNCTION public.bix_stake_supply_set(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_stake_supply_set(numeric) TO authenticated;

-- Step 1 of 100% BIX staking: buy BIX with USDT at the member's reference price. The USDT leaves bix_wallet_balance (so it can
-- never be withdrawn as well) and the BIX lands in the member's BIX balance. Only withdrawable USDT may pay, because the BIX is free to move.
CREATE FUNCTION public.bix_stake_buy_bix(p_usd numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); v_usd numeric; v_price numeric; v_bix numeric; v_ex text; v_real boolean; v_supply numeric; v_sold numeric; v_id uuid;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF p_usd IS NULL OR p_usd::text IN ('NaN','Infinity','-Infinity') OR p_usd < 1 OR p_usd > 1000000 THEN RAISE EXCEPTION 'Pembelian BIX 1 – 1.000.000 USDT'; END IF;
 v_usd := round(p_usd, 2);
 IF NOT COALESCE((public.bix_stake_modes_for(v_uid)->>'bix')::boolean,false) THEN RAISE EXCEPTION 'Staking 100%% BIX sedang ditutup oleh admin.'; END IF;
 v_ex := public.bix_lock_exempt_reason(v_uid);
 IF v_ex = 'clone' THEN RAISE EXCEPTION 'Pembelian BIX untuk staking tidak tersedia untuk akun ini.'; END IF;
 IF v_ex IS NULL AND EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id=v_uid AND l.status IN ('pending','approved') AND COALESCE(l.virtual_usd,0)>0
      AND NOT l.sponsored_stake_used AND NOT public.bix_loan_capital_staked(v_uid, l.virtual_usd)) THEN
  RAISE EXCEPTION 'Akun dengan paket bantuan yang belum dipakai belum dapat membeli BIX untuk staking. Gunakan paket bantuan Anda lebih dulu.';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||v_uid::text));
 PERFORM pg_advisory_xact_lock(hashtext('bix'||v_uid::text));
 IF COALESCE(public.bix_vusdt_balance(v_uid),0) < v_usd THEN RAISE EXCEPTION 'Insufficient USDT balance'; END IF;
 IF v_ex IS NULL AND COALESCE((public.bix_balance_ledger(v_uid)->>'withdrawable_usdt')::numeric,0) < v_usd THEN
  RAISE EXCEPTION 'BIX untuk staking hanya dapat dibeli dengan USDT riil yang dapat ditarik (deposit atau bonus riil). Saldo bantuan, vUSDT dan bonus terkunci tidak dapat dipakai.';
 END IF;
 v_price := public.bix_ref_price(v_uid);
 IF v_price IS NULL OR v_price<=0 THEN RAISE EXCEPTION 'BIX reference price unavailable'; END IF;
 v_bix := round(v_usd/v_price,6);
 IF public.bix_growth_excluded(v_uid) THEN
  PERFORM pg_advisory_xact_lock(hashtext('bix_o2_supply'));
  SELECT owner2_supply_bix INTO v_supply FROM public.bix_stake_mode_control WHERE id=1;
  v_sold := public.bix_o2_bix_sold();
  IF v_sold + v_bix > v_supply THEN RAISE EXCEPTION 'Suplai BIX jaringan ini tidak mencukupi (sisa % BIX).', trim_scale(round(GREATEST(v_supply - v_sold,0),2)); END IF;
 END IF;
 -- Same test the staking guard applies to a USDT stake: covered by verified deposit money or not.
 v_real := COALESCE(public.bix_verified_stake_funds(v_uid),0) >= v_usd;
 INSERT INTO public.bix_stake_buys(user_id, usd, bix, price_usd, is_real) VALUES (v_uid, v_usd, v_bix, v_price, v_real) RETURNING id INTO v_id;
 RETURN jsonb_build_object('id', v_id, 'usd', v_usd, 'bix', v_bix, 'price', v_price);
END $$;
REVOKE ALL ON FUNCTION public.bix_stake_buy_bix(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_stake_buy_bix(numeric) TO authenticated;

-- Step 2: stake BIX bought in step 1. The package keeps its USD value for turnover, bonuses and profit; no USDT moves here.
CREATE FUNCTION public.bix_request_stake_bix_core(p_package text, p_days integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); p public.packages%ROWTYPE; new_id uuid; v_apy numeric; v_price numeric; v_bix numeric; v_left numeric; v_bal numeric;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF p_days IS NULL OR NOT(p_days=ANY(ARRAY[30,60,90,180,360])) THEN RAISE EXCEPTION 'Invalid duration'; END IF;
 SELECT * INTO p FROM public.packages WHERE id=p_package AND enabled AND NOT retired FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Package unavailable or closed'; END IF;
 v_apy := (p.duration_apys->>p_days::text)::numeric;
 IF v_apy IS NULL OR v_apy<=0 THEN RAISE EXCEPTION 'This duration is closed for new staking'; END IF;
 v_price := public.bix_ref_price(v_uid);
 IF v_price IS NULL OR v_price<=0 THEN RAISE EXCEPTION 'BIX reference price unavailable'; END IF;
 v_bix := round(p.price_usd/v_price,6);
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||v_uid::text));
 PERFORM pg_advisory_xact_lock(hashtext('bix'||v_uid::text));
 v_left := public.bix_stake_bix_left(v_uid);
 IF v_left < v_bix THEN RAISE EXCEPTION 'BIX untuk staking belum cukup: perlu % BIX, tersedia % BIX. Beli BIX lebih dulu.', trim_scale(round(v_bix,2)), trim_scale(round(GREATEST(v_left,0),2)); END IF;
 SELECT bix_balance INTO v_bal FROM public.bix_asset_balances(v_uid);
 IF COALESCE(v_bal,0) < v_bix THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
 PERFORM public.bix_assert_bix_unlocked(v_uid, v_bix);
 INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,funded_vusdt,payment_mode,bix_paid,bix_price_usd,wallet_auto_debit)
 VALUES(v_uid,p.id,p.price_usd,v_apy,p_days,'active',now(),true,'bix',v_bix,v_price,true) RETURNING id INTO new_id;
 RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.bix_request_stake_bix_core(text, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_asset_balances(p_user uuid)
 RETURNS TABLE(usdt_balance numeric, bix_balance numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
SELECT CASE WHEN p_user=auth.uid() OR public.is_bix_admin() OR auth.uid() IS NULL AND current_user='postgres' THEN GREATEST(0,public.bix_wallet_balance(p_user)+COALESCE((SELECT SUM(CASE WHEN direction='BIX_TO_USDT' AND status='approved' THEN amount_out WHEN direction='USDT_TO_BIX' AND status IN ('pending','approved') THEN -amount_in ELSE 0 END) FROM public.swap_requests WHERE user_id=p_user),0)
+COALESCE((SELECT SUM(amount_usdt) FROM public.bix_stake_profit_withdrawals WHERE user_id=p_user AND asset='USDT'),0)
+COALESCE((SELECT SUM(0.3*(amount_usd - CASE WHEN status='unstaked' THEN COALESCE(refund_usd,0) ELSE 0 END)) FROM public.stakes WHERE user_id=p_user AND payment_mode='hybrid'),0)) ELSE NULL END,
CASE WHEN p_user=auth.uid() OR public.is_bix_admin() OR auth.uid() IS NULL AND current_user='postgres' THEN GREATEST(0,
COALESCE((SELECT SUM(CASE WHEN direction='USDT_TO_BIX' AND status='approved' THEN amount_out WHEN direction='BIX_TO_USDT' AND status IN ('pending','approved') THEN -amount_in ELSE 0 END) FROM public.swap_requests WHERE user_id=p_user),0)
+COALESCE((SELECT SUM(CASE WHEN recipient_id=p_user THEN amount_bix ELSE -amount_bix END) FROM public.bix_transfers WHERE status='completed' AND(sender_id=p_user OR recipient_id=p_user)),0)
+COALESCE((SELECT SUM(amount_bix) FROM public.bix_allocations WHERE user_id=p_user),0)
+COALESCE((SELECT balance_bix FROM public.owner_bix_vault WHERE owner_id=p_user AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user AND role='admin')),0)
+COALESCE((SELECT SUM(amount_bix) FROM public.bix_referral_bonuses WHERE referrer_id=p_user AND status='approved'),0)
+COALESCE((SELECT SUM(amount_bix) FROM public.bix_vip_rewards WHERE user_id=p_user AND status='approved'),0)
+COALESCE((SELECT SUM(bix_amount) FROM public.bix_usdt_network_bonuses WHERE user_id=p_user AND claimed_at IS NOT NULL),0)
+COALESCE((SELECT SUM(amount_bix) FROM public.bix_stake_profit_withdrawals WHERE user_id=p_user AND asset='BIX'),0)
+public.bix_p2p_bix_delta(p_user)
+public.bix_bixgo_bix_delta(p_user)
+public.bix_packet_bix_delta(p_user)
-COALESCE((SELECT SUM(amount) FROM public.bixtok_gift_tx WHERE recipient_id=p_user AND currency='BIX' AND claimed_at IS NULL),0)
-COALESCE((SELECT SUM(CASE WHEN status='active' THEN amount_bix ELSE penalty_bix END) FROM public.bix_stakes WHERE user_id=p_user),0)
-COALESCE((SELECT SUM(CASE WHEN status='unstaked' AND amount_usd>0 THEN bix_paid*(1-COALESCE(refund_usd,0)/amount_usd) ELSE bix_paid END) FROM public.stakes WHERE user_id=p_user AND payment_mode IN ('hybrid','bix')),0)
+COALESCE((SELECT SUM(bix) FROM public.bix_stake_buys WHERE user_id=p_user),0)) ELSE NULL END;
$function$;

CREATE OR REPLACE FUNCTION public.bix_vusdt_component(p_user uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT (CASE WHEN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_user AND role='admin') THEN 1000000 ELSE 0 END)
 + COALESCE((SELECT SUM(CASE WHEN recipient_id=p_user THEN amount_usd ELSE -amount_usd END) FROM public.vusdt_transfers WHERE sender_id=p_user OR recipient_id=p_user),0)
 - COALESCE((SELECT SUM(amount_usd) FROM public.stakes WHERE user_id=p_user AND (funded_vusdt OR wallet_debit_preserved OR wallet_auto_debit) AND payment_mode<>'bix'),0)
 + COALESCE((SELECT SUM(refund_usd) FROM public.stakes WHERE user_id=p_user AND (funded_vusdt OR wallet_debit_preserved OR wallet_auto_debit) AND status='unstaked' AND payment_mode<>'bix'),0)
$function$;

CREATE OR REPLACE FUNCTION public.bix_wallet_balance_internal(p_user uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (SELECT COALESCE(SUM(CASE
      WHEN type IN ('deposit','reward') AND status = 'approved' THEN net_usd
      WHEN type = 'withdraw' AND status IN ('approved','pending') THEN -amount_usd
      ELSE 0 END), 0) FROM public.wallet_transactions WHERE user_id = p_user)
    + COALESCE((SELECT virtual_usd FROM public.bix_leaders WHERE user_id = p_user AND status = 'approved'), 0)
    + public.bix_vusdt_component(p_user)
    + public.bix_loan_shortfall(p_user)
    - COALESCE((SELECT SUM(loan_forfeit_usd) FROM public.stakes WHERE user_id = p_user AND loan_closed_at IS NOT NULL), 0)
    + COALESCE((SELECT SUM(usdt_amount) FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NOT NULL), 0)
    - COALESCE((SELECT SUM(usdt_amount) FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL), 0)
    - COALESCE((SELECT SUM(usd) FROM public.bix_stake_buys WHERE user_id = p_user), 0)
    - public.bix_presale_paid(p_user)
    + public.bix_presale_dividend(p_user)
    + public.bix_p2p_usdt_delta(p_user)
    + public.bix_bixtrade_usdt_delta(p_user)
    + public.bix_bixgo_usdt_delta(p_user)
    + public.bix_usdt_member_delta(p_user)
    + public.bix_fiat_usdt_delta(p_user)
$function$;

CREATE OR REPLACE FUNCTION public.bix_loan_capital_staked(p_user uuid, p_capital numeric)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT COALESCE(p_capital,0) > 0
    AND COALESCE((SELECT SUM(amount_usd) FROM public.stakes WHERE user_id = p_user AND funded_vusdt AND payment_mode<>'bix' AND status IN ('active','pending')),0) >= p_capital
$function$;

CREATE OR REPLACE FUNCTION public.bix_verified_stake_funds(p_user uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE verified numeric; unverified numeric; used numeric; withdrawn numeric; capacity numeric; spendable numeric; v_leader boolean := false; v_used boolean := false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=p_user) THEN RETURN 0; END IF;
 SELECT true, sponsored_stake_used INTO v_leader, v_used FROM public.bix_leaders WHERE user_id=p_user AND status='approved' AND virtual_usd>0;
 v_leader := COALESCE(v_leader,false);
 IF v_leader AND NOT COALESCE(v_used,false) THEN RETURN 0; END IF;
 SELECT COALESCE(SUM(net_usd) FILTER(WHERE verified_at IS NOT NULL AND tx_hash ~ '^0x[0-9a-fA-F]{64}$'),0),COALESCE(SUM(net_usd) FILTER(WHERE verified_at IS NULL OR tx_hash IS NULL OR tx_hash !~ '^0x[0-9a-fA-F]{64}$'),0) INTO verified,unverified FROM public.wallet_transactions WHERE user_id=p_user AND type='deposit' AND status='approved';
 -- USDT bought with local currency from an Official Merchant counts like a verified deposit; USDT sold or in escrow is spent.
 -- The on-chain backed share of a member transfer received counts the same way; the share sent on is spent.
 verified := verified + public.bix_fiat_usdt_in(p_user, NULL) + public.bix_usdt_real_in(p_user, NULL);
 SELECT COALESCE(SUM(GREATEST(amount_usd-CASE WHEN status='unstaked' THEN refund_usd ELSE 0 END,0)),0) INTO used FROM public.stakes WHERE user_id=p_user AND status<>'rejected' AND payment_mode<>'bix' AND (NOT v_leader OR NOT funded_vusdt);
 -- USDT that bought BIX for staking is spent when it is bought; the BIX stake itself moves no USDT.
 used := used + COALESCE((SELECT SUM(usd) FROM public.bix_stake_buys WHERE user_id=p_user),0);
 SELECT COALESCE(SUM(amount_usd),0) INTO withdrawn FROM public.wallet_transactions WHERE user_id=p_user AND type='withdraw' AND status IN ('approved','pending');
 capacity:=verified-used-withdrawn-COALESCE(public.bix_presale_paid(p_user),0)+LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user),0),0)-public.bix_usdt_real_out(p_user)+LEAST(COALESCE(public.bix_usdt_legacy_delta(p_user),0),0)-public.bix_fiat_usdt_out(p_user);
 spendable:=LEAST(COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric,0),COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(p_user)),0))-unverified;
 RETURN GREATEST(LEAST(capacity,spendable),0);
END $function$;

CREATE OR REPLACE FUNCTION public.bix_profit_sources(p_user uuid)
 RETURNS TABLE(stake_id uuid, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
           + public.bix_usdt_real_out(p_user)
           - LEAST(COALESCE(public.bix_usdt_legacy_delta(p_user), 0), 0)
           + public.bix_fiat_usdt_out(p_user)
           + COALESCE((SELECT SUM(usd) FROM public.bix_stake_buys WHERE user_id = p_user), 0);
  END IF;
  FOR r IN SELECT s.id, s.funded_vusdt, s.wallet_auto_debit, s.amount_usd, s.payment_mode, s.status, s.refund_usd, s.created_at
           FROM public.stakes s WHERE s.user_id = p_user AND s.status <> 'rejected' ORDER BY s.created_at, s.id LOOP
    v_req := r.amount_usd * CASE WHEN r.payment_mode = 'hybrid' THEN 0.7 WHEN r.payment_mode = 'bix' THEN 0 ELSE 1 END;
    v_consume := GREATEST(v_req - CASE WHEN r.status = 'unstaked' THEN COALESCE(r.refund_usd, 0) ELSE 0 END, 0);
    stake_id := r.id;
    IF NOT r.funded_vusdt THEN
      source := 'real'; v_used := v_used + v_consume;
    ELSIF v_sponsored AND r.wallet_auto_debit THEN
      SELECT COALESCE(SUM(net_usd), 0) INTO v_dep FROM public.wallet_transactions
        WHERE user_id = p_user AND type = 'deposit' AND status = 'approved' AND verified_at IS NOT NULL
          AND tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND created_at <= r.created_at;
      v_dep := v_dep + public.bix_fiat_usdt_in(p_user, r.created_at) + public.bix_usdt_real_in(p_user, r.created_at);
      IF v_req > 0 AND v_dep - v_out - v_used >= v_req THEN source := 'real'; v_used := v_used + v_consume;
      ELSE source := 'bantuan'; END IF;
    ELSE
      source := 'bantuan';
    END IF;
    RETURN NEXT;
  END LOOP;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_stake_onchain_backed(p_member uuid, p_stake uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT EXISTS(
  SELECT 1 FROM public.stakes s
  WHERE s.id=p_stake AND s.user_id=p_member AND s.amount_usd>0 AND s.status<>'rejected' AND s.payment_mode IN ('usdt','hybrid','bix') AND (s.payment_mode<>'bix' OR NOT s.funded_vusdt)
   AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=p_member)
   AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_member AND r.role='admin')
   AND NOT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=p_member AND l.virtual_usd>0)
   AND NOT EXISTS(SELECT 1 FROM public.vusdt_transfers v WHERE v.recipient_id=p_member)
   AND COALESCE((SELECT SUM(w.net_usd) FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
        AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<=s.created_at),0)
     - COALESCE((SELECT SUM(w.amount_usd) FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='withdraw'
        AND w.status IN ('approved','pending') AND w.created_at<=s.created_at),0)
     - COALESCE((SELECT SUM(x.amount_usd*CASE WHEN x.payment_mode='hybrid' THEN 0.7 WHEN x.payment_mode='bix' THEN 0 ELSE 1 END) FROM public.stakes x
        WHERE x.user_id=p_member AND x.status<>'rejected' AND x.id<>s.id AND x.created_at<=s.created_at),0)
     - COALESCE((SELECT SUM(b.usd) FROM public.bix_stake_buys b WHERE b.user_id=p_member AND b.created_at<=s.created_at),0)
     >= s.amount_usd*CASE WHEN s.payment_mode='hybrid' THEN 0.7 WHEN s.payment_mode='bix' THEN 0 ELSE 1 END)
$function$;

CREATE OR REPLACE FUNCTION public.bix_active_bonus_real_source(p_member uuid, p_stake uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT NOT public.bix_is_sponsored_source(p_member,p_stake)
 AND EXISTS (SELECT 1 FROM public.stakes s WHERE s.id=p_stake AND s.user_id=p_member AND s.amount_usd>0 AND NOT s.funded_vusdt AND s.payment_mode IN ('usdt','hybrid','bix'))
$function$;

CREATE OR REPLACE FUNCTION public.bix_stake_auto_funding_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE required_usdt numeric;
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.wallet_auto_debit IS DISTINCT FROM OLD.wallet_auto_debit OR (OLD.wallet_auto_debit AND (NEW.funded_vusdt IS DISTINCT FROM OLD.funded_vusdt OR NEW.amount_usd IS DISTINCT FROM OLD.amount_usd OR NEW.payment_mode IS DISTINCT FROM OLD.payment_mode OR NEW.user_id IS DISTINCT FROM OLD.user_id)) THEN RAISE EXCEPTION 'Automatic stake funding and debit are immutable'; END IF;
 RETURN NEW; END IF;
 IF NOT NEW.wallet_auto_debit THEN RETURN NEW; END IF;
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR NEW.status<>'active' OR NEW.payment_mode NOT IN ('usdt','hybrid','bix') OR NEW.amount_usd<=0 THEN RAISE EXCEPTION 'Authenticated automatic staking required'; END IF;
 -- One gate for every self-service staking path: the method must be open for the member's admin network.
 IF NOT COALESCE((public.bix_stake_modes_for(NEW.user_id)->>NEW.payment_mode)::boolean,false) THEN RAISE EXCEPTION 'Metode staking ini sedang ditutup oleh admin.'; END IF;
 -- 100% BIX moves no USDT: it is a real stake only when BIX bought with verified deposit money covers it.
 IF NEW.payment_mode='bix' THEN NEW.funded_vusdt := public.bix_stake_bix_real_left(NEW.user_id) < NEW.bix_paid; RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||NEW.user_id::text));
 IF current_setting('bix.loan_stake', true) = NEW.user_id::text THEN
  PERFORM set_config('bix.loan_stake', '', true);
  NEW.funded_vusdt := true;
  RETURN NEW;
 END IF;
 required_usdt:=NEW.amount_usd*CASE WHEN NEW.payment_mode='hybrid' THEN 0.7 ELSE 1 END;
 NEW.funded_vusdt:=public.bix_verified_stake_funds(NEW.user_id)<required_usdt;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_request_stake_mode_core(p_package text, p_days integer, p_mode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE p public.packages%ROWTYPE; new_id uuid; v_bal record; v_apy numeric; v_price numeric; v_bix numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF public.bix_requires_360(auth.uid()) AND p_days IS DISTINCT FROM 360 THEN RAISE EXCEPTION 'Leader / loan accounts must stake with a 360-day lock'; END IF;
 IF p_mode NOT IN ('usdt','hybrid','bix') THEN RAISE EXCEPTION 'Invalid payment mode'; END IF;
 IF p_mode='usdt' THEN RETURN public.request_bix_duration_stake(p_package,p_days); END IF;
 IF p_mode='bix' THEN RETURN public.bix_request_stake_bix_core(p_package,p_days); END IF;
 IF p_days IS NULL OR NOT(p_days=ANY(ARRAY[30,60,90,180,360])) THEN RAISE EXCEPTION 'Invalid duration'; END IF;
 SELECT * INTO p FROM public.packages WHERE id=p_package AND enabled AND NOT retired FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Package unavailable or closed'; END IF;
 v_apy := (p.duration_apys->>p_days::text)::numeric;
 IF v_apy IS NULL OR v_apy<=0 THEN RAISE EXCEPTION 'This duration is closed for new staking'; END IF;
 v_price := public.bix_ref_price(auth.uid());
 IF v_price IS NULL OR v_price<=0 THEN RAISE EXCEPTION 'BIX reference price unavailable'; END IF;
 v_bix := round(p.price_usd*0.3/v_price,6);
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||auth.uid()::text));
 PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
 SELECT * INTO v_bal FROM public.bix_asset_balances(auth.uid());
 IF COALESCE(v_bal.usdt_balance,0) < p.price_usd*0.7 THEN RAISE EXCEPTION 'Insufficient USDT balance'; END IF;
 IF COALESCE(v_bal.bix_balance,0) < v_bix THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
 PERFORM set_config('bix.stake_days', p_days::text, true); PERFORM set_config('bix.stake_mode', 'hybrid', true); PERFORM public.bix_assert_real_stake_funds(auth.uid(), p.price_usd*0.7);
 PERFORM public.bix_assert_bix_unlocked(auth.uid(), v_bix);
 INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,funded_vusdt,payment_mode,bix_paid,bix_price_usd,wallet_auto_debit)
 VALUES(auth.uid(),p.id,p.price_usd,v_apy,p_days,'active',now(),true,'hybrid',v_bix,v_price,true) RETURNING id INTO new_id;
 RETURN new_id;
END $function$;

CREATE OR REPLACE FUNCTION public.request_bix_duration_stake_mode(p_package text, p_days integer, p_mode text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_price numeric;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('usdt','hybrid','bix') THEN RAISE EXCEPTION 'Invalid payment mode'; END IF;
 IF NOT COALESCE((public.bix_stake_modes_for(auth.uid())->>p_mode)::boolean,false) THEN RAISE EXCEPTION 'Metode staking ini sedang ditutup oleh admin.'; END IF;
 -- 100% BIX never touches an assistance package, so it skips the wrong-package cancellation path.
 IF p_mode='bix' THEN RETURN public.bix_request_stake_mode_core(p_package, p_days, p_mode); END IF;
 SELECT price_usd INTO v_price FROM public.packages WHERE id = p_package AND enabled AND NOT retired;
 IF v_price IS NOT NULL AND public.bix_loan_wrong_package(auth.uid(), v_price) THEN
  BEGIN
   RETURN public.bix_request_stake_mode_core(p_package, p_days, p_mode);
  EXCEPTION WHEN OTHERS THEN
   RETURN NULL;
  END;
 END IF;
 RETURN public.bix_request_stake_mode_core(p_package, p_days, p_mode);
END $function$;

CREATE OR REPLACE FUNCTION public.bix_unstake(p_stake uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.stakes%ROWTYPE; v_days numeric; v_pct numeric; v_refund numeric; v_nft boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vusdt' || auth.uid()::text));
  SELECT * INTO s FROM public.stakes WHERE id = p_stake AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stake not found'; END IF;
  IF s.status NOT IN ('active','completed') THEN RAISE EXCEPTION 'This stake cannot be unstaked'; END IF;
  v_days := EXTRACT(EPOCH FROM (now() - COALESCE(s.activated_at, s.created_at))) / 86400;
  v_pct := public.bix_unstake_penalty(v_days, s.lock_days);
  v_refund := round(s.amount_usd * (1 - v_pct/100), 2);
  IF v_days >= s.lock_days AND EXISTS (SELECT 1 FROM public.bix_nft_cards WHERE stake_id = s.id AND status = 'minted') THEN
    -- Contract completed: principal is returned as the NFT card value instead of USDT.
    UPDATE public.bix_nft_cards SET status = 'redeemable' WHERE stake_id = s.id;
    v_refund := 0; v_nft := true;
  ELSE
    UPDATE public.bix_nft_cards SET status = 'burned' WHERE stake_id = s.id AND status = 'minted';
  END IF;
  UPDATE public.stakes SET status='unstaked', unstaked_at=now(), penalty_pct=v_pct, refund_usd=v_refund WHERE id = s.id;
  -- A 100% BIX stake returns its principal as BIX (bix_asset_balances), never as USDT (bix_vusdt_component).
  RETURN jsonb_build_object('penalty_pct', v_pct, 'refund_usd', v_refund, 'nft', v_nft, 'mode', s.payment_mode,
    'refund_bix', CASE WHEN s.payment_mode='bix' AND s.amount_usd>0 THEN round(s.bix_paid*v_refund/s.amount_usd,6) ELSE 0 END);
END $function$;

-- Admin 2 BIX desk: Admin 2 reads its own network (itself included); Admin 1 reads the same network.
CREATE FUNCTION public.bix_o2_desk_scope() RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_root uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF public.bix_is_owner1() THEN v_root := public.bix_owner2_id();
  ELSIF public.bix_reviewer_can('wallet') AND public.bix_growth_excluded(auth.uid()) THEN v_root := auth.uid();
  ELSE RAISE EXCEPTION 'Admin access required'; END IF;
  RETURN ARRAY(SELECT d FROM public.bix_reviewer_downline(v_root) d) || v_root;
END $$;
REVOKE ALL ON FUNCTION public.bix_o2_desk_scope() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_o2_bix_summary() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v uuid[] := public.bix_o2_desk_scope(); v_supply numeric; v_sold numeric := public.bix_o2_bix_sold();
BEGIN
  SELECT owner2_supply_bix INTO v_supply FROM public.bix_stake_mode_control WHERE id = 1;
  RETURN jsonb_build_object('members', cardinality(v), 'supply', v_supply, 'sold', v_sold, 'left', GREATEST(v_supply - v_sold, 0),
    'staked_bix', (SELECT COALESCE(SUM(bix_paid),0) FROM public.stakes WHERE payment_mode='bix' AND status='active' AND user_id=ANY(v)),
    'staked_usd', (SELECT COALESCE(SUM(amount_usd),0) FROM public.stakes WHERE payment_mode='bix' AND status='active' AND user_id=ANY(v)),
    'buy_count', (SELECT COUNT(*) FROM public.bix_stake_buys WHERE user_id=ANY(v)),
    'buy_usd', (SELECT COALESCE(SUM(usd),0) FROM public.bix_stake_buys WHERE user_id=ANY(v)),
    'ready_bix', (SELECT COALESCE(SUM(GREATEST(public.bix_stake_bix_left(u),0)),0) FROM unnest(v) u WHERE EXISTS (SELECT 1 FROM public.bix_stake_buys b WHERE b.user_id=u)),
    'returned_bix', (SELECT COALESCE(SUM(bix_paid*COALESCE(refund_usd,0)/amount_usd),0) FROM public.stakes WHERE payment_mode='bix' AND status='unstaked' AND amount_usd>0 AND user_id=ANY(v)),
    'swap_bought', (SELECT COALESCE(SUM(amount_out),0) FROM public.swap_requests WHERE direction='USDT_TO_BIX' AND status='approved' AND user_id=ANY(v)),
    'swap_sold', (SELECT COALESCE(SUM(amount_in),0) FROM public.swap_requests WHERE direction='BIX_TO_USDT' AND status IN ('approved','pending') AND user_id=ANY(v)),
    'sent_out', (SELECT COALESCE(SUM(amount_bix),0) FROM public.bix_transfers WHERE status='completed' AND sender_id=ANY(v) AND NOT recipient_id=ANY(v)),
    'received_in', (SELECT COALESCE(SUM(amount_bix),0) FROM public.bix_transfers WHERE status='completed' AND recipient_id=ANY(v) AND NOT sender_id=ANY(v)),
    'internal', (SELECT COALESCE(SUM(amount_bix),0) FROM public.bix_transfers WHERE status='completed' AND recipient_id=ANY(v) AND sender_id=ANY(v)),
    'credited', (SELECT COALESCE(SUM(amount_bix),0) FROM public.bix_allocations WHERE user_id=ANY(v)));
END $$;
REVOKE ALL ON FUNCTION public.bix_o2_bix_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_o2_bix_summary() TO authenticated;

CREATE FUNCTION public.bix_o2_bix_ledger(p_kind text, p_q text DEFAULT NULL, p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v uuid[] := public.bix_o2_desk_scope(); q text := NULLIF(btrim(COALESCE(p_q,'')),''); lim integer := LEAST(GREATEST(COALESCE(p_limit,100),1),300); r jsonb;
BEGIN
  IF p_kind = 'buy' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY at DESC),'[]'::jsonb) INTO r FROM (
      SELECT x, at FROM (
        SELECT jsonb_build_object('id',b.id,'at',b.created_at,'source','stake','username',p.username,'code',rc.code,'usdt',b.usd,'bix',b.bix,'price',b.price_usd,
          'status','approved','real',b.is_real) x, b.created_at at
        FROM public.bix_stake_buys b LEFT JOIN public.profiles p ON p.user_id=b.user_id LEFT JOIN public.referral_codes rc ON rc.user_id=b.user_id
        WHERE b.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%')
        UNION ALL
        SELECT jsonb_build_object('id',w.id,'at',w.created_at,'source','swap','username',p.username,'code',rc.code,'usdt',w.amount_in,'bix',w.amount_out,'price',w.price_usd,
          'status',w.status,'real',NULL), w.created_at
        FROM public.swap_requests w LEFT JOIN public.profiles p ON p.user_id=w.user_id LEFT JOIN public.referral_codes rc ON rc.user_id=w.user_id
        WHERE w.direction='USDT_TO_BIX' AND w.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%')
      ) u ORDER BY at DESC LIMIT lim) t;
  ELSIF p_kind = 'stake' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY at DESC),'[]'::jsonb) INTO r FROM (
      SELECT jsonb_build_object('id',s.id,'at',s.created_at,'username',p.username,'code',rc.code,'usdt',s.amount_usd,'bix',s.bix_paid,'price',s.bix_price_usd,
        'package',s.package_id,'days',s.lock_days,'status',s.status,'real',NOT s.funded_vusdt,
        'returned_bix',CASE WHEN s.status='unstaked' AND s.amount_usd>0 THEN round(s.bix_paid*COALESCE(s.refund_usd,0)/s.amount_usd,6) ELSE 0 END) x, s.created_at at
      FROM public.stakes s LEFT JOIN public.profiles p ON p.user_id=s.user_id LEFT JOIN public.referral_codes rc ON rc.user_id=s.user_id
      WHERE s.payment_mode='bix' AND s.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%')
      ORDER BY s.created_at DESC LIMIT lim) t;
  ELSIF p_kind = 'sell' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY at DESC),'[]'::jsonb) INTO r FROM (
      SELECT jsonb_build_object('id',w.id,'at',w.created_at,'source',w.channel,'username',p.username,'code',rc.code,'bix',w.amount_in,'usdt',w.amount_out,'price',w.price_usd,'status',w.status) x, w.created_at at
      FROM public.swap_requests w LEFT JOIN public.profiles p ON p.user_id=w.user_id LEFT JOIN public.referral_codes rc ON rc.user_id=w.user_id
      WHERE w.direction='BIX_TO_USDT' AND w.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%')
      ORDER BY w.created_at DESC LIMIT lim) t;
  ELSIF p_kind = 'transfer' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY at DESC),'[]'::jsonb) INTO r FROM (
      SELECT jsonb_build_object('id',b.id,'at',b.created_at,'from_username',ps.username,'from_code',b.sender_code,'to_username',pr.username,'to_code',b.recipient_code,
        'bix',b.amount_bix,'note',b.note,'status',b.status,
        'flow',CASE WHEN b.sender_id=ANY(v) AND b.recipient_id=ANY(v) THEN 'internal' WHEN b.sender_id=ANY(v) THEN 'out' ELSE 'in' END) x, b.created_at at
      FROM public.bix_transfers b LEFT JOIN public.profiles ps ON ps.user_id=b.sender_id LEFT JOIN public.profiles pr ON pr.user_id=b.recipient_id
      WHERE (b.sender_id=ANY(v) OR b.recipient_id=ANY(v))
        AND (q IS NULL OR ps.username ILIKE '%'||q||'%' OR pr.username ILIKE '%'||q||'%' OR b.sender_code ILIKE '%'||q||'%' OR b.recipient_code ILIKE '%'||q||'%')
      ORDER BY b.created_at DESC LIMIT lim) t;
  ELSIF p_kind = 'credit' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY at DESC),'[]'::jsonb) INTO r FROM (
      SELECT jsonb_build_object('id',a.id,'at',a.created_at,'username',p.username,'code',rc.code,'bix',a.amount_bix,'note',a.note,
        'by_username',CASE WHEN a.created_by IS DISTINCT FROM a.user_id THEN pb.username END) x, a.created_at at
      FROM public.bix_allocations a LEFT JOIN public.profiles p ON p.user_id=a.user_id LEFT JOIN public.referral_codes rc ON rc.user_id=a.user_id
        LEFT JOIN public.profiles pb ON pb.user_id=a.created_by
      WHERE a.user_id=ANY(v) AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%' OR a.note ILIKE '%'||q||'%')
      ORDER BY a.created_at DESC LIMIT lim) t;
  ELSE RAISE EXCEPTION 'Invalid ledger'; END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.bix_o2_bix_ledger(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_o2_bix_ledger(text, text, integer) TO authenticated;

-- Self-check on a real member, rolled back: closed method refused, purchase moves USDT to BIX once, staking needs bought BIX,
-- early unstake returns BIX not USDT, a closed USDT method is refused on the direct path too.
DO $$
DECLARE c record; v_u uuid; v_id uuid; v_w0 numeric; v_b0 numeric; v_w1 numeric; v_b1 numeric; v_ref numeric; v_need numeric; s public.stakes%ROWTYPE; r jsonb; v_refused boolean;
BEGIN
  FOR c IN SELECT DISTINCT w.user_id FROM public.wallet_transactions w
           WHERE w.type='deposit' AND w.status='approved' AND w.verified_at IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id=w.user_id)
             AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts k WHERE k.user_id=w.user_id)
             AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=w.user_id) LIMIT 300 LOOP
    IF COALESCE((public.bix_balance_ledger(c.user_id)->>'withdrawable_usdt')::numeric,0) >= 10
       AND COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(c.user_id)),0) >= 10 THEN v_u := c.user_id; EXIT; END IF;
  END LOOP;
  IF v_u IS NULL THEN RAISE EXCEPTION 'FAIL: self-check found no member with 10 withdrawable USDT'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_u::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    IF auth.uid() IS DISTINCT FROM v_u THEN RAISE EXCEPTION 'FAIL: self-check could not act as a member'; END IF;
    v_refused := false;
    BEGIN PERFORM public.bix_stake_buy_bix(10); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: purchase accepted while 100%% BIX is closed'; END IF;
    v_refused := false;
    BEGIN PERFORM public.request_bix_duration_stake_mode('SEED', 360, 'bix'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: closed 100%% BIX method was accepted'; END IF;
    UPDATE public.bix_stake_mode_control SET o1_bix = true, o2_bix = true WHERE id = 1;
    v_refused := false;
    BEGIN PERFORM public.request_bix_duration_stake_mode('SEED', 360, 'bix'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: staking accepted without bought BIX'; END IF;
    v_w0 := public.bix_wallet_balance_internal(v_u);
    SELECT bix_balance INTO v_b0 FROM public.bix_asset_balances(v_u);
    v_ref := public.bix_ref_price(v_u); v_need := round(10/v_ref, 6);
    PERFORM public.bix_stake_buy_bix(10);
    v_w1 := public.bix_wallet_balance_internal(v_u);
    SELECT bix_balance INTO v_b1 FROM public.bix_asset_balances(v_u);
    IF round(v_w0 - v_w1, 6) <> 10 THEN RAISE EXCEPTION 'FAIL: purchase debited % USDT instead of 10', v_w0 - v_w1; END IF;
    IF round(v_b1 - v_b0, 6) <> v_need THEN RAISE EXCEPTION 'FAIL: purchase credited % BIX instead of %', v_b1 - v_b0, v_need; END IF;
    v_id := public.request_bix_duration_stake_mode('SEED', 360, 'bix');
    SELECT * INTO s FROM public.stakes WHERE id = v_id;
    IF s.payment_mode <> 'bix' OR s.status <> 'active' OR s.amount_usd <> 10 OR s.bix_paid <> v_need OR NOT s.wallet_auto_debit THEN RAISE EXCEPTION 'FAIL: 100%% BIX stake recorded wrongly'; END IF;
    IF round(public.bix_wallet_balance_internal(v_u) - v_w1, 6) <> 0 THEN RAISE EXCEPTION 'FAIL: staking BIX moved USDT'; END IF;
    SELECT bix_balance INTO v_b1 FROM public.bix_asset_balances(v_u);
    IF round(v_b1 - v_b0, 6) <> 0 THEN RAISE EXCEPTION 'FAIL: staked BIX still spendable (%)', v_b1 - v_b0; END IF;
    v_refused := false;
    BEGIN PERFORM public.request_bix_duration_stake_mode('SEED', 360, 'bix'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: the same bought BIX was staked twice'; END IF;
    r := public.bix_unstake(v_id);
    IF round(public.bix_wallet_balance_internal(v_u) - v_w1, 6) <> 0 THEN RAISE EXCEPTION 'FAIL: early unstake returned USDT'; END IF;
    SELECT bix_balance INTO v_b1 FROM public.bix_asset_balances(v_u);
    IF round(v_b1 - v_b0, 6) <> round(s.bix_paid * (r->>'refund_usd')::numeric / 10, 6) OR round((r->>'refund_bix')::numeric, 6) <> round(v_b1 - v_b0, 6) THEN
      RAISE EXCEPTION 'FAIL: early unstake returned % BIX, reported %', v_b1 - v_b0, r->>'refund_bix'; END IF;
    UPDATE public.bix_stake_mode_control SET o1_usdt = false, o2_usdt = false WHERE id = 1;
    v_refused := false;
    BEGIN PERFORM public.request_bix_duration_stake('SEED', 360); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'FAIL: closed USDT method was accepted on the direct path'; END IF;
    RAISE EXCEPTION USING ERRCODE = 'BX001', MESSAGE = 'rollback self-test';
  EXCEPTION WHEN SQLSTATE 'BX001' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF (SELECT o1_bix OR o2_bix OR NOT o1_usdt FROM public.bix_stake_mode_control WHERE id = 1) OR EXISTS (SELECT 1 FROM public.stakes WHERE payment_mode = 'bix')
     OR EXISTS (SELECT 1 FROM public.bix_stake_buys) THEN RAISE EXCEPTION 'FAIL: self-check left data behind'; END IF;
END $$;
