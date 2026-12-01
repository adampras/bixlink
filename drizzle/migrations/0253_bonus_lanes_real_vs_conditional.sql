-- Leader status without the caller check, for internal gates that run in another member's session.
CREATE OR REPLACE FUNCTION public.bix_leader_status_raw(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH l AS (SELECT * FROM public.bix_leaders WHERE user_id = p_user),
  ex AS (SELECT public.bix_lock_exempt_reason(p_user) r),
  own AS (SELECT COALESCE(max(amount_usd),0) v FROM public.stakes WHERE user_id = p_user AND status = 'active'),
  own_real AS (SELECT COALESCE(sum(amount_usd),0) v FROM public.stakes WHERE user_id = p_user AND status = 'active' AND NOT funded_vusdt),
  base AS (SELECT COALESCE(NULLIF((SELECT virtual_usd FROM l WHERE status='approved'),0), (SELECT v FROM own)) v),
  turn AS (SELECT COALESCE(sum(s.amount_usd),0) v FROM public.stakes s JOIN public.referral_codes r ON r.user_id = s.user_id
           WHERE r.referred_by = p_user AND s.status = 'active' AND NOT s.funded_vusdt
             AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id = s.user_id)
             AND NOT EXISTS (SELECT 1 FROM public.bix_leaders bl WHERE bl.user_id = s.user_id AND bl.status = 'approved' AND bl.virtual_usd > 0)),
  esc AS (SELECT COALESCE(sum(w.net_usd),0) v FROM public.wallet_transactions w, l WHERE w.user_id = p_user AND w.type='reward' AND w.status='approved' AND w.created_at >= l.created_at),
  q AS (SELECT CASE WHEN (SELECT r FROM ex) IS NOT NULL THEN true
                    WHEN EXISTS (SELECT 1 FROM l WHERE owner_access = 'closed') THEN false
                    WHEN NOT EXISTS (SELECT 1 FROM l WHERE status='approved') THEN true
                    WHEN NOT (SELECT require_turnover FROM l) THEN true
                    ELSE (SELECT v FROM base) > 0 AND ((SELECT v FROM own_real) >= (SELECT v FROM base) * 3 OR (SELECT v FROM turn) >= (SELECT v FROM base) * 5) END v)
  SELECT jsonb_build_object('status', (SELECT status FROM l), 'kind', (SELECT support_kind FROM l),
      'virtual_usd', COALESCE((SELECT virtual_usd FROM l WHERE status='approved'),0),
      'require_turnover', CASE WHEN (SELECT r FROM ex) IS NOT NULL THEN false ELSE COALESCE((SELECT require_turnover FROM l), true) END,
      'multiple', 5, 'personal_multiple', 3,
      'own_stake', (SELECT v FROM own), 'personal_turnover', (SELECT v FROM own_real),
      'personal_target', (SELECT v FROM base) * 3,
      'base', (SELECT v FROM base), 'turnover', (SELECT v FROM turn),
      'target', (SELECT v FROM base) * 5,
      'escrow_usd', CASE WHEN (SELECT v FROM q) THEN 0 ELSE (SELECT v FROM esc) END,
      'exempt', (SELECT r FROM ex),
      'owner_access', COALESCE((SELECT owner_access FROM l), 'normal'),
      'qualified', (SELECT v FROM q))
