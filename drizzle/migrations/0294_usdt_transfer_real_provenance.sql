ALTER TABLE public.bix_usdt_member_transfers ADD COLUMN IF NOT EXISTS real_usd numeric;
ALTER TABLE public.bix_usdt_member_transfers ADD CONSTRAINT bix_usdt_member_transfers_real_usd_check CHECK (real_usd IS NULL OR (real_usd >= 0 AND real_usd <= amount_usd));
COMMENT ON COLUMN public.bix_usdt_member_transfers.real_usd IS 'Share of the transfer backed by the sender''s verified on-chain deposit; it moves to the recipient. NULL = transfer made before the rule (legacy behaviour).';

CREATE OR REPLACE FUNCTION public.bix_usdt_real_in(p_user uuid, p_before timestamp with time zone)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM(real_usd), 0) FROM public.bix_usdt_member_transfers
  WHERE recipient_id = p_user AND real_usd IS NOT NULL AND (p_before IS NULL OR created_at <= p_before)
$function$;

CREATE OR REPLACE FUNCTION public.bix_usdt_real_out(p_user uuid)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM(real_usd), 0) FROM public.bix_usdt_member_transfers WHERE sender_id = p_user AND real_usd IS NOT NULL
$function$;

-- Net of the part of member transfers that carries no real share (all of a legacy transfer).
CREATE OR REPLACE FUNCTION public.bix_usdt_legacy_delta(p_user uuid)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(SUM((amount_usd - COALESCE(real_usd, 0)) * CASE WHEN recipient_id = p_user THEN 1 ELSE -1 END), 0)
  FROM public.bix_usdt_member_transfers WHERE sender_id = p_user OR recipient_id = p_user
$function$;

REVOKE EXECUTE ON FUNCTION public.bix_usdt_real_in(uuid, timestamp with time zone) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_usdt_real_out(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.bix_usdt_legacy_delta(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_usdt_real_in(uuid, timestamp with time zone) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_usdt_real_out(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_usdt_legacy_delta(uuid) TO service_role;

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
 SELECT COALESCE(SUM(GREATEST(amount_usd-CASE WHEN status='unstaked' THEN refund_usd ELSE 0 END,0)),0) INTO used FROM public.stakes WHERE user_id=p_user AND status<>'rejected' AND (NOT v_leader OR NOT funded_vusdt);
 SELECT COALESCE(SUM(amount_usd),0) INTO withdrawn FROM public.wallet_transactions WHERE user_id=p_user AND type='withdraw' AND status IN ('approved','pending');
 capacity:=verified-used-withdrawn-COALESCE(public.bix_presale_paid(p_user),0)+LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user),0),0)-public.bix_usdt_real_out(p_user)+LEAST(COALESCE(public.bix_usdt_legacy_delta(p_user),0),0)-public.bix_fiat_usdt_out(p_user);
 spendable:=LEAST(COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric,0),COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(p_user)),0))-unverified;
 RETURN GREATEST(LEAST(capacity,spendable),0);
END $function$;

