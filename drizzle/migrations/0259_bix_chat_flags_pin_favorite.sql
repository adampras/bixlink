CREATE TABLE public.bix_chat_flags (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  peer_id uuid NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  favorite boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, peer_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bix_chat_flags TO authenticated;
GRANT ALL ON public.bix_chat_flags TO service_role;
ALTER TABLE public.bix_chat_flags ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own chat flags" ON public.bix_chat_flags FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Members add own chat flags" ON public.bix_chat_flags FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Members edit own chat flags" ON public.bix_chat_flags FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Members remove own chat flags" ON public.bix_chat_flags FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE FUNCTION public.bix_chat_flags_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.pinned AND (SELECT count(*) FROM public.bix_chat_flags f WHERE f.user_id = NEW.user_id AND f.pinned AND f.peer_id <> NEW.peer_id) >= 10 THEN
    RAISE EXCEPTION 'Maksimal 10 chat disematkan';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bix_chat_flags_guard BEFORE INSERT OR UPDATE ON public.bix_chat_flags FOR EACH ROW EXECUTE FUNCTION public.bix_chat_flags_guard();