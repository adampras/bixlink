CREATE OR REPLACE FUNCTION public.bix_usdt_member_send(p_code text, p_amount numeric, p_bucket text, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_enabled boolean; v_to uuid; v_to_code text; v_from_code text; v_q jsonb; v_id uuid; v_real numeric := 0; v_amt numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_bucket NOT IN ('profit','deposit') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  -- Owner decision 2026-12-20: staking-profit USDT no longer travels along the sponsor line; members withdraw it themselves.
  IF p_bucket = 'profit' THEN RAISE EXCEPTION 'Transfer USDT profit staking antar anggota sudah ditutup. Tarik profit ke dompet Anda sendiri.'; END IF;
  SELECT COALESCE((value->>'enabled')::boolean, false) INTO v_enabled FROM public.app_settings WHERE key = 'usdt_transfer';
  IF NOT COALESCE(v_enabled, false) THEN RAISE EXCEPTION 'USDT transfer is currently closed by Admin 1'; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount < 1 THEN RAISE EXCEPTION 'Minimum transfer is 1 USDT'; END IF;
  IF p_amount > 100000 THEN RAISE EXCEPTION 'Amount too large'; END IF;
  IF public.bix_lock_exempt_reason(auth.uid()) IS NULL AND EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = auth.uid() AND owner_access = 'closed') THEN
    RAISE EXCEPTION 'Akun bersponsor ini sedang DITUTUP oleh Owner 1.'; END IF;
  SELECT user_id, code INTO v_to, v_to_code FROM public.referral_codes WHERE code = upper(trim(p_code));
  IF v_to IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
  IF v_to = auth.uid() THEN RAISE EXCEPTION 'You cannot transfer to yourself'; END IF;
  SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id = auth.uid();
  IF v_from_code IS NULL THEN RAISE EXCEPTION 'Your member code is not ready yet'; END IF;
  -- Same lock order as staking, so a stake and a transfer cannot both spend the same real deposit.
  PERFORM pg_advisory_xact_lock(hashtext('vusdt'||auth.uid()::text));
  PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
  v_q := public.bix_usdt_transfer_quota(auth.uid());
  IF COALESCE((v_q->>p_bucket)::numeric, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient deposit USDT available to transfer (% USDT)', COALESCE(v_q->>p_bucket, '0'); END IF;
  v_amt := round(p_amount, 2);
  -- Only the share backed by the sender's on-chain deposit travels as real. An unused loan package and clones pass on nothing;
  -- Admin 1 and accounts Owner 1 opened are exempt from the locks, so their Deposit transfers travel as real in full.
  IF public.bix_lock_exempt_reason(auth.uid()) IN ('owner1','owner_open') THEN v_real := v_amt;
  ELSE v_real := LEAST(v_amt, trunc(GREATEST(COALESCE(public.bix_verified_stake_funds(auth.uid()), 0), 0), 2));
  END IF;
  INSERT INTO public.bix_usdt_member_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_usd, bucket, note, real_usd)
    VALUES (auth.uid(), v_to, v_from_code, v_to_code, v_amt, p_bucket, NULLIF(left(trim(COALESCE(p_note, '')), 120), ''), v_real)
    RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

