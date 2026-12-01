ALTER TABLE public.bix_pending_network_bonuses ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.bix_pending_network_bonuses ADD COLUMN IF NOT EXISTS archived_by uuid;
CREATE INDEX IF NOT EXISTS bix_pending_network_bonuses_archived_idx ON public.bix_pending_network_bonuses(archived_at) WHERE archived_at IS NOT NULL;
COMMENT ON COLUMN public.bix_pending_network_bonuses.archived_at IS 'Set when Owner 1 archives an expired assistance-sourced held bonus. Archived rows are not shown as held and are not released until restored (set back to NULL).';

-- Archived rows are skipped by the release; everything else is unchanged.
CREATE OR REPLACE FUNCTION public.bix_release_pending_bonuses(p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('bonus-release'||p_user::text));
 WITH eligible AS MATERIALIZED (
  SELECT b.* FROM public.bix_pending_network_bonuses b
  WHERE b.user_id=p_user AND b.archived_at IS NULL AND public.bix_network_bonus_can_release(b.user_id,b.member_id,b.source_stake_id) FOR UPDATE
 ), inserted AS (
  INSERT INTO public.bix_usdt_network_bonuses(id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
  SELECT id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at FROM eligible
  ON CONFLICT DO NOTHING RETURNING id
 )
 DELETE FROM public.bix_pending_network_bonuses b USING inserted i WHERE b.id=i.id;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.bix_release_pending_bonuses(uuid) FROM PUBLIC, anon, authenticated;

-- Member lanes: the held figure counts only rows that are not archived.
CREATE OR REPLACE FUNCTION public.bix_bonus_lanes(p_user uuid DEFAULT auth.uid())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE l record; v_found boolean; s jsonb; v_ex text; v_q boolean; v_leader boolean; v_reason text; v_real_locked boolean;
 c record; h record;
BEGIN
 IF p_user IS NULL OR NOT (p_user = auth.uid() OR public.is_bix_admin() OR (auth.uid() IS NULL AND current_user = 'postgres')) THEN RETURN NULL; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id = p_user; v_found := FOUND;
 s := public.bix_leader_status_raw(p_user);
 v_ex := s->>'exempt';
 v_q := COALESCE((s->>'qualified')::boolean, true);
 v_leader := v_found AND l.status = 'approved';
 SELECT COALESCE(SUM(usdt_amount) FILTER (WHERE NOT sp),0) real_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE NOT sp),0) real_bix, COUNT(*) FILTER (WHERE NOT sp) real_n,
        COALESCE(SUM(usdt_amount) FILTER (WHERE sp),0) as_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE sp),0) as_bix, COUNT(*) FILTER (WHERE sp) as_n
 INTO c FROM (SELECT usdt_amount, bix_amount, public.bix_is_sponsored_source(member_id, source_stake_id) sp FROM public.bix_usdt_network_bonuses WHERE user_id = p_user) x;
 SELECT COALESCE(SUM(usdt_amount),0) usdt, COALESCE(SUM(bix_amount),0) bix, COUNT(*) n INTO h FROM public.bix_pending_network_bonuses WHERE user_id = p_user AND archived_at IS NULL;
 v_reason := CASE
  WHEN v_ex IS NOT NULL THEN NULL
  WHEN v_found AND l.owner_access = 'closed' THEN 'closed'
  WHEN v_leader AND NOT v_q THEN 'target'
  WHEN v_leader THEN NULL
  WHEN v_found AND l.virtual_usd > 0 THEN 'review'
  WHEN NOT public.bix_bonus_qualified(p_user) THEN 'deposit'
  ELSE 'source' END;
 v_real_locked := v_ex IS NULL AND ((v_found AND l.owner_access = 'closed') OR (v_leader AND NOT v_q AND NOT public.bix_active_bonus_access(p_user)));
 RETURN jsonb_build_object(
  'real', jsonb_build_object('usdt', round(c.real_usdt,4), 'bix', round(c.real_bix,4), 'n', c.real_n, 'locked', v_real_locked),
  'assist', jsonb_build_object('usdt', round(c.as_usdt,4), 'bix', round(c.as_bix,4), 'n', c.as_n),
  'held', jsonb_build_object('usdt', round(h.usdt,4), 'bix', round(h.bix,4), 'n', h.n),
  'reason', v_reason, 'is_leader', v_leader, 'qualified', v_q,
  'turnover', COALESCE((s->>'turnover')::numeric,0), 'target', COALESCE((s->>'target')::numeric,0),
  'personal_turnover', COALESCE((s->>'personal_turnover')::numeric,0), 'personal_target', COALESCE((s->>'personal_target')::numeric,0));
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_lanes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_lanes(uuid) TO authenticated, service_role;

