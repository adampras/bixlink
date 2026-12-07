CREATE TABLE public.bix_group_packets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL,
  message_id uuid,
  sender_id uuid NOT NULL,
  total_bix numeric NOT NULL CHECK (total_bix > 0),
  shares numeric[] NOT NULL,
  mode text NOT NULL CHECK (mode IN ('equal','lucky')),
  note text,
  claimed_count integer NOT NULL DEFAULT 0,
  claimed_bix numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX bix_group_packets_sender_idx ON public.bix_group_packets (sender_id);
CREATE INDEX bix_group_packets_group_idx ON public.bix_group_packets (group_id, created_at DESC);
GRANT ALL ON public.bix_group_packets TO service_role;
ALTER TABLE public.bix_group_packets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner 1 reviews packets" ON public.bix_group_packets FOR SELECT TO authenticated USING (public.bix_is_owner1());

CREATE TABLE public.bix_group_packet_claims (
  packet_id uuid NOT NULL REFERENCES public.bix_group_packets(id),
  user_id uuid NOT NULL,
  amount_bix numeric NOT NULL CHECK (amount_bix > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (packet_id, user_id)
);
CREATE INDEX bix_group_packet_claims_user_idx ON public.bix_group_packet_claims (user_id);
GRANT SELECT ON public.bix_group_packet_claims TO authenticated;
GRANT ALL ON public.bix_group_packet_claims TO service_role;
ALTER TABLE public.bix_group_packet_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own packet claims" ON public.bix_group_packet_claims FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Derived BIX movement: the sender's packet is held in full while open, and only the claimed part once it is finished or expired.
CREATE OR REPLACE FUNCTION public.bix_packet_bix_delta(p_user uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(amount_bix) FROM public.bix_group_packet_claims WHERE user_id = p_user), 0)
       - COALESCE((SELECT SUM(CASE WHEN expires_at <= now() OR claimed_count >= cardinality(shares) THEN claimed_bix ELSE total_bix END)
                   FROM public.bix_group_packets WHERE sender_id = p_user), 0)
$$;
REVOKE EXECUTE ON FUNCTION public.bix_packet_bix_delta(uuid) FROM PUBLIC, anon, authenticated;

DO $$ DECLARE d text; BEGIN
  SELECT pg_get_functiondef('public.bix_asset_balances(uuid)'::regprocedure) INTO d;
  IF position('bix_packet_bix_delta' in d) = 0 THEN
    d := replace(d, '+public.bix_bixgo_bix_delta(p_user)', '+public.bix_bixgo_bix_delta(p_user)' || chr(10) || '+public.bix_packet_bix_delta(p_user)');
    IF position('bix_packet_bix_delta' in d) = 0 THEN RAISE EXCEPTION 'bix_asset_balances anchor missing'; END IF;
    EXECUTE d;
  END IF;
  SELECT pg_get_functiondef('public.bix_group_msg_guard()'::regprocedure) INTO d;
  IF position('bix.packet_msg' in d) = 0 THEN
    d := replace(d, $a$IF NEW.kind NOT IN ('text','image','voice') THEN RAISE EXCEPTION 'Jenis pesan tidak valid'; END IF;$a$,
      $b$IF NOT (NEW.kind IN ('text','image','voice') OR (NEW.kind = 'packet' AND current_setting('bix.packet_msg', true) = '1')) THEN RAISE EXCEPTION 'Jenis pesan tidak valid'; END IF;$b$);
    IF position('bix.packet_msg' in d) = 0 THEN RAISE EXCEPTION 'bix_group_msg_guard anchor missing'; END IF;
    EXECUTE d;
  END IF;
END $$;

-- Splits a total into shares of at least 0.01 BIX that add up exactly to the total.
CREATE OR REPLACE FUNCTION public.bix_packet_split(p_total numeric, p_count integer, p_mode text) RETURNS numeric[]
LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $$
DECLARE out numeric[] := '{}'; rest numeric := p_total; a numeric; i integer;
BEGIN
  FOR i IN 1..p_count - 1 LOOP
    IF p_mode = 'lucky' THEN
      a := round((random() * 2 * rest / (p_count - i + 1))::numeric, 4);
    ELSE
      a := trunc(p_total / p_count, 4);
    END IF;
    a := LEAST(GREATEST(a, 0.01), rest - 0.01 * (p_count - i));
    out := out || a; rest := rest - a;
  END LOOP;
  RETURN out || rest;