CREATE OR REPLACE FUNCTION public.bix_usdt_member_send(p_code text, p_amount numeric, p_bucket text, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_enabled boolean; v_to uuid; v_to_code text; v_from_code text; v_q jsonb; v_id uuid; v_real numeric := 0; v_amt numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_bucket NOT IN ('profit','deposit') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  SELECT COALESCE((value->>'enabled')::boolean, false) INTO v_enabled FROM public.app_settings WHERE key = 'usdt_transfer';
  IF NOT COALESCE(v_enabled, false) THEN RAISE EXCEPTION 'USDT transfer is currently closed by Admin 1'; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount < 1 THEN RAISE EXCEPTION 'Minimum transfer is 1 USDT'; END IF;
  IF p_amount > 100000 THEN RAISE EXCEPTION 'Amount too large'; END IF;
  IF public.bix_lock_exempt_reason(auth.uid()) IS NULL AND EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = auth.uid() AND owner_access = 'closed') THEN
    RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  SELECT user_id, code INTO v_to, v_to_code FROM public.referral_codes WHERE code = upper(trim(p_code));
  IF v_to IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
  IF v_to = auth.uid() THEN RAISE EXCEPTION 'You cannot transfer to yourself'; END IF;
  SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id = auth.uid();
  IF v_from_code IS NULL THEN RAISE EXCEPTION 'Your member code is not ready yet'; END IF;
  IF p_bucket = 'profit' AND NOT public.bix_same_leader_team(auth.uid(), v_to) THEN
    RAISE EXCEPTION 'Profit staking USDT hanya bisa dikirim ke anggota satu tim leader (leader, upline dan seluruh downline).'; END IF;
  -- Same lock order as staking, so a stake and a transfer cannot both spend the same real deposit.
  PERFORM pg_advisory_xact_lock(hashtext('vusdt'||auth.uid()::text));
  PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
  v_q := public.bix_usdt_transfer_quota(auth.uid());
  IF COALESCE((v_q->>p_bucket)::numeric, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient % USDT available to transfer (% USDT)', CASE WHEN p_bucket = 'profit' THEN 'staking profit' ELSE 'deposit' END, COALESCE(v_q->>p_bucket, '0'); END IF;
  v_amt := round(p_amount, 2);
  -- Only the share backed by the sender's on-chain deposit travels as real. An unused loan package and clones pass on nothing;
  -- Admin 1 and accounts Owner 1 opened are exempt from the locks, so their Deposit transfers travel as real in full.
  IF p_bucket = 'deposit' THEN
    IF public.bix_lock_exempt_reason(auth.uid()) IN ('owner1','owner_open') THEN v_real := v_amt;
    ELSE v_real := LEAST(v_amt, trunc(GREATEST(COALESCE(public.bix_verified_stake_funds(auth.uid()), 0), 0), 2));
    END IF;
  END IF;
  INSERT INTO public.bix_usdt_member_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_usd, bucket, note, real_usd)
    VALUES (auth.uid(), v_to, v_from_code, v_to_code, v_amt, p_bucket, NULLIF(left(trim(COALESCE(p_note, '')), 120), ''), v_real)
    RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_network_bonus_can_release(p_user uuid, p_member uuid, p_stake uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE l record;
BEGIN
 IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN true; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id=p_user;
 IF FOUND THEN
  IF l.owner_access='closed' THEN RETURN false; END IF;
  IF l.status='approved' THEN
   IF COALESCE((public.bix_leader_status_raw(p_user)->>'qualified')::boolean,false) THEN RETURN true; END IF;
   RETURN public.bix_active_bonus_access(p_user) AND public.bix_active_bonus_real_source(p_member,p_stake);
  END IF;
  IF l.virtual_usd>0 THEN RETURN false; END IF;
 END IF;
 -- A bonus from a real stake of a member with a verified real inflow (on-chain deposit, USDT bought from an Official Merchant, or the on-chain backed share of a member transfer) is never held by the recipient's own deposit status.
 IF public.bix_active_bonus_real_source(p_member,p_stake) AND (EXISTS(
   SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
     AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$') OR public.bix_fiat_usdt_in(p_member, NULL) > 0 OR public.bix_usdt_real_in(p_member, NULL) > 0) THEN RETURN true; END IF;
 -- Same for a legacy-flagged stake that the member's own verified on-chain deposits fully covered.
 IF public.bix_stake_onchain_backed(p_member,p_stake) THEN RETURN true; END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $function$;

CREATE OR REPLACE FUNCTION public.bix_is_sponsored_source(p_member uuid, p_stake uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_member)
      OR (p_stake IS NOT NULL AND EXISTS (SELECT 1 FROM public.stakes WHERE id = p_stake AND funded_vusdt))
      OR (EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_member AND status = 'approved' AND virtual_usd > 0)
          AND NOT (p_stake IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.stakes s WHERE s.id = p_stake AND s.user_id = p_member AND NOT s.funded_vusdt AND s.wallet_auto_debit
              AND (EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id = p_member AND w.type = 'deposit' AND w.status = 'approved'
                AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at <= s.created_at)
                OR public.bix_fiat_usdt_in(p_member, s.created_at) > 0
                OR public.bix_usdt_real_in(p_member, s.created_at) > 0))))