-- One classification of the active held queue: only assistance-sourced rows that are still held can be archived.
CREATE OR REPLACE FUNCTION public.bix_bonus_queue_rows()
 RETURNS TABLE(id uuid, user_id uuid, total_usd numeric, created_at timestamptz, archivable boolean, idle boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH u AS MATERIALIZED (
    SELECT x.user_id, public.bix_leader_status_raw(x.user_id) s
    FROM (SELECT DISTINCT p.user_id FROM public.bix_pending_network_bonuses p WHERE p.archived_at IS NULL) x
  )
  SELECT b.id, b.user_id, b.total_usd, b.created_at,
         public.bix_is_sponsored_source(b.member_id, b.source_stake_id)
           AND NOT public.bix_network_bonus_can_release(b.user_id, b.member_id, b.source_stake_id),
         COALESCE((u.s->>'turnover')::numeric,0) = 0 AND COALESCE((u.s->>'personal_turnover')::numeric,0) = 0
  FROM public.bix_pending_network_bonuses b JOIN u ON u.user_id = b.user_id
  WHERE b.archived_at IS NULL
$function$;
REVOKE ALL ON FUNCTION public.bix_bonus_queue_rows() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_bonus_queue_stats()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r jsonb; a jsonb;
BEGIN
 IF NOT COALESCE(public.bix_is_owner1(), false) THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 WITH q AS MATERIALIZED (SELECT * FROM public.bix_bonus_queue_rows())
 SELECT jsonb_build_object(
   'total', (SELECT jsonb_build_object('n', count(*), 'usd', round(COALESCE(sum(q.total_usd),0),2), 'users', count(DISTINCT q.user_id), 'oldest', min(q.created_at)) FROM q),
   'buckets', (SELECT jsonb_agg(jsonb_build_object('days', d.d,
       'n', (SELECT count(*) FROM q WHERE q.archivable AND q.created_at < now() - make_interval(days => d.d)),
       'usd', (SELECT round(COALESCE(sum(q.total_usd),0),2) FROM q WHERE q.archivable AND q.created_at < now() - make_interval(days => d.d)),
       'users', (SELECT count(DISTINCT q.user_id) FROM q WHERE q.archivable AND q.created_at < now() - make_interval(days => d.d)),
       'n_idle', (SELECT count(*) FROM q WHERE q.archivable AND q.idle AND q.created_at < now() - make_interval(days => d.d)),
       'usd_idle', (SELECT round(COALESCE(sum(q.total_usd),0),2) FROM q WHERE q.archivable AND q.idle AND q.created_at < now() - make_interval(days => d.d)),
       'users_idle', (SELECT count(DISTINCT q.user_id) FROM q WHERE q.archivable AND q.idle AND q.created_at < now() - make_interval(days => d.d))
     ) ORDER BY d.d) FROM unnest(ARRAY[7,14,30]) AS d(d)))
 INTO r;
 SELECT jsonb_build_object('n', count(*), 'usd', round(COALESCE(sum(total_usd),0),2), 'users', count(DISTINCT user_id), 'last_at', max(archived_at))
 INTO a FROM public.bix_pending_network_bonuses WHERE archived_at IS NOT NULL;
 RETURN r || jsonb_build_object('archive', a);
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_queue_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_queue_stats() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_bonus_queue_archive(p_days integer, p_idle_only boolean DEFAULT true)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_n integer; v_usd numeric;
BEGIN
 IF NOT COALESCE(public.bix_is_owner1(), false) THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 IF p_days IS NULL OR p_days < 7 THEN RAISE EXCEPTION 'Minimum age is 7 days'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('bonus-queue-archive'));
 WITH pick AS MATERIALIZED (
   SELECT q.id FROM public.bix_bonus_queue_rows() q
   WHERE q.archivable AND q.created_at < now() - make_interval(days => p_days) AND (NOT COALESCE(p_idle_only, true) OR q.idle)
 ), marked AS (
   UPDATE public.bix_pending_network_bonuses b SET archived_at = now(), archived_by = auth.uid()
   FROM pick WHERE b.id = pick.id AND b.archived_at IS NULL RETURNING b.total_usd
 )
 SELECT count(*), COALESCE(sum(total_usd),0) INTO v_n, v_usd FROM marked;
 RETURN jsonb_build_object('n', v_n, 'usd', round(v_usd,2));
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_queue_archive(integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_queue_archive(integer, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_bonus_queue_restore()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_n integer; v_usd numeric;
BEGIN
 IF NOT COALESCE(public.bix_is_owner1(), false) THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('bonus-queue-archive'));
 WITH back AS (
   UPDATE public.bix_pending_network_bonuses SET archived_at = NULL, archived_by = NULL
   WHERE archived_at IS NOT NULL RETURNING total_usd
 )
 SELECT count(*), COALESCE(sum(total_usd),0) INTO v_n, v_usd FROM back;
 RETURN jsonb_build_object('n', v_n, 'usd', round(v_usd,2));
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_queue_restore() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_queue_restore() TO authenticated, service_role;

-- Rule check on rolled-back fixtures: only old, assistance-sourced, still-held rows are archived; Owner 1 only; restore is exact.
DO $$
DECLARE
 owner_id uuid; leader_id uuid := gen_random_uuid(); other_id uuid := gen_random_uuid();
 real_member uuid; real_stake uuid; mixed_member uuid; mixed_stake uuid;
 res jsonb; denied boolean;
BEGIN
 BEGIN
 SELECT user_id INTO owner_id FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
 SELECT user_id, id INTO real_member, real_stake FROM public.stakes WHERE public.bix_active_bonus_real_source(user_id, id) LIMIT 1;
 SELECT user_id, id INTO mixed_member, mixed_stake FROM public.stakes WHERE funded_vusdt LIMIT 1;
 IF owner_id IS NULL OR real_stake IS NULL OR mixed_stake IS NULL THEN RAISE EXCEPTION 'Verified owner and real/assistance stake fixtures required'; END IF;
 INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,created_at,support_kind,owner_access)
 VALUES (leader_id,'approved',1000,true,now()-interval '60 day','virtual','normal');
 INSERT INTO public.bix_pending_network_bonuses(user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
 VALUES (leader_id,mixed_member,mixed_stake,'matching',1,current_date-40,100,10,10,7,3,1,now()-interval '40 day'),
        (leader_id,mixed_member,mixed_stake,'matching',1,current_date-2,100,10,10,7,3,1,now()-interval '2 day'),
        (leader_id,real_member,real_stake,'matching',1,current_date-40,100,10,10,7,3,1,now()-interval '40 day');
 PERFORM set_config('request.jwt.claim.sub', other_id::text, true);
 denied := false;
 BEGIN PERFORM public.bix_bonus_queue_archive(30, true); EXCEPTION WHEN OTHERS THEN denied := true; END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: non-owner archived the queue'; END IF;
 denied := false;
 BEGIN PERFORM public.bix_bonus_queue_stats(); EXCEPTION WHEN OTHERS THEN denied := true; END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: non-owner read queue stats'; END IF;
 denied := false;
 BEGIN PERFORM public.bix_bonus_queue_restore(); EXCEPTION WHEN OTHERS THEN denied := true; END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: non-owner restored the queue'; END IF;
 PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
 denied := false;
 BEGIN PERFORM public.bix_bonus_queue_archive(3, true); EXCEPTION WHEN OTHERS THEN denied := true; END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: age below 7 days accepted'; END IF;
 res := public.bix_bonus_queue_archive(30, true);
 IF (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id = leader_id AND archived_at IS NOT NULL) <> 1 THEN
  RAISE EXCEPTION 'FAIL: expected exactly the old assistance row archived, got %', (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id = leader_id AND archived_at IS NOT NULL); END IF;
 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses WHERE user_id = leader_id AND source_stake_id = real_stake AND archived_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: real-source held row was archived'; END IF;
 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses WHERE user_id = leader_id AND created_at > now()-interval '7 day' AND archived_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: recent row was archived'; END IF;
 IF (public.bix_bonus_queue_stats()->'archive'->>'n')::int < 1 THEN RAISE EXCEPTION 'FAIL: stats do not show the archive'; END IF;
 PERFORM set_config('request.jwt.claim.sub', leader_id::text, true);
 IF (public.bix_bonus_lanes(leader_id)->'held'->>'n')::int <> 2 THEN RAISE EXCEPTION 'FAIL: archived row still counted as held for the member'; END IF;
 PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
 res := public.bix_bonus_queue_restore();
 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses WHERE archived_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: restore left archived rows'; END IF;
 IF (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id = leader_id) <> 3 THEN RAISE EXCEPTION 'FAIL: restore lost a row'; END IF;
 RAISE NOTICE 'PASS: owner-only, 7-day floor, old assistance-held rows only, real-source and recent rows untouched, member held figure excludes archive, exact restore';
 RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='Rollback successful regression fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
 END;
END $$;