END $$;
REVOKE EXECUTE ON FUNCTION public.bix_packet_split(numeric, integer, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_packet_send(p_group uuid, p_total numeric, p_count integer, p_mode text, p_note text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); v_total numeric := round(COALESCE(p_total, 0), 4); v_bal numeric; v_msg uuid; v_id uuid;
  v_note text := NULLIF(left(trim(COALESCE(p_note, '')), 80), ''); g record;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT COALESCE((SELECT (value ->> 'enabled')::boolean FROM public.app_settings WHERE key = 'bix_pay'), false) THEN
    RAISE EXCEPTION 'Angpao BIX belum dibuka — BIX PAY sedang ditutup.'; END IF;
  SELECT id, owner_id, admins_only INTO g FROM public.bix_groups WHERE id = p_group;
  IF g.id IS NULL OR NOT public.bix_group_is_member(p_group) THEN RAISE EXCEPTION 'Anda bukan anggota grup ini'; END IF;
  IF g.admins_only AND NOT public.bix_group_can_manage(p_group) THEN RAISE EXCEPTION 'Hanya Host & Admin yang dapat mengirim di grup ini'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = me) THEN RAISE EXCEPTION 'Akun ini tidak dapat mengirim Angpao'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('equal','lucky') THEN RAISE EXCEPTION 'Mode pembagian tidak valid'; END IF;
  IF p_count IS NULL OR p_count < 1 OR p_count > 100 THEN RAISE EXCEPTION 'Jumlah penerima 1 sampai 100 orang'; END IF;
  IF v_total > 10000 THEN RAISE EXCEPTION 'Maksimal 10.000 BIX per Angpao'; END IF;
  IF v_total < 0.01 * p_count THEN RAISE EXCEPTION 'Minimal 0,01 BIX untuk setiap penerima'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(me::text));
  PERFORM public.bix_assert_bix_unlocked(me, v_total);
  SELECT bix_balance INTO v_bal FROM public.bix_asset_balances(me);
  IF COALESCE(v_bal, 0) < v_total THEN RAISE EXCEPTION 'Saldo BIX tidak cukup'; END IF;
  PERFORM set_config('bix.packet_msg', '1', true);
  INSERT INTO public.bix_group_messages (group_id, sender_id, body, kind)
  VALUES (p_group, me, '🧧 Angpao BIX' || COALESCE(' · ' || v_note, ''), 'packet') RETURNING id INTO v_msg;
  PERFORM set_config('bix.packet_msg', '', true);
  INSERT INTO public.bix_group_packets (group_id, message_id, sender_id, total_bix, shares, mode, note, expires_at)
  VALUES (p_group, v_msg, me, v_total, public.bix_packet_split(v_total, p_count, p_mode), p_mode, v_note, now() + interval '24 hours')
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.bix_group_packet_claim(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); k public.bix_group_packets; v_amt numeric;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO k FROM public.bix_group_packets WHERE id = p_id FOR UPDATE;
  IF k.id IS NULL THEN RAISE EXCEPTION 'Angpao tidak ditemukan'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bix_group_members WHERE group_id = k.group_id AND user_id = me AND joined_at <= k.created_at) THEN
    RAISE EXCEPTION 'Angpao ini hanya untuk anggota yang sudah bergabung saat dikirim'; END IF;
  IF k.sender_id = me THEN RAISE EXCEPTION 'Angpao ini kiriman Anda sendiri'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = me) THEN RAISE EXCEPTION 'Akun ini tidak dapat mengambil Angpao'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_group_packet_claims WHERE packet_id = p_id AND user_id = me) THEN RAISE EXCEPTION 'Anda sudah mengambil Angpao ini'; END IF;
  IF k.expires_at <= now() THEN RAISE EXCEPTION 'Angpao sudah kedaluwarsa'; END IF;
  IF k.claimed_count >= cardinality(k.shares) THEN RAISE EXCEPTION 'Angpao sudah habis'; END IF;
  v_amt := k.shares[k.claimed_count + 1];
  INSERT INTO public.bix_group_packet_claims (packet_id, user_id, amount_bix) VALUES (p_id, me, v_amt);
  UPDATE public.bix_group_packets SET claimed_count = claimed_count + 1, claimed_bix = claimed_bix + v_amt WHERE id = p_id;
  RETURN jsonb_build_object('amount', v_amt);
END $$;

-- Member view of the group's recent packets; unclaimed share sizes are never exposed.
CREATE OR REPLACE FUNCTION public.bix_group_packets_state(p_group uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN NOT public.bix_group_is_member(p_group) THEN '[]'::jsonb ELSE COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', k.id, 'message_id', k.message_id, 'sender_id', k.sender_id, 'total', k.total_bix, 'count', cardinality(k.shares),
      'mode', k.mode, 'note', k.note, 'claimed', k.claimed_count, 'claimed_bix', k.claimed_bix, 'expires_at', k.expires_at,
      'open', k.expires_at > now() AND k.claimed_count < cardinality(k.shares),
      'mine', (SELECT c.amount_bix FROM public.bix_group_packet_claims c WHERE c.packet_id = k.id AND c.user_id = auth.uid()),
      'claims', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', COALESCE(NULLIF(p.username, ''), NULLIF(p.full_name, ''), 'Member'), 'amount', c.amount_bix, 'at', c.created_at) ORDER BY c.created_at)
                 FROM public.bix_group_packet_claims c LEFT JOIN public.profiles p ON p.user_id = c.user_id WHERE c.packet_id = k.id), '[]'::jsonb)))
    FROM (SELECT * FROM public.bix_group_packets WHERE group_id = p_group ORDER BY created_at DESC LIMIT 30) k), '[]'::jsonb) END
$$;

REVOKE EXECUTE ON FUNCTION public.bix_group_packet_send(uuid, numeric, integer, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bix_group_packet_claim(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bix_group_packets_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_packet_send(uuid, numeric, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_group_packet_claim(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_group_packets_state(uuid) TO authenticated;