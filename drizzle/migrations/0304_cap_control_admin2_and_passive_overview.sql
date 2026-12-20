CREATE TABLE public.bix_cap_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner2_capped boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_cap_control TO service_role;
ALTER TABLE public.bix_cap_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_cap_control (id) VALUES (1);
COMMENT ON TABLE public.bix_cap_control IS 'Whether the Admin 2 network shows a package cap. Display reference only; read and written through bix_cap_control_state/_set.';

CREATE FUNCTION public.bix_cap_applies(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT NOT public.bix_growth_excluded(p_user) OR COALESCE((SELECT owner2_capped FROM public.bix_cap_control WHERE id = 1), true)
$f$;

-- One cap calculation for the member card and the admin overview. A reference only: nothing is stopped here.
CREATE FUNCTION public.bix_cap_status_for(p_user uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_base numeric; v_cap numeric; v_since timestamptz; v_n integer;
  v_pusd numeric; v_pusdt numeric; v_pbix numeric; v_busd numeric; v_busdt numeric; v_bbix numeric; v_wd numeric; v_used numeric;
  v_cusd numeric; v_cusdt numeric; v_cbix numeric; v_cn integer; v_last timestamptz;
BEGIN
  IF p_user IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(amount_usd),0), COALESCE(SUM(amount_usd * public.bix_max_cap_pct(amount_usd) / 100),0), MIN(COALESCE(activated_at, created_at)), COUNT(*)
    INTO v_base, v_cap, v_since, v_n FROM public.stakes WHERE user_id = p_user AND status = 'active';
  SELECT COALESCE(SUM(c.profit_usd),0), COALESCE(SUM(c.usdt_amount),0), COALESCE(SUM(c.bix_amount),0) INTO v_pusd, v_pusdt, v_pbix
    FROM public.bix_profit_claims c JOIN public.stakes s ON s.id = c.stake_id
    WHERE c.user_id = p_user AND NOT c.forfeited AND s.status = 'active';
  SELECT COALESCE(SUM(total_usd),0), COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0) INTO v_busd, v_busdt, v_bbix
    FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND v_since IS NOT NULL AND created_at >= v_since;
  SELECT COALESCE(SUM(usdt_amount),0) INTO v_wd FROM public.bix_wd_matching WHERE upline_id = p_user AND v_since IS NOT NULL AND created_at >= v_since;
  SELECT COALESCE(SUM(profit_usd),0), COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0), COUNT(*), MAX(created_at)
    INTO v_cusd, v_cusdt, v_cbix, v_cn, v_last FROM public.bix_profit_claims WHERE user_id = p_user AND NOT forfeited;
  v_used := v_pusd + v_busd + v_wd;
  RETURN jsonb_build_object('packages', v_n, 'base_usd', round(v_base,2), 'cap_usd', round(v_cap,2),
    'passive_usd', round(v_pusd,4), 'passive_usdt', round(v_pusdt,4), 'passive_bix', round(v_pbix,4),
    'bonus_usd', round(v_busd + v_wd,4), 'bonus_usdt', round(v_busdt + v_wd,4), 'bonus_bix', round(v_bbix,4),
    'used_usd', round(v_used,4), 'remaining_usd', round(GREATEST(v_cap - v_used,0),4),
    'capped', public.bix_cap_applies(p_user),
    'claimed_usd', round(v_cusd,4), 'claimed_usdt', round(v_cusdt,4), 'claimed_bix', round(v_cbix,4), 'claims', v_cn, 'last_claim_at', v_last);
END $f$;

CREATE OR REPLACE FUNCTION public.bix_cap_status() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  RETURN public.bix_cap_status_for(auth.uid());
END $f$;

CREATE FUNCTION public.bix_cap_control_role() RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  IF public.bix_is_owner1() THEN RETURN 'owner1'; END IF;
  IF auth.uid() = public.bix_owner2_id() AND public.bix_reviewer_can('wallet') THEN RETURN 'owner2'; END IF;
  RETURN NULL;
