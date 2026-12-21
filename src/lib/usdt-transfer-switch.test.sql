-- Member USDT transfer switch: run with a privileged session; always rolls back (ends with RESULT).
-- Expect closed=USDT transfer is currently closed, open=<any other refusal>, admin1_unchanged=true.
DO $t$
DECLARE v_u1 uuid; v_u2 uuid; v_central boolean; v_log text := '';
BEGIN
  SELECT r.user_id INTO v_u2 FROM public.referral_codes r WHERE r.user_id <> public.bix_owner2_id() AND public.bix_growth_excluded(r.user_id) LIMIT 1;
  SELECT r.user_id INTO v_u1 FROM public.referral_codes r WHERE NOT public.bix_growth_excluded(r.user_id) LIMIT 1;
  v_central := COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key = 'usdt_transfer'), false);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2, 'role', 'authenticated')::text, true);
  UPDATE public.bix_usdt_transfer_control SET owner2_open = false WHERE id = 1;
  BEGIN PERFORM public.bix_usdt_member_send('BIX-000000', 1, 'deposit', ''); v_log := 'closed=SENT';
  EXCEPTION WHEN OTHERS THEN v_log := 'closed=' || SQLERRM; END;
  UPDATE public.bix_usdt_transfer_control SET owner2_open = true WHERE id = 1;
  BEGIN PERFORM public.bix_usdt_member_send('BIX-000000', 1, 'deposit', ''); v_log := v_log || ' open=SENT';
  EXCEPTION WHEN OTHERS THEN v_log := v_log || ' open=' || SQLERRM; END;
  v_log := v_log || ' admin1_unchanged=' || (public.bix_usdt_transfer_open_for(v_u1) = v_central);
  RAISE EXCEPTION 'RESULT: %', v_log;
END $t$;
