-- USDT on the Bank/QRIS desk, only through Official Merchants; bought USDT counts as a verified real inflow.
ALTER TABLE public.bix_p2p_fiat_ads ADD COLUMN IF NOT EXISTS asset text NOT NULL DEFAULT 'BIX';
ALTER TABLE public.bix_p2p_fiat_ads ADD CONSTRAINT bix_p2p_fiat_ads_asset_chk CHECK (asset IN ('BIX','USDT'));
ALTER TABLE public.bix_p2p_fiat_orders ADD COLUMN IF NOT EXISTS asset text NOT NULL DEFAULT 'BIX';
ALTER TABLE public.bix_p2p_fiat_orders ADD CONSTRAINT bix_p2p_fiat_orders_asset_chk CHECK (asset IN ('BIX','USDT'));
COMMENT ON COLUMN public.bix_p2p_fiat_ads.amount_bix IS 'Amount of the ad asset, BIX or USDT (legacy name).';
COMMENT ON COLUMN public.bix_p2p_fiat_ads.remaining_bix IS 'Remaining amount of the ad asset, BIX or USDT (legacy name).';
COMMENT ON COLUMN public.bix_p2p_fiat_orders.amount_bix IS 'Amount of the order asset, BIX or USDT (legacy name).';
CREATE INDEX IF NOT EXISTS bix_p2p_fiat_orders_usdt_buyer_idx ON public.bix_p2p_fiat_orders (buyer_id) WHERE asset = 'USDT';
CREATE INDEX IF NOT EXISTS bix_p2p_fiat_orders_usdt_seller_idx ON public.bix_p2p_fiat_orders (seller_id) WHERE asset = 'USDT';

-- One definition of fiat USDT movement, shared by the balance and by every real-source check.
CREATE OR REPLACE FUNCTION public.bix_fiat_usdt_in(p_user uuid, p_before timestamptz)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(SUM(amount_bix), 0) FROM public.bix_p2p_fiat_orders
  WHERE buyer_id = p_user AND asset = 'USDT' AND status = 'released' AND (p_before IS NULL OR released_at <= p_before)
$$;
CREATE OR REPLACE FUNCTION public.bix_fiat_usdt_out(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(remaining_bix) FROM public.bix_p2p_fiat_ads WHERE seller_id = p_user AND asset = 'USDT' AND side = 'sell' AND status = 'open'), 0)
       + COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders WHERE seller_id = p_user AND asset = 'USDT' AND status IN ('pending_pay','paid','disputed','released')), 0)
$$;
CREATE OR REPLACE FUNCTION public.bix_fiat_usdt_delta(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.bix_fiat_usdt_in(p_user, NULL) - public.bix_fiat_usdt_out(p_user)
$$;
REVOKE ALL ON FUNCTION public.bix_fiat_usdt_in(uuid, timestamptz), public.bix_fiat_usdt_out(uuid), public.bix_fiat_usdt_delta(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_p2p_bix_delta(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(CASE WHEN buyer_id=p_user THEN amount_bix ELSE 0 END) - SUM(CASE WHEN seller_id=p_user THEN amount_bix ELSE 0 END) FROM public.bix_p2p_fills WHERE seller_id=p_user OR buyer_id=p_user),0)
   - COALESCE((SELECT SUM(remaining_bix) FROM public.bix_p2p_offers WHERE user_id=p_user AND side='SELL' AND status='open'),0)
   - COALESCE((SELECT SUM(remaining_bix) FROM public.bix_p2p_fiat_ads WHERE seller_id=p_user AND status='open' AND side='sell' AND asset='BIX'),0)
   - COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders WHERE seller_id=p_user AND asset='BIX' AND status IN ('pending_pay','paid','disputed','released')),0)
   + COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders WHERE buyer_id=p_user AND asset='BIX' AND status='released'),0)
   - COALESCE((SELECT collateral_bix FROM public.bix_fiat_merchants WHERE user_id=p_user AND status IN ('pending','active','suspended')),0)
$$;

