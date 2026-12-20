ALTER TABLE public.bix_cap_control ALTER COLUMN owner2_capped SET DEFAULT false;
UPDATE public.bix_cap_control SET owner2_capped = false, updated_at = now() WHERE id = 1;
COMMENT ON TABLE public.bix_cap_control IS 'Admin 2 network cap switch. On: claims of passive profit and bonuses stop at the cap of the active packages (bix_cap_room). Off: no cap. Read and written through bix_cap_control_state/_set.';

CREATE OR REPLACE FUNCTION public.bix_cap_applies(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT NOT public.bix_growth_excluded(p_user) OR COALESCE((SELECT owner2_capped FROM public.bix_cap_control WHERE id = 1), false)
$f$;

-- The cap is enforced only for the Admin 2 network while its switch is on; exempt accounts are never limited.
CREATE FUNCTION public.bix_cap_enforced(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT p_user IS NOT NULL AND public.bix_growth_excluded(p_user)
    AND COALESCE((SELECT owner2_capped FROM public.bix_cap_control WHERE id = 1), false)
    AND public.bix_lock_exempt_reason(p_user) IS NULL
$f$;

CREATE OR REPLACE FUNCTION public.bix_cap_status_for(p_user uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_base numeric; v_cap numeric; v_since timestamptz; v_n integer; v_enf boolean;
  v_pusd numeric; v_pusdt numeric; v_pbix numeric; v_busd numeric; v_busdt numeric; v_bbix numeric; v_wd numeric; v_used numeric;
  v_cusd numeric; v_cusdt numeric; v_cbix numeric; v_cn integer; v_last timestamptz;
BEGIN
  IF p_user IS NULL THEN RETURN NULL; END IF;
  v_enf := public.bix_cap_enforced(p_user);
  SELECT COALESCE(SUM(amount_usd),0), COALESCE(SUM(amount_usd * public.bix_max_cap_pct(amount_usd) / 100),0), MIN(COALESCE(activated_at, created_at)), COUNT(*)
    INTO v_base, v_cap, v_since, v_n FROM public.stakes WHERE user_id = p_user AND status = 'active';
  SELECT COALESCE(SUM(c.profit_usd),0), COALESCE(SUM(c.usdt_amount),0), COALESCE(SUM(c.bix_amount),0) INTO v_pusd, v_pusdt, v_pbix
    FROM public.bix_profit_claims c JOIN public.stakes s ON s.id = c.stake_id
    WHERE c.user_id = p_user AND NOT c.forfeited AND s.status = 'active';
  -- Enforced accounts count only bonuses already moved to the wallet, so held bonuses never use up the cap.
  SELECT COALESCE(SUM(total_usd),0), COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0) INTO v_busd, v_busdt, v_bbix
    FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND v_since IS NOT NULL AND created_at >= v_since AND (NOT v_enf OR claimed_at IS NOT NULL);
  SELECT COALESCE(SUM(usdt_amount),0) INTO v_wd FROM public.bix_wd_matching
    WHERE upline_id = p_user AND v_since IS NOT NULL AND created_at >= v_since AND (NOT v_enf OR claimed_at IS NOT NULL);
  SELECT COALESCE(SUM(profit_usd),0), COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0), COUNT(*), MAX(created_at)
    INTO v_cusd, v_cusdt, v_cbix, v_cn, v_last FROM public.bix_profit_claims WHERE user_id = p_user AND NOT forfeited;
  v_used := v_pusd + v_busd + v_wd;
  RETURN jsonb_build_object('packages', v_n, 'base_usd', round(v_base,2), 'cap_usd', round(v_cap,2),
    'passive_usd', round(v_pusd,4), 'passive_usdt', round(v_pusdt,4), 'passive_bix', round(v_pbix,4),
    'bonus_usd', round(v_busd + v_wd,4), 'bonus_usdt', round(v_busdt + v_wd,4), 'bonus_bix', round(v_bbix,4),
    'used_usd', round(v_used,4), 'remaining_usd', round(GREATEST(v_cap - v_used,0),4),
    'capped', public.bix_cap_applies(p_user), 'enforced', v_enf AND v_cap > 0,
    'claimed_usd', round(v_cusd,4), 'claimed_usdt', round(v_cusdt,4), 'claimed_bix', round(v_cbix,4), 'claims', v_cn, 'last_claim_at', v_last);
END $f$;

-- Room left under an enforced cap; NULL means no limit applies to this account.
CREATE FUNCTION public.bix_cap_room(p_user uuid) RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE j jsonb := public.bix_cap_status_for(p_user);
BEGIN
  IF j IS NULL OR NOT COALESCE((j->>'enforced')::boolean, false) THEN RETURN NULL; END IF;
  RETURN (j->>'remaining_usd')::numeric;
END $f$;

REVOKE ALL ON FUNCTION public.bix_cap_enforced(uuid), public.bix_cap_room(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_cap_enforced(uuid), public.bix_cap_room(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_profit_claim_core(p_user uuid, p_source text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; v_price numeric; v_split numeric; v_earned numeric; v_taken numeric; v_avail numeric; v_u numeric; v_b numeric;
  v_total numeric := 0; v_usdt_real numeric := 0; v_usdt_ban numeric := 0; v_bix_real numeric := 0; v_bix_ban numeric := 0;
  v_owner uuid; v_vault numeric; v_room numeric;
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cap'||p_user::text));
  PERFORM pg_advisory_xact_lock(hashtext('profit'||p_user::text));
  v_room := public.bix_cap_room(p_user);
  v_price := public.bix_ref_price(p_user);
  v_price := COALESCE(v_price,0.84291);
  SELECT COALESCE(NULLIF((value->>'splitUsdt')::numeric,0),70)/100 INTO v_split FROM app_settings WHERE key='referrals';
  v_split := LEAST(GREATEST(COALESCE(v_split,0.7),0),1);
  FOR r IN SELECT s.id, s.amount_usd, s.apy, s.activated_at, s.lock_days, src.source AS profit_source
           FROM stakes s JOIN public.bix_profit_sources(p_user) src ON src.stake_id = s.id
           WHERE s.user_id = p_user AND s.status = 'active' AND s.activated_at IS NOT NULL
             AND (p_source IS NULL OR src.source = p_source) LOOP
    v_earned := public.bix_stake_earned(r.id, r.profit_source);
    SELECT COALESCE(sum(profit_usd),0) INTO v_taken FROM bix_profit_claims WHERE stake_id = r.id;
    v_avail := round(v_earned - v_taken, 6);
    IF v_room IS NOT NULL THEN v_avail := LEAST(v_avail, round(v_room - v_total, 6)); END IF;
    IF v_avail > 0.000001 THEN
      v_u := round(v_avail*v_split,6); v_b := round(v_avail*(1-v_split)/v_price,6);
      INSERT INTO bix_profit_claims(user_id, stake_id, profit_usd, usdt_amount, bix_amount, price_usd, source)
        VALUES (p_user, r.id, v_avail, v_u, v_b, v_price, r.profit_source);
      v_total := v_total + v_avail;
      IF r.profit_source = 'real' THEN v_usdt_real := v_usdt_real + v_u; v_bix_real := v_bix_real + v_b;
      ELSE v_usdt_ban := v_usdt_ban + v_u; v_bix_ban := v_bix_ban + v_b; END IF;
    END IF;
  END LOOP;
  IF v_total < 0.01 THEN
    IF v_room IS NOT NULL AND v_room < 0.01 THEN RAISE EXCEPTION 'Batas capping paket tercapai. Reinvest untuk melanjutkan klaim profit.'; END IF;
    RAISE EXCEPTION 'Minimum withdraw is $0.01 profit';
  END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.bix_bonus_vault_claim_core(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_usdt numeric; v_bix numeric; v_n int; v_wd numeric; v_wd_n int; v_room numeric; v_took numeric; v_left int := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('cap'||p_user::text));
  PERFORM pg_advisory_xact_lock(hashtext(p_user::text));
  v_room := public.bix_cap_room(p_user);
  IF v_room IS NULL THEN
    WITH u AS (UPDATE public.bix_usdt_network_bonuses SET claimed_at = now() WHERE user_id = p_user AND claimed_at IS NULL RETURNING usdt_amount, bix_amount)
    SELECT COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0), COUNT(*) INTO v_usdt, v_bix, v_n FROM u;
    WITH w AS (UPDATE public.bix_wd_matching SET claimed_at = now() WHERE upline_id = p_user AND claimed_at IS NULL RETURNING usdt_amount)
    SELECT COALESCE(SUM(usdt_amount),0), COUNT(*) INTO v_wd, v_wd_n FROM w;
  ELSE
    -- Oldest bonuses first, only while they still fit under the cap; the rest stays held.
    WITH pick AS (SELECT x.id FROM (SELECT id, SUM(total_usd) OVER (ORDER BY created_at, id) AS run
                    FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NULL) x WHERE x.run <= v_room),
    u AS (UPDATE public.bix_usdt_network_bonuses b SET claimed_at = now() WHERE b.id IN (SELECT id FROM pick) RETURNING b.usdt_amount, b.bix_amount, b.total_usd)
    SELECT COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0), COUNT(*), COALESCE(SUM(total_usd),0) INTO v_usdt, v_bix, v_n, v_took FROM u;
    v_room := v_room - v_took;
    WITH pick AS (SELECT x.id FROM (SELECT id, SUM(usdt_amount) OVER (ORDER BY created_at, id) AS run
                    FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL) x WHERE x.run <= v_room),
    w AS (UPDATE public.bix_wd_matching m SET claimed_at = now() WHERE m.id IN (SELECT id FROM pick) RETURNING m.usdt_amount)
    SELECT COALESCE(SUM(usdt_amount),0), COUNT(*) INTO v_wd, v_wd_n FROM w;
    SELECT (SELECT COUNT(*) FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NULL)
         + (SELECT COUNT(*) FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL) INTO v_left;
  END IF;
  IF v_n + v_wd_n = 0 THEN
    IF v_left > 0 THEN RAISE EXCEPTION 'Batas capping paket tercapai. Reinvest untuk memindahkan bonus.'; END IF;
    RAISE EXCEPTION 'Belum ada bonus untuk dipindahkan.';
  END IF;
  RETURN jsonb_build_object('usdt', round(v_usdt + v_wd,4), 'bix', round(v_bix,4), 'n', v_n + v_wd_n, 'held', v_left);
END $function$;

-- Self-check: rolls the whole migration back when a rule does not hold.
DO $t$
DECLARE v_o1 uuid; v_m uuid; r record; v_room numeric; v_avail numeric; v_stake uuid; j jsonb; v_hit boolean; v_ran text := 'no member found';
BEGIN
  SELECT p.user_id INTO v_o1 FROM public.profiles p WHERE NOT public.bix_growth_excluded(p.user_id) LIMIT 1;
  IF public.bix_cap_room(v_o1) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: Admin 1 network limited while switch is off'; END IF;
  UPDATE public.bix_cap_control SET owner2_capped = true WHERE id = 1;
  IF v_o1 IS NOT NULL AND (public.bix_cap_room(v_o1) IS NOT NULL OR (public.bix_cap_status_for(v_o1)->>'enforced')::boolean) THEN RAISE EXCEPTION 'FAIL: Admin 1 network limited'; END IF;
  FOR r IN SELECT s.user_id, MIN(s.id::text)::uuid AS stake_id FROM public.stakes s WHERE s.status = 'active' AND s.activated_at IS NOT NULL GROUP BY s.user_id LOOP
    CONTINUE WHEN NOT public.bix_cap_enforced(r.user_id);
    v_room := public.bix_cap_room(r.user_id);
    IF v_room IS NULL THEN RAISE EXCEPTION 'FAIL: enforced member without room %', r.user_id; END IF;
    SELECT COALESCE(SUM(GREATEST(public.bix_stake_earned(s.id, src.source) - COALESCE((SELECT SUM(profit_usd) FROM public.bix_profit_claims c WHERE c.stake_id = s.id),0),0)),0)
      INTO v_avail FROM public.stakes s JOIN public.bix_profit_sources(r.user_id) src ON src.stake_id = s.id
      WHERE s.user_id = r.user_id AND s.status = 'active' AND s.activated_at IS NOT NULL;
    IF v_room > 1 AND v_avail > 0.2 THEN v_m := r.user_id; v_stake := r.stake_id; EXIT; END IF;
  END LOOP;
  IF v_m IS NOT NULL THEN
    BEGIN
      -- Leave 0.05 of room: the claim must stop there and the next one must be refused.
      INSERT INTO public.bix_usdt_network_bonuses(user_id, member_id, source_stake_id, kind, level, bonus_date, base_usd, rate_pct, total_usd, usdt_amount, bix_amount, bix_price_usd, claimed_at)
        VALUES (v_m, v_m, v_stake, 'matching', 99, DATE '1999-01-01', 0, 0, v_room - 0.05, v_room - 0.05, 0, 1, now());
      IF NOT EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE user_id = v_m AND bonus_date = DATE '1999-01-01') THEN
        v_ran := 'skipped: test bonus was diverted'; RAISE EXCEPTION 'CAPTEST_UNDO';
      END IF;
      IF abs(public.bix_cap_room(v_m) - 0.05) > 0.0002 THEN RAISE EXCEPTION 'FAIL: room after bonus is %', public.bix_cap_room(v_m); END IF;
      j := public.bix_profit_claim_core(v_m, NULL);
      IF (j->>'profit_usd')::numeric > 0.0501 OR (j->>'profit_usd')::numeric < 0.0499 THEN RAISE EXCEPTION 'FAIL: claim not stopped at cap: %', j; END IF;
      v_hit := false;
      BEGIN PERFORM public.bix_profit_claim_core(v_m, NULL);
      EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'Batas capping%' THEN v_hit := true; ELSE RAISE; END IF; END;
      IF NOT v_hit THEN RAISE EXCEPTION 'FAIL: claim past the cap allowed'; END IF;
      INSERT INTO public.bix_usdt_network_bonuses(user_id, member_id, source_stake_id, kind, level, bonus_date, base_usd, rate_pct, total_usd, usdt_amount, bix_amount, bix_price_usd)
        VALUES (v_m, v_m, v_stake, 'matching', 98, DATE '1999-01-02', 0, 0, 5, 5, 0, 1);
      v_ran := 'profit stop verified';
      IF EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE user_id = v_m AND bonus_date = DATE '1999-01-02' AND claimed_at IS NULL) THEN
        v_hit := false;
        BEGIN PERFORM public.bix_bonus_vault_claim_core(v_m);
        EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE 'Batas capping%' THEN v_hit := true; ELSE RAISE; END IF; END;
        IF EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE user_id = v_m AND bonus_date = DATE '1999-01-02' AND claimed_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: bonus moved past the cap'; END IF;
        v_ran := 'profit and bonus stop verified';
      END IF;
      UPDATE public.bix_cap_control SET owner2_capped = false WHERE id = 1;
      IF public.bix_cap_room(v_m) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: limit stays while switch is off'; END IF;
      RAISE EXCEPTION 'CAPTEST_UNDO';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'CAPTEST_UNDO' THEN RAISE; END IF;
    END;
  END IF;
  UPDATE public.bix_cap_control SET owner2_capped = false, updated_by = NULL, updated_at = now() WHERE id = 1;
  IF EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE bonus_date < DATE '2000-01-01') THEN RAISE EXCEPTION 'FAIL: test rows left behind'; END IF;
  COMMENT ON FUNCTION public.bix_cap_room(uuid) IS 'Room left under an enforced cap; NULL = no limit.';
END $t$;