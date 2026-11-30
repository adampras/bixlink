CREATE TABLE public.bix_network_bonus_reversals (
 bonus_id uuid PRIMARY KEY,
 user_id uuid NOT NULL,
 original_bonus jsonb NOT NULL,
 reason text NOT NULL,
 corrected_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.bix_network_bonus_reversals TO authenticated;
GRANT ALL ON public.bix_network_bonus_reversals TO service_role;
ALTER TABLE public.bix_network_bonus_reversals ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner1_read ON public.bix_network_bonus_reversals FOR SELECT TO authenticated USING ((SELECT public.bix_is_owner1()));
COMMENT ON TABLE public.bix_network_bonus_reversals IS 'Immutable application audit snapshots for erroneous source-locked bonus releases restored to pending; no independent balance movement.';
DO $$
DECLARE
 owner_id uuid; real_member uuid; real_stake uuid; mixed_member uuid; mixed_stake uuid;
 leader_id uuid; support text; led jsonb; before_count bigint;
BEGIN
 BEGIN
 SELECT user_id INTO owner_id FROM public.user_roles WHERE public.bix_is_owner1_user(user_id) LIMIT 1;
 SELECT user_id,id INTO real_member,real_stake FROM public.stakes WHERE public.bix_active_bonus_real_source(user_id,id) LIMIT 1;
 SELECT user_id,id INTO mixed_member,mixed_stake FROM public.stakes WHERE funded_vusdt LIMIT 1;
 IF owner_id IS NULL OR real_stake IS NULL OR mixed_stake IS NULL THEN RAISE EXCEPTION 'Owner and real/mixed source fixtures required'; END IF;
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 PERFORM public.bix_active_bonus_auto_set(true);
 FOREACH support IN ARRAY ARRAY['loan','virtual'] LOOP
  leader_id:=gen_random_uuid();
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,created_at,support_kind,owner_access)
  VALUES(leader_id,'approved',1000,true,now()-interval '1 day',support,'normal');
  INSERT INTO public.bix_pending_network_bonuses(user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd)
  VALUES(leader_id,real_member,real_stake,'direct',1,current_date,100,10,10,5,10,0.5),
        (leader_id,mixed_member,mixed_stake,'direct',1,current_date,100,10,10,5,10,0.5);
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,verified_at,tx_hash)
  VALUES(leader_id,'deposit',100,100,'approved',now(),'0x'||replace(leader_id::text,'-','')||repeat('a',32));
  IF (SELECT count(*) FROM public.bix_usdt_network_bonuses WHERE user_id=leader_id)<>1 OR
     (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id=leader_id)<>1 THEN
   RAISE EXCEPTION 'FAIL: 100 USDT deposit unlocked assistance bonus for %',support;
  END IF;
  led:=public.bix_balance_ledger(leader_id);
  IF (led->>'withdrawable_usdt')::numeric<>105 OR (led->>'locked_usdt')::numeric<>1000 THEN
   RAISE EXCEPTION 'FAIL: deposit/real bonus or support capital changed: %',led;
  END IF;
  INSERT INTO public.bix_usdt_network_bonuses(user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd)
  VALUES(leader_id,mixed_member,mixed_stake,'matching',1,current_date,100,10,10,5,10,0.5);
  IF (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id=leader_id)<>2 THEN
   RAISE EXCEPTION 'FAIL: future assistance bonus bypassed deposit guard';
  END IF;
  before_count:=(SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id=leader_id);
  PERFORM public.bix_release_pending_bonuses(leader_id);
  IF (SELECT count(*) FROM public.bix_pending_network_bonuses WHERE user_id=leader_id)<>before_count THEN
   RAISE EXCEPTION 'FAIL: repeated release consumed pending assistance';
  END IF;
  PERFORM public.bix_leader_set_access(leader_id,'closed');
  IF public.bix_network_bonus_can_release(leader_id,real_member,real_stake) THEN RAISE EXCEPTION 'FAIL: Closed bypass'; END IF;
  PERFORM public.bix_leader_set_access(leader_id,'open');
  IF NOT public.bix_network_bonus_can_release(leader_id,mixed_member,mixed_stake) THEN RAISE EXCEPTION 'FAIL: existing explicit owner Open removed'; END IF;
 END LOOP;
 RAISE NOTICE 'PASS: loan and sponsored deposit 100; only real 5 USDT/10 BIX released; 1000 capital locked; future mixed held; repeated release safe; Closed and owner Open preserved';
 RAISE EXCEPTION USING ERRCODE='ZX004',MESSAGE='Rollback deposit safety fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX004' THEN NULL;
 END;
END $$;