END $f$;

CREATE FUNCTION public.bix_cap_control_state() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_role text := public.bix_cap_control_role();
BEGIN
  IF v_role IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('role', v_role, 'owner2_capped', owner2_capped, 'updated_at', updated_at,
    'by_owner2', updated_by IS NOT NULL AND updated_by = public.bix_owner2_id()) FROM public.bix_cap_control WHERE id = 1);
END $f$;

CREATE FUNCTION public.bix_cap_control_set(p_capped boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses Admin 2 dengan izin Wallet diperlukan'; END IF;
  IF p_capped IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF;
  UPDATE public.bix_cap_control SET owner2_capped = p_capped, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_cap_control_state();
END $f$;

CREATE FUNCTION public.bix_passive_history_for(p_user uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'at', c.created_at, 'pkg', s.package_id, 'stakeUsd', s.amount_usd,
    'usd', c.profit_usd, 'usdt', c.usdt_amount, 'bix', c.bix_amount, 'source', c.source) ORDER BY c.created_at DESC, c.id), '[]'::jsonb)
  FROM (SELECT * FROM public.bix_profit_claims WHERE user_id = p_user AND NOT forfeited ORDER BY created_at DESC, id LIMIT 50) c
  LEFT JOIN public.stakes s ON s.id = c.stake_id
$f$;

CREATE FUNCTION public.bix_my_passive_history() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN public.bix_passive_history_for(auth.uid());
END $f$;

CREATE FUNCTION public.bix_reviewer_passive_history(p_user uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v uuid[] := public.bix_admin_scope_ids();
BEGIN
  IF p_user IS NULL OR NOT (p_user = ANY(v)) THEN RAISE EXCEPTION 'Member di luar jaringan Anda'; END IF;
  RETURN public.bix_passive_history_for(p_user);
END $f$;

CREATE FUNCTION public.bix_reviewer_passive(p_q text DEFAULT NULL, p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v uuid[] := public.bix_admin_scope_ids(); q text := NULLIF(btrim(COALESCE(p_q,'')),'');
BEGIN
  RETURN jsonb_build_object(
    'totals', (SELECT jsonb_build_object('members', COUNT(DISTINCT c.user_id), 'claims', COUNT(*), 'usd', COALESCE(SUM(c.profit_usd),0),
        'usdt', COALESCE(SUM(c.usdt_amount),0), 'bix', COALESCE(SUM(c.bix_amount),0))
      FROM public.bix_profit_claims c WHERE c.user_id = ANY(v) AND NOT c.forfeited),
    'rows', COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', t.user_id, 'username', t.username, 'fullName', t.full_name, 'code', t.code,
        'activeUsd', t.active, 'claimedUsd', t.usd, 'claimedUsdt', t.usdt, 'claimedBix', t.bix, 'claims', t.n, 'lastClaimAt', t.last_at,
        'capUsd', (t.cs->>'cap_usd')::numeric, 'usedUsd', (t.cs->>'used_usd')::numeric, 'remainingUsd', (t.cs->>'remaining_usd')::numeric,
        'capped', (t.cs->>'capped')::boolean,
        'withdrawnUsd', (SELECT COALESCE(SUM(w.amount_usd),0) FROM public.wallet_transactions w WHERE w.user_id = t.user_id AND w.type = 'withdraw' AND w.status = 'approved'))
        ORDER BY t.usd DESC, t.user_id)
      FROM (SELECT m.*, public.bix_cap_status_for(m.user_id) AS cs FROM (
        SELECT p.user_id, p.username, p.full_name, rc.code, COALESCE(a.usd,0) AS usd, COALESCE(a.usdt,0) AS usdt, COALESCE(a.bix,0) AS bix,
          COALESCE(a.n,0) AS n, a.last_at, COALESCE(st.active,0) AS active
        FROM public.profiles p
        LEFT JOIN public.referral_codes rc ON rc.user_id = p.user_id
        LEFT JOIN (SELECT user_id, SUM(profit_usd) usd, SUM(usdt_amount) usdt, SUM(bix_amount) bix, COUNT(*) n, MAX(created_at) last_at
                   FROM public.bix_profit_claims WHERE NOT forfeited GROUP BY user_id) a ON a.user_id = p.user_id
        LEFT JOIN (SELECT user_id, SUM(amount_usd) active FROM public.stakes WHERE status = 'active' GROUP BY user_id) st ON st.user_id = p.user_id
        WHERE p.user_id = ANY(v) AND (a.user_id IS NOT NULL OR st.user_id IS NOT NULL)
          AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR p.full_name ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%')
        ORDER BY COALESCE(a.usd,0) DESC, p.user_id
        LIMIT LEAST(GREATEST(COALESCE(p_limit,100),1),200)) m) t), '[]'::jsonb));
