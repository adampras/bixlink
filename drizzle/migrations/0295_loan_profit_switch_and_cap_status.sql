
-- Loan passive-profit switch (per admin lane) and the member cap indicator.
CREATE TABLE public.bix_loan_profit_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner1_on boolean NOT NULL DEFAULT true,
  owner2_on boolean NOT NULL DEFAULT true,
  owner2_delegated boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_loan_profit_control TO service_role;
ALTER TABLE public.bix_loan_profit_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_loan_profit_control (id) VALUES (1);

CREATE TABLE public.bix_loan_profit_pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lane text NOT NULL CHECK (lane IN ('owner1','owner2')),
  off_at timestamptz NOT NULL DEFAULT now(),
  on_at timestamptz,
  set_by uuid,
  CHECK (on_at IS NULL OR on_at >= off_at)
);
CREATE UNIQUE INDEX bix_loan_profit_pauses_open_idx ON public.bix_loan_profit_pauses (lane) WHERE on_at IS NULL;
CREATE INDEX bix_loan_profit_pauses_lane_idx ON public.bix_loan_profit_pauses (lane, off_at);
GRANT ALL ON public.bix_loan_profit_pauses TO service_role;
ALTER TABLE public.bix_loan_profit_pauses ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_loan_profit_pauses IS 'Periods in which assistance-funded stakes of one admin lane earn no passive profit. Written only by bix_loan_profit_sync.';

CREATE FUNCTION public.bix_max_cap_pct(p_usd numeric) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$
  SELECT CASE WHEN p_usd > 20000 THEN 400 WHEN p_usd >= 1000 THEN 350 ELSE 300 END::numeric
$f$;

CREATE FUNCTION public.bix_loan_profit_lane(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN public.bix_growth_excluded(p_user) THEN 'owner2' ELSE 'owner1' END
$f$;

CREATE FUNCTION public.bix_loan_profit_paused_sec(p_user uuid, p_from timestamptz, p_to timestamptz) RETURNS numeric
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN p_from IS NULL OR p_to IS NULL OR p_to <= p_from OR public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN 0 ELSE
    COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(x.on_at, now()), p_to) - GREATEST(x.off_at, p_from))))
      FROM public.bix_loan_profit_pauses x
      WHERE x.lane = public.bix_loan_profit_lane(p_user) AND x.off_at < p_to AND COALESCE(x.on_at, now()) > p_from), 0) END
$f$;

