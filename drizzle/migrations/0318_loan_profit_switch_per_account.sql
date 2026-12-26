-- Per-account override of the loan passive-profit switch. A row is a period in which the account ignores its network switch.
CREATE TABLE public.bix_loan_profit_account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('open','closed')),
  from_at timestamptz NOT NULL DEFAULT now(),
  to_at timestamptz,
  set_by uuid,
  CHECK (to_at IS NULL OR to_at >= from_at)
);
CREATE UNIQUE INDEX bix_loan_profit_account_open_idx ON public.bix_loan_profit_account (user_id) WHERE to_at IS NULL;
CREATE INDEX bix_loan_profit_account_user_idx ON public.bix_loan_profit_account (user_id, from_at);
GRANT ALL ON public.bix_loan_profit_account TO service_role;
ALTER TABLE public.bix_loan_profit_account ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_loan_profit_account IS 'Periods in which one account has its own loan passive-profit setting (open = earns, closed = paused) instead of its network switch. Written only by bix_loan_profit_account_set.';

-- Paused time = (network pauses outside own-setting periods + own closed periods) minus exempt periods, inside the asked window.
CREATE OR REPLACE FUNCTION public.bix_loan_profit_paused_sec(p_user uuid, p_from timestamptz, p_to timestamptz) RETURNS numeric
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN p_from IS NULL OR p_to IS NULL OR p_to <= p_from OR public.bix_is_owner1_user(p_user) THEN 0 ELSE COALESCE((
    SELECT SUM(EXTRACT(EPOCH FROM (upper(r) - lower(r))))
    FROM unnest((
      ( COALESCE((SELECT range_agg(tstzrange(x.off_at, GREATEST(COALESCE(x.on_at, now()), x.off_at)))
                  FROM public.bix_loan_profit_pauses x WHERE x.lane = public.bix_loan_profit_lane(p_user)), '{}'::tstzmultirange)
      - COALESCE((SELECT range_agg(tstzrange(a.from_at, GREATEST(COALESCE(a.to_at, now()), a.from_at)))
                  FROM public.bix_loan_profit_account a WHERE a.user_id = p_user), '{}'::tstzmultirange)
      + COALESCE((SELECT range_agg(tstzrange(a.from_at, GREATEST(COALESCE(a.to_at, now()), a.from_at)))
                  FROM public.bix_loan_profit_account a WHERE a.user_id = p_user AND a.mode = 'closed'), '{}'::tstzmultirange)
      - COALESCE((SELECT range_agg(tstzrange(e.from_at, GREATEST(COALESCE(e.to_at, now()), e.from_at)))
                  FROM public.bix_loan_profit_exempt e WHERE e.user_id = p_user), '{}'::tstzmultirange)
      ) * tstzmultirange(tstzrange(p_from, p_to))
    )) r), 0) END
$f$;

CREATE OR REPLACE FUNCTION public.bix_loan_profit_is_paused(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.bix_lock_exempt_reason(p_user) IS NULL AND COALESCE(
    (SELECT a.mode = 'closed' FROM public.bix_loan_profit_account a WHERE a.user_id = p_user AND a.to_at IS NULL),
    EXISTS (SELECT 1 FROM public.bix_loan_profit_pauses x WHERE x.lane = public.bix_loan_profit_lane(p_user) AND x.on_at IS NULL))
$f$;

CREATE FUNCTION public.bix_loan_profit_account_set(p_user uuid, p_mode text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_o1 boolean := public.bix_is_owner1(); v_o2 boolean; v_cur text; v_new text;
BEGIN
  IF p_user IS NULL OR p_mode IS NULL OR p_mode NOT IN ('open','closed','follow') THEN RAISE EXCEPTION 'Invalid switch'; END IF;
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('leaders') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  IF NOT v_o1 THEN
    IF NOT (SELECT owner2_delegated FROM public.bix_loan_profit_control WHERE id = 1) THEN RAISE EXCEPTION 'Saklar ini belum dibuka'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bix_reviewer_downline(auth.uid()) d WHERE d = p_user) THEN RAISE EXCEPTION 'Akun di luar jaringan Anda'; END IF;
  END IF;
  IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RAISE EXCEPTION 'Akun ini tidak mengikuti saklar profit pasif'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('loan-profit-account:' || p_user::text, 0));
  v_new := NULLIF(p_mode, 'follow');
  SELECT a.mode INTO v_cur FROM public.bix_loan_profit_account a WHERE a.user_id = p_user AND a.to_at IS NULL;
  IF v_cur IS DISTINCT FROM v_new THEN
    UPDATE public.bix_loan_profit_account SET to_at = now() WHERE user_id = p_user AND to_at IS NULL;
    IF v_new IS NOT NULL THEN
      INSERT INTO public.bix_loan_profit_account(user_id, mode, set_by) VALUES (p_user, v_new, auth.uid());
    END IF;
  END IF;
  RETURN jsonb_build_object('user_id', p_user, 'own', v_new, 'on', NOT public.bix_loan_profit_is_paused(p_user));
END $f$;

