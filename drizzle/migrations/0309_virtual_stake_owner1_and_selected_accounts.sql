CREATE TABLE public.bix_virtual_stake_allowed (
  user_id uuid PRIMARY KEY,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_virtual_stake_allowed TO service_role;
ALTER TABLE public.bix_virtual_stake_allowed ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.bix_virtual_stake_allowed IS 'Accounts Owner 1 allows to stake with virtual balance; reached only through SECURITY DEFINER functions.';

-- One decision for every self-service staking path: Owner 1 and the accounts Owner 1 selected stake with virtual balance.
CREATE FUNCTION public.bix_virtual_stake_ok(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL AND (public.bix_is_owner1_user(p_user) OR EXISTS (SELECT 1 FROM public.bix_virtual_stake_allowed WHERE user_id = p_user))
$$;
REVOKE ALL ON FUNCTION public.bix_virtual_stake_ok(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_virtual_stake_state(p_page integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_total integer;
BEGIN
 IF NOT public.bix_is_owner1() THEN RETURN NULL; END IF;
 SELECT count(*) INTO v_total FROM public.bix_virtual_stake_allowed;
 RETURN jsonb_build_object('total', v_total, 'accounts', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM (
   SELECT a.user_id, p.username, r.code FROM public.bix_virtual_stake_allowed a
   LEFT JOIN public.profiles p ON p.user_id = a.user_id LEFT JOIN public.referral_codes r ON r.user_id = a.user_id
   ORDER BY a.updated_at DESC, a.user_id LIMIT 20 OFFSET greatest(0, least(COALESCE(p_page,0), 10000)) * 20) t), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.bix_virtual_stake_state(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_virtual_stake_state(integer) TO authenticated;

CREATE FUNCTION public.bix_virtual_stake_allow_set(p_identity text, p_allow boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid; v_identity text := lower(trim(regexp_replace(trim(COALESCE(p_identity,'')), '^@', '')));
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Hanya Admin 1 yang dapat menunjuk akun'; END IF;
 IF p_allow IS NULL OR length(v_identity) < 1 OR length(v_identity) > 120 THEN RAISE EXCEPTION 'Masukkan ID BIX atau username'; END IF;
 SELECT r.user_id INTO v_user FROM public.referral_codes r JOIN public.profiles p ON p.user_id = r.user_id WHERE lower(r.code) = v_identity;
 IF v_user IS NULL THEN SELECT user_id INTO v_user FROM public.profiles WHERE lower(username) = v_identity; END IF;
 IF v_user IS NULL THEN RAISE EXCEPTION 'Akun tidak ditemukan'; END IF;
 IF p_allow THEN
  INSERT INTO public.bix_virtual_stake_allowed(user_id, updated_by) VALUES (v_user, auth.uid())
  ON CONFLICT (user_id) DO UPDATE SET updated_at = now(), updated_by = auth.uid();
 ELSE
  DELETE FROM public.bix_virtual_stake_allowed WHERE user_id = v_user;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.bix_virtual_stake_allow_set(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_virtual_stake_allow_set(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_assert_real_stake_funds(p_user uuid, p_usdt numeric)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_led jsonb; l public.bix_leaders%ROWTYPE;
  v_mode text := COALESCE(current_setting('bix.stake_mode', true), '');
  v_days text := COALESCE(current_setting('bix.stake_days', true), '');
BEGIN
  IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO l FROM public.bix_leaders WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF l.owner_access = 'closed' THEN RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  -- Accounts Owner 1 selected stake with virtual balance: no one-time limit and no real-funds requirement.
  IF public.bix_virtual_stake_ok(p_user) THEN RETURN; END IF;
  IF NOT (l.status = 'approved' AND COALESCE(l.virtual_usd,0) > 0) THEN RETURN; END IF;
  IF NOT l.sponsored_stake_used AND public.bix_loan_capital_staked(p_user, l.virtual_usd) THEN
    UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
    l.sponsored_stake_used := true;
  END IF;
  IF NOT l.sponsored_stake_used THEN
    IF v_mode = 'hybrid' AND round(p_usdt / 0.7, 2) = l.virtual_usd THEN
      RAISE EXCEPTION 'Paket bantuan % USDT harus dibayar 100%% USDT.', trim_scale(l.virtual_usd);
    END IF;
    IF v_mode <> 'hybrid' AND p_usdt = l.virtual_usd THEN
      IF v_days <> '' AND v_days <> '360' THEN
        RAISE EXCEPTION 'Paket bantuan % USDT hanya berlaku untuk durasi 360 hari.', trim_scale(l.virtual_usd);
      END IF;
      UPDATE public.bix_leaders SET sponsored_stake_used = true WHERE user_id = p_user;
      PERFORM set_config('bix.loan_stake', p_user::text, true);
      RETURN;
    END IF;
    UPDATE public.bix_leaders SET status = 'rejected', expired_at = NULL, reviewed_at = now(), cancel_reason = 'wrong_package' WHERE user_id = p_user;
    IF COALESCE(public.bix_vusdt_balance(p_user), 0) < p_usdt THEN
      RAISE EXCEPTION 'Nominal ini tidak sesuai paket bantuan Anda (% USDT). Pilih paket % USDT durasi 360 hari, atau gunakan saldo USDT milik sendiri untuk nominal lain.', trim_scale(l.virtual_usd), trim_scale(l.virtual_usd);
    END IF;
    RETURN;
  END IF;
  v_led := public.bix_balance_ledger(p_user);
  IF COALESCE((v_led->>'withdrawable_usdt')::numeric,0) < p_usdt THEN
    RAISE EXCEPTION 'Sponsored / virtual balance can only be staked once (your loan/conditional package). Further staking needs real USDT (deposit & real bonus).';
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_stake_auto_funding_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE required_usdt numeric;
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.wallet_auto_debit IS DISTINCT FROM OLD.wallet_auto_debit OR (OLD.wallet_auto_debit AND (NEW.funded_vusdt IS DISTINCT FROM OLD.funded_vusdt OR NEW.amount_usd IS DISTINCT FROM OLD.amount_usd OR NEW.payment_mode IS DISTINCT FROM OLD.payment_mode OR NEW.user_id IS DISTINCT FROM OLD.user_id)) THEN RAISE EXCEPTION 'Automatic stake funding and debit are immutable'; END IF;
 RETURN NEW; END IF;
 IF NOT NEW.wallet_auto_debit THEN RETURN NEW; END IF;
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR NEW.status<>'active' OR NEW.payment_mode NOT IN ('usdt','hybrid','bix') OR NEW.amount_usd<=0 THEN RAISE EXCEPTION 'Authenticated automatic staking required'; END IF;
 -- One gate for every self-service staking path: the method must be open for the member's admin network.
 IF NOT COALESCE((public.bix_stake_modes_for(NEW.user_id)->>NEW.payment_mode)::boolean,false) THEN RAISE EXCEPTION 'Metode staking ini sedang ditutup oleh admin.'; END IF;
 -- 100% BIX moves no USDT: it is a real stake only when BIX bought with verified deposit money covers it.
 IF NEW.payment_mode='bix' THEN NEW.funded_vusdt := public.bix_stake_bix_real_left(NEW.user_id) < NEW.bix_paid; RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||NEW.user_id::text));
 IF current_setting('bix.loan_stake', true) = NEW.user_id::text THEN
  PERFORM set_config('bix.loan_stake', '', true);
  NEW.funded_vusdt := true;
  RETURN NEW;
 END IF;
 -- Owner 1 and the accounts it selected stake with virtual balance: booked as virtual, never as a real deposit stake.
 IF public.bix_virtual_stake_ok(NEW.user_id) THEN NEW.funded_vusdt := true; RETURN NEW; END IF;
 required_usdt:=NEW.amount_usd*CASE WHEN NEW.payment_mode='hybrid' THEN 0.7 ELSE 1 END;
 NEW.funded_vusdt:=public.bix_verified_stake_funds(NEW.user_id)<required_usdt;
 RETURN NEW;
END $function$;