-- Where each recorded bonus on /profit came from, grouped per member. Own rows only; same audience as the boxes.
CREATE OR REPLACE FUNCTION public.bix_profit_box_sources(p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_user uuid := auth.uid(); v_rows jsonb := '[]'::jsonb; v_members integer := 0; v_levels jsonb := '[]'::jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_kind NOT IN ('sponsor','matching','wd','vip') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  IF NOT public.bix_profit_boxes_visible(v_user) THEN RETURN jsonb_build_object('rows', v_rows, 'members', 0, 'levels', v_levels); END IF;
  IF p_kind IN ('sponsor','matching') THEN
    WITH g AS (
      SELECT b.member_id, MAX(b.level) AS level, COUNT(*) AS n, SUM(b.usdt_amount) AS usdt, SUM(b.bix_amount) AS bix,
             SUM(b.total_usd) AS usd, SUM(b.base_usd) AS base, MAX(b.created_at) AS last_at
        FROM public.bix_usdt_network_bonuses b
       WHERE b.user_id = v_user AND b.kind = CASE WHEN p_kind = 'sponsor' THEN 'direct' ELSE 'matching' END
       GROUP BY b.member_id),
    top AS (SELECT * FROM g ORDER BY usd DESC, member_id LIMIT 100)
    SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('code', r.code, 'name', COALESCE(NULLIF(p.username, ''), r.code, 'Member'),
               'level', t.level, 'n', t.n, 'usdt', round(t.usdt, 4), 'bix', round(t.bix, 4), 'usd', round(t.usd, 4),
               'base', round(t.base, 2), 'last_at', t.last_at) ORDER BY t.usd DESC, t.member_id)
             FROM top t LEFT JOIN public.referral_codes r ON r.user_id = t.member_id LEFT JOIN public.profiles p ON p.user_id = t.member_id), '[]'::jsonb),
           (SELECT COUNT(*) FROM g)
      INTO v_rows, v_members;
    IF p_kind = 'matching' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('level', l.level, 'members', l.members, 'usd', round(l.usd, 4)) ORDER BY l.level), '[]'::jsonb) INTO v_levels
        FROM (SELECT b.level, COUNT(DISTINCT b.member_id) AS members, SUM(b.total_usd) AS usd FROM public.bix_usdt_network_bonuses b
               WHERE b.user_id = v_user AND b.kind = 'matching' GROUP BY b.level) l;
    END IF;
  ELSIF p_kind = 'wd' THEN
    WITH g AS (
      SELECT w.member_id, COUNT(*) AS n, SUM(w.usdt_amount) AS usdt, SUM(w.base_usd) AS base, MAX(w.created_at) AS last_at
        FROM public.bix_wd_matching w WHERE w.upline_id = v_user GROUP BY w.member_id),
    top AS (SELECT * FROM g ORDER BY usdt DESC, member_id LIMIT 100)
    SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('code', r.code, 'name', COALESCE(NULLIF(p.username, ''), r.code, 'Member'),
               'level', 0, 'n', t.n, 'usdt', round(t.usdt, 4), 'bix', 0, 'usd', round(t.usdt, 4), 'base', round(t.base, 2), 'last_at', t.last_at)
               ORDER BY t.usdt DESC, t.member_id)
             FROM top t LEFT JOIN public.referral_codes r ON r.user_id = t.member_id LEFT JOIN public.profiles p ON p.user_id = t.member_id), '[]'::jsonb),
           (SELECT COUNT(*) FROM g)
      INTO v_rows, v_members;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object('code', 'VIP ' || v.level, 'name', 'VIP ' || v.level, 'level', v.level, 'n', 1, 'usdt', 0,
             'bix', round(v.amount_bix, 4), 'usd', 0, 'base', round(v.target_usd, 2), 'last_at', COALESCE(v.reviewed_at, v.created_at)) ORDER BY v.level), '[]'::jsonb),
           COUNT(*)
      INTO v_rows, v_members
      FROM public.bix_vip_rewards v WHERE v.user_id = v_user AND v.status = 'approved' AND v.revoked_at IS NULL;
  END IF;
  RETURN jsonb_build_object('rows', v_rows, 'members', v_members, 'levels', v_levels);
END $function$;

REVOKE ALL ON FUNCTION public.bix_profit_box_sources(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_profit_box_sources(text) TO authenticated, service_role;

-- Self-check: the profit bucket is refused for a real member, and the sponsor sources add up to the sponsor box.
DO $t$
DECLARE v_u uuid; v_to text; v_src jsonb; v_box jsonb; v_sum numeric; v_ok boolean := false;
BEGIN
  SELECT b.user_id INTO v_u FROM public.bix_usdt_network_bonuses b
   WHERE b.kind = 'direct' AND public.bix_profit_boxes_visible(b.user_id) GROUP BY b.user_id ORDER BY COUNT(*) DESC LIMIT 1;
  IF v_u IS NULL THEN RETURN; END IF;
  SELECT code INTO v_to FROM public.referral_codes WHERE user_id <> v_u LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_u::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v_u THEN RAISE EXCEPTION 'FAIL: self-check could not act as a member'; END IF;
  BEGIN
    PERFORM public.bix_usdt_member_send(v_to, 1, 'profit', 'self-check');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'Transfer USDT profit staking antar anggota sudah ditutup%' THEN v_ok := true; ELSE RAISE; END IF;
  END;
  IF NOT v_ok THEN RAISE EXCEPTION 'FAIL: a staking-profit transfer was accepted'; END IF;
  v_src := public.bix_profit_box_sources('sponsor');
  v_box := public.bix_profit_boxes();
  SELECT COALESCE(SUM((x->>'usd')::numeric), 0) INTO v_sum FROM jsonb_array_elements(v_src->'rows') x;
  IF (v_src->>'members')::int <= 100 AND abs(v_sum - (v_box->'sponsor'->>'usd')::numeric) > 0.01 THEN
    RAISE EXCEPTION 'FAIL: sponsor sources % do not add up to the sponsor box %', v_sum, v_box->'sponsor'->>'usd'; END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
END $t$;