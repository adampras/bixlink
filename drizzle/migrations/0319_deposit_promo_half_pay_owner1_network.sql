CREATE TABLE public.bix_deposit_promo_control (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  budget_usd numeric NOT NULL DEFAULT 0 CHECK (budget_usd >= 0),
  prices numeric[] NOT NULL DEFAULT ARRAY[30,50,100,200]::numeric[],
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
REVOKE ALL ON public.bix_deposit_promo_control FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bix_deposit_promo_control TO service_role;
ALTER TABLE public.bix_deposit_promo_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_deposit_promo_control (id) VALUES (1);

CREATE TABLE public.bix_deposit_promo_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  stake_id uuid UNIQUE REFERENCES public.stakes(id),
  package_id text NOT NULL,
  paid_usd numeric NOT NULL CHECK (paid_usd > 0),
  subsidy_usd numeric NOT NULL CHECK (subsidy_usd > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.bix_deposit_promo_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bix_deposit_promo_grants TO authenticated;
GRANT ALL ON public.bix_deposit_promo_grants TO service_role;
ALTER TABLE public.bix_deposit_promo_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own promo grant or Owner 1" ON public.bix_deposit_promo_grants FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.bix_is_owner1());

CREATE FUNCTION public.bix_deposit_promo_subsidy(p_user uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT COALESCE((SELECT subsidy_usd FROM public.bix_deposit_promo_grants WHERE user_id = p_user), 0)
$fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_subsidy(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_deposit_promo_stake_subsidy(p_stake uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT COALESCE((SELECT subsidy_usd FROM public.bix_deposit_promo_grants WHERE stake_id = p_stake), 0)
$fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_stake_subsidy(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_deposit_promo_open_for(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
  SELECT p_user IS NOT NULL
    AND COALESCE((SELECT enabled FROM public.bix_deposit_promo_control WHERE id = 1), false)
    AND (NOT public.bix_growth_excluded(p_user) OR public.bix_owner1_look(p_user))
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_user)
    AND NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_user AND virtual_usd > 0)
    AND NOT public.bix_virtual_stake_ok(p_user)
$fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_open_for(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_deposit_promo_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE u uuid := auth.uid(); c public.bix_deposit_promo_control%ROWTYPE; v_used numeric;
BEGIN
  IF u IS NULL OR NOT public.bix_deposit_promo_open_for(u) THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_deposit_promo_control WHERE id = 1;
  SELECT COALESCE(SUM(subsidy_usd), 0) INTO v_used FROM public.bix_deposit_promo_grants;
  RETURN jsonb_build_object(
    'used', EXISTS (SELECT 1 FROM public.bix_deposit_promo_grants WHERE user_id = u),
    'left_usd', GREATEST(c.budget_usd - v_used, 0),
    'funds', public.bix_verified_stake_funds(u),
    'packages', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'price_usd', p.price_usd, 'pay_usd', round(p.price_usd / 2, 2),
        'days', (SELECT COALESCE(jsonb_agg(e.k::int ORDER BY e.k::int), '[]'::jsonb) FROM jsonb_each_text(p.duration_apys) e(k, v) WHERE e.v::numeric > 0)) ORDER BY p.price_usd)
      FROM public.packages p WHERE p.enabled AND NOT p.retired AND p.price_usd = ANY (c.prices) AND public.bix_package_open_for(u, p.id)), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_deposit_promo_state() TO authenticated;

CREATE FUNCTION public.bix_deposit_promo_stake(p_package text, p_days integer) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE u uuid := auth.uid(); c public.bix_deposit_promo_control%ROWTYPE; p public.packages%ROWTYPE; v_half numeric; v_used numeric; v_stake uuid;
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = u AND email_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Verifikasi email Anda terlebih dahulu.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vusdt' || u::text));
  SELECT * INTO c FROM public.bix_deposit_promo_control WHERE id = 1 FOR UPDATE;
  IF NOT public.bix_deposit_promo_open_for(u) THEN RAISE EXCEPTION 'Promo Deposit 50%% tidak tersedia untuk akun ini.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_deposit_promo_grants WHERE user_id = u) THEN RAISE EXCEPTION 'Promo ini hanya bisa dipakai 1 kali per akun.'; END IF;
  SELECT * INTO p FROM public.packages WHERE id = p_package AND enabled AND NOT retired;
  IF NOT FOUND OR NOT (p.price_usd = ANY (c.prices)) THEN RAISE EXCEPTION 'Paket ini tidak termasuk promo.'; END IF;
  v_half := round(p.price_usd / 2, 2);
  SELECT COALESCE(SUM(subsidy_usd), 0) INTO v_used FROM public.bix_deposit_promo_grants;
  IF v_used + v_half > c.budget_usd THEN RAISE EXCEPTION 'Kuota promo sudah habis.'; END IF;
  IF public.bix_verified_stake_funds(u) < p.price_usd - v_half THEN
    RAISE EXCEPTION 'Deposit riil belum cukup. Deposit % USDT terlebih dahulu untuk memakai promo ini.', trim_scale(p.price_usd - v_half);
  END IF;
  INSERT INTO public.bix_deposit_promo_grants (user_id, package_id, paid_usd, subsidy_usd) VALUES (u, p.id, p.price_usd - v_half, v_half);
  v_stake := public.request_bix_duration_stake(p.id, p_days);
  IF v_stake IS NULL OR EXISTS (SELECT 1 FROM public.stakes WHERE id = v_stake AND funded_vusdt) THEN
    RAISE EXCEPTION 'Promo dibatalkan: paket tidak tercatat sebagai dana riil.';
  END IF;
  UPDATE public.bix_deposit_promo_grants SET stake_id = v_stake WHERE user_id = u;
  RETURN v_stake;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_stake(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_deposit_promo_stake(text, integer) TO authenticated;

CREATE FUNCTION public.bix_deposit_promo_admin_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
  IF NOT public.bix_is_owner1() THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('enabled', c.enabled, 'budget_usd', c.budget_usd, 'prices', to_jsonb(c.prices), 'updated_at', c.updated_at,
    'used_usd', COALESCE((SELECT SUM(subsidy_usd) FROM public.bix_deposit_promo_grants), 0),
    'paid_usd', COALESCE((SELECT SUM(paid_usd) FROM public.bix_deposit_promo_grants), 0),
    'count', (SELECT count(*) FROM public.bix_deposit_promo_grants),
    'recent', COALESCE((SELECT jsonb_agg(x) FROM (SELECT jsonb_build_object('code', COALESCE(r.code, 'BIX-??????'), 'package', g.package_id, 'paid', g.paid_usd, 'subsidy', g.subsidy_usd, 'at', g.created_at,
        'status', (SELECT s.status FROM public.stakes s WHERE s.id = g.stake_id)) x
      FROM public.bix_deposit_promo_grants g LEFT JOIN public.referral_codes r ON r.user_id = g.user_id ORDER BY g.created_at DESC LIMIT 30) q), '[]'::jsonb))
    FROM public.bix_deposit_promo_control c WHERE c.id = 1);
END $fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_admin_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_deposit_promo_admin_state() TO authenticated;

CREATE FUNCTION public.bix_deposit_promo_admin_set(p_enabled boolean, p_budget numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Hanya Admin 1'; END IF;
  IF p_enabled IS NULL OR p_budget IS NULL OR p_budget < 0 OR p_budget > 10000000 THEN RAISE EXCEPTION 'Nilai tidak valid'; END IF;
  IF p_budget < COALESCE((SELECT SUM(subsidy_usd) FROM public.bix_deposit_promo_grants), 0) THEN RAISE EXCEPTION 'Kuota tidak boleh lebih kecil dari subsidi yang sudah terpakai.'; END IF;
  UPDATE public.bix_deposit_promo_control SET enabled = p_enabled, budget_usd = round(p_budget, 2), updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_deposit_promo_admin_state();
END $fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_admin_set(boolean, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_deposit_promo_admin_set(boolean, numeric) TO authenticated;

-- Unstaking a promo package returns only the member's own share; the subsidy never becomes cash.
CREATE FUNCTION public.bix_deposit_promo_refund_trg() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE g record;
BEGIN
  IF NEW.status = 'unstaked' AND OLD.status <> 'unstaked' AND COALESCE(NEW.refund_usd, 0) > 0 THEN
    SELECT paid_usd, subsidy_usd INTO g FROM public.bix_deposit_promo_grants WHERE stake_id = NEW.id;
    IF FOUND THEN NEW.refund_usd := round(NEW.refund_usd * g.paid_usd / (g.paid_usd + g.subsidy_usd), 2); END IF;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_deposit_promo_refund_trg() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stakes_05_deposit_promo_refund BEFORE UPDATE OF status ON public.stakes
  FOR EACH ROW EXECUTE FUNCTION public.bix_deposit_promo_refund_trg();

-- Existing balance/turnover rules learn about the subsidy (one anchored edit each; fails loudly if a rule changed shape).
DO $do$
DECLARE r record; d text; n text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    (1, 'public.bix_vusdt_component(uuid)', $a$status='unstaked' AND payment_mode<>'bix'),0)$a$, $b$status='unstaked' AND payment_mode<>'bix'),0)
 + public.bix_deposit_promo_subsidy(p_user)$b$),
    (2, 'public.bix_verified_stake_funds(uuid)', $a$public.bix_usdt_real_in(p_user, NULL);$a$, $b$public.bix_usdt_real_in(p_user, NULL) + public.bix_deposit_promo_subsidy(p_user);$b$),
    (3, 'public.bix_stake_onchain_backed(uuid,uuid)', $a$AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<=s.created_at),0)$a$, $b$AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at<=s.created_at),0)
     + COALESCE((SELECT SUM(g.subsidy_usd) FROM public.bix_deposit_promo_grants g WHERE g.user_id=p_member AND g.created_at<=s.created_at),0)$b$),
    (4, 'public.bix_leader_30d_progress(uuid)', $a$pers AS (SELECT COALESCE(sum(amount_usd),0)$a$, $b$pers AS (SELECT COALESCE(sum(amount_usd - public.bix_deposit_promo_stake_subsidy(id)),0)$b$),
    (5, 'public.bix_leader_30d_progress(uuid)', $a$team AS (SELECT COALESCE(sum(s.amount_usd),0)$a$, $b$team AS (SELECT COALESCE(sum(s.amount_usd - public.bix_deposit_promo_stake_subsidy(s.id)),0)$b$),
    (6, 'public.bix_leader_status_raw(uuid)', $a$own_real AS (SELECT COALESCE(sum(amount_usd),0)$a$, $b$own_real AS (SELECT COALESCE(sum(amount_usd - public.bix_deposit_promo_stake_subsidy(id)),0)$b$),
    (7, 'public.bix_leader_status_raw(uuid)', $a$turn AS (SELECT COALESCE(sum(s.amount_usd),0)$a$, $b$turn AS (SELECT COALESCE(sum(s.amount_usd - public.bix_deposit_promo_stake_subsidy(s.id)),0)$b$),
    (8, 'public.bix_unstake(uuid)', $a$  RETURN jsonb_build_object('penalty_pct', v_pct, 'refund_usd', v_refund,$a$, $b$  SELECT refund_usd INTO v_refund FROM public.stakes WHERE id = s.id;
  RETURN jsonb_build_object('penalty_pct', v_pct, 'refund_usd', v_refund,$b$)
  ) v(i, f, o, n) ORDER BY i LOOP
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = r.f::regprocedure) THEN RAISE EXCEPTION 'not security definer: %', r.f; END IF;
    d := pg_get_functiondef(r.f::regprocedure);
    n := replace(d, r.o, r.n);
    IF n = d THEN RAISE EXCEPTION 'patch anchor missing in % (%)', r.f, r.i; END IF;
    EXECUTE n;
  END LOOP;
END $do$;