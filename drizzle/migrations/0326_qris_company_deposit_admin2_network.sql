CREATE TABLE public.bix_qris_control (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  open boolean NOT NULL DEFAULT false,
  min_idr numeric NOT NULL DEFAULT 20000,
  max_idr numeric NOT NULL DEFAULT 20000000,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.bix_qris_control TO service_role;
ALTER TABLE public.bix_qris_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_qris_control(id) VALUES (1);

CREATE TABLE public.bix_qris_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_idr numeric NOT NULL CHECK (amount_idr > 0),
  rate_idr numeric NOT NULL CHECK (rate_idr > 0),
  amount_usdt numeric NOT NULL CHECK (amount_usdt > 0),
  status text NOT NULL DEFAULT 'awaiting_proof' CHECK (status IN ('awaiting_proof','pending','approved','rejected','expired')),
  proof_path text,
  reference text,
  ai_verdict text CHECK (ai_verdict IN ('match','check','duplicate')),
  ai_data jsonb,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  proof_at timestamptz,
  decided_at timestamptz,
  decided_by uuid
);
CREATE INDEX bix_qris_deposits_user_idx ON public.bix_qris_deposits (user_id, created_at DESC);
CREATE INDEX bix_qris_deposits_status_idx ON public.bix_qris_deposits (status, created_at);
CREATE INDEX bix_qris_deposits_ref_idx ON public.bix_qris_deposits (reference) WHERE reference IS NOT NULL;
GRANT SELECT ON public.bix_qris_deposits TO authenticated;
GRANT ALL ON public.bix_qris_deposits TO service_role;
ALTER TABLE public.bix_qris_deposits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "qris deposits own read" ON public.bix_qris_deposits FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE POLICY "qris proofs own upload" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'bix-qris-proofs' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY "qris proofs own read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'bix-qris-proofs' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- Approved QRIS deposits are fiat-bought USDT: every balance and real-funding path already reads this one function.
CREATE OR REPLACE FUNCTION public.bix_fiat_usdt_in(p_user uuid, p_before timestamptz)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders
           WHERE buyer_id = p_user AND asset = 'USDT' AND status = 'released' AND (p_before IS NULL OR released_at <= p_before)), 0)
       + COALESCE((SELECT SUM(amount_usdt) FROM public.bix_qris_deposits
           WHERE user_id = p_user AND status = 'approved' AND (p_before IS NULL OR decided_at <= p_before)), 0)
$$;

