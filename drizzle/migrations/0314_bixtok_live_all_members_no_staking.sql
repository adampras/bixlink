CREATE OR REPLACE FUNCTION public.bixtok_start_live(p_title text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.bixtok_config; v_name text; v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO c FROM public.bixtok_config WHERE id = 1;
  IF c.enabled IS DISTINCT FROM true OR c.live_enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'Go LIVE is closed right now'; END IF;
  UPDATE public.bixtok_lives SET status = 'ended', ended_at = now() WHERE host_id = auth.uid() AND status = 'live';
  SELECT COALESCE(NULLIF(username,''), 'member') INTO v_name FROM public.profiles WHERE user_id = auth.uid();
  INSERT INTO public.bixtok_lives(host_id, host_name, title) VALUES (auth.uid(), COALESCE(v_name,'member'), COALESCE(NULLIF(left(trim(p_title),80),''),'BIXTOK LIVE')) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bixtok_start_live(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bixtok_start_live(text) TO authenticated, service_role;
COMMENT ON COLUMN public.bixtok_config.live_min_stake_usd IS 'Deprecated: Community LIVE is open to every signed-in member without staking.';
DO $test$
DECLARE member record; live_id uuid; tested integer := 0;
BEGIN
  BEGIN
    UPDATE public.bixtok_config SET enabled = true, live_enabled = true, live_min_stake_usd = 999999 WHERE id = 1;
    FOR member IN SELECT DISTINCT ON (public.bix_growth_excluded(p.user_id)) p.user_id FROM public.profiles p WHERE NOT EXISTS (SELECT 1 FROM public.stakes s WHERE s.user_id = p.user_id AND s.status = 'active') ORDER BY public.bix_growth_excluded(p.user_id), p.user_id LOOP
      PERFORM set_config('request.jwt.claim.sub', member.user_id::text, true);
      live_id := public.bixtok_start_live('FREE LIVE regression');
      IF NOT EXISTS (SELECT 1 FROM public.bixtok_lives WHERE id = live_id AND host_id = member.user_id AND status = 'live' AND kind <> 'official') THEN RAISE EXCEPTION 'FAIL: member without staking cannot start community LIVE'; END IF;
      tested := tested + 1;
    END LOOP;
    IF tested <> 2 THEN RAISE EXCEPTION 'FAIL: need a non-staking member from both networks'; END IF;
    UPDATE public.bixtok_config SET live_enabled = false WHERE id = 1;
    BEGIN
      PERFORM public.bixtok_start_live('CLOSED regression');
      RAISE EXCEPTION 'FAIL: closed LIVE was allowed';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Go LIVE is closed right now' THEN RAISE; END IF; END;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    BEGIN
      PERFORM public.bixtok_start_live('SIGNED OUT regression');
      RAISE EXCEPTION 'FAIL: signed-out LIVE was allowed';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Sign in required' THEN RAISE; END IF; END;
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'PASS: both networks without stakes, closed and signed-out guards';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN RAISE NOTICE '%', SQLERRM; END;
END $test$;