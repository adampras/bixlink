ALTER TABLE public.bix_group_messages DROP CONSTRAINT bix_group_messages_body_check;
ALTER TABLE public.bix_group_messages ADD CONSTRAINT bix_group_messages_body_check CHECK (char_length(body) >= 1 AND char_length(body) <= 4000);

CREATE OR REPLACE FUNCTION public.bix_chat_send(p_to uuid, p_body text, p_reply uuid DEFAULT NULL::uuid, p_forwarded boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); b text := left(trim(coalesce(p_body,'')), 4000); r bix_messages; snip text;
BEGIN
  PERFORM bix_chat_guard(me, p_to);
  IF b = '' THEN RAISE EXCEPTION 'Message is empty'; END IF;
  IF p_reply IS NOT NULL THEN snip := bix_chat_reply_snip(me, p_to, p_reply); IF snip IS NULL THEN RAISE EXCEPTION 'Invalid reply'; END IF; END IF;
  INSERT INTO bix_messages (sender_id, recipient_id, body, reply_to, reply_body, forwarded)
  VALUES (me, p_to, b, p_reply, snip, coalesce(p_forwarded,false)) RETURNING * INTO r;
  UPDATE bix_chat_presence SET typing_to = NULL WHERE user_id = me;
  RETURN to_jsonb(r);
END $function$;