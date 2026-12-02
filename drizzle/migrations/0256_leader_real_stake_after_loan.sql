-- Real funds of a member. A sponsored leader keeps "loan first": no real capacity until the one-time
-- allowance is used; afterwards verified on-chain deposits minus real (non-assistance) stakes count.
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
 SELECT COALESCE(SUM(GREATEST(amount_usd-CASE WHEN status='unstaked' THEN refund_usd ELSE 0 END,0)),0) INTO used FROM public.stakes WHERE user_id=p_user AND status<>'rejected' AND (NOT v_leader OR NOT funded_vusdt);
 SELECT COALESCE(SUM(amount_usd),0) INTO withdrawn FROM public.wallet_transactions WHERE user_id=p_user AND type='withdraw' AND status IN ('approved','pending');
 capacity:=verified-used-withdrawn-COALESCE(public.bix_presale_paid(p_user),0)+LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_usdt_member_delta(p_user),0),0);
 spendable:=LEAST(COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric,0),COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(p_user)),0))-unverified;
 RETURN GREATEST(LEAST(capacity,spendable),0);
END $function$;

-- A sponsored leader's stake is a real source only when the server debited it from real funds
-- (auto-debit, not assistance-funded) and a verified on-chain deposit preceded it.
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
              AND EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id = p_member AND w.type = 'deposit' AND w.status = 'approved'
                AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at <= s.created_at))))
$function$;

CREATE OR REPLACE FUNCTION public.bix_assert_real_stake_funds(p_user uuid, p_usdt numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_led jsonb; l public.bix_leaders%ROWTYPE;
BEGIN
  IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO l FROM public.bix_leaders WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF l.owner_access = 'closed' THEN RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  IF NOT (l.status = 'approved' AND COALESCE(l.virtual_usd,0) > 0) THEN RETURN; END IF;
  -- One-time allowance: the first staking after taking the loan/conditional package may use the sponsored balance.
  IF NOT l.sponsored_stake_used AND p_usdt <= COALESCE(l.virtual_usd,0) THEN
    UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
    -- Tell the funding guard that this very stake spends the assistance allowance.
    PERFORM set_config('bix.loan_stake', p_user::text, true);
    RETURN;
  END IF;
  v_led := public.bix_balance_ledger(p_user);
  IF COALESCE((v_led->>'withdrawable_usdt')::numeric,0) < p_usdt THEN
    RAISE EXCEPTION 'Sponsored / virtual balance can only be staked once (your loan/conditional package). Further staking needs real USDT (deposit & real bonus).';
  END IF;
END $function$;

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
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR NEW.status<>'active' OR NEW.payment_mode NOT IN ('usdt','hybrid') OR NEW.amount_usd<=0 THEN RAISE EXCEPTION 'Authenticated automatic staking required'; END IF;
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

-- Correction of three stakes that verified on-chain deposits paid for after the loan allowance was spent
-- (stake id, backing deposit id). Balance-neutral: auto-debit stakes are debited regardless of the flag.
ALTER TABLE public.stakes DISABLE TRIGGER stakes_00_auto_funding;
ALTER TABLE public.stakes DISABLE TRIGGER stakes_funding_reconciliation_guard;
UPDATE public.stakes s SET funded_vusdt = false
FROM (VALUES
 ('2c0146a3-2112-4f1d-8b19-c99d93bf857b'::uuid, '1340a6d2-eac3-4e70-9e5f-f67b2f81927e'::uuid),
 ('6d832fe1-22ce-4c59-9144-66067add3471'::uuid, 'e1488fc1-edde-4b46-9df3-a35d2dc450db'::uuid),
 ('67fd4eb1-9b78-4940-84cb-264b8276de5d'::uuid, '7bca8fbf-e8e0-4a8b-8f07-8609ef5fc0c1'::uuid)
) AS v(stake_id, dep_id)
JOIN public.wallet_transactions d ON d.id = v.dep_id
WHERE s.id = v.stake_id AND s.user_id = d.user_id AND s.funded_vusdt AND s.wallet_auto_debit
 AND d.type = 'deposit' AND d.status = 'approved' AND d.verified_at IS NOT NULL AND d.tx_hash ~ '^0x[0-9a-fA-F]{64}$'
 AND d.net_usd >= s.amount_usd AND d.created_at < s.created_at;
ALTER TABLE public.stakes ENABLE TRIGGER stakes_00_auto_funding;
ALTER TABLE public.stakes ENABLE TRIGGER stakes_funding_reconciliation_guard;

DO $$
DECLARE u uuid;
 ids uuid[] := ARRAY['2c0146a3-2112-4f1d-8b19-c99d93bf857b','6d832fe1-22ce-4c59-9144-66067add3471','67fd4eb1-9b78-4940-84cb-264b8276de5d']::uuid[];
BEGIN
 IF (SELECT count(*) FROM public.stakes WHERE id = ANY(ids) AND NOT funded_vusdt) <> 3 THEN RAISE EXCEPTION 'FAIL: stake correction did not apply to all three stakes'; END IF;
 IF (SELECT count(*) FROM public.stakes s WHERE s.id = ANY(ids) AND public.bix_active_bonus_real_source(s.user_id, s.id)) <> 3 THEN RAISE EXCEPTION 'FAIL: corrected stakes are not recognised as real sources'; END IF;
 IF public.bix_active_bonus_real_source('e6dac5ea-793f-4116-9d2e-98a337f1179b', 'a95fd1c0-8c60-4b69-b2a7-707704b69aab') THEN RAISE EXCEPTION 'FAIL: the loan-funded stake must stay an assistance source'; END IF;
 FOR u IN SELECT DISTINCT user_id FROM public.bix_pending_network_bonuses WHERE source_stake_id = ANY(ids) AND archived_at IS NULL LOOP
  PERFORM public.bix_release_pending_bonuses(u);
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE source_stake_id = '6d832fe1-22ce-4c59-9144-66067add3471' AND kind = 'direct')
  OR NOT EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE source_stake_id = '2c0146a3-2112-4f1d-8b19-c99d93bf857b' AND kind = 'direct') THEN
  RAISE EXCEPTION 'FAIL: sponsor bonuses of the corrected real stakes were not released';
 END IF;
 IF EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE source_stake_id = 'a95fd1c0-8c60-4b69-b2a7-707704b69aab') THEN RAISE EXCEPTION 'FAIL: assistance bonus must stay held'; END IF;
END $$;