$function$;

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
           + public.bix_fiat_usdt_out(p_user);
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
      v_dep := v_dep + public.bix_fiat_usdt_in(p_user, r.created_at) + public.bix_usdt_real_in(p_user, r.created_at);
      IF v_req > 0 AND v_dep - v_out - v_used >= v_req THEN source := 'real'; v_used := v_used + v_consume;
      ELSE source := 'bantuan'; END IF;
    ELSE
      source := 'bantuan';
    END IF;
    RETURN NEXT;
  END LOOP;
END $function$;

-- Self-test: one trial transfer by a real member, checked and rolled back.
DO $$
DECLARE c record; v_sender uuid; v_fb uuid; v_to_code text; v_to uuid; v_f0 numeric; v_f1 numeric; v_in0 numeric; v_in1 numeric;
  v_real numeric; v_id uuid; v_n integer := 0; v_max numeric := 0; v_q numeric; v_done boolean := false; v_msg text := '';
BEGIN
  FOR c IN SELECT w.user_id, max(w.created_at) last_at FROM public.wallet_transactions w
           WHERE w.type='deposit' AND w.status='approved' AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$'
             AND NOT EXISTS(SELECT 1 FROM public.bix_leaders l WHERE l.user_id=w.user_id)
             AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts k WHERE k.user_id=w.user_id)
             AND NOT EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=w.user_id)
             AND EXISTS(SELECT 1 FROM public.referral_codes rc WHERE rc.user_id=w.user_id)
           GROUP BY w.user_id ORDER BY 2 DESC LIMIT 80 LOOP
    v_n := v_n + 1;
    PERFORM set_config('request.jwt.claim.sub', c.user_id::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', c.user_id, 'role', 'authenticated')::text, true);
    v_q := COALESCE((public.bix_usdt_transfer_quota(c.user_id)->>'deposit')::numeric, 0);
    v_max := GREATEST(v_max, v_q);
    CONTINUE WHEN v_q < 1;
    IF v_fb IS NULL THEN v_fb := c.user_id; END IF;
    IF public.bix_verified_stake_funds(c.user_id) >= 1 THEN v_sender := c.user_id; EXIT; END IF;
  END LOOP;
  v_sender := COALESCE(v_sender, v_fb);
  IF v_sender IS NULL THEN
    PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
    RAISE EXCEPTION 'self-test: no member can send 1 USDT (checked %, best deposit quota %)', v_n, v_max;
  END IF;
  SELECT code, user_id INTO v_to_code, v_to FROM public.referral_codes
    WHERE user_id <> v_sender AND code IN ('BIX-128113','BIX-309103') ORDER BY code LIMIT 1;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_sender::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sender, 'role', 'authenticated')::text, true);
    v_f0 := public.bix_verified_stake_funds(v_sender);
    v_in0 := public.bix_usdt_real_in(v_to, NULL);
    v_id := public.bix_usdt_member_send(v_to_code, 1, 'deposit', 'self-test');
    SELECT real_usd INTO v_real FROM public.bix_usdt_member_transfers WHERE id = v_id;
    v_f1 := public.bix_verified_stake_funds(v_sender);
    v_in1 := public.bix_usdt_real_in(v_to, NULL);
    v_done := true;
    v_msg := format('funds %s -> %s, real %s, recipient real-in %s -> %s', v_f0, v_f1, v_real, v_in0, v_in1);
    RAISE EXCEPTION USING ERRCODE = 'BX001', MESSAGE = 'rollback self-test';
  EXCEPTION WHEN SQLSTATE 'BX001' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF NOT v_done THEN RAISE EXCEPTION 'self-test did not run'; END IF;
  IF v_real IS DISTINCT FROM LEAST(1.00, trunc(v_f0, 2)) THEN RAISE EXCEPTION 'self-test: wrong real share (%)', v_msg; END IF;
  IF v_f1 > GREATEST(v_f0 - v_real, 0) + 0.005 THEN RAISE EXCEPTION 'self-test: sender kept real capacity (%)', v_msg; END IF;
  IF v_in1 - v_in0 IS DISTINCT FROM v_real THEN RAISE EXCEPTION 'self-test: recipient real share mismatch (%)', v_msg; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_usdt_member_transfers WHERE id = v_id) THEN RAISE EXCEPTION 'self-test: trial transfer was not rolled back'; END IF;
END $$;

