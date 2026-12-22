CREATE OR REPLACE FUNCTION public.bix_support_loan_amounts() RETURNS numeric[]
LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $$ SELECT ARRAY[100,500,1000,5000]::numeric[] $$;

-- NULL = may receive a CS-approved loan; otherwise the reason it may not.
CREATE OR REPLACE FUNCTION public.bix_support_loan_block(p_peer uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_cur uuid := p_peer; v_i int := 0;
BEGIN
  IF p_peer IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = p_peer) THEN RETURN 'not_found'; END IF;
  IF bix_growth_excluded(p_peer) THEN RETURN 'network'; END IF;
  WHILE v_cur IS NOT NULL AND v_i < 200 LOOP
    IF EXISTS (SELECT 1 FROM user_roles WHERE user_id = v_cur AND role::text = 'reviewer') THEN RETURN 'network'; END IF;
    SELECT referred_by INTO v_cur FROM referral_codes WHERE user_id = v_cur;
    v_i := v_i + 1;
  END LOOP;
  IF EXISTS (SELECT 1 FROM bix_clone_accounts WHERE user_id = p_peer)
     OR EXISTS (SELECT 1 FROM bix_support_operators WHERE user_id = p_peer)
     OR EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_peer AND role::text = 'admin') THEN RETURN 'account'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.bix_support_loan_block(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_support_loan_amounts() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_support_loan_state(p_peer uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_block text; l bix_leaders%ROWTYPE; v_pool numeric; v_used numeric; v_amounts jsonb; v_stake jsonb;
BEGIN
  IF NOT bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  v_block := bix_support_loan_block(p_peer);
  IF v_block IN ('network','not_found') THEN RETURN jsonb_build_object('eligible', false, 'reason', v_block); END IF;
  SELECT * INTO l FROM bix_leaders WHERE user_id = p_peer;
  SELECT COALESCE((value->>'poolUsd')::numeric,1000000) INTO v_pool FROM app_settings WHERE key='leader_pool';
  v_pool := COALESCE(v_pool,1000000);
  SELECT COALESCE(sum(virtual_usd),0) INTO v_used FROM bix_leaders WHERE status='approved';
  SELECT COALESCE(jsonb_agg(jsonb_build_object('usd', a.usd, 'available', pk.id IS NOT NULL AND v_used + a.usd <= v_pool) ORDER BY a.usd), '[]'::jsonb) INTO v_amounts
  FROM unnest(bix_support_loan_amounts()) a(usd)
  LEFT JOIN LATERAL (SELECT id FROM packages WHERE enabled AND NOT retired AND clone_of IS NULL AND price_usd = a.usd AND COALESCE((duration_apys->>'360')::numeric,0) > 0 ORDER BY id LIMIT 1) pk ON true;
  SELECT jsonb_build_object('usd', amount_usd, 'days', lock_days, 'at', activated_at) INTO v_stake
  FROM stakes WHERE user_id = p_peer AND funded_vusdt AND status = 'active' ORDER BY created_at DESC LIMIT 1;
  RETURN jsonb_build_object(
    'eligible', v_block IS NULL AND l.user_id IS NULL,
    'reason', COALESCE(v_block, CASE WHEN l.user_id IS NOT NULL THEN 'exists' END),
    'leader', CASE WHEN l.user_id IS NULL THEN NULL ELSE jsonb_build_object('status', l.status, 'usd', l.virtual_usd, 'kind', l.support_kind, 'at', COALESCE(l.reviewed_at, l.created_at)) END,
    'stake', v_stake, 'amounts', v_amounts);
END $$;
REVOKE ALL ON FUNCTION public.bix_support_loan_state(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.bix_support_loan_state(uuid) TO authenticated;

-- Owner 1 approves a loan from an official CS chat: the loan becomes an active 360-day stake at once; no wallet balance is created.
CREATE OR REPLACE FUNCTION public.bix_support_loan_grant(p_op uuid, p_peer uuid, p_usd numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_block text; p packages%ROWTYPE; v_apy numeric; v_pool numeric; v_used numeric; v_stake uuid; v_cfg text; v_body text;
BEGIN
  IF NOT bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM bix_support_operators WHERE user_id = p_op) THEN RAISE EXCEPTION 'Not an operator'; END IF;
  IF NOT EXISTS (SELECT 1 FROM bix_messages WHERE sender_id = p_peer AND recipient_id = p_op AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Member belum mengirim pesan ke CS ini'; END IF;
  IF p_usd IS NULL OR NOT (p_usd = ANY(bix_support_loan_amounts())) THEN RAISE EXCEPTION 'Nilai pinjaman tidak tersedia'; END IF;
  v_block := bix_support_loan_block(p_peer);
  IF v_block = 'network' THEN RAISE EXCEPTION 'Akun pinjaman hanya untuk jaringan Admin 1'; END IF;
  IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Akun ini tidak bisa menerima akun pinjaman'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bix_leader_pool'));
  IF EXISTS (SELECT 1 FROM bix_leaders WHERE user_id = p_peer) THEN RAISE EXCEPTION 'Member ini sudah memiliki akun pinjaman'; END IF;
  SELECT * INTO p FROM packages WHERE enabled AND NOT retired AND clone_of IS NULL AND price_usd = p_usd ORDER BY id LIMIT 1;
  v_apy := (p.duration_apys->>'360')::numeric;
  IF p.id IS NULL OR v_apy IS NULL OR v_apy <= 0 THEN RAISE EXCEPTION 'Paket staking 360 hari untuk nilai ini sedang ditutup'; END IF;
  SELECT COALESCE((value->>'poolUsd')::numeric,1000000) INTO v_pool FROM app_settings WHERE key='leader_pool';
  SELECT COALESCE(sum(virtual_usd),0) INTO v_used FROM bix_leaders WHERE status='approved';
  IF v_used + p_usd > COALESCE(v_pool,1000000) THEN RAISE EXCEPTION 'Kuota dana pinjaman tidak mencukupi'; END IF;
  SELECT x->>'id' INTO v_cfg FROM jsonb_array_elements(bix_loan_package_config()->'packages') x WHERE (x->>'usd')::numeric = p_usd LIMIT 1;
  INSERT INTO bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,scope,reviewed_at,support_kind,loan_package_id,created_by)
  VALUES (p_peer,'approved',p_usd,true,5,'global',now(),'loan',v_cfg,auth.uid());
  INSERT INTO stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,funded_vusdt,payment_mode)
  VALUES (p_peer,p.id,p_usd,v_apy,360,'active',now(),true,'usdt') RETURNING id INTO v_stake;
  v_body := format('Pengajuan akun pinjaman Anda sebesar $%s telah disetujui dan langsung aktif sebagai staking 360 hari. Tidak ada saldo yang dikirim ke wallet. Dalam 30 hari diperlukan omzet riil minimal $%s, dan profit paket ini terbuka setelah omzet tim mencapai $%s (5×). Pantau di menu Staking dan Profit.',
    to_char(p_usd,'FM999,999'), to_char(p_usd*0.1,'FM999,999'), to_char(p_usd*5,'FM999,999'));
  INSERT INTO bix_messages(sender_id,recipient_id,body,meta) VALUES (p_op,p_peer,v_body,jsonb_build_object('via','owner1_desk','loan_usd',p_usd,'stake_id',v_stake));
  UPDATE bix_messages SET read_at = now() WHERE sender_id = p_peer AND recipient_id = p_op AND read_at IS NULL;
  RETURN jsonb_build_object('stake_id',v_stake,'usd',p_usd,'target_usd',p_usd*5,'days',360,'package',p.id);
END $$;
REVOKE ALL ON FUNCTION public.bix_support_loan_grant(uuid,uuid,numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.bix_support_loan_grant(uuid,uuid,numeric) TO authenticated;

DO $$
DECLARE v_ok boolean := false; a numeric;
BEGIN
  BEGIN PERFORM public.bix_support_loan_grant(gen_random_uuid(), gen_random_uuid(), 100);
  EXCEPTION WHEN OTHERS THEN v_ok := SQLERRM = 'Owner 1 only'; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'self-check: grant must refuse callers who are not Owner 1'; END IF;
  FOREACH a IN ARRAY public.bix_support_loan_amounts() LOOP
    IF NOT EXISTS (SELECT 1 FROM public.packages WHERE enabled AND NOT retired AND clone_of IS NULL AND price_usd = a AND COALESCE((duration_apys->>'360')::numeric,0) > 0) THEN
      RAISE EXCEPTION 'self-check: no open 360-day package for %', a; END IF;
  END LOOP;
END $$;