-- Accounts with active assistance stakes (or an own setting) the caller may control.
CREATE FUNCTION public.bix_loan_profit_accounts(p_q text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_o1 boolean := public.bix_is_owner1(); v_o2 boolean; v_scope uuid[];
  v_q text := lower(btrim(regexp_replace(COALESCE(p_q, ''), '^[@[:space:]]+', '')));
BEGIN
  v_o2 := NOT v_o1 AND public.bix_reviewer_can('leaders') AND public.bix_growth_excluded(auth.uid());
  IF NOT v_o1 AND NOT v_o2 THEN RAISE EXCEPTION 'Access required'; END IF;
  IF NOT v_o1 THEN
    IF NOT (SELECT owner2_delegated FROM public.bix_loan_profit_control WHERE id = 1) THEN RETURN '[]'::jsonb; END IF;
    SELECT COALESCE(array_agg(d), '{}') INTO v_scope FROM public.bix_reviewer_downline(auth.uid()) d;
  END IF;
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', t.user_id, 'username', t.username, 'full_name', t.full_name, 'code', t.code,
      'usd', t.usd, 'own', t.own, 'on', NOT public.bix_loan_profit_is_paused(t.user_id)) ORDER BY t.usd DESC, t.username), '[]'::jsonb)
    FROM (
      SELECT u.user_id, p.username, p.full_name, r.code, o.mode AS own,
        COALESCE((SELECT SUM(s.amount_usd) FROM public.stakes s WHERE s.user_id = u.user_id AND s.status = 'active' AND s.funded_vusdt), 0) AS usd
      FROM (SELECT s.user_id FROM public.stakes s WHERE s.status = 'active' AND s.funded_vusdt
            UNION SELECT a.user_id FROM public.bix_loan_profit_account a WHERE a.to_at IS NULL) u
      JOIN public.profiles p ON p.user_id = u.user_id
      LEFT JOIN public.referral_codes r ON r.user_id = u.user_id
      LEFT JOIN public.bix_loan_profit_account o ON o.user_id = u.user_id AND o.to_at IS NULL
      WHERE (v_o1 OR u.user_id = ANY(v_scope))
        AND public.bix_lock_exempt_reason(u.user_id) IS NULL
        AND (v_q = '' OR position(v_q in lower(COALESCE(p.username, ''))) > 0 OR position(v_q in lower(COALESCE(r.code, ''))) > 0 OR position(v_q in lower(COALESCE(p.full_name, ''))) > 0)
      ORDER BY 6 DESC, p.username LIMIT 100
    ) t);
END $f$;

REVOKE ALL ON FUNCTION public.bix_loan_profit_account_set(uuid, text), public.bix_loan_profit_accounts(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_loan_profit_account_set(uuid, text), public.bix_loan_profit_accounts(text) TO authenticated, service_role;

-- Self-test on temporary rows; everything it writes is removed again.
DO $t$
DECLARE v_u1 uuid; v_u2 uuid; v_ex uuid; v_base numeric; v_id uuid;
BEGIN
  SELECT l.user_id INTO v_u1 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND NOT public.bix_growth_excluded(l.user_id) LIMIT 1;
  SELECT l.user_id INTO v_u2 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND public.bix_growth_excluded(l.user_id) LIMIT 1;
  SELECT l.user_id INTO v_ex FROM public.bix_leaders l WHERE l.owner_access='open' AND public.bix_growth_excluded(l.user_id) LIMIT 1;
  IF v_u1 IS NULL OR v_u2 IS NULL THEN RAISE EXCEPTION 'FAIL: no sample account'; END IF;
  -- Network closed for more than 3 days: the whole window is paused, as before this change.
  v_base := public.bix_loan_profit_paused_sec(v_u2, now() - interval '3 days', now());
  IF v_base <> 259200 OR NOT public.bix_loan_profit_is_paused(v_u2) THEN RAISE EXCEPTION 'FAIL: network pause changed (%)', v_base; END IF;
  IF v_ex IS NOT NULL AND public.bix_loan_profit_paused_sec(v_ex, now() - interval '3 days', now()) <> 0 THEN RAISE EXCEPTION 'FAIL: Open account paused'; END IF;
  IF public.bix_loan_profit_paused_sec(v_u1, now() - interval '3 days', now()) <> 0 OR public.bix_loan_profit_is_paused(v_u1) THEN RAISE EXCEPTION 'FAIL: open network paused'; END IF;
  -- Account opened one day ago while its network stays closed: only the earlier two days stay paused.
  INSERT INTO public.bix_loan_profit_account(user_id, mode, from_at) VALUES (v_u2, 'open', now() - interval '1 day') RETURNING id INTO v_id;
  IF public.bix_loan_profit_paused_sec(v_u2, now() - interval '3 days', now()) <> 172800 OR public.bix_loan_profit_is_paused(v_u2) THEN RAISE EXCEPTION 'FAIL: account open'; END IF;
  UPDATE public.bix_loan_profit_account SET mode = 'closed' WHERE id = v_id;
  IF public.bix_loan_profit_paused_sec(v_u2, now() - interval '3 days', now()) <> 259200 OR NOT public.bix_loan_profit_is_paused(v_u2) THEN RAISE EXCEPTION 'FAIL: account closed in closed network'; END IF;
  DELETE FROM public.bix_loan_profit_account WHERE id = v_id;
  -- Account closed one day ago while its network is open: exactly one day paused.
  INSERT INTO public.bix_loan_profit_account(user_id, mode, from_at) VALUES (v_u1, 'closed', now() - interval '1 day') RETURNING id INTO v_id;
  IF public.bix_loan_profit_paused_sec(v_u1, now() - interval '3 days', now()) <> 86400 OR NOT public.bix_loan_profit_is_paused(v_u1) THEN RAISE EXCEPTION 'FAIL: account closed in open network'; END IF;
  DELETE FROM public.bix_loan_profit_account WHERE id = v_id;
  IF EXISTS (SELECT 1 FROM public.bix_loan_profit_account) THEN RAISE EXCEPTION 'FAIL: test rows left'; END IF;
END $t$;