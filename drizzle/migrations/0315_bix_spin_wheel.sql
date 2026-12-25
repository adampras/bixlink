CREATE TABLE public.bix_spin_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  owner2_open boolean NOT NULL DEFAULT false,
  budget_bix numeric NOT NULL DEFAULT 0 CHECK (budget_bix >= 0 AND budget_bix <= 1000000),
  used_bix numeric NOT NULL DEFAULT 0 CHECK (used_bix >= 0),
  vbix_cost numeric NOT NULL DEFAULT 50 CHECK (vbix_cost > 0 AND vbix_cost <= 1000000),
  vbix_daily_max integer NOT NULL DEFAULT 10 CHECK (vbix_daily_max BETWEEN 0 AND 100),
  segments jsonb NOT NULL DEFAULT '[{"bix":0,"w":3500},{"bix":1,"w":3400},{"bix":2,"w":1600},{"bix":5,"w":900},{"bix":10,"w":400},{"bix":25,"w":120},{"bix":50,"w":50},{"bix":100,"w":20},{"bix":250,"w":8},{"bix":1000,"w":2}]'::jsonb,
  tiers jsonb NOT NULL DEFAULT '[{"min":0,"spins":1},{"min":5,"spins":2},{"min":100,"spins":3},{"min":500,"spins":4},{"min":1000,"spins":6},{"min":5000,"spins":8},{"min":10000.01,"spins":10}]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_spin_control TO service_role;