CREATE OR REPLACE FUNCTION public.bix_wallet_balance_internal(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT (SELECT COALESCE(SUM(CASE
      WHEN type IN ('deposit','reward') AND status = 'approved' THEN net_usd
      WHEN type = 'withdraw' AND status IN ('approved','pending') THEN -amount_usd
      ELSE 0 END), 0) FROM public.wallet_transactions WHERE user_id = p_user)
    + COALESCE((SELECT virtual_usd FROM public.bix_leaders WHERE user_id = p_user AND status = 'approved'), 0)
    + public.bix_vusdt_component(p_user)
    + public.bix_loan_shortfall(p_user)
    - COALESCE((SELECT SUM(loan_forfeit_usd) FROM public.stakes WHERE user_id = p_user AND loan_closed_at IS NOT NULL), 0)
    + COALESCE((SELECT SUM(usdt_amount) FROM public.bix_usdt_network_bonuses WHERE user_id = p_user AND claimed_at IS NOT NULL), 0)
    - COALESCE((SELECT SUM(usdt_amount) FROM public.bix_wd_matching WHERE upline_id = p_user AND claimed_at IS NULL), 0)
    - public.bix_presale_paid(p_user)
    + public.bix_presale_dividend(p_user)
    + public.bix_p2p_usdt_delta(p_user)
    + public.bix_bixtrade_usdt_delta(p_user)
    + public.bix_bixgo_usdt_delta(p_user)
    + public.bix_usdt_member_delta(p_user)
    + public.bix_fiat_usdt_delta(p_user)
$$;

CREATE OR REPLACE FUNCTION public.bix_verified_stake_funds(p_user uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE verified numeric; unverified numeric; used numeric; withdrawn numeric; capacity numeric; spendable numeric; v_leader boolean := false; v_used boolean := false;
BEGIN
 IF EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=p_user) THEN RETURN 0; END IF;
 SELECT true, sponsored_stake_used INTO v_leader, v_used FROM public.bix_leaders WHERE user_id=p_user AND status='approved' AND virtual_usd>0;
 v_leader := COALESCE(v_leader,false);
 IF v_leader AND NOT COALESCE(v_used,false) THEN RETURN 0; END IF;
 SELECT COALESCE(SUM(net_usd) FILTER(WHERE verified_at IS NOT NULL AND tx_hash ~ '^0x[0-9a-fA-F]{64}$'),0),COALESCE(SUM(net_usd) FILTER(WHERE verified_at IS NULL OR tx_hash IS NULL OR tx_hash !~ '^0x[0-9a-fA-F]{64}$'),0) INTO verified,unverified FROM public.wallet_transactions WHERE user_id=p_user AND type='deposit' AND status='approved';
 -- USDT bought with local currency from an Official Merchant counts like a verified deposit; USDT sold or in escrow is spent.
 verified := verified + public.bix_fiat_usdt_in(p_user, NULL);
 SELECT COALESCE(SUM(GREATEST(amount_usd-CASE WHEN status='unstaked' THEN refund_usd ELSE 0 END,0)),0) INTO used FROM public.stakes WHERE user_id=p_user AND status<>'rejected' AND (NOT v_leader OR NOT funded_vusdt);
 SELECT COALESCE(SUM(amount_usd),0) INTO withdrawn FROM public.wallet_transactions WHERE user_id=p_user AND type='withdraw' AND status IN ('approved','pending');
 capacity:=verified-used-withdrawn-COALESCE(public.bix_presale_paid(p_user),0)+LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user),0),0)+LEAST(COALESCE(public.bix_usdt_member_delta(p_user),0),0)-public.bix_fiat_usdt_out(p_user);
 spendable:=LEAST(COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric,0),COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(p_user)),0))-unverified;
 RETURN GREATEST(LEAST(capacity,spendable),0);
END $$;

CREATE OR REPLACE FUNCTION public.bix_is_sponsored_source(p_member uuid, p_stake uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_member)
      OR (p_stake IS NOT NULL AND EXISTS (SELECT 1 FROM public.stakes WHERE id = p_stake AND funded_vusdt))
      OR (EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_member AND status = 'approved' AND virtual_usd > 0)
          AND NOT (p_stake IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.stakes s WHERE s.id = p_stake AND s.user_id = p_member AND NOT s.funded_vusdt AND s.wallet_auto_debit
              AND (EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id = p_member AND w.type = 'deposit' AND w.status = 'approved'
                AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND w.created_at <= s.created_at)
                OR public.bix_fiat_usdt_in(p_member, s.created_at) > 0))))