CREATE FUNCTION public.bix_loan_profit_is_paused(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.bix_lock_exempt_reason(p_user) IS NULL
     AND EXISTS (SELECT 1 FROM public.bix_loan_profit_pauses x WHERE x.lane = public.bix_loan_profit_lane(p_user) AND x.on_at IS NULL)
$f$;

-- One accrual formula for claims, forfeits and the member view. Only assistance ('bantuan') stakes lose paused time.
CREATE FUNCTION public.bix_stake_earned(p_stake uuid, p_source text) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT s.amount_usd * s.apy / 100 * GREATEST(
      LEAST(EXTRACT(EPOCH FROM (now() - s.activated_at)) / 86400, s.lock_days)
      - CASE WHEN p_source = 'bantuan' THEN public.bix_loan_profit_paused_sec(s.user_id, s.activated_at, LEAST(now(), s.activated_at + s.lock_days * interval '1 day')) / 86400 ELSE 0 END,
    0) / 365
  FROM public.stakes s WHERE s.id = p_stake AND s.activated_at IS NOT NULL
$f$;

CREATE FUNCTION public.bix_loan_profit_sync(p_by uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c record; v_lane text; v_on boolean;
BEGIN
  SELECT * INTO c FROM public.bix_loan_profit_control WHERE id = 1;
  FOREACH v_lane IN ARRAY ARRAY['owner1','owner2'] LOOP
    v_on := CASE v_lane WHEN 'owner1' THEN c.owner1_on ELSE c.owner2_on END;
    IF v_on THEN
      UPDATE public.bix_loan_profit_pauses SET on_at = now() WHERE lane = v_lane AND on_at IS NULL;
    ELSIF NOT EXISTS (SELECT 1 FROM public.bix_loan_profit_pauses WHERE lane = v_lane AND on_at IS NULL) THEN
      INSERT INTO public.bix_loan_profit_pauses(lane, set_by) VALUES (v_lane, p_by);
    END IF;
  END LOOP;
END $f$;

CREATE FUNCTION public.bix_loan_profit_state() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c record; v_o1 boolean := public.bix_is_owner1(); v_o2 boolean;
BEGIN
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('leaders') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  SELECT * INTO c FROM public.bix_loan_profit_control WHERE id = 1;
  IF v_o1 THEN
    RETURN jsonb_build_object('role','owner1','owner1_on',c.owner1_on,'owner2_on',c.owner2_on,'owner2_delegated',c.owner2_delegated,'updated_at',c.updated_at);
  END IF;
  RETURN jsonb_build_object('role','owner2','owner2_on',c.owner2_on,'owner2_delegated',c.owner2_delegated,'updated_at',c.updated_at);
END $f$;

CREATE FUNCTION public.bix_loan_profit_set(p_target text, p_on boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE c record; v_o1 boolean := public.bix_is_owner1(); v_o2 boolean;
BEGIN
  IF p_on IS NULL OR p_target IS NULL OR p_target NOT IN ('owner1','owner2','delegate') THEN RAISE EXCEPTION 'Invalid switch'; END IF;
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('leaders') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  SELECT * INTO c FROM public.bix_loan_profit_control WHERE id = 1 FOR UPDATE;
  IF NOT v_o1 AND (p_target <> 'owner2' OR NOT c.owner2_delegated) THEN RAISE EXCEPTION 'Saklar ini belum dibuka oleh Admin 1'; END IF;
  UPDATE public.bix_loan_profit_control SET
    owner1_on = CASE WHEN p_target = 'owner1' THEN p_on ELSE owner1_on END,
    owner2_on = CASE WHEN p_target = 'owner2' THEN p_on ELSE owner2_on END,
    owner2_delegated = CASE WHEN p_target = 'delegate' THEN p_on ELSE owner2_delegated END,
    updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  PERFORM public.bix_loan_profit_sync(auth.uid());
  RETURN public.bix_loan_profit_state();
END $f$;

CREATE OR REPLACE FUNCTION public.bix_profit_claim_core(p_user uuid, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; v_price numeric; v_split numeric; v_earned numeric; v_taken numeric; v_avail numeric; v_u numeric; v_b numeric;
  v_total numeric := 0; v_usdt_real numeric := 0; v_usdt_ban numeric := 0; v_bix_real numeric := 0; v_bix_ban numeric := 0;
  v_owner uuid; v_vault numeric;
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('profit'||p_user::text));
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
END $function$;

CREATE OR REPLACE FUNCTION public.bix_profit_forfeit_open(p_stake uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s record; v_price numeric; v_avail numeric;
BEGIN
 SELECT id,user_id,amount_usd,apy,activated_at,lock_days INTO s FROM public.stakes WHERE id=p_stake AND activated_at IS NOT NULL;
 IF NOT FOUND THEN RETURN 0; END IF;
 v_avail := round(public.bix_stake_earned(s.id,'bantuan')
   - COALESCE((SELECT SUM(profit_usd) FROM public.bix_profit_claims WHERE stake_id=s.id),0),6);
 IF v_avail <= 0 THEN RETURN 0; END IF;
 SELECT COALESCE(NULLIF((value->>'priceUsd')::numeric,0),0.84291) INTO v_price FROM public.app_settings WHERE key='bix_market';
 INSERT INTO public.bix_profit_claims(user_id,stake_id,profit_usd,usdt_amount,bix_amount,price_usd,source,forfeited)
  VALUES (s.user_id,s.id,v_avail,0,0,COALESCE(v_price,0.84291),'bantuan',true);
 RETURN v_avail;
END $function$;

DROP FUNCTION public.bix_profit_overview();
CREATE FUNCTION public.bix_profit_overview()
 RETURNS TABLE(stake_id uuid, source text, claimed_usd numeric, paused_sec numeric, paused boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT src.stake_id, src.source,
    COALESCE((SELECT SUM(c.profit_usd) FROM public.bix_profit_claims c WHERE c.stake_id = src.stake_id), 0),
    CASE WHEN src.source = 'bantuan' AND s.activated_at IS NOT NULL
      THEN public.bix_loan_profit_paused_sec(s.user_id, s.activated_at, LEAST(now(), s.activated_at + s.lock_days * interval '1 day')) ELSE 0 END,
    src.source = 'bantuan' AND public.bix_loan_profit_is_paused(s.user_id)
  FROM public.bix_profit_sources(auth.uid()) src JOIN public.stakes s ON s.id = src.stake_id
$f$;

-- Member cap indicator: a reference from active packages; nothing is stopped here.
CREATE FUNCTION public.bix_cap_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_user uuid := auth.uid(); v_base numeric; v_cap numeric; v_since timestamptz; v_n integer;
  v_pusd numeric; v_pusdt numeric; v_pbix numeric; v_busd numeric; v_busdt numeric; v_bbix numeric; v_wd numeric; v_used numeric;
BEGIN
  IF v_user IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(amount_usd),0), COALESCE(SUM(amount_usd * public.bix_max_cap_pct(amount_usd) / 100),0), MIN(COALESCE(activated_at, created_at)), COUNT(*)
    INTO v_base, v_cap, v_since, v_n FROM public.stakes WHERE user_id = v_user AND status = 'active';
  SELECT COALESCE(SUM(c.profit_usd),0), COALESCE(SUM(c.usdt_amount),0), COALESCE(SUM(c.bix_amount),0) INTO v_pusd, v_pusdt, v_pbix
    FROM public.bix_profit_claims c JOIN public.stakes s ON s.id = c.stake_id
    WHERE c.user_id = v_user AND NOT c.forfeited AND s.status = 'active';
  SELECT COALESCE(SUM(total_usd),0), COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0) INTO v_busd, v_busdt, v_bbix
    FROM public.bix_usdt_network_bonuses WHERE user_id = v_user AND v_since IS NOT NULL AND created_at >= v_since;
  SELECT COALESCE(SUM(usdt_amount),0) INTO v_wd FROM public.bix_wd_matching WHERE upline_id = v_user AND v_since IS NOT NULL AND created_at >= v_since;
  v_used := v_pusd + v_busd + v_wd;
  RETURN jsonb_build_object('packages', v_n, 'base_usd', round(v_base,2), 'cap_usd', round(v_cap,2),
    'passive_usd', round(v_pusd,4), 'passive_usdt', round(v_pusdt,4), 'passive_bix', round(v_pbix,4),
    'bonus_usd', round(v_busd + v_wd,4), 'bonus_usdt', round(v_busdt + v_wd,4), 'bonus_bix', round(v_bbix,4),
    'used_usd', round(v_used,4), 'remaining_usd', round(GREATEST(v_cap - v_used,0),4));
END $f$;

REVOKE ALL ON FUNCTION public.bix_max_cap_pct(numeric), public.bix_loan_profit_lane(uuid), public.bix_loan_profit_paused_sec(uuid,timestamptz,timestamptz),
  public.bix_loan_profit_is_paused(uuid), public.bix_stake_earned(uuid,text), public.bix_loan_profit_sync(uuid),
  public.bix_loan_profit_state(), public.bix_loan_profit_set(text,boolean), public.bix_profit_overview(), public.bix_cap_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_max_cap_pct(numeric), public.bix_loan_profit_lane(uuid), public.bix_loan_profit_paused_sec(uuid,timestamptz,timestamptz),
  public.bix_loan_profit_is_paused(uuid), public.bix_stake_earned(uuid,text), public.bix_loan_profit_sync(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_loan_profit_state(), public.bix_loan_profit_set(text,boolean), public.bix_profit_overview(), public.bix_cap_status() TO authenticated, service_role;

-- Self-check: rolls the whole migration back when a rule does not hold.
DO $t$
DECLARE r record; v_u1 uuid; v_u2 uuid; v_ex uuid; v_n integer := 0;
BEGIN
  IF public.bix_max_cap_pct(500) <> 300 OR public.bix_max_cap_pct(1000) <> 350 OR public.bix_max_cap_pct(20000) <> 350 OR public.bix_max_cap_pct(20001) <> 400 THEN RAISE EXCEPTION 'FAIL: cap tiers'; END IF;
  FOR r IN SELECT s.id, s.amount_usd * s.apy / 100 * LEAST(EXTRACT(EPOCH FROM (now()-s.activated_at))/86400, s.lock_days) / 365 AS old
           FROM public.stakes s WHERE s.status = 'active' AND s.activated_at IS NOT NULL LOOP
    IF abs(public.bix_stake_earned(r.id,'bantuan') - r.old) > 0.000000001 OR abs(public.bix_stake_earned(r.id,'real') - r.old) > 0.000000001 THEN RAISE EXCEPTION 'FAIL: accrual changed for stake %', r.id; END IF;
    v_n := v_n + 1;
  END LOOP;
  SELECT l.user_id INTO v_u1 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND NOT public.bix_growth_excluded(l.user_id) LIMIT 1;
  SELECT l.user_id INTO v_u2 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND public.bix_growth_excluded(l.user_id) LIMIT 1;
  SELECT l.user_id INTO v_ex FROM public.bix_leaders l WHERE l.owner_access='open' AND NOT public.bix_growth_excluded(l.user_id) LIMIT 1;
  INSERT INTO public.bix_loan_profit_pauses(lane, off_at, on_at) VALUES ('owner1', now() - interval '2 days', now() - interval '1 day');
  IF v_u1 IS NOT NULL AND (public.bix_loan_profit_paused_sec(v_u1, now() - interval '3 days', now()) <> 86400 OR public.bix_loan_profit_paused_sec(v_u1, now() - interval '36 hours', now()) <> 43200 OR public.bix_loan_profit_is_paused(v_u1)) THEN RAISE EXCEPTION 'FAIL: Admin 1 lane pause seconds'; END IF;
  IF v_u2 IS NOT NULL AND public.bix_loan_profit_paused_sec(v_u2, now() - interval '3 days', now()) <> 0 THEN RAISE EXCEPTION 'FAIL: Admin 2 lane touched by Admin 1 pause'; END IF;
  IF v_ex IS NOT NULL AND public.bix_loan_profit_paused_sec(v_ex, now() - interval '3 days', now()) <> 0 THEN RAISE EXCEPTION 'FAIL: Open account paused'; END IF;
  DELETE FROM public.bix_loan_profit_pauses WHERE lane = 'owner1';
  UPDATE public.bix_loan_profit_control SET owner2_on = false WHERE id = 1; PERFORM public.bix_loan_profit_sync(NULL); PERFORM public.bix_loan_profit_sync(NULL);
  IF (SELECT count(*) FROM public.bix_loan_profit_pauses WHERE lane='owner2' AND on_at IS NULL) <> 1 OR EXISTS (SELECT 1 FROM public.bix_loan_profit_pauses WHERE lane='owner1') THEN RAISE EXCEPTION 'FAIL: switch off'; END IF;
  IF v_u2 IS NOT NULL AND NOT public.bix_loan_profit_is_paused(v_u2) THEN RAISE EXCEPTION 'FAIL: Admin 2 lane not paused'; END IF;
  IF v_u1 IS NOT NULL AND public.bix_loan_profit_is_paused(v_u1) THEN RAISE EXCEPTION 'FAIL: Admin 1 lane paused by Admin 2 switch'; END IF;
  UPDATE public.bix_loan_profit_control SET owner2_on = true WHERE id = 1; PERFORM public.bix_loan_profit_sync(NULL);
  IF EXISTS (SELECT 1 FROM public.bix_loan_profit_pauses WHERE on_at IS NULL) THEN RAISE EXCEPTION 'FAIL: switch on'; END IF;
  DELETE FROM public.bix_loan_profit_pauses WHERE lane = 'owner2';
  IF v_u1 IS NULL OR v_u2 IS NULL THEN RAISE EXCEPTION 'FAIL: no sample account for a lane (u1=%, u2=%)', v_u1 IS NOT NULL, v_u2 IS NOT NULL; END IF;
END $t$;
