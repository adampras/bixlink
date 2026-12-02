ALTER TABLE public.bix_usdt_network_bonuses ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
UPDATE public.bix_usdt_network_bonuses SET claimed_at = created_at WHERE claimed_at IS NULL;
ALTER TABLE public.bix_wd_matching ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
UPDATE public.bix_wd_matching SET claimed_at = created_at WHERE claimed_at IS NULL;
COMMENT ON COLUMN public.bix_usdt_network_bonuses.claimed_at IS 'When the bonus was moved from the Bonus Aktif card into the main balance; NULL = still waiting in the card.';
COMMENT ON COLUMN public.bix_wd_matching.claimed_at IS 'When the WD matching was moved from the Bonus Aktif card into the main balance; NULL = still waiting in the card.';
CREATE INDEX IF NOT EXISTS bix_usdt_network_bonuses_unclaimed_idx ON public.bix_usdt_network_bonuses(user_id) WHERE claimed_at IS NULL;
CREATE INDEX IF NOT EXISTS bix_wd_matching_unclaimed_idx ON public.bix_wd_matching(upline_id) WHERE claimed_at IS NULL;

-- Assistance-sourced bonuses keep their existing path (straight to the escrow-governed balance); only real bonuses wait in the card.
CREATE OR REPLACE FUNCTION public.bix_bonus_vault_mark() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.claimed_at IS NULL AND public.bix_is_sponsored_source(NEW.member_id, NEW.source_stake_id) THEN NEW.claimed_at := now(); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bix_bonus_vault_mark() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bix_bonus_vault_mark ON public.bix_usdt_network_bonuses;
CREATE TRIGGER bix_bonus_vault_mark BEFORE INSERT ON public.bix_usdt_network_bonuses FOR EACH ROW EXECUTE FUNCTION public.bix_bonus_vault_mark();

CREATE OR REPLACE FUNCTION public.bix_wallet_balance_internal(p_user uuid)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT (SELECT COALESCE(SUM(CASE
      WHEN type IN ('deposit','reward') AND status = 'approved' THEN net_usd
      WHEN type = 'withdraw' AND status IN ('approved','pending') THEN -amount_usd
      ELSE 0 END), 0) FROM public.wallet_transactions WHERE user_id = p_user)
    + COALESCE((SELECT virtual_usd FROM public.bix_leaders WHERE user_id = p_user AND status = 'approved'), 0)
    + public.bix_vusdt_component(p_user)
    + COALESCE((SELECT SUM(usdt_amount) FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NOT NULL), 0)
    - COALESCE((SELECT SUM(usdt_amount) FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL), 0)
    - public.bix_presale_paid(p_user)
    + public.bix_presale_dividend(p_user)
    + public.bix_p2p_usdt_delta(p_user)
    + public.bix_bixtrade_usdt_delta(p_user)
    + public.bix_bixgo_usdt_delta(p_user)
    + public.bix_usdt_member_delta(p_user)
$function$;