END $f$;

REVOKE ALL ON FUNCTION public.bix_cap_applies(uuid), public.bix_cap_status_for(uuid), public.bix_cap_control_role(), public.bix_cap_control_state(),
  public.bix_cap_control_set(boolean), public.bix_passive_history_for(uuid), public.bix_my_passive_history(), public.bix_reviewer_passive_history(uuid),
  public.bix_reviewer_passive(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_cap_applies(uuid), public.bix_cap_status_for(uuid), public.bix_cap_control_role(), public.bix_passive_history_for(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_cap_control_state(), public.bix_cap_control_set(boolean), public.bix_my_passive_history(),
  public.bix_reviewer_passive_history(uuid), public.bix_reviewer_passive(text, integer) TO authenticated, service_role;

-- Self-check: rolls the whole migration back when a rule does not hold.
DO $t$
DECLARE v_o2 uuid := public.bix_owner2_id(); v_o1 uuid; r record; j jsonb;
BEGIN
  SELECT p.user_id INTO v_o1 FROM public.profiles p WHERE NOT public.bix_growth_excluded(p.user_id) LIMIT 1;
  IF v_o1 IS NOT NULL AND NOT public.bix_cap_applies(v_o1) THEN RAISE EXCEPTION 'FAIL: Admin 1 network lost its cap'; END IF;
  IF v_o2 IS NOT NULL AND public.bix_growth_excluded(v_o2) THEN
    IF NOT public.bix_cap_applies(v_o2) THEN RAISE EXCEPTION 'FAIL: default must keep the cap'; END IF;
    UPDATE public.bix_cap_control SET owner2_capped = false WHERE id = 1;
    IF public.bix_cap_applies(v_o2) OR (public.bix_cap_status_for(v_o2)->>'capped')::boolean THEN RAISE EXCEPTION 'FAIL: Admin 2 switch ignored'; END IF;
    IF v_o1 IS NOT NULL AND NOT public.bix_cap_applies(v_o1) THEN RAISE EXCEPTION 'FAIL: Admin 2 switch reached Admin 1 network'; END IF;
    UPDATE public.bix_cap_control SET owner2_capped = true, updated_at = now() WHERE id = 1;
  END IF;
  FOR r IN SELECT user_id, SUM(profit_usd) usd FROM public.bix_profit_claims WHERE NOT forfeited GROUP BY user_id LIMIT 20 LOOP
    j := public.bix_cap_status_for(r.user_id);
    IF abs((j->>'claimed_usd')::numeric - round(r.usd,4)) > 0.0001 THEN RAISE EXCEPTION 'FAIL: claimed total for %', r.user_id; END IF;
    IF (j->>'passive_usd')::numeric > (j->>'claimed_usd')::numeric + 0.0001 THEN RAISE EXCEPTION 'FAIL: active claims exceed lifetime for %', r.user_id; END IF;
    IF jsonb_array_length(public.bix_passive_history_for(r.user_id)) < 1 THEN RAISE EXCEPTION 'FAIL: history empty for %', r.user_id; END IF;
  END LOOP;
END $t$;