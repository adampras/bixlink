CREATE TABLE public.bix_member_archive (
  user_id uuid PRIMARY KEY,
  archived_by uuid NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  note text,
  restored_at timestamptz,
  restored_by uuid
);
ALTER TABLE public.bix_member_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bix_member_archive FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_member_archived(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bix_member_archive a WHERE a.user_id = p_user AND a.restored_at IS NULL)
$$;
REVOKE ALL ON FUNCTION public.bix_member_archived(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bix_archived_me() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND public.bix_member_archived(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.bix_archived_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_archived_me() TO authenticated;

-- One funding classification for the member list and the archive rule.
CREATE FUNCTION public.bix_member_funding(p_ids uuid[])
RETURNS TABLE(member_id uuid, real_dep numeric, dep_count integer, last_dep timestamptz, loan_usd numeric, real_stake numeric, asst_stake numeric, kind text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH ids AS (SELECT DISTINCT unnest(p_ids) AS uid),
  d AS (
    SELECT w.user_id AS uid, COALESCE(w.net_usd, w.amount_usd) AS usd, w.created_at AS at FROM public.wallet_transactions w
      WHERE w.user_id = ANY(p_ids) AND w.type = 'deposit' AND w.status = 'approved' AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$'
    UNION ALL SELECT q.user_id, q.amount_usdt, q.decided_at FROM public.bix_qris_deposits q WHERE q.user_id = ANY(p_ids) AND q.status = 'approved'
    UNION ALL SELECT o.buyer_id, o.amount_bix, o.released_at FROM public.bix_p2p_fiat_orders o WHERE o.buyer_id = ANY(p_ids) AND o.asset = 'USDT' AND o.status = 'released'
  ),
  da AS (SELECT d.uid, SUM(d.usd) AS usd, COUNT(*)::integer AS n, MAX(d.at) AS last FROM d GROUP BY d.uid),
  sa AS (SELECT s.user_id AS uid, COALESCE(SUM(s.amount_usd) FILTER (WHERE NOT s.funded_vusdt), 0) AS r, COALESCE(SUM(s.amount_usd) FILTER (WHERE s.funded_vusdt), 0) AS a
         FROM public.stakes s WHERE s.user_id = ANY(p_ids) AND s.status = 'active' GROUP BY s.user_id),
  f AS (SELECT i.uid, COALESCE(da.usd, 0) AS real_dep, COALESCE(da.n, 0) AS dep_count, da.last AS last_dep,
          CASE WHEN l.status = 'approved' THEN COALESCE(l.virtual_usd, 0) ELSE 0 END AS loan_usd, COALESCE(sa.r, 0) AS real_stake, COALESCE(sa.a, 0) AS asst_stake
        FROM ids i LEFT JOIN da ON da.uid = i.uid LEFT JOIN sa ON sa.uid = i.uid LEFT JOIN public.bix_leaders l ON l.user_id = i.uid)
  SELECT f.uid, f.real_dep, f.dep_count, f.last_dep, f.loan_usd, f.real_stake, f.asst_stake,
    CASE WHEN (f.real_dep > 0 OR f.real_stake > 0) AND (f.loan_usd > 0 OR f.asst_stake > 0) THEN 'mixed'
         WHEN f.real_dep > 0 OR f.real_stake > 0 THEN 'real'
         WHEN f.loan_usd > 0 OR f.asst_stake > 0 THEN 'loan' ELSE 'none' END
  FROM f
$$;
REVOKE ALL ON FUNCTION public.bix_member_funding(uuid[]) FROM PUBLIC, anon, authenticated;

DROP FUNCTION public.bix_reviewer_members(text, integer);
CREATE FUNCTION public.bix_reviewer_members(p_q text DEFAULT NULL, p_limit integer DEFAULT 100, p_kind text DEFAULT 'all') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid[] := public.bix_admin_scope_ids(); q text := NULLIF(btrim(COALESCE(p_q, '')), '');
  k text := CASE WHEN p_kind IN ('real','loan','mixed','none','archived') THEN p_kind ELSE 'all' END; res jsonb;
BEGIN
  WITH f AS MATERIALIZED (
    SELECT m.*, (a.user_id IS NOT NULL) AS archived, a.archived_at, a.note AS archive_note
    FROM public.bix_member_funding(v) m LEFT JOIN public.bix_member_archive a ON a.user_id = m.member_id AND a.restored_at IS NULL)
  SELECT jsonb_build_object(
    'counts', (SELECT jsonb_build_object('all', COUNT(*) FILTER (WHERE NOT f.archived), 'real', COUNT(*) FILTER (WHERE NOT f.archived AND f.kind = 'real'),
        'loan', COUNT(*) FILTER (WHERE NOT f.archived AND f.kind = 'loan'), 'mixed', COUNT(*) FILTER (WHERE NOT f.archived AND f.kind = 'mixed'),
        'none', COUNT(*) FILTER (WHERE NOT f.archived AND f.kind = 'none'), 'archived', COUNT(*) FILTER (WHERE f.archived)) FROM f),
    'rows', COALESCE((SELECT jsonb_agg(s.x ORDER BY s.x->>'joinedAt' DESC NULLS LAST) FROM (
      SELECT jsonb_build_object('userId', p.user_id, 'username', p.username, 'fullName', p.full_name, 'whatsapp', p.whatsapp,
        'code', rc.code, 'joinedAt', rc.created_at, 'sponsorUsername', sp.username, 'sponsorCode', sc.code,
        'directCount', (SELECT COUNT(*) FROM public.referral_codes d WHERE d.referred_by = p.user_id),
        'realStakeUsd', f.real_stake, 'assistedStakeUsd', f.asst_stake,
        'realDepositUsd', f.real_dep, 'depositCount', f.dep_count, 'lastDepositAt', f.last_dep, 'loanUsd', f.loan_usd, 'kind', f.kind,
        'archived', f.archived, 'archivedAt', f.archived_at, 'archiveNote', f.archive_note,
        'leaderStatus', l.status, 'supportKind', l.support_kind, 'virtualUsd', COALESCE(l.virtual_usd, 0), 'ownerAccess', COALESCE(l.owner_access, 'normal')) AS x
      FROM f JOIN public.profiles p ON p.user_id = f.member_id
      LEFT JOIN public.referral_codes rc ON rc.user_id = p.user_id
      LEFT JOIN public.referral_codes sc ON sc.user_id = rc.referred_by
      LEFT JOIN public.profiles sp ON sp.user_id = rc.referred_by
      LEFT JOIN public.bix_leaders l ON l.user_id = p.user_id
      WHERE (CASE WHEN k = 'archived' THEN f.archived ELSE NOT f.archived AND (k = 'all' OR f.kind = k) END)
        AND (q IS NULL OR p.username ILIKE '%'||q||'%' OR p.full_name ILIKE '%'||q||'%' OR rc.code ILIKE '%'||q||'%' OR p.whatsapp ILIKE '%'||q||'%')
      ORDER BY rc.created_at DESC NULLS LAST LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 300)) s), '[]'::jsonb))
  INTO res;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.bix_reviewer_members(text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_reviewer_members(text, integer, text) TO authenticated;

CREATE FUNCTION public.bix_member_archive_set(p_user uuid, p_on boolean, p_note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid[] := public.bix_admin_scope_ids(); me uuid := auth.uid(); k text;
BEGIN
  IF p_user IS NULL OR p_on IS NULL THEN RAISE EXCEPTION 'Data tidak lengkap'; END IF;
  IF p_user = me OR NOT (p_user = ANY(v)) THEN RAISE EXCEPTION 'Member di luar jaringan yang Anda kelola'; END IF;
  IF p_user = public.bix_owner2_id() OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role <> 'member') THEN
    RAISE EXCEPTION 'Akun admin tidak dapat diarsipkan'; END IF;
  IF p_on THEN
    SELECT m.kind INTO k FROM public.bix_member_funding(ARRAY[p_user]) m;
    IF k IS DISTINCT FROM 'loan' THEN RAISE EXCEPTION 'Hanya akun pinjaman tanpa dana riil yang dapat diarsipkan'; END IF;
    INSERT INTO public.bix_member_archive(user_id, archived_by, note) VALUES (p_user, me, NULLIF(left(btrim(COALESCE(p_note, '')), 200), ''))
    ON CONFLICT (user_id) DO UPDATE SET archived_by = EXCLUDED.archived_by, archived_at = now(), note = EXCLUDED.note, restored_at = NULL, restored_by = NULL;
  ELSE
    UPDATE public.bix_member_archive SET restored_at = now(), restored_by = me WHERE user_id = p_user AND restored_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Member ini tidak ada di arsip'; END IF;
  END IF;
  RETURN jsonb_build_object('archived', p_on);
END $$;
REVOKE ALL ON FUNCTION public.bix_member_archive_set(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_member_archive_set(uuid, boolean, text) TO authenticated;

CREATE FUNCTION public.bix_archived_withdraw_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'withdraw' AND public.bix_member_archived(NEW.user_id) THEN RAISE EXCEPTION 'Akun ini dinonaktifkan oleh admin.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bix_archived_withdraw_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bix_archived_withdraw_guard BEFORE INSERT ON public.wallet_transactions FOR EACH ROW EXECUTE FUNCTION public.bix_archived_withdraw_guard();

CREATE FUNCTION public.bix_pending_deposit_alerts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me uuid := auth.uid(); v_owner boolean; v_ids uuid[] := '{}'::uuid[]; v_qris boolean;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  v_owner := public.bix_is_owner1();
  IF NOT v_owner THEN
    IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_me AND role = 'reviewer') THEN RAISE EXCEPTION 'Admin access required'; END IF;
    IF NOT public.bix_reviewer_can('wallet') THEN RETURN jsonb_build_object('allowed', false, 'owner', false, 'count', 0, 'items', '[]'::jsonb); END IF;
    SELECT COALESCE(array_agg(d), '{}'::uuid[]) INTO v_ids FROM public.bix_reviewer_downline(v_me) d;
  END IF;
  v_qris := public.bix_cap_control_role() IS NOT NULL;
  RETURN (
    WITH x AS (
      SELECT w.id, w.created_at, w.amount_usd, w.user_id, 'kripto'::text AS via FROM public.wallet_transactions w
        WHERE w.type = 'deposit' AND w.status = 'pending' AND (v_owner OR w.user_id = ANY(v_ids))
      UNION ALL
      SELECT q.id, COALESCE(q.proof_at, q.created_at), q.amount_usdt, q.user_id, 'qris'::text FROM public.bix_qris_deposits q
        WHERE v_qris AND q.status = 'pending')
    SELECT jsonb_build_object('allowed', true, 'owner', v_owner, 'count', (SELECT COUNT(*) FROM x),
      'items', COALESCE((SELECT jsonb_agg(to_jsonb(y) ORDER BY y.created_at DESC, y.id DESC) FROM (
        SELECT x.id, x.created_at, x.amount_usd, x.via, COALESCE(NULLIF(p.username, ''), r.code, 'Member') AS member
        FROM x LEFT JOIN public.profiles p ON p.user_id = x.user_id LEFT JOIN public.referral_codes r ON r.user_id = x.user_id
        ORDER BY x.created_at DESC, x.id DESC LIMIT 50) y), '[]'::jsonb)));
END $$;
REVOKE ALL ON FUNCTION public.bix_pending_deposit_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_pending_deposit_alerts() TO authenticated;

-- Rupiah withdrawal to a bank account: its own switch, closed at first; it reuses the existing withdrawal rules and hold.
ALTER TABLE public.bix_qris_control ADD COLUMN wd_open boolean NOT NULL DEFAULT false;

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
    'pending_usdt', COALESCE((SELECT SUM(amount_usdt) FROM public.bix_qris_deposits WHERE user_id = u AND status = 'pending'), 0),
    'rows', COALESCE((SELECT jsonb_agg(public.bix_qris_row(d) ORDER BY d.created_at DESC) FROM (SELECT * FROM public.bix_qris_deposits WHERE user_id = u AND status <> 'expired' ORDER BY created_at DESC LIMIT 6) d), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_admin_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_qris_control;
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  RETURN jsonb_build_object('open', c.open, 'min_idr', c.min_idr, 'max_idr', c.max_idr, 'wd_open', c.wd_open,
    'pending', (SELECT COUNT(*) FROM public.bix_qris_deposits WHERE status = 'pending'),
    'wd_pending', (SELECT COUNT(*) FROM public.wallet_transactions WHERE type = 'withdraw' AND status = 'pending' AND network = 'IDR-BANK'));
END $$;

CREATE FUNCTION public.bix_qris_admin_set_wd(p_open boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Nilai saklar tidak lengkap'; END IF;
  UPDATE public.bix_qris_control SET wd_open = p_open, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_qris_admin_state();
END $$;
REVOKE ALL ON FUNCTION public.bix_qris_admin_set_wd(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_qris_admin_set_wd(boolean) TO authenticated;

CREATE FUNCTION public.bix_idr_withdraw_request(p_amount numeric, p_bank text, p_account text, p_holder text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := auth.uid(); v_id uuid;
  b text := regexp_replace(btrim(COALESCE(p_bank, '')), '\s+', ' ', 'g'); a text := regexp_replace(COALESCE(p_account, ''), '[\s.-]', '', 'g');
  h text := regexp_replace(btrim(COALESCE(p_holder, '')), '\s+', ' ', 'g');
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT (COALESCE((SELECT wd_open FROM public.bix_qris_control WHERE id = 1), false) AND public.bix_growth_excluded(u)) THEN
    RAISE EXCEPTION 'WD rupiah sedang ditutup'; END IF;
  IF length(b) < 2 OR length(b) > 40 THEN RAISE EXCEPTION 'Isi nama bank atau e-wallet'; END IF;
  IF a !~ '^[0-9]{5,25}$' THEN RAISE EXCEPTION 'Nomor rekening hanya angka, 5 sampai 25 digit'; END IF;
  IF length(h) < 3 OR length(h) > 60 THEN RAISE EXCEPTION 'Isi nama pemilik rekening'; END IF;
  v_id := public.request_bix_withdraw(p_amount, format('%s · %s · a.n. %s', b, a, h));
  UPDATE public.wallet_transactions SET network = 'IDR-BANK' WHERE id = v_id AND user_id = u;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bix_idr_withdraw_request(numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_idr_withdraw_request(numeric, text, text, text) TO authenticated;