-- Every balance and lock figure counts only bonuses already moved into the main balance.
DO $$
DECLARE t record; d text; n text;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('public.bix_asset_balances(uuid)'::regprocedure, 'FROM public.bix_usdt_network_bonuses WHERE user_id=p_user'),
    ('public.bix_balance_ledger(uuid)'::regprocedure, 'FROM public.bix_usdt_network_bonuses WHERE user_id=p_user'),
    ('public.bix_locked_bonus_bix(uuid)'::regprocedure, 'FROM public.bix_usdt_network_bonuses WHERE user_id=p_user'),
    ('public.bix_buyback_source(uuid)'::regprocedure, 'FROM bix_usdt_network_bonuses WHERE user_id=p_user'),
    ('public.bix_unreal_bonus_bix(uuid,timestamptz)'::regprocedure, 'FROM public.bix_usdt_network_bonuses WHERE user_id = p_user')
  ) v(fn, pat) LOOP
    d := pg_get_functiondef(t.fn);
    n := replace(d, t.pat, t.pat || ' AND claimed_at IS NOT NULL');
    IF n = d THEN RAISE EXCEPTION 'Pattern not found in %', t.fn; END IF;
    EXECUTE n;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.bix_bonus_vault(p_user uuid DEFAULT auth.uid())
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c record; v_wd numeric; v_wd_n int;
BEGIN
  IF p_user IS NULL OR NOT (p_user = auth.uid() OR public.is_bix_admin() OR (auth.uid() IS NULL AND current_user = 'postgres')) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(usdt_amount) FILTER (WHERE kind = 'direct'),0) s_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE kind = 'direct'),0) s_bix,
         COALESCE(SUM(usdt_amount) FILTER (WHERE kind <> 'direct'),0) m_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE kind <> 'direct'),0) m_bix, COUNT(*) n
  INTO c FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NULL;
  SELECT COALESCE(SUM(usdt_amount),0), COUNT(*) INTO v_wd, v_wd_n FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL;
  RETURN jsonb_build_object(
    'sponsor', jsonb_build_object('usdt', round(c.s_usdt,4), 'bix', round(c.s_bix,4)),
    'matching', jsonb_build_object('usdt', round(c.m_usdt,4), 'bix', round(c.m_bix,4)),
    'wd', jsonb_build_object('usdt', round(v_wd,4)),
    'usdt', round(c.s_usdt + c.m_usdt + v_wd,4), 'bix', round(c.s_bix + c.m_bix,4), 'n', c.n + v_wd_n,
    'locked', COALESCE((public.bix_bonus_lanes(p_user)->'real'->>'locked')::boolean, false));
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_vault(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_vault(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_bonus_vault_claim_core(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_usdt numeric; v_bix numeric; v_n int; v_wd numeric; v_wd_n int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_user::text));
  WITH u AS (UPDATE public.bix_usdt_network_bonuses SET claimed_at = now() WHERE user_id = p_user AND claimed_at IS NULL RETURNING usdt_amount, bix_amount)
  SELECT COALESCE(SUM(usdt_amount),0), COALESCE(SUM(bix_amount),0), COUNT(*) INTO v_usdt, v_bix, v_n FROM u;
  WITH w AS (UPDATE public.bix_wd_matching SET claimed_at = now() WHERE upline_id = p_user AND claimed_at IS NULL RETURNING usdt_amount)
  SELECT COALESCE(SUM(usdt_amount),0), COUNT(*) INTO v_wd, v_wd_n FROM w;
  IF v_n + v_wd_n = 0 THEN RAISE EXCEPTION 'Belum ada bonus untuk dipindahkan.'; END IF;
  RETURN jsonb_build_object('usdt', round(v_usdt + v_wd,4), 'bix', round(v_bix,4), 'n', v_n + v_wd_n);
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_vault_claim_core(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_bonus_vault_claim()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF COALESCE((public.bix_bonus_lanes(auth.uid())->'real'->>'locked')::boolean, false) THEN
    RAISE EXCEPTION 'Bonus belum bisa dipindahkan: menunggu target leader tercapai atau dibuka Owner 1.';
  END IF;
  RETURN public.bix_bonus_vault_claim_core(auth.uid());
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_vault_claim() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_vault_claim() TO authenticated;

-- Verification: backfill left nothing waiting; a waiting bonus is out of the balance, one transfer puts it back exactly once.
DO $$
DECLARE r record; b0 numeric; res jsonb; denied boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses WHERE claimed_at IS NULL) OR EXISTS (SELECT 1 FROM public.bix_wd_matching WHERE claimed_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL: earlier bonuses must stay in the main balance';
  END IF;
  SELECT * INTO r FROM public.bix_usdt_network_bonuses WHERE usdt_amount > 0 ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  b0 := public.bix_wallet_balance_internal(r.user_id);
  UPDATE public.bix_usdt_network_bonuses SET claimed_at = NULL WHERE id = r.id;
  IF public.bix_wallet_balance_internal(r.user_id) <> b0 - r.usdt_amount THEN RAISE EXCEPTION 'FAIL: waiting bonus still counted in balance'; END IF;
  res := public.bix_bonus_vault_claim_core(r.user_id);
  IF (res->>'usdt')::numeric <> round(r.usdt_amount,4) OR (res->>'n')::int <> 1 THEN RAISE EXCEPTION 'FAIL: transfer amount %', res; END IF;
  IF public.bix_wallet_balance_internal(r.user_id) <> b0 THEN RAISE EXCEPTION 'FAIL: balance after transfer'; END IF;
  BEGIN PERFORM public.bix_bonus_vault_claim_core(r.user_id); EXCEPTION WHEN OTHERS THEN denied := true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: bonus transferred twice'; END IF;
  UPDATE public.bix_usdt_network_bonuses SET claimed_at = r.claimed_at WHERE id = r.id;
END $$;