CREATE OR REPLACE FUNCTION public.bix_qris_open_for(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user IS NOT NULL AND COALESCE((SELECT open FROM public.bix_qris_control WHERE id = 1), false) AND public.bix_growth_excluded(p_user)
$$;

CREATE OR REPLACE FUNCTION public.bix_qris_row(r public.bix_qris_deposits)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('id', r.id, 'amount_idr', r.amount_idr, 'rate_idr', r.rate_idr, 'amount_usdt', r.amount_usdt, 'status', r.status,
    'ai_verdict', r.ai_verdict, 'reference', r.reference, 'note', r.note, 'created_at', r.created_at, 'proof_at', r.proof_at, 'decided_at', r.decided_at)
$$;

CREATE OR REPLACE FUNCTION public.bix_qris_me()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid := auth.uid(); c public.bix_qris_control;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  UPDATE public.bix_qris_deposits SET status = 'expired' WHERE user_id = u AND status = 'awaiting_proof' AND created_at < now() - interval '30 minutes';
  RETURN jsonb_build_object(
    'eligible', public.bix_growth_excluded(u), 'open', public.bix_qris_open_for(u), 'min_idr', c.min_idr, 'max_idr', c.max_idr,
    'pending_usdt', COALESCE((SELECT SUM(amount_usdt) FROM public.bix_qris_deposits WHERE user_id = u AND status = 'pending'), 0),
    'rows', COALESCE((SELECT jsonb_agg(public.bix_qris_row(d) ORDER BY d.created_at DESC) FROM (SELECT * FROM public.bix_qris_deposits WHERE user_id = u AND status <> 'expired' ORDER BY created_at DESC LIMIT 6) d), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_create(p_user uuid, p_idr numeric, p_rate numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_qris_control; v_usdt numeric; r public.bix_qris_deposits;
BEGIN
  IF NOT public.bix_qris_open_for(p_user) THEN RAISE EXCEPTION 'Deposit QRIS sedang ditutup untuk akun Anda'; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  IF p_idr IS NULL OR p_idr <> trunc(p_idr) OR p_idr < c.min_idr OR p_idr > c.max_idr THEN RAISE EXCEPTION 'Nominal harus antara Rp% dan Rp%', to_char(c.min_idr, 'FM999G999G999'), to_char(c.max_idr, 'FM999G999G999'); END IF;
  IF p_rate IS NULL OR p_rate < 10000 OR p_rate > 30000 THEN RAISE EXCEPTION 'Kurs tidak tersedia, coba lagi sebentar'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('qris:' || p_user::text));
  UPDATE public.bix_qris_deposits SET status = 'expired' WHERE user_id = p_user AND status = 'awaiting_proof';
  IF (SELECT COUNT(*) FROM public.bix_qris_deposits WHERE user_id = p_user AND status = 'pending') >= 3 THEN RAISE EXCEPTION 'Masih ada 3 deposit QRIS yang menunggu verifikasi'; END IF;
  v_usdt := floor(p_idr / p_rate * 100) / 100;
  IF v_usdt < 1 THEN RAISE EXCEPTION 'Nominal terlalu kecil'; END IF;
  INSERT INTO public.bix_qris_deposits(user_id, amount_idr, rate_idr, amount_usdt) VALUES (p_user, p_idr, p_rate, v_usdt) RETURNING * INTO r;
  RETURN public.bix_qris_row(r);
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_attach(p_user uuid, p_id uuid, p_path text, p_verdict text, p_ai jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.bix_qris_deposits; v_ref text; v_verdict text := CASE WHEN p_verdict = 'match' THEN 'match' ELSE 'check' END; v_amt text := COALESCE(p_ai, '{}'::jsonb) ->> 'amount_idr';
BEGIN
  SELECT * INTO r FROM public.bix_qris_deposits WHERE id = p_id AND user_id = p_user AND status = 'awaiting_proof' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit QRIS tidak ditemukan atau sudah diproses'; END IF;
  IF r.created_at < now() - interval '30 minutes' THEN RAISE EXCEPTION 'Deposit QRIS ini sudah kedaluwarsa. Buat yang baru.'; END IF;
  IF p_path IS NULL OR split_part(p_path, '/', 1) <> p_user::text THEN RAISE EXCEPTION 'Bukti transfer tidak valid'; END IF;
  v_ref := NULLIF(regexp_replace(upper(COALESCE(COALESCE(p_ai, '{}'::jsonb) ->> 'reference', '')), '[^A-Z0-9]', '', 'g'), '');
  IF v_ref IS NOT NULL AND length(v_ref) < 6 THEN v_ref := NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('qrisref:' || COALESCE(v_ref, p_id::text)));
  IF v_ref IS NOT NULL AND EXISTS (SELECT 1 FROM public.bix_qris_deposits WHERE reference = v_ref AND id <> p_id AND status IN ('pending','approved')) THEN v_verdict := 'duplicate';
  ELSIF v_verdict = 'match' AND (v_ref IS NULL OR v_amt IS NULL OR v_amt !~ '^[0-9]+(\.[0-9]+)?$' OR v_amt::numeric <> r.amount_idr) THEN v_verdict := 'check';
  END IF;
  UPDATE public.bix_qris_deposits SET status = 'pending', proof_path = p_path, proof_at = now(), reference = v_ref, ai_verdict = v_verdict, ai_data = p_ai WHERE id = p_id RETURNING * INTO r;
  RETURN public.bix_qris_row(r);
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_cancel(p_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.bix_qris_deposits SET status = 'expired' WHERE id = p_id AND user_id = auth.uid() AND status = 'awaiting_proof'
$$;

CREATE OR REPLACE FUNCTION public.bix_qris_admin_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.bix_qris_control;
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bix_qris_control WHERE id = 1;
  RETURN jsonb_build_object('open', c.open, 'min_idr', c.min_idr, 'max_idr', c.max_idr,
    'pending', (SELECT COUNT(*) FROM public.bix_qris_deposits WHERE status = 'pending'));
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_admin_set(p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF p_open IS NULL THEN RAISE EXCEPTION 'Nilai saklar tidak lengkap'; END IF;
  UPDATE public.bix_qris_control SET open = p_open, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public.bix_qris_admin_state();
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_queue(p_status text DEFAULT 'pending')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(public.bix_qris_row(d) || jsonb_build_object('proof_path', d.proof_path, 'ai_data', d.ai_data,
      'username', (SELECT username FROM public.profiles p WHERE p.user_id = d.user_id),
      'code', (SELECT code FROM public.referral_codes rc WHERE rc.user_id = d.user_id)) ORDER BY d.created_at DESC)
    FROM (SELECT * FROM public.bix_qris_deposits WHERE status = CASE WHEN p_status IN ('pending','approved','rejected') THEN p_status ELSE 'pending' END ORDER BY created_at DESC LIMIT 50) d), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.bix_qris_decide(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.bix_qris_deposits;
BEGIN
  IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'Keputusan tidak lengkap'; END IF;
  SELECT * INTO r FROM public.bix_qris_deposits WHERE id = p_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit QRIS tidak ditemukan atau sudah diputuskan'; END IF;
  IF r.user_id = auth.uid() THEN RAISE EXCEPTION 'Deposit milik sendiri tidak bisa diputuskan sendiri'; END IF;
  IF p_approve AND NOT public.bix_growth_excluded(r.user_id) THEN RAISE EXCEPTION 'Akun ini tidak lagi berada di jaringan yang memakai deposit QRIS'; END IF;
  UPDATE public.bix_qris_deposits SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, decided_at = now(), decided_by = auth.uid(), note = NULLIF(left(trim(COALESCE(p_note, '')), 200), '') WHERE id = p_id RETURNING * INTO r;
  RETURN public.bix_qris_row(r);
END $$;

REVOKE ALL ON FUNCTION public.bix_qris_open_for(uuid), public.bix_qris_row(public.bix_qris_deposits), public.bix_qris_me(), public.bix_qris_create(uuid, numeric, numeric), public.bix_qris_attach(uuid, uuid, text, text, jsonb), public.bix_qris_cancel(uuid), public.bix_qris_admin_state(), public.bix_qris_admin_set(boolean), public.bix_qris_queue(text), public.bix_qris_decide(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_qris_me(), public.bix_qris_cancel(uuid), public.bix_qris_admin_state(), public.bix_qris_admin_set(boolean), public.bix_qris_queue(text), public.bix_qris_decide(uuid, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_qris_open_for(uuid), public.bix_qris_row(public.bix_qris_deposits), public.bix_qris_create(uuid, numeric, numeric), public.bix_qris_attach(uuid, uuid, text, text, jsonb) TO service_role;

DO $$
DECLARE u uuid; b0 numeric; r jsonb; r2 jsonb; msg text;
BEGIN
  SELECT t.user_id INTO u FROM (SELECT DISTINCT user_id FROM public.wallet_transactions WHERE type = 'deposit' AND status = 'approved' ORDER BY user_id LIMIT 400) t
   WHERE public.bix_growth_excluded(t.user_id) AND public.bix_wallet_balance_internal(t.user_id) >= 1 LIMIT 1;
  IF u IS NULL THEN RAISE NOTICE 'qris selftest skipped'; RETURN; END IF;
  BEGIN
    b0 := public.bix_wallet_balance_internal(u);
    BEGIN r := public.bix_qris_create(u, 160000, 16000); RAISE EXCEPTION 'T:closed switch must block'; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT; IF msg LIKE 'T:%' THEN RAISE EXCEPTION '%', msg; END IF; END;
    UPDATE public.bix_qris_control SET open = true WHERE id = 1;
    r := public.bix_qris_create(u, 160000, 16000);
    IF (r ->> 'amount_usdt')::numeric <> 10 THEN RAISE EXCEPTION 'T:quote %', r; END IF;
    r := public.bix_qris_attach(u, (r ->> 'id')::uuid, u::text || '/a.jpg', 'match', '{"amount_idr":160000,"reference":"ab-12345"}');
    IF r ->> 'status' <> 'pending' OR r ->> 'ai_verdict' <> 'match' THEN RAISE EXCEPTION 'T:attach %', r; END IF;
    IF public.bix_wallet_balance_internal(u) <> b0 THEN RAISE EXCEPTION 'T:pending must not credit'; END IF;
    r2 := public.bix_qris_create(u, 160000, 16000);
    r2 := public.bix_qris_attach(u, (r2 ->> 'id')::uuid, u::text || '/b.jpg', 'match', '{"amount_idr":160000,"reference":"AB12345"}');
    IF r2 ->> 'ai_verdict' <> 'duplicate' THEN RAISE EXCEPTION 'T:reused reference must be duplicate %', r2; END IF;
    r2 := public.bix_qris_create(u, 160000, 16000);
    r2 := public.bix_qris_attach(u, (r2 ->> 'id')::uuid, u::text || '/c.jpg', 'match', '{"amount_idr":150000,"reference":"ZZ99887"}');
    IF r2 ->> 'ai_verdict' <> 'check' THEN RAISE EXCEPTION 'T:wrong amount must need a check %', r2; END IF;
    UPDATE public.bix_qris_deposits SET status = 'rejected', decided_at = now() WHERE id = (r2 ->> 'id')::uuid;
    IF public.bix_wallet_balance_internal(u) <> b0 THEN RAISE EXCEPTION 'T:rejected must not credit'; END IF;
    UPDATE public.bix_qris_deposits SET status = 'approved', decided_at = now() WHERE id = (r ->> 'id')::uuid;
    IF public.bix_wallet_balance_internal(u) <> b0 + 10 THEN RAISE EXCEPTION 'T:approved must credit exactly 10, got %', public.bix_wallet_balance_internal(u) - b0; END IF;
    RAISE EXCEPTION 'T:ok';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    IF msg <> 'T:ok' THEN RAISE EXCEPTION 'qris selftest failed: %', msg; END IF;
  END;
END $$;