ALTER TABLE public.bix_spin_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_spin_control(id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE public.bix_spin_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  day date NOT NULL,
  source text NOT NULL CHECK (source IN ('free','bixp')),
  vbix_spent numeric NOT NULL DEFAULT 0 CHECK (vbix_spent >= 0),
  prize_bix numeric NOT NULL CHECK (prize_bix >= 0 AND prize_bix <= 1000),
  segment integer NOT NULL,
  allocation_id uuid REFERENCES public.bix_allocations(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bix_spin_plays_user_day_idx ON public.bix_spin_plays (user_id, day);
CREATE INDEX bix_spin_plays_user_created_idx ON public.bix_spin_plays (user_id, created_at DESC);
CREATE INDEX bix_spin_plays_allocation_idx ON public.bix_spin_plays (allocation_id);
GRANT SELECT ON public.bix_spin_plays TO authenticated;
GRANT ALL ON public.bix_spin_plays TO service_role;
ALTER TABLE public.bix_spin_plays ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own spin plays read" ON public.bix_spin_plays FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.bix_spin_day() RETURNS date LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT (now() AT TIME ZONE 'Asia/Makassar')::date $$;

CREATE OR REPLACE FUNCTION public.bix_spin_open_for(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL AND COALESCE((SELECT enabled AND (owner2_open OR NOT public.bix_growth_excluded(p_user) OR public.bix_owner1_look(p_user)) FROM public.bix_spin_control WHERE id = 1), false)
$$;

CREATE OR REPLACE FUNCTION public.bix_spin_vbix_spent(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(sum(vbix_spent), 0) FROM public.bix_spin_plays WHERE user_id = p_user
$$;

CREATE OR REPLACE FUNCTION public.bix_spin_quota(p_user uuid, OUT stake numeric, OUT spins integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  SELECT COALESCE(sum(amount_usd), 0) INTO stake FROM public.stakes WHERE user_id = p_user AND status = 'active';
  SELECT (t->>'spins')::int INTO spins FROM public.bix_spin_control c, jsonb_array_elements(c.tiers) t
   WHERE c.id = 1 AND (t->>'min')::numeric <= stake ORDER BY (t->>'min')::numeric DESC LIMIT 1;
  spins := COALESCE(spins, 0);
END $$;

REVOKE ALL ON FUNCTION public.bix_spin_open_for(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_spin_vbix_spent(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_spin_quota(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_spin_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); c public.bix_spin_control; v_day date := public.bix_spin_day(); v_stake numeric; v_spins int; v_total numeric;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT public.bix_spin_open_for(v_uid) THEN RETURN jsonb_build_object('open', false); END IF;
  SELECT * INTO c FROM public.bix_spin_control WHERE id = 1;
  SELECT stake, spins INTO v_stake, v_spins FROM public.bix_spin_quota(v_uid);
  SELECT COALESCE(sum((s->>'w')::numeric), 0) INTO v_total FROM jsonb_array_elements(c.segments) s;
  RETURN jsonb_build_object(
    'open', true,
    'poolOpen', c.budget_bix - c.used_bix > 0,
    'segments', (SELECT jsonb_agg(jsonb_build_object('bix', (s->>'bix')::numeric, 'pct', CASE WHEN v_total > 0 THEN round((s->>'w')::numeric * 100 / v_total, 2) ELSE 0 END) ORDER BY o) FROM jsonb_array_elements(c.segments) WITH ORDINALITY x(s, o)),
    'tiers', c.tiers,
    'stakeUsd', v_stake,
    'quota', v_spins,
    'freeUsed', (SELECT count(*) FROM public.bix_spin_plays WHERE user_id = v_uid AND day = v_day AND source = 'free'),
    'bixpUsed', (SELECT count(*) FROM public.bix_spin_plays WHERE user_id = v_uid AND day = v_day AND source = 'bixp'),
    'vbixCost', c.vbix_cost,
    'vbixDailyMax', c.vbix_daily_max,
    'vbixBalance', COALESCE((SELECT sum(amount_vbix) FROM public.bix_vbix_ledger WHERE user_id = v_uid), 0)
                 - COALESCE((SELECT sum(amount_vbix) FROM public.bix_mining_conversions WHERE user_id = v_uid), 0)
                 - public.bix_spin_vbix_spent(v_uid),
    'resetAt', ((v_day + 1)::timestamp AT TIME ZONE 'Asia/Makassar'),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'prize', h.prize_bix, 'source', h.source, 'at', h.created_at) ORDER BY h.created_at DESC)
                FROM (SELECT id, prize_bix, source, created_at FROM public.bix_spin_plays WHERE user_id = v_uid ORDER BY created_at DESC LIMIT 20) h), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.bix_spin_play(p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); c public.bix_spin_control; v_day date := public.bix_spin_day(); v_stake numeric; v_spins int;
  v_free int; v_bixp int; v_remaining numeric; v_total bigint; v_r bigint; v_seg int; v_prize numeric; v_bal numeric; v_cost numeric := 0; v_alloc uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_source IS NULL OR p_source NOT IN ('free','bixp') THEN RAISE EXCEPTION 'Invalid spin type'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid') THEN RAISE EXCEPTION 'Verifikasi email diperlukan'; END IF;
  IF EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id = v_uid) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  IF NOT public.bix_spin_open_for(v_uid) THEN RAISE EXCEPTION 'BIX SPIN belum dibuka'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bix_spin_pool'));
  SELECT * INTO c FROM public.bix_spin_control WHERE id = 1 FOR UPDATE;
  v_remaining := c.budget_bix - c.used_bix;
  IF v_remaining <= 0 THEN RAISE EXCEPTION 'Kuota hadiah SPIN sedang habis'; END IF;
  SELECT stake, spins INTO v_stake, v_spins FROM public.bix_spin_quota(v_uid);
  SELECT count(*) FILTER (WHERE source = 'free'), count(*) FILTER (WHERE source = 'bixp') INTO v_free, v_bixp FROM public.bix_spin_plays WHERE user_id = v_uid AND day = v_day;
  IF p_source = 'free' THEN
    IF v_free >= v_spins THEN RAISE EXCEPTION 'Jatah putaran gratis hari ini sudah habis'; END IF;
  ELSE
    IF v_free < v_spins THEN RAISE EXCEPTION 'Gunakan jatah putaran gratis terlebih dahulu'; END IF;
    IF v_bixp >= c.vbix_daily_max THEN RAISE EXCEPTION 'Batas putaran BIXP hari ini tercapai'; END IF;
    PERFORM public.bix_mining_settle();
    v_bal := COALESCE((SELECT sum(amount_vbix) FROM public.bix_vbix_ledger WHERE user_id = v_uid), 0)
           - COALESCE((SELECT sum(amount_vbix) FROM public.bix_mining_conversions WHERE user_id = v_uid), 0)
           - public.bix_spin_vbix_spent(v_uid);
    IF v_bal < c.vbix_cost THEN RAISE EXCEPTION 'BIXP belum cukup untuk satu putaran'; END IF;
    v_cost := c.vbix_cost;
  END IF;
  SELECT COALESCE(sum((s->>'w')::bigint), 0) INTO v_total FROM jsonb_array_elements(c.segments) s WHERE (s->>'bix')::numeric <= v_remaining;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Kuota hadiah SPIN sedang habis'; END IF;
  v_r := (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % v_total;
  SELECT q.idx, q.bix INTO v_seg, v_prize FROM (
    SELECT (o - 1)::int AS idx, (s->>'bix')::numeric AS bix, sum((s->>'w')::bigint) OVER (ORDER BY o) AS acc
    FROM jsonb_array_elements(c.segments) WITH ORDINALITY x(s, o) WHERE (s->>'bix')::numeric <= v_remaining) q
  WHERE q.acc > v_r ORDER BY q.acc, q.idx LIMIT 1;
  IF v_seg IS NULL THEN RAISE EXCEPTION 'Spin could not be drawn'; END IF;
  IF v_prize > 0 THEN
    INSERT INTO public.bix_allocations(user_id, amount_bix, note, created_by) VALUES (v_uid, v_prize, 'BIX SPIN: hadiah putaran', v_uid) RETURNING id INTO v_alloc;
  END IF;
  INSERT INTO public.bix_spin_plays(user_id, day, source, vbix_spent, prize_bix, segment, allocation_id) VALUES (v_uid, v_day, p_source, v_cost, v_prize, v_seg, v_alloc);
  UPDATE public.bix_spin_control SET used_bix = used_bix + v_prize WHERE id = 1;
  RETURN jsonb_build_object('segment', v_seg, 'prize', v_prize, 'state', public.bix_spin_state());
END $$;

CREATE OR REPLACE FUNCTION public.bix_spin_admin_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.bix_is_owner1() THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('enabled', enabled, 'owner2_open', owner2_open, 'budget_bix', budget_bix, 'used_bix', used_bix,
      'vbix_cost', vbix_cost, 'vbix_daily_max', vbix_daily_max, 'segments', segments, 'tiers', tiers, 'updated_at', updated_at,
      'plays', (SELECT count(*) FROM public.bix_spin_plays),
      'plays_today', (SELECT count(*) FROM public.bix_spin_plays WHERE day = public.bix_spin_day()),
      'vbix_spent', (SELECT COALESCE(sum(vbix_spent), 0) FROM public.bix_spin_plays))
    FROM public.bix_spin_control WHERE id = 1);
END $$;

CREATE OR REPLACE FUNCTION public.bix_spin_admin_set(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_seg jsonb := p->'segments'; v_tiers jsonb := p->'tiers'; s jsonb; v_budget numeric := (p->>'budget_bix')::numeric; v_cost numeric := (p->>'vbix_cost')::numeric; v_max int := (p->>'vbix_daily_max')::int; v_w numeric := 0;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Hanya Admin 1'; END IF;
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'Invalid value'; END IF;
  IF v_seg IS NOT NULL THEN
    IF jsonb_typeof(v_seg) <> 'array' OR jsonb_array_length(v_seg) NOT BETWEEN 4 AND 12 THEN RAISE EXCEPTION 'Jumlah hadiah harus 4 sampai 12'; END IF;
    FOR s IN SELECT * FROM jsonb_array_elements(v_seg) LOOP
      IF (s->>'bix') IS NULL OR (s->>'w') IS NULL OR (s->>'bix')::numeric < 0 OR (s->>'bix')::numeric > 1000 OR (s->>'w')::numeric < 0 OR (s->>'w')::numeric > 1000000 OR (s->>'w')::numeric <> trunc((s->>'w')::numeric) THEN RAISE EXCEPTION 'Hadiah harus 0 sampai 1000 BIX dengan bobot bilangan bulat'; END IF;
      v_w := v_w + (s->>'w')::numeric;
    END LOOP;
    IF v_w <= 0 THEN RAISE EXCEPTION 'Total bobot peluang harus lebih dari 0'; END IF;
    v_seg := (SELECT jsonb_agg(jsonb_build_object('bix', (x->>'bix')::numeric, 'w', (x->>'w')::bigint) ORDER BY o) FROM jsonb_array_elements(v_seg) WITH ORDINALITY t(x, o));
  END IF;
  IF v_tiers IS NOT NULL THEN
    IF jsonb_typeof(v_tiers) <> 'array' OR jsonb_array_length(v_tiers) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Jumlah tingkat harus 1 sampai 10'; END IF;
    FOR s IN SELECT * FROM jsonb_array_elements(v_tiers) LOOP
      IF (s->>'min') IS NULL OR (s->>'spins') IS NULL OR (s->>'min')::numeric < 0 OR (s->>'spins')::numeric < 0 OR (s->>'spins')::numeric > 50 OR (s->>'spins')::numeric <> trunc((s->>'spins')::numeric) THEN RAISE EXCEPTION 'Jatah putaran harus 0 sampai 50'; END IF;
    END LOOP;
    v_tiers := (SELECT jsonb_agg(jsonb_build_object('min', (x->>'min')::numeric, 'spins', (x->>'spins')::int) ORDER BY (x->>'min')::numeric) FROM jsonb_array_elements(v_tiers) x);
  END IF;
  IF v_budget IS NOT NULL AND (v_budget < 0 OR v_budget > 1000000) THEN RAISE EXCEPTION 'Kuota harus 0 sampai 1.000.000 BIX'; END IF;
  IF v_cost IS NOT NULL AND (v_cost <= 0 OR v_cost > 1000000) THEN RAISE EXCEPTION 'Biaya BIXP tidak valid'; END IF;
  IF v_max IS NOT NULL AND v_max NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'Batas putaran BIXP harus 0 sampai 100'; END IF;
  UPDATE public.bix_spin_control SET
    enabled = COALESCE((p->>'enabled')::boolean, enabled),
    owner2_open = COALESCE((p->>'owner2_open')::boolean, owner2_open),
    budget_bix = COALESCE(v_budget, budget_bix),
    vbix_cost = COALESCE(v_cost, vbix_cost),
    vbix_daily_max = COALESCE(v_max, vbix_daily_max),
    segments = COALESCE(v_seg, segments),
    tiers = COALESCE(v_tiers, tiers),
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
  RETURN public.bix_spin_admin_state();
END $$;

REVOKE ALL ON FUNCTION public.bix_spin_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bix_spin_play(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bix_spin_admin_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bix_spin_admin_set(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_spin_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_spin_play(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_spin_admin_state() TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_spin_admin_set(jsonb) TO authenticated;

-- BIXP spent on spins also reduces what the BIXP → BIX conversion may use (one spendable BIXP figure).
DO $$ DECLARE d text; f text; k text := 'WHERE user_id=auth.uid(); pool_used:=';
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bix_mining_convert()', 'public.bix_mining_conversion_status()'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position('bix_spin_vbix_spent' IN d) = 0 THEN
      d := replace(d, k, 'WHERE user_id=auth.uid(); consumed:=consumed+public.bix_spin_vbix_spent(auth.uid()); pool_used:=');
      IF position('bix_spin_vbix_spent' IN d) = 0 THEN RAISE EXCEPTION 'Could not link spin BIXP spend into %', f; END IF;
      EXECUTE d;
    END IF;
  END LOOP;
END $$;

-- Self-test, rolled back: free member gets exactly one free spin, BIXP spin needs BIXP, the other network stays closed, prizes never exceed the quota.
DO $$ DECLARE u1 uuid; u2 uuid; r jsonb; ok boolean; n numeric;
BEGIN
  SELECT a.id INTO u1 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL AND lower(a.email) NOT LIKE '%@wallet.bixlink.invalid'
    AND NOT EXISTS(SELECT 1 FROM public.stakes s WHERE s.user_id = a.id AND s.status = 'active')
    AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = a.id)
    AND NOT EXISTS(SELECT 1 FROM public.bix_vbix_ledger l WHERE l.user_id = a.id)
    AND NOT public.bix_growth_excluded(a.id) LIMIT 1;
  SELECT a.id INTO u2 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL AND lower(a.email) NOT LIKE '%@wallet.bixlink.invalid'
    AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = a.id)
    AND public.bix_growth_excluded(a.id) AND NOT public.bix_owner1_look(a.id) LIMIT 1;
  IF u1 IS NULL OR u2 IS NULL THEN RAISE NOTICE 'spin self-test skipped'; RETURN; END IF;
  BEGIN
    UPDATE public.bix_spin_control SET enabled = true, budget_bix = 3 WHERE id = 1;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u1, 'role', 'authenticated')::text, true);
    r := public.bix_spin_play('free');
    IF (r->'state'->>'freeUsed')::int <> 1 OR (r->>'prize')::numeric > 3 THEN RAISE EXCEPTION 'SPIN TEST FAIL: first free spin %', r USING ERRCODE = 'XX001'; END IF;
    SELECT used_bix INTO n FROM public.bix_spin_control WHERE id = 1;
    IF n <> (r->>'prize')::numeric OR n <> COALESCE((SELECT sum(amount_bix) FROM public.bix_allocations WHERE user_id = u1 AND note = 'BIX SPIN: hadiah putaran'), 0) THEN RAISE EXCEPTION 'SPIN TEST FAIL: prize not recorded once' USING ERRCODE = 'XX001'; END IF;
    ok := false; BEGIN PERFORM public.bix_spin_play('free'); EXCEPTION WHEN raise_exception THEN ok := true; END;
    IF NOT ok THEN RAISE EXCEPTION 'SPIN TEST FAIL: second free spin allowed' USING ERRCODE = 'XX001'; END IF;
    IF n < 3 THEN
      ok := false; BEGIN PERFORM public.bix_spin_play('bixp'); EXCEPTION WHEN raise_exception THEN ok := true; END;
      IF NOT ok THEN RAISE EXCEPTION 'SPIN TEST FAIL: BIXP spin without BIXP allowed' USING ERRCODE = 'XX001'; END IF;
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u2, 'role', 'authenticated')::text, true);
    ok := false; BEGIN PERFORM public.bix_spin_play('free'); EXCEPTION WHEN raise_exception THEN ok := true; END;
    IF NOT ok OR (public.bix_spin_state()->>'open')::boolean THEN RAISE EXCEPTION 'SPIN TEST FAIL: other network not closed' USING ERRCODE = 'XX001'; END IF;
    RAISE EXCEPTION 'spin test rollback' USING ERRCODE = 'XX002';
  EXCEPTION WHEN SQLSTATE 'XX002' THEN NULL;
  END;
END $$;