-- Owner-approved reconciliation (KHUAILID, 2026-12-17): BIX-128113's two transfers funded these two stakes; both count as fully real.
DO $$
DECLARE n integer; v_sf uuid := 'b08bf5c3-9008-43ef-83d3-16378e09c536'; v_a uuid; v_b uuid;
  u0 numeric; a0 numeric; b0 numeric; u1 numeric; a1 numeric; b1 numeric;
BEGIN
  SELECT user_id INTO v_a FROM public.referral_codes WHERE code='BIX-309103';
  SELECT user_id INTO v_b FROM public.referral_codes WHERE code='BIX-260606';
  IF v_a IS NULL OR v_b IS NULL OR NOT EXISTS(SELECT 1 FROM public.referral_codes WHERE user_id=v_sf AND code='BIX-128113') THEN RAISE EXCEPTION 'reconciliation: accounts not found'; END IF;
  SELECT usdt_balance INTO u0 FROM public.bix_asset_balances(v_sf);
  SELECT usdt_balance INTO a0 FROM public.bix_asset_balances(v_a);
  SELECT usdt_balance INTO b0 FROM public.bix_asset_balances(v_b);

  UPDATE public.bix_usdt_member_transfers SET real_usd = amount_usd
   WHERE id IN ('d5b32192-bd5c-488f-8385-a520519a1289','39673af5-30b2-42ff-940c-a5ff18fcda2a')
     AND sender_id = v_sf AND bucket = 'deposit' AND real_usd IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 2 THEN RAISE EXCEPTION 'reconciliation: expected 2 transfers, found %', n; END IF;

  EXECUTE 'ALTER TABLE public.stakes DISABLE TRIGGER stakes_00_auto_funding';
  EXECUTE 'ALTER TABLE public.stakes DISABLE TRIGGER stakes_funding_reconciliation_guard';
  -- wallet_debit_preserved keeps the historical wallet debit (already debited as an automatic stake) and makes the record immutable.
  UPDATE public.stakes s SET funded_vusdt = false, wallet_debit_preserved = true,
     funding_reconciliation = jsonb_build_object('original_funded_vusdt', true, 'basis', 'member_transfer_from_onchain_deposit',
       'reviewed_by', 'aa258723-df2c-4f7d-85d0-3089e8eacb9b', 'reviewed_at', now(),
       'source_member', 'BIX-128113', 'source_deposit_id', '2ab64240-620b-48c6-9901-084c5005adbc',
       'source_transfer_id', CASE WHEN s.user_id = v_a THEN 'd5b32192-bd5c-488f-8385-a520519a1289' ELSE '39673af5-30b2-42ff-940c-a5ff18fcda2a' END,
       'note', 'Owner decision 2026-12-17: counted as fully real')
   WHERE s.id IN ('6a9f7595-f9a7-4a5c-8724-f12e8fa40353','616e3003-d77e-418b-81c4-8967924b2720')
     AND s.user_id IN (v_a, v_b) AND s.funded_vusdt AND s.wallet_auto_debit AND NOT s.wallet_debit_preserved AND s.status = 'active' AND s.amount_usd = 1000;
  GET DIAGNOSTICS n = ROW_COUNT;
  EXECUTE 'ALTER TABLE public.stakes ENABLE TRIGGER stakes_funding_reconciliation_guard';
  EXECUTE 'ALTER TABLE public.stakes ENABLE TRIGGER stakes_00_auto_funding';
  IF n <> 2 THEN RAISE EXCEPTION 'reconciliation: expected 2 stakes, found %', n; END IF;

  SELECT usdt_balance INTO u1 FROM public.bix_asset_balances(v_sf);
  SELECT usdt_balance INTO a1 FROM public.bix_asset_balances(v_a);
  SELECT usdt_balance INTO b1 FROM public.bix_asset_balances(v_b);
  IF u1 IS DISTINCT FROM u0 OR a1 IS DISTINCT FROM a0 OR b1 IS DISTINCT FROM b0 THEN
    RAISE EXCEPTION 'reconciliation: USDT balance changed (% -> %, % -> %, % -> %)', u0, u1, a0, a1, b0, b1; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_vip_rewards WHERE user_id = v_sf AND level = 2 AND status = 'approved') THEN
    RAISE EXCEPTION 'reconciliation: VIP 2 was not released for BIX-128113'; END IF;
END $$;