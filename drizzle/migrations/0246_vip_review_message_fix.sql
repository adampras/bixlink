CREATE OR REPLACE FUNCTION public.bix_review_vip(p_reward uuid, p_approve boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.bix_vip_rewards%ROWTYPE; v_owner uuid; v_balance numeric; v_sales numeric; v_strong numeric;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_bix_admin() THEN RAISE EXCEPTION 'Owner access required'; END IF;
SELECT * INTO b FROM public.bix_vip_rewards WHERE id=p_reward AND status='pending' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Reward already reviewed or unavailable'; END IF;
IF p_approve THEN
IF public.bix_vip_leader_locked(b.user_id) THEN RAISE EXCEPTION 'Belum qualified: leader bersponsor/loan belum mencapai target omzet riil'; END IF;
IF b.level>=4 THEN
  SELECT COALESCE(SUM(sales),0), COALESCE(MAX(sales),0) INTO v_sales, v_strong FROM public.bix_vip_leg_sales(b.user_id);
  IF public.bix_vip_counted_sales(b.level,b.target_usd,v_sales,v_strong) < b.target_usd THEN RAISE EXCEPTION 'Belum qualified: omzet VIP % belum seimbang 60:40', b.level; END IF;
END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix'||auth.uid()::text));
SELECT owner_id,balance_bix INTO v_owner,v_balance FROM public.owner_bix_vault WHERE owner_id=auth.uid() FOR UPDATE;
IF v_owner IS NULL THEN RAISE EXCEPTION 'Owner reserve unavailable'; END IF;
IF v_balance<b.amount_bix OR COALESCE((SELECT bix_balance FROM public.bix_asset_balances(v_owner)),0)<b.amount_bix THEN RAISE EXCEPTION 'Insufficient owner BIX reserve'; END IF;
UPDATE public.owner_bix_vault SET balance_bix=balance_bix-b.amount_bix,updated_at=now() WHERE owner_id=v_owner;
END IF;
UPDATE public.bix_vip_rewards SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,reviewed_at=now(),reviewed_by=auth.uid() WHERE id=b.id;
END $function$;