$$;

CREATE OR REPLACE FUNCTION public.bix_network_bonus_can_release(p_user uuid, p_member uuid, p_stake uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
 -- A bonus from a real stake of a member with a verified real inflow (on-chain deposit or USDT bought from an Official Merchant) is never held by the recipient's own deposit status.
 IF public.bix_active_bonus_real_source(p_member,p_stake) AND (EXISTS(
   SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=p_member AND w.type='deposit' AND w.status='approved'
     AND w.verified_at IS NOT NULL AND w.tx_hash ~ '^0x[0-9a-fA-F]{64}$') OR public.bix_fiat_usdt_in(p_member, NULL) > 0) THEN RETURN true; END IF;
 -- Same for a legacy-flagged stake that the member's own verified on-chain deposits fully covered.
 IF public.bix_stake_onchain_backed(p_member,p_stake) THEN RETURN true; END IF;
 RETURN public.bix_bonus_qualified(p_user);
END $$;

CREATE OR REPLACE FUNCTION public.bix_profit_sources(p_user uuid)
RETURNS TABLE(stake_id uuid, source text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; v_sponsored boolean; v_out numeric := 0; v_used numeric := 0; v_dep numeric; v_req numeric; v_consume numeric;
BEGIN
  v_sponsored := EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_user AND status = 'approved' AND virtual_usd > 0)
             AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = p_user);
  IF v_sponsored THEN
    v_out := COALESCE((SELECT SUM(amount_usd) FROM public.wallet_transactions WHERE user_id = p_user AND type = 'withdraw' AND status IN ('approved','pending')), 0)
           + COALESCE(public.bix_presale_paid(p_user), 0)
           - LEAST(COALESCE(public.bix_p2p_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_bixtrade_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_bixgo_usdt_delta(p_user), 0), 0)
           - LEAST(COALESCE(public.bix_usdt_member_delta(p_user), 0), 0)
           + public.bix_fiat_usdt_out(p_user);
  END IF;
  FOR r IN SELECT s.id, s.funded_vusdt, s.wallet_auto_debit, s.amount_usd, s.payment_mode, s.status, s.refund_usd, s.created_at
           FROM public.stakes s WHERE s.user_id = p_user AND s.status <> 'rejected' ORDER BY s.created_at, s.id LOOP
    v_req := r.amount_usd * CASE WHEN r.payment_mode = 'hybrid' THEN 0.7 ELSE 1 END;
    v_consume := GREATEST(v_req - CASE WHEN r.status = 'unstaked' THEN COALESCE(r.refund_usd, 0) ELSE 0 END, 0);
    stake_id := r.id;
    IF NOT r.funded_vusdt THEN
      source := 'real'; v_used := v_used + v_consume;
    ELSIF v_sponsored AND r.wallet_auto_debit THEN
      SELECT COALESCE(SUM(net_usd), 0) INTO v_dep FROM public.wallet_transactions
        WHERE user_id = p_user AND type = 'deposit' AND status = 'approved' AND verified_at IS NOT NULL
          AND tx_hash ~ '^0x[0-9a-fA-F]{64}$' AND created_at <= r.created_at;
      v_dep := v_dep + public.bix_fiat_usdt_in(p_user, r.created_at);
      IF v_req > 0 AND v_dep - v_out - v_used >= v_req THEN source := 'real'; v_used := v_used + v_consume;
      ELSE source := 'bantuan'; END IF;
    ELSE
      source := 'bantuan';
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.bix_usdt_transfer_quota(p_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_profit numeric; v_dep numeric; v_real numeric;
BEGIN
  IF NOT (p_user = auth.uid() OR public.is_bix_admin()) THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(net_usd) FILTER (WHERE type = 'reward' AND note LIKE 'Staking profit withdraw%'), 0),
         COALESCE(SUM(net_usd) FILTER (WHERE type = 'deposit'), 0)
    INTO v_profit, v_dep FROM public.wallet_transactions WHERE user_id = p_user AND status = 'approved';
  v_profit := v_profit + COALESCE((SELECT SUM(CASE WHEN recipient_id = p_user THEN amount_usd ELSE -amount_usd END) FROM public.bix_usdt_member_transfers WHERE bucket = 'profit' AND (sender_id = p_user OR recipient_id = p_user)), 0);
  v_dep := v_dep + COALESCE((SELECT SUM(CASE WHEN recipient_id = p_user THEN amount_usd ELSE -amount_usd END) FROM public.bix_usdt_member_transfers WHERE bucket = 'deposit' AND (sender_id = p_user OR recipient_id = p_user)), 0)
         + public.bix_fiat_usdt_in(p_user, NULL);
  v_real := GREATEST(COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric, 0), 0);
  RETURN jsonb_build_object(
    'profit', round(LEAST(GREATEST(v_profit, 0), v_real), 2),
    'deposit', round(LEAST(GREATEST(v_dep, 0), v_real), 2),
    'real', round(v_real, 2),
    'leader', public.bix_team_leader(p_user) IS NOT NULL);
