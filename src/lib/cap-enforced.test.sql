-- Admin 2 network cap: run with psql; always rolls back (ends with RESULT). Expect claim1=0.05, claim2 and vault refused with
-- "Batas capping", testrow_claimed=0 and room_off=NULL. Admin 1 network accounts must have no room limit.
DO $t$
DECLARE v_m uuid; v_o1 uuid; r record; v_room numeric; v_avail numeric; v_stake uuid; j jsonb; v_log text := '';
BEGIN
  UPDATE public.bix_cap_control SET owner2_capped = true WHERE id = 1;
  SELECT p.user_id INTO v_o1 FROM public.profiles p WHERE NOT public.bix_growth_excluded(p.user_id) LIMIT 1;
  IF public.bix_cap_room(v_o1) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: Admin 1 network limited'; END IF;
  FOR r IN SELECT s.user_id, MIN(s.id::text)::uuid AS stake_id FROM public.stakes s WHERE s.status = 'active' AND s.activated_at IS NOT NULL GROUP BY s.user_id LOOP
    CONTINUE WHEN NOT public.bix_cap_enforced(r.user_id);
    v_room := public.bix_cap_room(r.user_id);
    SELECT COALESCE(SUM(GREATEST(public.bix_stake_earned(s.id, src.source) - COALESCE((SELECT SUM(profit_usd) FROM public.bix_profit_claims c WHERE c.stake_id = s.id),0),0)),0)
      INTO v_avail FROM public.stakes s JOIN public.bix_profit_sources(r.user_id) src ON src.stake_id = s.id
      WHERE s.user_id = r.user_id AND s.status = 'active' AND s.activated_at IS NOT NULL;
    IF v_room > 1 AND v_avail > 0.2 THEN v_m := r.user_id; v_stake := r.stake_id; EXIT; END IF;
  END LOOP;
  IF v_m IS NULL THEN RAISE EXCEPTION 'RESULT: no member'; END IF;
  INSERT INTO public.bix_usdt_network_bonuses(user_id, member_id, source_stake_id, kind, level, bonus_date, base_usd, rate_pct, total_usd, usdt_amount, bix_amount, bix_price_usd, claimed_at)
    VALUES (v_m, v_m, v_stake, 'matching', 99, DATE '1999-01-01', 0, 0, v_room - 0.05, v_room - 0.05, 0, 1, now());
  j := public.bix_profit_claim_core(v_m, NULL);
  v_log := 'claim1=' || (j->>'profit_usd');
  BEGIN PERFORM public.bix_profit_claim_core(v_m, NULL); v_log := v_log || ' claim2=ALLOWED';
  EXCEPTION WHEN OTHERS THEN v_log := v_log || ' claim2=' || SQLERRM; END;
  INSERT INTO public.bix_usdt_network_bonuses(user_id, member_id, source_stake_id, kind, level, bonus_date, base_usd, rate_pct, total_usd, usdt_amount, bix_amount, bix_price_usd)
    VALUES (v_m, v_m, v_stake, 'matching', 98, DATE '1999-01-02', 0, 0, 5, 5, 0, 1);
  BEGIN j := public.bix_bonus_vault_claim_core(v_m); v_log := v_log || ' vault=' || j::text;
  EXCEPTION WHEN OTHERS THEN v_log := v_log || ' vault=' || SQLERRM; END;
  v_log := v_log || ' testrow_claimed=' || (SELECT count(*) FROM public.bix_usdt_network_bonuses WHERE user_id = v_m AND bonus_date = DATE '1999-01-02' AND claimed_at IS NOT NULL);
  UPDATE public.bix_cap_control SET owner2_capped = false WHERE id = 1;
  v_log := v_log || ' room_off=' || COALESCE(public.bix_cap_room(v_m)::text, 'NULL');
  RAISE EXCEPTION 'RESULT: %', v_log;
END $t$;