$function$;
REVOKE ALL ON FUNCTION public.bix_leader_status_raw(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_leader_status(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN p_user = auth.uid() OR public.is_bix_admin() OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'reviewer') OR (auth.uid() IS NULL AND current_user = 'postgres')
    THEN public.bix_leader_status_raw(p_user) ELSE NULL END
$function$;

-- Same gate as before; the leader's qualification no longer depends on who triggered the bonus.
CREATE OR REPLACE FUNCTION public.bix_network_bonus_can_release(p_user uuid, p_member uuid, p_stake uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE l record;
BEGIN
 IF public.bix_lock_exempt_reason(p_user) IS NOT NULL THEN RETURN true; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id=p_user;
 IF FOUND THEN
  IF l.owner_access='closed' THEN RETURN false; END IF;
  IF l.status='approved' THEN
   IF COALESCE((public.bix_leader_status_raw(p_user)->>'qualified')::boolean,false) THEN RETURN true; END IF;
   RETURN public.bix_active_bonus_access(p_user) AND public.bix_active_bonus_real_source(p_member,p_stake);
  END IF;
  IF l.virtual_usd>0 THEN RETURN false; END IF;
 END IF;
 -- A bonus from a real stake of a member with a verified on-chain deposit is never held by the recipient's own deposit status.
 IF public.bix_active_bonus_real_source(p_member,p_stake) AND EXISTS(
   SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
     AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$') THEN RETURN true; END IF;
 -- Same for a legacy-flagged stake that the member's own verified on-chain deposits fully covered.
 IF public.bix_stake_onchain_backed(p_member,p_stake) THEN RETURN true; END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $function$;
REVOKE ALL ON FUNCTION public.bix_network_bonus_can_release(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;

-- A new active stake can complete a leader's target: release that leader's held bonuses at once.
CREATE OR REPLACE FUNCTION public.bix_release_on_stake_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u uuid;
BEGIN
 IF NEW.status <> 'active' OR (TG_OP = 'UPDATE' AND OLD.status = 'active') THEN RETURN NEW; END IF;
 BEGIN
  FOR u IN SELECT x FROM unnest(ARRAY[NEW.user_id, (SELECT referred_by FROM public.referral_codes WHERE user_id = NEW.user_id)]) x WHERE x IS NOT NULL LOOP
   IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses WHERE user_id = u)
      AND EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = u AND status = 'approved')
      AND COALESCE((public.bix_leader_status_raw(u)->>'qualified')::boolean, false) THEN
    PERFORM public.bix_release_pending_bonuses(u);
   END IF;
  END LOOP;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'bonus release after stake % skipped: %', NEW.id, SQLERRM;
 END;
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.bix_release_on_stake_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS stakes_zz_release_qualified_bonus ON public.stakes;
CREATE TRIGGER stakes_zz_release_qualified_bonus AFTER INSERT OR UPDATE OF status ON public.stakes
 FOR EACH ROW WHEN (NEW.status = 'active') EXECUTE FUNCTION public.bix_release_on_stake_trg();

-- One server answer for the member's two bonus lanes (real vs conditional assistance) and why anything is held.
CREATE OR REPLACE FUNCTION public.bix_bonus_lanes(p_user uuid DEFAULT auth.uid())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE l record; v_found boolean; s jsonb; v_ex text; v_q boolean; v_leader boolean; v_reason text; v_real_locked boolean;
 c record; h record;
BEGIN
 IF p_user IS NULL OR NOT (p_user = auth.uid() OR public.is_bix_admin() OR (auth.uid() IS NULL AND current_user = 'postgres')) THEN RETURN NULL; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id = p_user; v_found := FOUND;
 s := public.bix_leader_status_raw(p_user);
 v_ex := s->>'exempt';
 v_q := COALESCE((s->>'qualified')::boolean, true);
 v_leader := v_found AND l.status = 'approved';
 SELECT COALESCE(SUM(usdt_amount) FILTER (WHERE NOT sp),0) real_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE NOT sp),0) real_bix, COUNT(*) FILTER (WHERE NOT sp) real_n,
        COALESCE(SUM(usdt_amount) FILTER (WHERE sp),0) as_usdt, COALESCE(SUM(bix_amount) FILTER (WHERE sp),0) as_bix, COUNT(*) FILTER (WHERE sp) as_n
 INTO c FROM (SELECT usdt_amount, bix_amount, public.bix_is_sponsored_source(member_id, source_stake_id) sp FROM public.bix_usdt_network_bonuses WHERE user_id = p_user) x;
 SELECT COALESCE(SUM(usdt_amount),0) usdt, COALESCE(SUM(bix_amount),0) bix, COUNT(*) n INTO h FROM public.bix_pending_network_bonuses WHERE user_id = p_user;
 v_reason := CASE
  WHEN v_ex IS NOT NULL THEN NULL
  WHEN v_found AND l.owner_access = 'closed' THEN 'closed'
  WHEN v_leader AND NOT v_q THEN 'target'
  WHEN v_leader THEN NULL
  WHEN v_found AND l.virtual_usd > 0 THEN 'review'
  WHEN NOT public.bix_bonus_qualified(p_user) THEN 'deposit'
  ELSE 'source' END;
 v_real_locked := v_ex IS NULL AND ((v_found AND l.owner_access = 'closed') OR (v_leader AND NOT v_q AND NOT public.bix_active_bonus_access(p_user)));
 RETURN jsonb_build_object(
  'real', jsonb_build_object('usdt', round(c.real_usdt,4), 'bix', round(c.real_bix,4), 'n', c.real_n, 'locked', v_real_locked),
  'assist', jsonb_build_object('usdt', round(c.as_usdt,4), 'bix', round(c.as_bix,4), 'n', c.as_n),
  'held', jsonb_build_object('usdt', round(h.usdt,4), 'bix', round(h.bix,4), 'n', h.n),
  'reason', v_reason, 'is_leader', v_leader, 'qualified', v_q,
  'turnover', COALESCE((s->>'turnover')::numeric,0), 'target', COALESCE((s->>'target')::numeric,0),
  'personal_turnover', COALESCE((s->>'personal_turnover')::numeric,0), 'personal_target', COALESCE((s->>'personal_target')::numeric,0));
END $function$;
REVOKE ALL ON FUNCTION public.bix_bonus_lanes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_bonus_lanes(uuid) TO authenticated, service_role;

-- Re-check every held bonus once with the same gate; only already-entitled rows move.
DO $$
DECLARE u uuid;
BEGIN
 FOR u IN SELECT DISTINCT user_id FROM public.bix_pending_network_bonuses LOOP
  PERFORM public.bix_release_pending_bonuses(u);
 END LOOP;
END $$;