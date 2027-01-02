ALTER TABLE public.bix_qris_control
  ADD COLUMN merchant_name text,
  ADD COLUMN nmid text,
  ADD COLUMN qr_path text,
  ADD COLUMN bank_name text,
  ADD COLUMN bank_account text,
  ADD COLUMN bank_holder text;

CREATE FUNCTION public.bix_qris_pay() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('merchant', COALESCE(c.merchant_name, 'bixlink go'), 'nmid', COALESCE(c.nmid, CASE WHEN c.merchant_name IS NULL AND c.qr_path IS NULL THEN 'ID1026678669908' ELSE '' END),
    'qr_path', c.qr_path, 'bank_name', c.bank_name, 'bank_account', c.bank_account, 'bank_holder', c.bank_holder)
  FROM public.bix_qris_control c WHERE c.id = 1
$$;
REVOKE ALL ON FUNCTION public.bix_qris_pay() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_qris_pay() TO service_role;

CREATE OR REPLACE FUNCTION public.bix_qris_me() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid := auth.uid(); c public.bix_qris_control;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  UPDATE public.bix_qris_deposits SET status = 'expired' WHERE user_id = u AND status = 'awaiting_proof' AND created_at < now() - interval '30 minutes';
  RETURN jsonb_build_object(
    'eligible', public.bix_growth_excluded(u), 'open', public.bix_qris_open_for(u), 'min_idr', c.min_idr, 'max_idr', c.max_idr,
    'wd_open', COALESCE(c.wd_open, false) AND public.bix_growth_excluded(u),
    'pay', CASE WHEN public.bix_qris_open_for(u) THEN public.bix_qris_pay() END,
    'pending_usdt', COALESCE((SELECT SUM(amount_usdt) FROM public.bix_qris_deposits WHERE user_id = u AND status = 'pending'), 0),
    'rows', COALESCE((SELECT jsonb_agg(public.bix_qris_row(d) ORDER BY d.created_at DESC) FROM (SELECT * FROM public.bix_qris_deposits WHERE user_id = u AND status <> 'expired' ORDER BY created_at DESC LIMIT 6) d), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_admin_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_qris_control;
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  RETURN jsonb_build_object('open', c.open, 'min_idr', c.min_idr, 'max_idr', c.max_idr, 'wd_open', c.wd_open, 'pay', public.bix_qris_pay(),
    'pending', (SELECT COUNT(*) FROM public.bix_qris_deposits WHERE status = 'pending'),
    'wd_pending', (SELECT COUNT(*) FROM public.wallet_transactions WHERE type = 'withdraw' AND status = 'pending' AND network = 'IDR-BANK'));
END $$;

-- p_qr_path: NULL keeps the current image, 'default' returns to the built-in official QRIS, otherwise a server-uploaded path.
CREATE FUNCTION public.bix_qris_admin_set_pay(p_merchant text, p_nmid text, p_qr_path text, p_bank text, p_account text, p_holder text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m text := NULLIF(btrim(COALESCE(p_merchant, '')), ''); n text := NULLIF(btrim(COALESCE(p_nmid, '')), '');
  b text := NULLIF(btrim(COALESCE(p_bank, '')), ''); a text := NULLIF(regexp_replace(COALESCE(p_account, ''), '[\s-]', '', 'g'), ''); h text := NULLIF(btrim(COALESCE(p_holder, '')), '');
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF m IS NOT NULL AND (length(m) < 2 OR length(m) > 40) THEN RAISE EXCEPTION 'Nama merchant 2–40 karakter'; END IF;
  IF n IS NOT NULL AND n !~ '^[A-Za-z0-9]{6,30}$' THEN RAISE EXCEPTION 'NMID hanya huruf dan angka, 6–30 karakter'; END IF;
  IF p_qr_path IS NOT NULL AND p_qr_path <> 'default' AND p_qr_path !~ '^pay/[0-9a-f-]{36}\.(jpg|png|webp)$' THEN RAISE EXCEPTION 'Gambar QRIS tidak valid'; END IF;
  IF (b IS NULL) <> (a IS NULL) OR (b IS NULL) <> (h IS NULL) THEN RAISE EXCEPTION 'Isi nama bank, nomor rekening dan atas nama sekaligus, atau kosongkan ketiganya'; END IF;
  IF b IS NOT NULL AND (length(b) < 2 OR length(b) > 40 OR a !~ '^[0-9]{5,30}$' OR length(h) < 3 OR length(h) > 60) THEN RAISE EXCEPTION 'Data rekening bank tidak valid'; END IF;
  UPDATE public.bix_qris_control SET merchant_name = m, nmid = n,
    qr_path = CASE WHEN p_qr_path IS NULL THEN qr_path WHEN p_qr_path = 'default' THEN NULL ELSE p_qr_path END,
    bank_name = b, bank_account = a, bank_holder = h, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_qris_admin_state();
END $$;
REVOKE ALL ON FUNCTION public.bix_qris_admin_set_pay(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_qris_admin_set_pay(text, text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bix_reviewer_finance()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v uuid[] := public.bix_admin_scope_ids();
BEGIN
 RETURN (SELECT jsonb_build_object(
  'members', cardinality(v),
  'depositsApprovedUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='deposit' AND w.status='approved'),0),
  'depositsApprovedCount', COUNT(*) FILTER (WHERE w.type='deposit' AND w.status='approved'),
  'depositsPendingUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='deposit' AND w.status='pending'),0),
  'depositsPendingCount', COUNT(*) FILTER (WHERE w.type='deposit' AND w.status='pending'),
  'withdrawsApprovedUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='withdraw' AND w.status='approved'),0),
  'withdrawsApprovedCount', COUNT(*) FILTER (WHERE w.type='withdraw' AND w.status='approved'),
  'withdrawsPaidUsd', COALESCE(SUM(COALESCE(w.net_usd, w.amount_usd)) FILTER (WHERE w.type='withdraw' AND w.status='approved'),0),
  'withdrawsPendingUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='withdraw' AND w.status='pending'),0),
  'withdrawsPendingCount', COUNT(*) FILTER (WHERE w.type='withdraw' AND w.status='pending'),
  'withdrawsRejectedCount', COUNT(*) FILTER (WHERE w.type='withdraw' AND w.status='rejected'),
  'idrWithdrawsApprovedUsd', COALESCE(SUM(w.amount_usd) FILTER (WHERE w.type='withdraw' AND w.status='approved' AND w.network='IDR-BANK'),0),
  'qrisApprovedUsd', (SELECT COALESCE(SUM(d.amount_usdt),0) FROM public.bix_qris_deposits d WHERE d.status='approved' AND d.user_id=ANY(v)),
  'qrisApprovedCount', (SELECT COUNT(*) FROM public.bix_qris_deposits d WHERE d.status='approved' AND d.user_id=ANY(v)),
  'qrisPendingUsd', (SELECT COALESCE(SUM(d.amount_usdt),0) FROM public.bix_qris_deposits d WHERE d.status='pending' AND d.user_id=ANY(v)),
  'qrisPendingCount', (SELECT COUNT(*) FROM public.bix_qris_deposits d WHERE d.status='pending' AND d.user_id=ANY(v)),
  'stakeRealUsd', (SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.status='active' AND NOT s.funded_vusdt AND s.user_id=ANY(v)),
  'stakeAssistedUsd', (SELECT COALESCE(SUM(s.amount_usd),0) FROM public.stakes s WHERE s.status='active' AND s.funded_vusdt AND s.user_id=ANY(v)),
  'leaders', (SELECT COUNT(*) FROM public.bix_leaders l WHERE l.status='approved' AND l.user_id=ANY(v)))
  FROM public.wallet_transactions w WHERE w.user_id=ANY(v) AND w.type IN ('deposit','withdraw'));
END $function$;