END $$;

-- USDT a member may put into a fiat sale: only what the ledger already calls withdrawable.
CREATE OR REPLACE FUNCTION public.bix_fiat_assert_usdt(p_user uuid, p_amount numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_w numeric; v_b numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('vusdt'||p_user::text));
  v_w := COALESCE((public.bix_balance_ledger(p_user)->>'withdrawable_usdt')::numeric, 0);
  v_b := COALESCE((SELECT usdt_balance FROM public.bix_asset_balances(p_user)), 0);
  IF LEAST(v_w, v_b) < p_amount THEN RAISE EXCEPTION 'Saldo USDT yang bisa ditarik tidak cukup (tersedia % USDT)', trim_scale(round(GREATEST(LEAST(v_w, v_b), 0), 2)); END IF;
END $$;
REVOKE ALL ON FUNCTION public.bix_fiat_assert_usdt(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_fiat_merchant_end(p_user uuid, p_status text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_only boolean := (public.bix_fiat_rules()->>'merchant_only')::boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.bix_p2p_fiat_orders WHERE (seller_id = p_user OR buyer_id = p_user) AND status IN ('pending_pay','paid','disputed')) THEN
    RAISE EXCEPTION 'Selesaikan pesanan yang masih berjalan dulu'; END IF;
  UPDATE public.bix_p2p_fiat_ads SET status = 'closed', updated_at = now() WHERE seller_id = p_user AND status IN ('open','filled') AND (side = 'buy' OR asset = 'USDT' OR v_only);
  UPDATE public.bix_fiat_merchants SET status = p_status, note = p_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE user_id = p_user;
END $$;
REVOKE ALL ON FUNCTION public.bix_fiat_merchant_end(uuid, text, text) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.bix_p2p_fiat_post(numeric, numeric, numeric, text[], text, text);
CREATE OR REPLACE FUNCTION public.bix_p2p_fiat_post(p_price numeric, p_amount numeric, p_min numeric, p_methods text[], p_currency text DEFAULT 'IDR', p_side text DEFAULT 'sell', p_asset text DEFAULT 'BIX')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); v_bal record; v_id uuid; pp public.bix_p2p_pay_profiles; m text; c record; v_side text := lower(COALESCE(p_side, 'sell')); v_asset text := upper(COALESCE(p_asset, 'BIX')); v_merchant boolean; v_max integer := 5; v_only boolean; v_amt numeric;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id=me) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  SELECT * INTO c FROM public.bix_fiat_currency(p_currency);
  IF c.code IS NULL THEN RAISE EXCEPTION 'Mata uang tidak didukung'; END IF;
  IF v_side NOT IN ('sell','buy') THEN RAISE EXCEPTION 'Jenis iklan tidak valid'; END IF;
  IF v_asset NOT IN ('BIX','USDT') THEN RAISE EXCEPTION 'Aset tidak valid'; END IF;
  v_merchant := public.bix_fiat_is_merchant(me);
  v_only := (public.bix_fiat_rules()->>'merchant_only')::boolean;
  IF v_merchant THEN v_max := 20; END IF;
  IF v_asset = 'USDT' AND NOT v_merchant THEN RAISE EXCEPTION 'USDT lewat Bank/QRIS hanya dilayani Merchant Resmi'; END IF;
  IF v_side = 'buy' AND NOT v_merchant THEN RAISE EXCEPTION 'Iklan beli hanya untuk Merchant Resmi'; END IF;
  IF v_only AND NOT v_merchant THEN RAISE EXCEPTION 'Saat ini hanya Merchant Resmi yang bisa memasang iklan'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_fiat_merchants WHERE user_id=me AND status='suspended') THEN RAISE EXCEPTION 'Status merchant Anda sedang dibekukan'; END IF;
  IF p_price IS NULL OR p_price::text IN ('NaN','Infinity','-Infinity') OR p_price < c.min_price OR p_price > c.max_price THEN
    RAISE EXCEPTION 'Harga per % harus % – % %', v_asset, trim_scale(c.min_price), trim_scale(c.max_price), c.code; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount < 1 OR p_amount > 1000000 THEN RAISE EXCEPTION 'Jumlah 1 – 1.000.000 %', v_asset; END IF;
  v_amt := p_amount;
  IF v_asset = 'USDT' THEN v_amt := round(p_amount, 2); END IF;
  IF p_methods IS NULL OR cardinality(p_methods)=0 THEN RAISE EXCEPTION 'Pilih Bank atau QR'; END IF;
  SELECT * INTO pp FROM public.bix_p2p_pay_profiles WHERE user_id=me;
  FOREACH m IN ARRAY p_methods LOOP
    IF m NOT IN ('bank','qris') THEN RAISE EXCEPTION 'Metode tidak valid'; END IF;
    -- A buy ad pays out, so the advertiser account details are not needed.
    IF v_side = 'sell' AND m='bank' AND (pp.user_id IS NULL OR pp.bank_account='' OR pp.bank_holder='') THEN RAISE EXCEPTION 'Isi rekening bank dulu di Profil Pembayaran'; END IF;
    IF v_side = 'sell' AND m='qris' AND (pp.user_id IS NULL OR pp.qris_path IS NULL) THEN RAISE EXCEPTION 'Unggah QR dulu di Profil Pembayaran'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.bix_p2p_fiat_ads WHERE seller_id=me AND status='open') >= v_max THEN RAISE EXCEPTION 'Batas iklan aktif tercapai'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(me::text));
  IF v_side = 'sell' AND v_asset = 'USDT' THEN
    PERFORM public.bix_fiat_assert_usdt(me, v_amt);
  ELSIF v_side = 'sell' THEN
    PERFORM public.bix_assert_bix_unlocked(me, v_amt);
    SELECT * INTO v_bal FROM public.bix_asset_balances(me);
    IF COALESCE(v_bal.bix_balance,0) < v_amt THEN RAISE EXCEPTION 'Saldo BIX tidak cukup'; END IF;
  END IF;
  INSERT INTO public.bix_p2p_fiat_ads(seller_id, price_idr, amount_bix, remaining_bix, min_idr, methods, currency, side, asset)
  VALUES (me, round(p_price, GREATEST(c.decimals, 2)), v_amt, v_amt, GREATEST(COALESCE(p_min, c.min_order), c.min_order), p_methods, c.code, v_side, v_asset) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.bix_p2p_fiat_take(p_ad uuid, p_amount numeric, p_method text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); a public.bix_p2p_fiat_ads; v_id uuid; v_total numeric; v_dec integer; v_bal record; pp public.bix_p2p_pay_profiles; v_amt numeric;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM public.bix_p2p_fiat_expire();
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id=me) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  IF (SELECT count(*) FROM public.bix_p2p_fiat_orders WHERE COALESCE(taker_id, buyer_id)=me AND status IN ('pending_pay','paid','disputed')) >= 3 THEN RAISE EXCEPTION 'Selesaikan pesanan aktif Anda dulu (maks 3)'; END IF;
  SELECT * INTO a FROM public.bix_p2p_fiat_ads WHERE id=p_ad FOR UPDATE;
  IF a.id IS NULL OR a.status<>'open' THEN RAISE EXCEPTION 'Iklan sudah tidak tersedia'; END IF;
  IF a.seller_id=me THEN RAISE EXCEPTION 'Tidak bisa mengambil iklan sendiri'; END IF;
  IF NOT (p_method = ANY(a.methods)) THEN RAISE EXCEPTION 'Metode pembayaran tidak tersedia'; END IF;
  v_amt := p_amount;
  IF a.asset = 'USDT' THEN v_amt := round(p_amount, 2); END IF;
  IF v_amt IS NULL OR v_amt::text IN ('NaN','Infinity','-Infinity') OR v_amt <= 0 OR v_amt > a.remaining_bix THEN RAISE EXCEPTION 'Jumlah melebihi stok iklan'; END IF;
  SELECT decimals INTO v_dec FROM public.bix_fiat_currency(a.currency);
  v_total := round(v_amt*a.price_idr, COALESCE(v_dec, 0));
  IF v_total < a.min_idr THEN RAISE EXCEPTION 'Minimal pesanan % %', trim_scale(a.min_idr), a.currency; END IF;
  -- USDT and every buy ad exist only while the advertiser is an Official Merchant.
  IF (a.asset = 'USDT' OR a.side = 'buy') AND NOT public.bix_fiat_is_merchant(a.seller_id) THEN RAISE EXCEPTION 'Iklan sudah tidak tersedia'; END IF;
  IF a.side = 'buy' THEN
    -- Cash-out: the member taking the ad is the seller, paid to their own account.
    SELECT * INTO pp FROM public.bix_p2p_pay_profiles WHERE user_id=me;
    IF p_method='bank' AND (pp.user_id IS NULL OR pp.bank_account='' OR pp.bank_holder='') THEN RAISE EXCEPTION 'Isi rekening bank Anda dulu di Profil Pembayaran'; END IF;
    IF p_method='qris' AND (pp.user_id IS NULL OR pp.qris_path IS NULL) THEN RAISE EXCEPTION 'Unggah QR Anda dulu di Profil Pembayaran'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext(me::text));
    IF a.asset = 'USDT' THEN
      PERFORM public.bix_fiat_assert_usdt(me, v_amt);
    ELSE
      PERFORM public.bix_assert_bix_unlocked(me, v_amt);
      SELECT * INTO v_bal FROM public.bix_asset_balances(me);
      IF COALESCE(v_bal.bix_balance,0) < v_amt THEN RAISE EXCEPTION 'Saldo BIX tidak cukup'; END IF;
    END IF;
    INSERT INTO public.bix_p2p_fiat_orders(ad_id, seller_id, buyer_id, taker_id, amount_bix, price_idr, total_idr, method, currency, asset)
    VALUES (a.id, me, a.seller_id, me, v_amt, a.price_idr, v_total, p_method, a.currency, a.asset) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.bix_p2p_fiat_orders(ad_id, seller_id, buyer_id, taker_id, amount_bix, price_idr, total_idr, method, currency, asset)
    VALUES (a.id, a.seller_id, me, me, v_amt, a.price_idr, v_total, p_method, a.currency, a.asset) RETURNING id INTO v_id;
  END IF;
  UPDATE public.bix_p2p_fiat_ads SET remaining_bix=remaining_bix-v_amt, status=CASE WHEN remaining_bix-v_amt<=0 THEN 'filled' ELSE 'open' END, updated_at=now() WHERE id=a.id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.bix_p2p_fiat_post(numeric, numeric, numeric, text[], text, text, text), public.bix_p2p_fiat_take(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_p2p_fiat_post(numeric, numeric, numeric, text[], text, text, text), public.bix_p2p_fiat_take(uuid, numeric, text) TO authenticated;

-- Regression, rolled back: USDT only through merchants, real-inflow treatment, cash-out limited to withdrawable USDT.
DO $$
DECLARE v_owner uuid; v_m uuid; v_ad uuid; v_ord uuid; v_o0 numeric; v_m0 numeric; v_b0 numeric; v_refused boolean;
BEGIN
  SELECT user_id INTO v_owner FROM public.user_roles WHERE role='admin' AND public.bix_is_owner1(user_id) LIMIT 1;
  SELECT r.user_id INTO v_m FROM public.referral_codes r WHERE r.user_id <> v_owner
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.wallet_transactions w WHERE w.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.vusdt_transfers v WHERE v.recipient_id=r.user_id OR v.sender_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.bix_usdt_network_bonuses b WHERE b.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.stakes s WHERE s.user_id=r.user_id)
    AND public.bix_wallet_balance_internal(r.user_id) = 0
    AND public.bix_fiat_lane_open(r.user_id) ORDER BY r.user_id LIMIT 1;
  IF v_owner IS NULL OR v_m IS NULL OR NOT public.bix_fiat_lane_open(v_owner) THEN RAISE EXCEPTION 'fiat USDT regression could not find test accounts'; END IF;
  BEGIN
    v_o0 := public.bix_wallet_balance_internal(v_owner); v_m0 := public.bix_wallet_balance_internal(v_m); v_b0 := public.bix_p2p_bix_delta(v_owner);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    IF public.bix_verified_stake_funds(v_m) <> 0 THEN RAISE EXCEPTION 'test member must start without real funds'; END IF;
    PERFORM public.bix_p2p_set_pay('Maybank', '99887766', 'TEST MEMBER', '');
    v_refused := false;
    BEGIN PERFORM public.bix_p2p_fiat_post(4.4, 5, 3, ARRAY['bank'], 'MYR', 'sell', 'USDT'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'USDT ads are merchant only'; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM public.bix_p2p_set_pay('BCA', '1234567890', 'TEST OWNER', '');
    PERFORM public.bix_fiat_merchant_apply(1000);
    PERFORM public.bix_fiat_merchant_review(v_owner, 'approve', NULL);
    v_ad := public.bix_p2p_fiat_post(4.4, 10, 3, ARRAY['bank'], 'MYR', 'sell', 'USDT');
    IF public.bix_wallet_balance_internal(v_owner) <> v_o0 - 10 THEN RAISE EXCEPTION 'USDT sell ad must be held from the merchant balance'; END IF;
    IF public.bix_p2p_bix_delta(v_owner) <> v_b0 - 1000 THEN RAISE EXCEPTION 'USDT ad must not touch BIX'; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    v_ord := public.bix_p2p_fiat_take(v_ad, 5, 'bank');
    IF (SELECT total_idr FROM public.bix_p2p_fiat_orders WHERE id=v_ord) <> 22 THEN RAISE EXCEPTION 'USDT order total'; END IF;
    IF public.bix_wallet_balance_internal(v_m) <> v_m0 THEN RAISE EXCEPTION 'unpaid order must not credit USDT'; END IF;
    PERFORM public.bix_p2p_fiat_act(v_ord, 'paid', v_m::text || '/proof.jpg');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM public.bix_p2p_fiat_act(v_ord, 'release', NULL);
    IF public.bix_wallet_balance_internal(v_m) <> v_m0 + 5 OR public.bix_wallet_balance_internal(v_owner) <> v_o0 - 10 THEN RAISE EXCEPTION 'release must move exactly 5 USDT'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    IF public.bix_verified_stake_funds(v_m) <> 5 THEN RAISE EXCEPTION 'bought USDT must count as real stake funds, got %', public.bix_verified_stake_funds(v_m); END IF;
    IF public.bix_fiat_usdt_in(v_m, now() - interval '1 hour') <> 0 THEN RAISE EXCEPTION 'purchase must not back an earlier stake'; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    v_ad := public.bix_p2p_fiat_post(4.3, 10, 3, ARRAY['bank'], 'MYR', 'buy', 'USDT');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    v_refused := false;
    BEGIN PERFORM public.bix_p2p_fiat_take(v_ad, 9, 'bank'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'cash-out cannot exceed withdrawable USDT'; END IF;
    v_ord := public.bix_p2p_fiat_take(v_ad, 2, 'bank');
    IF public.bix_wallet_balance_internal(v_m) <> v_m0 + 3 OR public.bix_verified_stake_funds(v_m) <> 3 THEN RAISE EXCEPTION 'cash-out must hold the member USDT'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM public.bix_p2p_fiat_act(v_ord, 'cancel', NULL);
    IF public.bix_wallet_balance_internal(v_m) <> v_m0 + 5 THEN RAISE EXCEPTION 'cancelled cash-out must return the USDT'; END IF;
    PERFORM public.bix_fiat_merchant_review(v_owner, 'release', NULL);
    IF EXISTS (SELECT 1 FROM public.bix_p2p_fiat_ads WHERE seller_id=v_owner AND asset='USDT' AND status='open') THEN RAISE EXCEPTION 'USDT ads close with the merchant role'; END IF;
    IF public.bix_wallet_balance_internal(v_owner) <> v_o0 - 5 THEN RAISE EXCEPTION 'closing returns the unsold USDT'; END IF;
    RAISE EXCEPTION 'bix_fiat_test_rollback';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'bix_fiat_test_rollback' THEN RAISE; END IF;
  END;
END $$;