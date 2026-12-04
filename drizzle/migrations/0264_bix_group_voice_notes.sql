-- Group voice notes share the photo rule: the file must sit in the sender's own folder for that group.
CREATE OR REPLACE FUNCTION public.bix_group_msg_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q record;
BEGIN
  NEW.reactions := '{}'::jsonb; NEW.deleted_at := NULL;
  IF NEW.kind NOT IN ('text','image','voice') THEN RAISE EXCEPTION 'Jenis pesan tidak valid'; END IF;
  IF NEW.kind IN ('image','voice') THEN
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

-- Self-check, fully rolled back: a voice note is stored only from the sender's own group folder.
DO $$
DECLARE g uuid; o uuid; mid uuid; k text; bad boolean;
BEGIN
  SELECT id, owner_id INTO g, o FROM public.bix_groups LIMIT 1;
  IF g IS NULL THEN RETURN; END IF;
  BEGIN
    INSERT INTO public.bix_group_messages(group_id, sender_id, body, kind, media_path, reactions)
      VALUES (g, o, '🎤 Pesan suara', 'voice', o::text || '/grp/' || g::text || '/a.webm', '{"👍":["x"]}'::jsonb) RETURNING id INTO mid;
    SELECT kind INTO k FROM public.bix_group_messages WHERE id = mid AND media_path IS NOT NULL AND reactions = '{}'::jsonb;
    IF k IS DISTINCT FROM 'voice' THEN RAISE EXCEPTION 'FAIL: voice note not stored'; END IF;
    bad := false;
    BEGIN INSERT INTO public.bix_group_messages(group_id, sender_id, body, kind, media_path) VALUES (g, o, 'x', 'voice', gen_random_uuid()::text || '/grp/' || g::text || '/a.webm');
    EXCEPTION WHEN OTHERS THEN bad := true; END;
    IF NOT bad THEN RAISE EXCEPTION 'FAIL: foreign folder accepted'; END IF;
    bad := false;
    BEGIN INSERT INTO public.bix_group_messages(group_id, sender_id, body, kind, media_path) VALUES (g, o, 'x', 'video', o::text || '/grp/' || g::text || '/a.mp4');
    EXCEPTION WHEN OTHERS THEN bad := true; END;
    IF NOT bad THEN RAISE EXCEPTION 'FAIL: unknown kind accepted'; END IF;
    RAISE EXCEPTION 'BIX_SELFTEST_ROLLBACK';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'BIX_SELFTEST_ROLLBACK' THEN RAISE; END IF;
  END;
END $$;