CREATE TABLE public.bix_room_access (
  room_id uuid PRIMARY KEY REFERENCES public.bix_call_rooms(id) ON DELETE CASCADE,
  link_key text NOT NULL UNIQUE,
  mode text NOT NULL DEFAULT 'approval' CHECK (mode IN ('approval','pin','link')),
  pin_hash text,
  listed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.bix_room_access TO service_role;
ALTER TABLE public.bix_room_access ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.bix_room_requests (
  room_id uuid NOT NULL REFERENCES public.bix_call_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','pin')),
  tries integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY (room_id, user_id)
);
GRANT ALL ON public.bix_room_requests TO service_role;
ALTER TABLE public.bix_room_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.bix_room_pin_hash(p_room uuid, p_pin text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT encode(sha256(convert_to(p_room::text || ':' || p_pin, 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.bix_room_create(p_title text, p_video boolean, p_mode text, p_pin text, p_listed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); t jsonb; ttl text := btrim(coalesce(p_title, '')); c text; rid uuid; k text; n int := 0;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Masuk dulu.'; END IF;
  t := public.bix_comm_tier(me);
  IF NOT coalesce((t->>'voice')::boolean, false) THEN RAISE EXCEPTION 'Panggilan grup memerlukan staking aktif sesuai ketentuan jaringan Anda.'; END IF;
  IF char_length(ttl) < 2 OR char_length(ttl) > 60 THEN RAISE EXCEPTION 'Nama ruangan 2–60 karakter.'; END IF;
  IF p_mode NOT IN ('approval','pin','link') THEN RAISE EXCEPTION 'Pilihan privasi tidak dikenal.'; END IF;
  IF p_mode = 'pin' AND coalesce(p_pin, '') !~ '^[0-9]{4,6}$' THEN RAISE EXCEPTION 'PIN harus 4–6 angka.'; END IF;
  IF (SELECT count(*) FROM bix_call_rooms r JOIN bix_room_access a ON a.room_id = r.id WHERE r.host_id = me AND r.status = 'open') >= 5 THEN
    RAISE EXCEPTION 'Maksimal 5 ruangan terbuka. Tutup ruangan lama dulu.';
  END IF;
  LOOP
    n := n + 1;
    SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') INTO c FROM generate_series(1, 6);
    BEGIN
      INSERT INTO bix_call_rooms (host_id, title, code, video) VALUES (me, ttl, c, coalesce(p_video, false) AND coalesce((t->>'video')::boolean, false)) RETURNING id INTO rid;
      EXIT;
    EXCEPTION WHEN unique_violation THEN IF n > 8 THEN RAISE; END IF;
    END;
  END LOOP;
  k := 'br' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO bix_room_access (room_id, link_key, mode, pin_hash, listed)
  VALUES (rid, k, p_mode, CASE WHEN p_mode = 'pin' THEN public.bix_room_pin_hash(rid, p_pin) END, coalesce(p_listed, false) AND public.bix_is_owner1());
  RETURN jsonb_build_object('code', c, 'key', k);
END $$;

CREATE OR REPLACE FUNCTION public.bix_room_lobby() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('can_list', public.bix_is_owner1(), 'rooms', coalesce((
    SELECT jsonb_agg(x ORDER BY (x->>'mine')::boolean DESC, x->>'at' DESC) FROM (
      SELECT jsonb_build_object(
        'id', r.id, 'title', r.title, 'video', r.video, 'mine', r.host_id = auth.uid(),
        'code', CASE WHEN r.host_id = auth.uid() THEN r.code END,
        'key', a.link_key, 'mode', coalesce(a.mode, 'code'), 'listed', coalesce(a.listed, false),
        'waiting', CASE WHEN r.host_id = auth.uid() AND a.mode = 'approval' THEN (SELECT count(*) FROM bix_room_requests q WHERE q.room_id = r.id AND q.status = 'pending') ELSE 0 END,
        'host', coalesce(p.username, 'Member'), 'at', r.created_at) AS x
      FROM bix_call_rooms r
      LEFT JOIN bix_room_access a ON a.room_id = r.id
      LEFT JOIN profiles p ON p.user_id = r.host_id
      WHERE r.status = 'open' AND auth.uid() IS NOT NULL AND (r.host_id = auth.uid() OR a.listed)
      ORDER BY r.created_at DESC LIMIT 40) s), '[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.bix_room_knock(p_key text, p_pin text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); r record; q record; base jsonb; left_n int;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Masuk dulu.'; END IF;
  SELECT rm.id, rm.code, rm.title, rm.host_id, rm.status, a.mode, a.pin_hash, coalesce(p.username, 'Member') AS host
    INTO r FROM bix_room_access a JOIN bix_call_rooms rm ON rm.id = a.room_id LEFT JOIN profiles p ON p.user_id = rm.host_id
    WHERE a.link_key = p_key;
  IF r.id IS NULL OR r.status <> 'open' THEN RETURN jsonb_build_object('state', 'gone'); END IF;
  base := jsonb_build_object('title', r.title, 'host', r.host);
  IF r.host_id = me THEN RETURN base || jsonb_build_object('state', 'in', 'code', r.code); END IF;
  SELECT * INTO q FROM bix_room_requests WHERE room_id = r.id AND user_id = me;
  IF q.status = 'approved' THEN RETURN base || jsonb_build_object('state', 'in', 'code', r.code); END IF;
  IF q.status = 'denied' THEN RETURN base || jsonb_build_object('state', 'denied'); END IF;
  IF r.mode = 'link' THEN
    INSERT INTO bix_room_requests (room_id, user_id, status, decided_at) VALUES (r.id, me, 'approved', now())
      ON CONFLICT (room_id, user_id) DO UPDATE SET status = 'approved', decided_at = now();
    RETURN base || jsonb_build_object('state', 'in', 'code', r.code);
  END IF;
  IF r.mode = 'pin' THEN
    IF p_pin IS NULL OR p_pin = '' THEN RETURN base || jsonb_build_object('state', 'pin', 'left', 5 - coalesce(q.tries, 0)); END IF;
    IF public.bix_room_pin_hash(r.id, p_pin) = r.pin_hash THEN
      INSERT INTO bix_room_requests (room_id, user_id, status, decided_at) VALUES (r.id, me, 'approved', now())
        ON CONFLICT (room_id, user_id) DO UPDATE SET status = 'approved', decided_at = now();
      RETURN base || jsonb_build_object('state', 'in', 'code', r.code);
    END IF;
    INSERT INTO bix_room_requests (room_id, user_id, status, tries) VALUES (r.id, me, 'pin', 1)
      ON CONFLICT (room_id, user_id) DO UPDATE SET tries = bix_room_requests.tries + 1,
        status = CASE WHEN bix_room_requests.tries + 1 >= 5 THEN 'denied' ELSE 'pin' END
      RETURNING 5 - tries INTO left_n;
    IF left_n <= 0 THEN RETURN base || jsonb_build_object('state', 'denied'); END IF;
    RETURN base || jsonb_build_object('state', 'pin', 'bad', true, 'left', left_n);
  END IF;
  INSERT INTO bix_room_requests (room_id, user_id) VALUES (r.id, me) ON CONFLICT (room_id, user_id) DO NOTHING;
  RETURN base || jsonb_build_object('state', 'wait');
END $$;

CREATE OR REPLACE FUNCTION public.bix_room_requests_list(p_room uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bix_call_rooms WHERE id = p_room AND host_id = auth.uid()) THEN RAISE EXCEPTION 'Hanya Host.'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('user', q.user_id, 'name', coalesce(p.username, 'Member'), 'code', rc.code) ORDER BY q.created_at)
    FROM (SELECT * FROM bix_room_requests WHERE room_id = p_room AND status = 'pending' ORDER BY created_at LIMIT 50) q
    LEFT JOIN profiles p ON p.user_id = q.user_id LEFT JOIN referral_codes rc ON rc.user_id = q.user_id), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.bix_room_decide(p_room uuid, p_user uuid, p_ok boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bix_call_rooms WHERE id = p_room AND host_id = auth.uid()) THEN RAISE EXCEPTION 'Hanya Host.'; END IF;
  UPDATE bix_room_requests SET status = CASE WHEN p_ok THEN 'approved' ELSE 'denied' END, decided_at = now()
    WHERE room_id = p_room AND user_id = p_user AND status = 'pending';
END $$;

CREATE OR REPLACE FUNCTION public.bix_room_may_join(p_room uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (SELECT 1 FROM bix_room_access WHERE room_id = p_room)
    OR EXISTS (SELECT 1 FROM bix_call_rooms WHERE id = p_room AND host_id = auth.uid())
    OR EXISTS (SELECT 1 FROM bix_room_requests WHERE room_id = p_room AND user_id = auth.uid() AND status = 'approved');
$$;

REVOKE EXECUTE ON FUNCTION public.bix_room_pin_hash(uuid, text), public.bix_room_create(text, boolean, text, text, boolean), public.bix_room_lobby(), public.bix_room_knock(text, text), public.bix_room_requests_list(uuid), public.bix_room_decide(uuid, uuid, boolean), public.bix_room_may_join(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.bix_room_create(text, boolean, text, text, boolean), public.bix_room_lobby(), public.bix_room_knock(text, text), public.bix_room_requests_list(uuid), public.bix_room_decide(uuid, uuid, boolean), public.bix_room_may_join(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bix_room_pin_hash(uuid, text) TO service_role;