-- Privileged rollback regression: RESULT means every assertion passed and changes were rolled back.
DO $t$
DECLARE u uuid; other uuid; admin uuid; code text; original_open boolean; central boolean; rejected boolean;
BEGIN
  SELECT r.user_id,r.code INTO u,code FROM public.referral_codes r WHERE public.bix_growth_excluded(r.user_id) AND r.user_id<>public.bix_owner2_id() LIMIT 1;
  SELECT user_id INTO other FROM public.referral_codes WHERE NOT public.bix_growth_excluded(user_id) LIMIT 1;
  admin:=public.bix_owner2_id();
  central:=COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key='bix_pay'),false);
  UPDATE public.bix_transfer_control SET network_open=false WHERE id=1;
  IF public.bix_transfer_open_for(u) THEN RAISE EXCEPTION 'FAIL unselected closed'; END IF;
  IF public.bix_transfer_open_for(other) IS DISTINCT FROM central THEN RAISE EXCEPTION 'FAIL central changed'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  rejected:=false;
  BEGIN PERFORM public.bix_pay_send('BIX-000000',1,''); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='BIX transfers are currently closed for this account.'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL closed send'; END IF;
  rejected:=false;
  BEGIN PERFORM public.bix_transfer_allow_set(code,true); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM='Akses admin dengan izin Wallet diperlukan'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL self allow'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',admin,'role','authenticated')::text,true);
  PERFORM public.bix_transfer_allow_set(code,true);
  IF NOT public.bix_transfer_open_for(u) THEN RAISE EXCEPTION 'FAIL selected cannot send'; END IF;
  PERFORM public.bix_transfer_allow_set(code,false);
  IF public.bix_transfer_open_for(u) THEN RAISE EXCEPTION 'FAIL removed still allowed'; END IF;
  PERFORM public.bix_transfer_set(true);
  IF NOT public.bix_transfer_open_for(u) THEN RAISE EXCEPTION 'FAIL open'; END IF;
  rejected:=false;
  BEGIN PERFORM public.bix_buyback_request(500,'email','test@example.invalid','0xBAD'); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM LIKE 'Enter a valid USDT BEP-20%'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL bad wallet'; END IF;
  rejected:=false;
  BEGIN PERFORM public.bix_buyback_request(500,'email','test@example.invalid','0x0000000000000000000000000000000000000000'); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM LIKE 'Enter a valid USDT BEP-20%'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL zero wallet'; END IF;
  rejected:=false;
  BEGIN PERFORM public.bix_buyback_request(500,'email','test@example.invalid'); EXCEPTION WHEN OTHERS THEN rejected:=SQLERRM LIKE 'Enter your USDT BEP-20 wallet%'; END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL legacy bypass'; END IF;
  RAISE EXCEPTION 'RESULT: closed denied, self-allow denied, admin selection/removal/open passed, other network unchanged, invalid/zero/missing wallet refused; rollback';
END $t$;
