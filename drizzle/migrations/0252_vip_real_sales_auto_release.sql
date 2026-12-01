CREATE OR REPLACE FUNCTION public.bix_vip_leg_sales(p_user uuid)
RETURNS TABLE(leg uuid, sales numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
WITH RECURSIVE tree AS (
 SELECT r.user_id, r.user_id AS leg, ARRAY[p_user,r.user_id] AS path FROM public.referral_codes r WHERE r.referred_by=p_user AND r.user_id<>p_user
 UNION ALL SELECT r.user_id, t.leg, t.path||r.user_id FROM public.referral_codes r JOIN tree t ON r.referred_by=t.user_id WHERE NOT r.user_id=ANY(t.path)
), members AS (SELECT DISTINCT ON (user_id) user_id, leg FROM tree ORDER BY user_id)
SELECT m.leg, COALESCE(SUM(s.amount_usd),0) FROM members m JOIN public.stakes s ON s.user_id=m.user_id AND s.status='active' AND NOT s.funded_vusdt
WHERE NOT EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=s.user_id)
  AND NOT (s.attributed_owner1 AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=p_user AND ur.role='reviewer'))
GROUP BY m.leg
$function$;

CREATE OR REPLACE FUNCTION public.bix_vip_auto_release(p_user uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE t record; r record; v_has boolean; v_sales numeric; v_strong numeric; v_owner uuid; v_bal numeric; v_amt numeric; n integer:=0;
BEGIN
 IF p_user IS NULL OR EXISTS(SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=p_user) THEN RETURN 0; END IF;
 SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(p_user);
 IF v_sales<=0 OR public.bix_vip_leader_locked(p_user) THEN RETURN 0; END IF;
 FOR t IN SELECT * FROM public.bix_vip_tiers() x ORDER BY x.level LOOP
  CONTINUE WHEN public.bix_vip_counted_sales(t.level,t.target_usd,v_sales,v_strong) < t.target_usd;
  SELECT status, revoke_reason, amount_bix INTO r FROM public.bix_vip_rewards WHERE user_id=p_user AND level=t.level FOR UPDATE;
  v_has := FOUND;
  IF v_has AND (r.status='approved' OR (r.status='rejected' AND r.revoke_reason IS NULL)) THEN CONTINUE; END IF;
  v_amt := CASE WHEN v_has AND r.status='pending' THEN r.amount_bix ELSE t.reward_bix END;
  SELECT owner_id, balance_bix INTO v_owner, v_bal FROM public.owner_bix_vault ORDER BY updated_at LIMIT 1 FOR UPDATE;
  EXIT WHEN v_owner IS NULL OR v_owner=p_user OR v_bal<v_amt;
  UPDATE public.owner_bix_vault SET balance_bix=balance_bix-v_amt, updated_at=now() WHERE owner_id=v_owner;
  INSERT INTO public.bix_vip_rewards(user_id,level,target_usd,team_sales_usd,amount_bix,status,reviewed_at,reviewed_by)
   VALUES(p_user,t.level,t.target_usd,v_sales,v_amt,'approved',now(),v_owner)
  ON CONFLICT(user_id,level) DO UPDATE SET status='approved', team_sales_usd=EXCLUDED.team_sales_usd, amount_bix=EXCLUDED.amount_bix,
   reviewed_at=now(), reviewed_by=EXCLUDED.reviewed_by, revoked_at=NULL, revoke_reason=NULL;
  n := n+1;
 END LOOP;
 RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.bix_vip_auto_release(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bix_vip_auto_release(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bix_vip_auto_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v uuid:=NEW.user_id; seen uuid[]:=ARRAY[NEW.user_id]; i integer:=0;
BEGIN
 BEGIN
  PERFORM public.bix_vip_auto_release(v);
  LOOP
   SELECT referred_by INTO v FROM public.referral_codes WHERE user_id=v;
   EXIT WHEN v IS NULL OR v=ANY(seen) OR i>=80;
   seen := seen||v; i := i+1;
   PERFORM public.bix_vip_auto_release(v);
  END LOOP;
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'bix_vip_auto_trg: %', SQLERRM;
 END;
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.bix_vip_auto_trg() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS stakes_vip_auto_release ON public.stakes;
CREATE TRIGGER stakes_vip_auto_release AFTER INSERT OR UPDATE OF status, funded_vusdt, amount_usd ON public.stakes
FOR EACH ROW WHEN (NEW.status='active' AND NOT NEW.funded_vusdt) EXECUTE FUNCTION public.bix_vip_auto_trg();

CREATE OR REPLACE FUNCTION public.bix_review_vip(p_reward uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.bix_vip_rewards%ROWTYPE; v_owner uuid; v_balance numeric; v_sales numeric; v_strong numeric;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_bix_admin() THEN RAISE EXCEPTION 'Owner access required'; END IF;
SELECT * INTO b FROM public.bix_vip_rewards WHERE id=p_reward AND status='pending' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Reward already reviewed or unavailable'; END IF;
IF p_approve THEN
IF public.bix_vip_leader_locked(b.user_id) THEN RAISE EXCEPTION 'Belum qualified: leader bersponsor/loan belum mencapai target omzet riil'; END IF;
SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(b.user_id);
IF public.bix_vip_counted_sales(b.level,b.target_usd,v_sales,v_strong) < b.target_usd THEN
  IF b.level>=4 AND v_sales>=b.target_usd THEN RAISE EXCEPTION 'Belum qualified: omzet VIP % belum seimbang 60:40', b.level; END IF;
  RAISE EXCEPTION 'Belum qualified: omzet riil VIP % belum mencapai target', b.level;
END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
SELECT owner_id,balance_bix INTO v_owner,v_balance FROM public.owner_bix_vault WHERE owner_id=auth.uid() FOR UPDATE;
IF v_owner IS NULL THEN RAISE EXCEPTION 'Owner reserve unavailable'; END IF;
IF v_balance<b.amount_bix OR COALESCE((SELECT bix_balance FROM public.bix_asset_balances(v_owner)),0)<b.amount_bix THEN RAISE EXCEPTION 'Insufficient owner BIX reserve'; END IF;
UPDATE public.owner_bix_vault SET balance_bix=balance_bix-b.amount_bix,updated_at=now() WHERE owner_id=v_owner;
END IF;
UPDATE public.bix_vip_rewards SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,reviewed_at=now(),reviewed_by=auth.uid() WHERE id=b.id;
END $function$;

DO $$
DECLARE u uuid;
BEGIN
 FOR u IN SELECT DISTINCT referred_by FROM public.referral_codes WHERE referred_by IS NOT NULL LOOP
  PERFORM public.bix_vip_auto_release(u);
 END LOOP;
END $$;