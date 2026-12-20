CREATE OR REPLACE FUNCTION public.bixtok_start_official_live(p_title text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_title text; v_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.bixtok_is_official(auth.uid()) THEN RAISE EXCEPTION 'Only official LIVE accounts can start an official broadcast'; END IF;
  v_title := COALESCE(NULLIF(left(trim(p_title),80),''),'BIXLINK Official Presentation');
  SELECT display_name INTO v_name FROM public.bixtok_official_hosts WHERE user_id = auth.uid();
  UPDATE public.bixtok_lives SET status = 'ended', ended_at = now() WHERE host_id = auth.uid() AND status = 'live';
  INSERT INTO public.bixtok_lives(host_id, host_name, title, kind) VALUES (auth.uid(), COALESCE(v_name,'BIXLINK OFFICIAL'), v_title, 'official') RETURNING id INTO v_id;
  -- No member-wide announcement: the bell shows only a member's own deposits, staking, transfers and withdrawals.
  UPDATE public.bixtok_live_schedules SET status = 'started' WHERE status = 'scheduled' AND starts_at < now() + interval '2 hours' AND starts_at > now() - interval '6 hours';
  RETURN v_id;
END $function$;

UPDATE public.bix_announcements SET published_at = NULL WHERE category = 'LIVE' AND published_at IS NOT NULL;