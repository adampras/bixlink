-- Remember when an account was exempt (Open or clone) so a later status change never rewrites past pause periods.
CREATE TABLE public.bix_loan_profit_exempt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  from_at timestamptz NOT NULL DEFAULT now(),
  to_at timestamptz
);
CREATE UNIQUE INDEX bix_loan_profit_exempt_open_idx ON public.bix_loan_profit_exempt (user_id) WHERE to_at IS NULL;
CREATE INDEX bix_loan_profit_exempt_user_idx ON public.bix_loan_profit_exempt (user_id, from_at);
GRANT ALL ON public.bix_loan_profit_exempt TO service_role;
ALTER TABLE public.bix_loan_profit_exempt ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_loan_profit_exempt IS 'Periods in which an account was exempt from the loan passive-profit switch. Written only by bix_loan_profit_exempt_sync.';

-- No pause has ever been recorded, so accounts exempt today start as exempt since the beginning.
INSERT INTO public.bix_loan_profit_exempt (user_id, from_at)
SELECT u.user_id, '-infinity'::timestamptz FROM (
  SELECT user_id FROM public.bix_clone_accounts UNION SELECT user_id FROM public.bix_leaders WHERE owner_access = 'open') u;

CREATE FUNCTION public.bix_loan_profit_exempt_sync(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN
    INSERT INTO public.bix_loan_profit_exempt(user_id) SELECT p_user
      WHERE NOT EXISTS (SELECT 1 FROM public.bix_loan_profit_exempt WHERE user_id = p_user AND to_at IS NULL);
  ELSE
    UPDATE public.bix_loan_profit_exempt SET to_at = now() WHERE user_id = p_user AND to_at IS NULL;
  END IF;
END $f$;

CREATE FUNCTION public.bix_loan_profit_exempt_trg() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  PERFORM public.bix_loan_profit_exempt_sync(CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END);
  RETURN NULL;
END $f$;

CREATE TRIGGER bix_leaders_loan_profit_exempt AFTER INSERT OR DELETE OR UPDATE OF owner_access ON public.bix_leaders
  FOR EACH ROW EXECUTE FUNCTION public.bix_loan_profit_exempt_trg();
CREATE TRIGGER bix_clone_loan_profit_exempt AFTER INSERT OR DELETE ON public.bix_clone_accounts
  FOR EACH ROW EXECUTE FUNCTION public.bix_loan_profit_exempt_trg();

CREATE OR REPLACE FUNCTION public.bix_loan_profit_paused_sec(p_user uuid, p_from timestamptz, p_to timestamptz) RETURNS numeric
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN p_from IS NULL OR p_to IS NULL OR p_to <= p_from OR public.bix_is_owner1_user(p_user) THEN 0 ELSE GREATEST(
    COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(x.on_at, now()), p_to) - GREATEST(x.off_at, p_from))))
      FROM public.bix_loan_profit_pauses x
      WHERE x.lane = public.bix_loan_profit_lane(p_user) AND x.off_at < p_to AND COALESCE(x.on_at, now()) > p_from), 0)
    - COALESCE((SELECT SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(x.on_at, now()), COALESCE(e.to_at, now()), p_to) - GREATEST(x.off_at, e.from_at, p_from))))
      FROM public.bix_loan_profit_pauses x JOIN public.bix_loan_profit_exempt e ON e.user_id = p_user
      WHERE x.lane = public.bix_loan_profit_lane(p_user)
        AND LEAST(COALESCE(x.on_at, now()), COALESCE(e.to_at, now()), p_to) > GREATEST(x.off_at, e.from_at, p_from)), 0),
    0) END
$f$;

REVOKE ALL ON FUNCTION public.bix_loan_profit_exempt_sync(uuid), public.bix_loan_profit_exempt_trg() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_loan_profit_exempt_sync(uuid), public.bix_loan_profit_exempt_trg() TO service_role;

DO $t$
DECLARE r record; v_u1 uuid; v_ex uuid;
BEGIN
  FOR r IN SELECT s.id, s.amount_usd * s.apy / 100 * LEAST(EXTRACT(EPOCH FROM (now()-s.activated_at))/86400, s.lock_days) / 365 AS old
           FROM public.stakes s WHERE s.status = 'active' AND s.activated_at IS NOT NULL LOOP
    IF abs(public.bix_stake_earned(r.id,'bantuan') - r.old) > 0.000000001 THEN RAISE EXCEPTION 'FAIL: accrual changed for stake %', r.id; END IF;
  END LOOP;
  SELECT l.user_id INTO v_u1 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_lock_exempt_reason(l.user_id) IS NULL AND NOT public.bix_growth_excluded(l.user_id) LIMIT 1;
  SELECT l.user_id INTO v_ex FROM public.bix_leaders l WHERE l.owner_access='open' AND NOT public.bix_growth_excluded(l.user_id) AND NOT public.bix_is_owner1_user(l.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = l.user_id) LIMIT 1;
  INSERT INTO public.bix_loan_profit_pauses(lane, off_at, on_at) VALUES ('owner1', now() - interval '2 days', now() - interval '1 day');
  IF v_u1 IS NOT NULL AND public.bix_loan_profit_paused_sec(v_u1, now() - interval '3 days', now()) <> 86400 THEN RAISE EXCEPTION 'FAIL: normal account pause'; END IF;
  IF v_ex IS NOT NULL THEN
    IF public.bix_loan_profit_paused_sec(v_ex, now() - interval '3 days', now()) <> 0 THEN RAISE EXCEPTION 'FAIL: Open account paused'; END IF;
    -- Open ended 36 hours ago: only the 12 hours after that count, the earlier 12 hours stay exempt.
    UPDATE public.bix_loan_profit_exempt SET to_at = now() - interval '36 hours' WHERE user_id = v_ex AND to_at IS NULL;
    IF public.bix_loan_profit_paused_sec(v_ex, now() - interval '3 days', now()) <> 43200 THEN RAISE EXCEPTION 'FAIL: past exemption rewritten'; END IF;
    UPDATE public.bix_loan_profit_exempt SET to_at = NULL WHERE user_id = v_ex AND to_at = now() - interval '36 hours';
  END IF;
  IF v_u1 IS NOT NULL THEN
    -- A paused account set to Open afterwards keeps its past pause.
    INSERT INTO public.bix_loan_profit_exempt(user_id) VALUES (v_u1);
    IF public.bix_loan_profit_paused_sec(v_u1, now() - interval '3 days', now()) <> 86400 THEN RAISE EXCEPTION 'FAIL: Open released paused time'; END IF;
    DELETE FROM public.bix_loan_profit_exempt WHERE user_id = v_u1;
  END IF;
  DELETE FROM public.bix_loan_profit_pauses WHERE lane = 'owner1';
END $t$;