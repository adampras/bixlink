-- Community Map rule check. Runs inside a sub-transaction that is always rolled back; apply it through a migration (psql cannot call functions).
DO $$
DECLARE owner_id uuid; member_id uuid; a uuid; b uuid; c uuid; d uuid; e uuid; result jsonb; failed boolean; before_balance numeric; after_balance numeric; tag text:=substr(gen_random_uuid()::text,1,8);
BEGIN
 BEGIN
  SELECT u.id INTO owner_id FROM auth.users u WHERE lower(email)='bixdevpras@gmail.com';
  SELECT u.id INTO member_id FROM auth.users u WHERE email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid' AND id<>owner_id AND NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=u.id) AND NOT EXISTS(SELECT 1 FROM public.bixgo_map_points p WHERE p.user_id=u.id) ORDER BY created_at LIMIT 1;
  IF owner_id IS NULL OR member_id IS NULL THEN RAISE EXCEPTION 'Verified owner and member fixtures required'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.bixgo_map_save(true,2,20,500000,true,5);
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  failed:=false; BEGIN PERFORM public.bixgo_map_save(true,1000,20,1000000,true,0); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: non-owner settings access'; END IF;
  a:=public.bixgo_map_submit('Map Rule A '||tag,'entrance',0,0,'Test','Gate','',true);
  IF (SELECT status FROM public.bixgo_map_points WHERE id=a)<>'approved' THEN RAISE EXCEPTION 'FAIL: point not verified on submit'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.bixgo_map_search('Map Rule A '||tag,NULL,NULL) WHERE id=a) THEN RAISE EXCEPTION 'FAIL: verified point missing from search'; END IF;
  failed:=false; BEGIN PERFORM public.bixgo_map_submit('Map Rule Same Spot '||tag,'store',0.00001,0.00001,'','','',false); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: same spot mapped twice'; END IF;
  failed:=false; BEGIN PERFORM public.bixgo_map_claim(); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: transfer below minimum allowed'; END IF;
  b:=public.bixgo_map_submit('Map Rule B '||tag,'entrance',0.001,0.001,'Test','Gate','',false);
  c:=public.bixgo_map_submit('Map Rule C '||tag,'entrance',0.002,0.002,'Test','Gate','',false);
  SELECT bix_balance INTO before_balance FROM public.bix_asset_balances(member_id);
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>6 THEN RAISE EXCEPTION 'FAIL: expected 6 BIX transfer, got %', result; END IF;
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: repeated transfer credited'; END IF;
  SELECT bix_balance INTO after_balance FROM public.bix_asset_balances(member_id);
  IF after_balance-before_balance<>6 THEN RAISE EXCEPTION 'FAIL: wallet credit delta %', after_balance-before_balance; END IF;
  e:=public.bixgo_map_submit('Map Rule E '||tag,'entrance',0.004,0.004,'Test','Gate','',false);
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM public.bixgo_map_review(e,'rejected','Fake point');
  failed:=false; BEGIN PERFORM public.bixgo_map_review(a,'rejected','Already paid'); EXCEPTION WHEN OTHERS THEN failed:=true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: paid point rejected'; END IF;
  PERFORM public.bixgo_map_save(true,2,20,500000,false,5);
  PERFORM set_config('request.jwt.claim.sub',member_id::text,true);
  result:=public.bixgo_map_claim(); IF (result->>'claimed')::numeric<>0 THEN RAISE EXCEPTION 'FAIL: rejected reward transferred'; END IF;
  d:=public.bixgo_map_submit('Map Rule D '||tag,'entrance',0.003,0.003,'Test','Gate','',false);
  IF (SELECT status FROM public.bixgo_map_points WHERE id=d)<>'pending' THEN RAISE EXCEPTION 'FAIL: manual review switch ignored'; END IF;
  RAISE EXCEPTION 'MAP_RULE_ROLLBACK';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MAP_RULE_ROLLBACK' THEN RAISE; END IF; END;
END $$;