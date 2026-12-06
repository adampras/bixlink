ALTER TABLE public.bixtok_comments ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.bixtok_comments(id) ON DELETE CASCADE;
ALTER TABLE public.bixtok_comments ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS bixtok_comments_parent_idx ON public.bixtok_comments(parent_id);

CREATE OR REPLACE FUNCTION public.bixtok_comment_thread_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p record;
BEGIN
  NEW.pinned := false;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT id, video_id, parent_id INTO p FROM public.bixtok_comments WHERE id = NEW.parent_id;
    IF NOT FOUND OR p.video_id <> NEW.video_id THEN RAISE EXCEPTION 'Reply target not found on this video'; END IF;
    NEW.parent_id := COALESCE(p.parent_id, p.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bixtok_comment_thread_guard ON public.bixtok_comments;
CREATE TRIGGER bixtok_comment_thread_guard BEFORE INSERT ON public.bixtok_comments FOR EACH ROW EXECUTE FUNCTION public.bixtok_comment_thread_guard();

CREATE OR REPLACE FUNCTION public.bixtok_comment_pin(p_comment uuid, p_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_video uuid;
BEGIN
  SELECT c.video_id INTO v_video FROM public.bixtok_comments c JOIN public.bixtok_videos v ON v.id = c.video_id
   WHERE c.id = p_comment AND c.parent_id IS NULL AND v.creator_id = auth.uid();
  IF v_video IS NULL THEN RAISE EXCEPTION 'Only the creator of this video can pin a comment'; END IF;
  UPDATE public.bixtok_comments SET pinned = false WHERE video_id = v_video AND pinned;
  IF p_on THEN UPDATE public.bixtok_comments SET pinned = true WHERE id = p_comment; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.bixtok_comment_pin(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.bixtok_comment_pin(uuid, boolean) TO authenticated;

CREATE TABLE public.bixtok_comment_likes (
  comment_id uuid NOT NULL REFERENCES public.bixtok_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.bixtok_comment_likes TO authenticated;
GRANT ALL ON public.bixtok_comment_likes TO service_role;
ALTER TABLE public.bixtok_comment_likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bixtok comment likes read" ON public.bixtok_comment_likes FOR SELECT TO authenticated USING (true);
CREATE POLICY "bixtok comment likes add own" ON public.bixtok_comment_likes FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "bixtok comment likes remove own" ON public.bixtok_comment_likes FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

CREATE TABLE public.bixtok_video_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  video_id uuid NOT NULL REFERENCES public.bixtok_videos(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('hide','report')),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, video_id, kind)
);
CREATE INDEX bixtok_video_flags_video_idx ON public.bixtok_video_flags(video_id);
CREATE INDEX bixtok_video_flags_kind_idx ON public.bixtok_video_flags(kind, created_at DESC);
GRANT SELECT, INSERT, DELETE ON public.bixtok_video_flags TO authenticated;
GRANT ALL ON public.bixtok_video_flags TO service_role;
ALTER TABLE public.bixtok_video_flags ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bixtok flags read own or admin" ON public.bixtok_video_flags FOR SELECT TO authenticated USING (user_id = (select auth.uid()) OR (select public.is_bix_admin()));
CREATE POLICY "bixtok flags add own" ON public.bixtok_video_flags FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "bixtok flags remove own or admin" ON public.bixtok_video_flags FOR DELETE TO authenticated USING (user_id = (select auth.uid()) OR (select public.is_bix_admin()));