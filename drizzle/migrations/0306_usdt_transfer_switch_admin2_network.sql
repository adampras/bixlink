CREATE TABLE public.bix_usdt_transfer_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner2_open boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_usdt_transfer_control TO service_role;
ALTER TABLE public.bix_usdt_transfer_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_usdt_transfer_control (id) VALUES (1);
COMMENT ON TABLE public.bix_usdt_transfer_control IS 'Member USDT transfer switch of the Admin 2 network (closed by default). Read and written only through bix_usdt_transfer_state/_set; enforced in bix_usdt_member_send.';

-- One decision for the send RPC and the member screen: Admin 2 network senders follow their own switch, everyone else the central usdt_transfer setting.
CREATE FUNCTION public.bix_usdt_transfer_open_for(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT CASE WHEN p_user IS NULL THEN false
    WHEN public.bix_growth_excluded(p_user) THEN COALESCE((SELECT owner2_open FROM public.bix_usdt_transfer_control WHERE id = 1), false)
    ELSE COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key = 'usdt_transfer'), false) END
$f$;

CREATE FUNCTION public.bix_usdt_transfer_open() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT public.bix_usdt_transfer_open_for(auth.uid())
$f$;

CREATE FUNCTION public.bix_usdt_transfer_state() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_role text := public.bix_cap_control_role();
BEGIN
  IF v_role IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('role', v_role, 'open', owner2_open, 'updated_at', updated_at) FROM public.bix_usdt_transfer_control WHERE id = 1);
END $f$;

CREATE FUNCTION public.bix_usdt_transfer_set(p_open boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF;
  UPDATE public.bix_usdt_transfer_control SET owner2_open = p_open, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_usdt_transfer_state();
END $f$;

REVOKE ALL ON FUNCTION public.bix_usdt_transfer_open_for(uuid), public.bix_usdt_transfer_open(), public.bix_usdt_transfer_state(), public.bix_usdt_transfer_set(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_usdt_transfer_open_for(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_usdt_transfer_open(), public.bix_usdt_transfer_state(), public.bix_usdt_transfer_set(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_usdt_member_send(p_code text, p_amount numeric, p_bucket text, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_to uuid; v_to_code text; v_from_code text; v_q jsonb; v_id uuid; v_real numeric := 0; v_amt numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_bucket NOT IN ('profit','deposit') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  -- Owner decision 2026-12-20: staking-profit USDT no longer travels along the sponsor line; members withdraw it themselves.
  IF p_bucket = 'profit' THEN RAISE EXCEPTION 'Transfer USDT profit staking antar anggota sudah ditutup. Tarik profit ke dompet Anda sendiri.'; END IF;
  -- Owner decision 2026-12-21: Admin 2 network senders follow their own switch (closed by default), others the central switch.
  IF NOT public.bix_usdt_transfer_open_for(auth.uid()) THEN RAISE EXCEPTION 'USDT transfer is currently closed'; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount < 1 THEN RAISE EXCEPTION 'Minimum transfer is 1 USDT'; END IF;
  IF p_amount > 100000 THEN RAISE EXCEPTION 'Amount too large'; END IF;
  IF public.bix_lock_exempt_reason(auth.uid()) IS NULL AND EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = auth.uid() AND owner_access = 'closed') THEN
    RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  SELECT user_id, code INTO v_to, v_to_code FROM public.referral_codes WHERE code = upper(trim(p_code));
  IF v_to IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
  IF v_to = auth.uid() THEN RAISE EXCEPTION 'You cannot transfer to yourself'; END IF;
  SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id = auth.uid();
  IF v_from_code IS NULL THEN RAISE EXCEPTION 'Your member code is not ready yet'; END IF;
  -- Same lock order as staking, so a stake and a transfer cannot both spend the same real deposit.
  PERFORM pg_advisory_xact_lock(hashtext('vusdt'||auth.uid()::text));
  PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
  v_q := public.bix_usdt_transfer_quota(auth.uid());
  IF COALESCE((v_q->>p_bucket)::numeric, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient deposit USDT available to transfer (% USDT)', COALESCE(v_q->>p_bucket, '0'); END IF;
  v_amt := round(p_amount, 2);
  -- Only the share backed by the sender's on-chain deposit travels as real. An unused loan package and clones pass on nothing;
  -- Admin 1 and accounts Owner 1 opened are exempt from the locks, so their Deposit transfers travel as real in full.
  IF public.bix_lock_exempt_reason(auth.uid()) IN ('owner1','owner_open') THEN v_real := v_amt;
  ELSE v_real := LEAST(v_amt, trunc(GREATEST(COALESCE(public.bix_verified_stake_funds(auth.uid()), 0), 0), 2));
  END IF;
  INSERT INTO public.bix_usdt_member_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_usd, bucket, note, real_usd)
    VALUES (auth.uid(), v_to, v_from_code, v_to_code, v_amt, p_bucket, NULLIF(left(trim(COALESCE(p_note, '')), 120), ''), v_real)
    RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

-- Self-check: rolls the whole migration back when a rule does not hold.
DO $t$
DECLARE v_u1 uuid; v_u2 uuid; v_central boolean; v_ok boolean;
BEGIN
  SELECT r.user_id INTO v_u2 FROM public.referral_codes r WHERE r.user_id <> public.bix_owner2_id() AND public.bix_growth_excluded(r.user_id) LIMIT 1;
  SELECT r.user_id INTO v_u1 FROM public.referral_codes r WHERE NOT public.bix_growth_excluded(r.user_id) LIMIT 1;
  IF v_u1 IS NULL OR v_u2 IS NULL THEN RAISE EXCEPTION 'FAIL: no sample account'; END IF;
  SELECT COALESCE((value->>'enabled')::boolean, false) INTO v_central FROM public.app_settings WHERE key = 'usdt_transfer';
  v_central := COALESCE(v_central, false);
  IF public.bix_usdt_transfer_open_for(v_u2) THEN RAISE EXCEPTION 'FAIL: Admin 2 network open by default'; END IF;
  IF public.bix_usdt_transfer_open_for(public.bix_owner2_id()) THEN RAISE EXCEPTION 'FAIL: Admin 2 account open by default'; END IF;
  IF public.bix_usdt_transfer_open_for(v_u1) <> v_central THEN RAISE EXCEPTION 'FAIL: Admin 1 network left the central switch'; END IF;
  -- The send itself is refused for a closed Admin 2 network member, before any row is written.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2, 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN PERFORM public.bix_usdt_member_send('BIX-000000', 1, 'deposit', '');
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM = 'USDT transfer is currently closed'; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL: closed Admin 2 member was not refused by the switch'; END IF;
  UPDATE public.bix_usdt_transfer_control SET owner2_open = true WHERE id = 1;
  IF NOT public.bix_usdt_transfer_open_for(v_u2) THEN RAISE EXCEPTION 'FAIL: switch open not applied'; END IF;
  IF public.bix_usdt_transfer_open_for(v_u1) <> v_central THEN RAISE EXCEPTION 'FAIL: Admin 2 switch moved the Admin 1 network'; END IF;
  v_ok := false;
  BEGIN PERFORM public.bix_usdt_member_send('BIX-000000', 1, 'deposit', '');
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM <> 'USDT transfer is currently closed'; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL: open switch still refused or sent to a missing recipient'; END IF;
  UPDATE public.bix_usdt_transfer_control SET owner2_open = false, updated_at = now() WHERE id = 1;
  PERFORM set_config('request.jwt.claims', '', true);
END $t$;