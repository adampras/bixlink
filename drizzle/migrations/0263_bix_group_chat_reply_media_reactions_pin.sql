ALTER TABLE public.bix_group_messages
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS media_path text,
  ADD COLUMN IF NOT EXISTS reply_to uuid,
  ADD COLUMN IF NOT EXISTS reply_name text,
  ADD COLUMN IF NOT EXISTS reply_snip text,
  ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.bix_groups ADD COLUMN IF NOT EXISTS pinned_message_id uuid;

-- Server decides everything a member could forge on insert: reactions, media folder and the quoted snippet.
CREATE OR REPLACE FUNCTION public.bix_group_msg_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q record;
BEGIN
  NEW.reactions := '{}'::jsonb; NEW.deleted_at := NULL;
  IF NEW.kind NOT IN ('text','image') THEN RAISE EXCEPTION 'Jenis pesan tidak valid'; END IF;
  IF NEW.kind = 'image' THEN
    IF NEW.media_path IS NULL OR NEW.media_path LIKE '%..%'
       OR NEW.media_path NOT LIKE NEW.sender_id::text || '/grp/' || NEW.group_id::text || '/%' THEN
      RAISE EXCEPTION 'Lampiran tidak valid'; END IF;
  ELSE NEW.media_path := NULL; END IF;
  NEW.reply_name := NULL; NEW.reply_snip := NULL;
  IF NEW.reply_to IS NOT NULL THEN
    SELECT m.body, coalesce(nullif(p.username,''), nullif(p.full_name,''), 'Member') AS name INTO q
      FROM public.bix_group_messages m LEFT JOIN public.profiles p ON p.user_id = m.sender_id
      WHERE m.id = NEW.reply_to AND m.group_id = NEW.group_id;
    IF FOUND THEN NEW.reply_name := q.name; NEW.reply_snip := left(q.body, 120); ELSE NEW.reply_to := NULL; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bix_group_msg_guard ON public.bix_group_messages;
CREATE TRIGGER bix_group_msg_guard BEFORE INSERT ON public.bix_group_messages FOR EACH ROW EXECUTE FUNCTION public.bix_group_msg_guard();

