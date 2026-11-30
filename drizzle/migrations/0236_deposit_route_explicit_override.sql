CREATE OR REPLACE FUNCTION public.bix_deposit_owner(p_user uuid)
 RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cur uuid := p_user; nxt uuid; seen uuid[] := ARRAY[]::uuid[]; i int := 0;
  forced boolean := false; has_true boolean; has_false boolean;
BEGIN
  LOOP
    IF NOT forced THEN
      has_true := EXISTS (SELECT 1 FROM public.bix_deposit_owner1_lock WHERE user_id = cur AND active)
               OR EXISTS (SELECT 1 FROM public.bix_presale_wallet_ids WHERE user_id = cur AND active);
      has_false := EXISTS (SELECT 1 FROM public.bix_deposit_owner1_lock WHERE user_id = cur AND NOT active)
               OR EXISTS (SELECT 1 FROM public.bix_presale_wallet_ids WHERE user_id = cur AND NOT active);
      IF has_false AND NOT has_true THEN forced := true;
      ELSIF has_true THEN RETURN NULL; END IF;
    END IF;
    SELECT referred_by INTO nxt FROM public.referral_codes WHERE user_id = cur;
    IF NOT forced AND nxt IS NOT NULL AND public.bix_quota_overflow(nxt, cur) THEN RETURN NULL; END IF;
    cur := nxt;
    i := i + 1;
    EXIT WHEN cur IS NULL OR cur = ANY(seen) OR i > 60;
    IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = cur AND role = 'reviewer') THEN RETURN cur; END IF;
    seen := seen || cur;
  END LOOP;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.bix_deposit_route_sync()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'bix_deposit_owner1_lock' THEN
    UPDATE public.bix_presale_wallet_ids SET active = NEW.active WHERE user_id = NEW.user_id AND active IS DISTINCT FROM NEW.active;
  ELSE
    UPDATE public.bix_deposit_owner1_lock SET active = NEW.active WHERE user_id = NEW.user_id AND active IS DISTINCT FROM NEW.active;
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.bix_deposit_route_sync() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS bix_deposit_route_sync_lock ON public.bix_deposit_owner1_lock;
CREATE TRIGGER bix_deposit_route_sync_lock AFTER INSERT OR UPDATE OF active ON public.bix_deposit_owner1_lock
  FOR EACH ROW EXECUTE FUNCTION public.bix_deposit_route_sync();
DROP TRIGGER IF EXISTS bix_deposit_route_sync_presale ON public.bix_presale_wallet_ids;
CREATE TRIGGER bix_deposit_route_sync_presale AFTER INSERT OR UPDATE OF active ON public.bix_presale_wallet_ids
  FOR EACH ROW EXECUTE FUNCTION public.bix_deposit_route_sync();

UPDATE public.bix_presale_wallet_ids p SET active = l.active
  FROM public.bix_deposit_owner1_lock l WHERE l.user_id = p.user_id AND p.active IS DISTINCT FROM l.active;