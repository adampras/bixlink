ALTER TABLE public.bix_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE public.bix_group_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE public.bix_story_views ADD COLUMN IF NOT EXISTS reaction text, ADD COLUMN IF NOT EXISTS reacted_at timestamptz;

CREATE OR REPLACE FUNCTION public.bix_chat_edit(p_id uuid, p_body text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); b text := left(trim(coalesce(p_body,'')), 4000); m bix_messages;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO m FROM bix_messages WHERE id = p_id AND sender_id = me FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesan tidak ditemukan'; END IF;
  IF m.deleted_at IS NOT NULL OR m.kind <> 'text' THEN RAISE EXCEPTION 'Pesan ini tidak bisa diedit'; END IF;
  IF m.created_at < now() - interval '15 minutes' THEN RAISE EXCEPTION 'Pesan hanya bisa diedit dalam 15 menit setelah dikirim'; END IF;
  IF b = '' THEN RAISE EXCEPTION 'Message is empty'; END IF;
  PERFORM bix_chat_guard(me, m.recipient_id);
  IF b = m.body THEN RETURN to_jsonb(m); END IF;
  UPDATE bix_messages SET body = b, edited_at = now() WHERE id = p_id RETURNING * INTO m;
  RETURN to_jsonb(m);
END $$;
REVOKE ALL ON FUNCTION public.bix_chat_edit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_chat_edit(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_edit_message(p_id uuid, p_body text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b text := left(trim(coalesce(p_body,'')), 4000); r public.bix_group_messages;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO r FROM public.bix_group_messages WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL OR r.sender_id <> auth.uid() THEN RAISE EXCEPTION 'Pesan tidak ditemukan'; END IF;
  IF NOT public.bix_group_is_member(r.group_id) THEN RAISE EXCEPTION 'Tidak diizinkan'; END IF;
  IF r.deleted_at IS NOT NULL OR r.kind <> 'text' THEN RAISE EXCEPTION 'Pesan ini tidak bisa diedit'; END IF;
  IF r.created_at < now() - interval '15 minutes' THEN RAISE EXCEPTION 'Pesan hanya bisa diedit dalam 15 menit setelah dikirim'; END IF;
  IF b = '' THEN RAISE EXCEPTION 'Pesan kosong'; END IF;
  IF b = r.body THEN RETURN; END IF;
  UPDATE public.bix_group_messages SET body = b, edited_at = now() WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.bix_group_edit_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_edit_message(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_feed3(p_group uuid, p_q text DEFAULT NULL)
RETURNS TABLE(id uuid, sender_id uuid, name text, body text, created_at timestamptz, kind text, media_path text, reply_to uuid, reply_name text, reply_snip text, reactions jsonb, my_reaction text, deleted boolean, edited boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.id, m.sender_id, coalesce(nullif(p.username, ''), nullif(p.full_name, ''), 'Member')::text, m.body, m.created_at,
    m.kind, m.media_path, m.reply_to, m.reply_name, m.reply_snip,
    coalesce((SELECT jsonb_object_agg(e.key, jsonb_array_length(e.value)) FROM jsonb_each(m.reactions) e WHERE jsonb_array_length(e.value) > 0), '{}'::jsonb),
    (SELECT e.key FROM jsonb_each(m.reactions) e WHERE e.value ? auth.uid()::text LIMIT 1),
    m.deleted_at IS NOT NULL,
    m.edited_at IS NOT NULL AND m.deleted_at IS NULL
  FROM public.bix_group_messages m LEFT JOIN public.profiles p ON p.user_id = m.sender_id
  WHERE m.group_id = p_group AND public.bix_group_is_member(p_group)
    AND (nullif(trim(p_q), '') IS NULL OR (m.deleted_at IS NULL AND position(lower(trim(p_q)) in lower(m.body)) > 0))
  ORDER BY m.created_at DESC LIMIT 100
$$;
REVOKE ALL ON FUNCTION public.bix_group_feed3(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_feed3(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_reactors(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', u.uid, 'emoji', e.key,
      'name', coalesce(nullif(p.username, ''), nullif(p.full_name, ''), 'Member'), 'avatar_path', p.avatar_path) ORDER BY e.key), '[]'::jsonb)
  FROM public.bix_group_messages m
    CROSS JOIN LATERAL jsonb_each(m.reactions) e
    CROSS JOIN LATERAL jsonb_array_elements_text(e.value) u(uid)
    LEFT JOIN public.profiles p ON p.user_id::text = u.uid
  WHERE m.id = p_id AND m.deleted_at IS NULL AND public.bix_group_is_member(m.group_id)
$$;
REVOKE ALL ON FUNCTION public.bix_group_reactors(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_reactors(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_story_react(p_id uuid, p_emoji text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE au uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_emoji IS NOT NULL AND p_emoji NOT IN ('💛','👍','🔥','🚀') THEN RAISE EXCEPTION 'Reaksi tidak tersedia'; END IF;
  SELECT user_id INTO au FROM bix_stories WHERE id = p_id AND expires_at > now();
  IF au IS NULL OR au = auth.uid() OR NOT bix_story_can_view(auth.uid(), au) THEN RAISE EXCEPTION 'Story tidak tersedia'; END IF;
  INSERT INTO bix_story_views (story_id, viewer_id, reaction, reacted_at) VALUES (p_id, auth.uid(), p_emoji, CASE WHEN p_emoji IS NOT NULL THEN now() END)
  ON CONFLICT (story_id, viewer_id) DO UPDATE SET reaction = EXCLUDED.reaction, reacted_at = EXCLUDED.reacted_at;
END $$;
REVOKE ALL ON FUNCTION public.bix_story_react(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_story_react(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_story_viewers(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', v.viewer_id, 'name', coalesce(nullif(p.username,''), p.full_name, 'Member'), 'avatar_path', p.avatar_path, 'at', v.viewed_at, 'reaction', v.reaction)
    ORDER BY (v.reaction IS NOT NULL) DESC, v.viewed_at DESC), '[]'::jsonb)
  FROM bix_story_views v JOIN bix_stories s ON s.id = v.story_id LEFT JOIN profiles p ON p.user_id = v.viewer_id
  WHERE v.story_id = p_id AND s.user_id = auth.uid();
$$;