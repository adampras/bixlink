CREATE OR REPLACE FUNCTION public.bix_story_reply(p_id uuid, p_body text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE au uuid; b text := left(trim(coalesce(p_body, '')), 300); r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF b = '' THEN RAISE EXCEPTION 'Message is empty'; END IF;
  SELECT user_id INTO au FROM bix_stories WHERE id = p_id AND expires_at > now();
  IF au IS NULL OR au = auth.uid() OR NOT bix_story_can_view(auth.uid(), au) THEN RAISE EXCEPTION 'Story tidak tersedia'; END IF;
  r := bix_chat_send(au, '💬 Membalas story: ' || b, NULL, false);
  UPDATE bix_messages SET meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('story', p_id)
    WHERE id = (r->>'id')::uuid AND sender_id = auth.uid();
  INSERT INTO bix_story_views (story_id, viewer_id) VALUES (p_id, auth.uid()) ON CONFLICT DO NOTHING;
  RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_story_reply(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_story_reply(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_story_activity(p_id uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM bix_stories s WHERE s.id = p_id AND s.user_id = auth.uid()) THEN jsonb_build_object(
    'viewers', public.bix_story_viewers(p_id),
    'replies', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'user_id', m.sender_id,
        'name', coalesce(nullif(p.username, ''), p.full_name, 'Member'), 'avatar_path', p.avatar_path,
        'body', regexp_replace(m.body, '^💬 Membalas story: ', ''), 'at', m.created_at) ORDER BY m.created_at DESC)
      FROM bix_messages m LEFT JOIN profiles p ON p.user_id = m.sender_id
      WHERE m.recipient_id = auth.uid() AND m.deleted_at IS NULL AND m.meta->>'story' = p_id::text), '[]'::jsonb))
  ELSE jsonb_build_object('viewers', '[]'::jsonb, 'replies', '[]'::jsonb) END
$fn$;
REVOKE ALL ON FUNCTION public.bix_story_activity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_story_activity(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.bix_group_message_info(p_id uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT jsonb_build_object(
    'sent_at', m.created_at,
    'total', (SELECT count(*) FROM bix_group_members gm WHERE gm.group_id = m.group_id AND gm.user_id <> m.sender_id),
    'read', (SELECT count(*) FROM bix_group_members gm WHERE gm.group_id = m.group_id AND gm.user_id <> m.sender_id AND gm.last_seen_at >= m.created_at),
    'readers', coalesce((SELECT jsonb_agg(x.j ORDER BY x.at DESC) FROM (
        SELECT jsonb_build_object('user_id', gm.user_id, 'name', coalesce(nullif(p.username, ''), nullif(p.full_name, ''), 'Member'),
          'avatar_path', p.avatar_path, 'at', gm.last_seen_at) AS j, gm.last_seen_at AS at
        FROM bix_group_members gm LEFT JOIN profiles p ON p.user_id = gm.user_id
        WHERE gm.group_id = m.group_id AND gm.user_id <> m.sender_id AND gm.last_seen_at >= m.created_at
        ORDER BY gm.last_seen_at DESC LIMIT 200) x), '[]'::jsonb))
  FROM bix_group_messages m
  WHERE m.id = p_id AND m.sender_id = auth.uid() AND m.deleted_at IS NULL AND public.bix_group_is_member(m.group_id)
$fn$;
REVOKE ALL ON FUNCTION public.bix_group_message_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_group_message_info(uuid) TO authenticated;