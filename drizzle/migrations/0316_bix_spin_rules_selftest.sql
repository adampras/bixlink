DO $$ DECLARE u1 uuid; u2 uuid; u3 uuid; r jsonb; st jsonb; ok boolean; n numeric; b numeric; q int; want int;
BEGIN
  SELECT a.id INTO u1 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL AND lower(a.email) NOT LIKE '%@wallet.bixlink.invalid'
    AND NOT EXISTS(SELECT 1 FROM public.stakes s WHERE s.user_id = a.id AND s.status = 'active')
    AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = a.id)
    AND NOT public.bix_growth_excluded(a.id) LIMIT 1;
  SELECT a.id INTO u2 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL AND lower(a.email) NOT LIKE '%@wallet.bixlink.invalid'
    AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = a.id)
    AND public.bix_growth_excluded(a.id) AND NOT public.bix_owner1_look(a.id) LIMIT 1;
  SELECT a.id INTO u3 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL AND lower(a.email) NOT LIKE '%@wallet.bixlink.invalid'
    AND EXISTS(SELECT 1 FROM public.stakes s WHERE s.user_id = a.id AND s.status = 'active')
    AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = a.id)
    AND NOT public.bix_growth_excluded(a.id) LIMIT 1;
  IF u1 IS NULL OR u2 IS NULL OR u3 IS NULL THEN RAISE EXCEPTION 'SPIN TEST: no suitable accounts (% % %)', u1, u2, u3; END IF;
  BEGIN
    UPDATE public.bix_spin_control SET enabled = true, budget_bix = 3 WHERE id = 1;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u1, 'role', 'authenticated')::text, true);
    st := public.bix_spin_state();
    IF (st->>'quota')::int <> 1 THEN RAISE EXCEPTION 'SPIN TEST FAIL: free member quota %', st->>'quota' USING ERRCODE = 'XX001'; END IF;
    r := public.bix_spin_play('free');
    IF (r->'state'->>'freeUsed')::int <> 1 OR (r->>'prize')::numeric > 3 THEN RAISE EXCEPTION 'SPIN TEST FAIL: first free spin %', r USING ERRCODE = 'XX001'; END IF;
    SELECT used_bix INTO n FROM public.bix_spin_control WHERE id = 1;
    IF n <> (r->>'prize')::numeric OR n <> COALESCE((SELECT sum(amount_bix) FROM public.bix_allocations WHERE user_id = u1 AND note = 'BIX SPIN: hadiah putaran'), 0) THEN RAISE EXCEPTION 'SPIN TEST FAIL: prize not recorded once' USING ERRCODE = 'XX001'; END IF;
    ok := false; BEGIN PERFORM public.bix_spin_play('free'); EXCEPTION WHEN raise_exception THEN ok := true; END;
    IF NOT ok THEN RAISE EXCEPTION 'SPIN TEST FAIL: second free spin allowed' USING ERRCODE = 'XX001'; END IF;
    UPDATE public.bix_spin_control SET budget_bix = 5000 WHERE id = 1;
    b := (public.bix_spin_state()->>'vbixBalance')::numeric;
    IF b >= 50 THEN
      r := public.bix_spin_play('bixp');
      IF (r->'state'->>'vbixBalance')::numeric <> b - 50 OR (r->'state'->>'bixpUsed')::int <> 1 THEN RAISE EXCEPTION 'SPIN TEST FAIL: BIXP not charged exactly 50 (% -> %)', b, r->'state'->>'vbixBalance' USING ERRCODE = 'XX001'; END IF;
    ELSE
      ok := false; BEGIN PERFORM public.bix_spin_play('bixp'); EXCEPTION WHEN raise_exception THEN ok := true; END;
      IF NOT ok THEN RAISE EXCEPTION 'SPIN TEST FAIL: BIXP spin without BIXP allowed' USING ERRCODE = 'XX001'; END IF;
    END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u3, 'role', 'authenticated')::text, true);
    st := public.bix_spin_state(); n := (st->>'stakeUsd')::numeric; q := (st->>'quota')::int;
    want := CASE WHEN n > 10000 THEN 10 WHEN n >= 5000 THEN 8 WHEN n >= 1000 THEN 6 WHEN n >= 500 THEN 4 WHEN n >= 100 THEN 3 WHEN n >= 5 THEN 2 ELSE 1 END;
    IF q <> want THEN RAISE EXCEPTION 'SPIN TEST FAIL: staking $% gives % spins, expected %', n, q, want USING ERRCODE = 'XX001'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u2, 'role', 'authenticated')::text, true);
    ok := false; BEGIN PERFORM public.bix_spin_play('free'); EXCEPTION WHEN raise_exception THEN ok := true; END;
    IF NOT ok OR (public.bix_spin_state()->>'open')::boolean THEN RAISE EXCEPTION 'SPIN TEST FAIL: other network not closed' USING ERRCODE = 'XX001'; END IF;
    RAISE EXCEPTION 'spin test rollback' USING ERRCODE = 'XX002';
  EXCEPTION WHEN SQLSTATE 'XX002' THEN NULL;
  END;
END $$;