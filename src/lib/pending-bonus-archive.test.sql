-- Privileged test connection only; all fixtures roll back in a subtransaction.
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
