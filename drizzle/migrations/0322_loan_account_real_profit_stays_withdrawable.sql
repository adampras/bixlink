DO $mig$
DECLARE v_def text; v_new text; v_led jsonb; v_user uuid := 'e6dac5ea-793f-4116-9d2e-98a337f1179b';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='bix_balance_ledger';
  v_new := replace(v_def,
    $a$type='reward' AND status='approved' AND created_at>=l.created_at;$a$,
    $b$type='reward' AND status='approved' AND created_at>=l.created_at AND COALESCE(note,'') NOT LIKE '%· Riil';$b$);
  IF v_new = v_def THEN RAISE EXCEPTION 'anchor not found in bix_balance_ledger'; END IF;
  EXECUTE v_new;

  IF EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=v_user AND owner_access='normal') THEN
    v_led := public.bix_balance_ledger(v_user);
    IF v_led IS NULL THEN RAISE EXCEPTION 'selftest: ledger null as %', current_user; END IF;
    IF (v_led->>'withdrawable_usdt')::numeric < 10 OR (v_led->>'owner_access') <> 'normal' THEN
      RAISE EXCEPTION 'selftest: %', v_led - 'recent';
    END IF;
  END IF;
END $mig$;