CREATE OR REPLACE FUNCTION public.bix_group_feed2(p_group uuid, p_q text DEFAULT NULL)
RETURNS TABLE(id uuid, sender_id uuid, name text, body text, created_at timestamptz, kind text, media_path text, reply_to uuid, reply_name text, reply_snip text, reactions jsonb, my_reaction text, deleted boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.id, m.sender_id, coalesce(nullif(p.username, ''), nullif(p.full_name, ''), 'Member')::text, m.body, m.created_at,
    m.kind, m.media_path, m.reply_to, m.reply_name, m.reply_snip,
    coalesce((SELECT jsonb_object_agg(e.key, jsonb_array_length(e.value)) FROM jsonb_each(m.reactions) e WHERE jsonb_array_length(e.value) > 0), '{}'::jsonb),
    (SELECT e.key FROM jsonb_each(m.reactions) e WHERE e.value ? auth.uid()::text LIMIT 1),
    m.deleted_at IS NOT NULL
  FROM public.bix_group_messages m LEFT JOIN public.profiles p ON p.user_id = m.sender_id
  WHERE m.group_id = p_group AND public.bix_group_is_member(p_group)
    AND (nullif(trim(p_q), '') IS NULL OR (m.deleted_at IS NULL AND position(lower(trim(p_q)) in lower(m.body)) > 0))
  ORDER BY m.created_at DESC LIMIT 100
$$;
REVOKE EXECUTE ON FUNCTION public.bix_group_feed2(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_feed2(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_react(p_id uuid, p_emoji text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.bix_group_messages; me text := auth.uid()::text; cur text; rx jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_emoji IS NOT NULL AND p_emoji NOT IN ('👍','❤️','🔥','👏','🚀','🙏') THEN RAISE EXCEPTION 'Reaksi tidak tersedia'; END IF;
  SELECT * INTO r FROM public.bix_group_messages WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL OR r.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Pesan tidak ditemukan'; END IF;
  IF NOT public.bix_group_is_member(r.group_id) THEN RAISE EXCEPTION 'Tidak diizinkan'; END IF;
  rx := coalesce(r.reactions, '{}'::jsonb);
  SELECT e.key INTO cur FROM jsonb_each(rx) e WHERE e.value ? me LIMIT 1;
  IF cur IS NOT NULL THEN
    rx := jsonb_set(rx, ARRAY[cur], (rx -> cur) - me);
    IF jsonb_array_length(rx -> cur) = 0 THEN rx := rx - cur; END IF;
  END IF;
  IF p_emoji IS NOT NULL AND p_emoji IS DISTINCT FROM cur THEN
    rx := jsonb_set(rx, ARRAY[p_emoji], coalesce(rx -> p_emoji, '[]'::jsonb) || to_jsonb(me));
  END IF;
  UPDATE public.bix_group_messages SET reactions = rx WHERE id = p_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.bix_group_react(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_react(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_pin(p_group uuid, p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.bix_group_can_manage(p_group) THEN RAISE EXCEPTION 'Hanya Host & Admin grup yang dapat menyematkan pesan'; END IF;
  IF p_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bix_group_messages WHERE id = p_id AND group_id = p_group AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Pesan tidak ditemukan'; END IF;
  UPDATE public.bix_groups SET pinned_message_id = p_id WHERE id = p_group;
END $$;
REVOKE EXECUTE ON FUNCTION public.bix_group_pin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_pin(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_delete_message(p_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r public.bix_group_messages;
BEGIN
  SELECT * INTO r FROM public.bix_group_messages WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Pesan tidak ditemukan'; END IF;
  IF r.sender_id <> auth.uid() AND NOT public.bix_group_can_manage(r.group_id) THEN RAISE EXCEPTION 'Tidak diizinkan'; END IF;
  UPDATE public.bix_group_messages SET body = '🚫 Pesan ini telah dihapus', deleted_at = now(), kind = 'text', media_path = NULL, reactions = '{}'::jsonb WHERE id = p_id;
  UPDATE public.bix_groups SET pinned_message_id = NULL WHERE id = r.group_id AND pinned_message_id = p_id;
END $function$;

-- Group photos live in the sender's own bix-chat folder: <sender>/grp/<group>/<file>; only group members may read them.
CREATE OR REPLACE FUNCTION public.bix_group_file_member(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT split_part(p_name, '/', 2) = 'grp'
    AND EXISTS (SELECT 1 FROM public.bix_group_members WHERE group_id::text = split_part(p_name, '/', 3) AND user_id = auth.uid())
$$;
REVOKE EXECUTE ON FUNCTION public.bix_group_file_member(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_file_member(text) TO authenticated;
DROP POLICY IF EXISTS "bix chat read group members" ON storage.objects;
CREATE POLICY "bix chat read group members" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bix-chat' AND public.bix_group_file_member(name));

-- Self-check, fully rolled back: forged fields are reset, reactions toggle, only managers pin.
DO $$
DECLARE g uuid; o uuid; u uuid; mid uuid; r record; ok boolean;
BEGIN
  SELECT gr.id, gr.owner_id, m.user_id INTO g, o, u FROM public.bix_groups gr
    JOIN public.bix_group_members m ON m.group_id = gr.id AND m.user_id <> gr.owner_id AND NOT m.is_admin
    WHERE EXISTS (SELECT 1 FROM public.bix_group_members x WHERE x.group_id = gr.id AND x.user_id = gr.owner_id) LIMIT 1;
  IF g IS NULL THEN RETURN; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', u::text, true);
    INSERT INTO public.bix_group_messages(group_id, sender_id, body, media_path, reactions, reply_snip)
      VALUES (g, u, 'selfcheck', 'evil/path', '{"👍":["x"]}'::jsonb, 'forged') RETURNING id INTO mid;
    SELECT * INTO r FROM public.bix_group_messages WHERE id = mid;
    IF r.reactions <> '{}'::jsonb OR r.media_path IS NOT NULL OR r.reply_snip IS NOT NULL THEN RAISE EXCEPTION 'FAIL: forged fields kept'; END IF;
    ok := false;
    BEGIN INSERT INTO public.bix_group_messages(group_id, sender_id, body, kind, media_path) VALUES (g, u, 'x', 'image', o::text || '/grp/' || g::text || '/a.jpg');
    EXCEPTION WHEN OTHERS THEN ok := true; END;
    IF NOT ok THEN RAISE EXCEPTION 'FAIL: foreign media folder accepted'; END IF;
    PERFORM public.bix_group_react(mid, '👍');
    IF NOT EXISTS (SELECT 1 FROM public.bix_group_feed2(g) f WHERE f.id = mid AND f.my_reaction = '👍' AND (f.reactions->>'👍')::int = 1) THEN RAISE EXCEPTION 'FAIL: reaction not counted'; END IF;
    PERFORM public.bix_group_react(mid, '🔥');
    IF NOT EXISTS (SELECT 1 FROM public.bix_group_feed2(g) f WHERE f.id = mid AND f.my_reaction = '🔥' AND f.reactions = '{"🔥":1}'::jsonb) THEN RAISE EXCEPTION 'FAIL: reaction not replaced'; END IF;
    PERFORM public.bix_group_react(mid, '🔥');
    IF (SELECT reactions FROM public.bix_group_messages WHERE id = mid) <> '{}'::jsonb THEN RAISE EXCEPTION 'FAIL: reaction not removed'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bix_group_feed2(g, 'SELFCH') f WHERE f.id = mid) THEN RAISE EXCEPTION 'FAIL: search missed message'; END IF;
    IF NOT public.bix_group_can_manage(g) THEN
      ok := false;
      BEGIN PERFORM public.bix_group_pin(g, mid); EXCEPTION WHEN OTHERS THEN ok := true; END;
      IF NOT ok THEN RAISE EXCEPTION 'FAIL: plain member pinned a message'; END IF;
    END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', o::text, true);
    PERFORM public.bix_group_pin(g, mid);
    IF (SELECT pinned_message_id FROM public.bix_groups WHERE id = g) IS DISTINCT FROM mid THEN RAISE EXCEPTION 'FAIL: host pin not saved'; END IF;
    PERFORM public.bix_group_delete_message(mid);
    IF (SELECT pinned_message_id FROM public.bix_groups WHERE id = g) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: deleted message still pinned'; END IF;
    RAISE EXCEPTION 'BXOK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'BXOK' THEN RAISE; END IF;
  END;
END $$;