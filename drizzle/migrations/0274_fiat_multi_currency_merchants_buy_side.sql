-- Bank/QRIS desk: local currencies, official merchants with BIX collateral, merchant buy ads (fast cash-out).
CREATE OR REPLACE FUNCTION public.bix_fiat_currency(p_code text)
RETURNS TABLE(code text, min_price numeric, max_price numeric, min_order numeric, decimals integer)
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT v.code, v.min_price, v.max_price, v.min_order, v.decimals FROM (VALUES
    ('IDR', 100::numeric, 1000000::numeric, 10000::numeric, 0),
    ('MYR', 0.03, 300, 3, 2), ('SGD', 0.01, 90, 1, 2), ('CNY', 0.05, 450, 5, 2),
    ('INR', 0.5, 5500, 50, 2), ('AED', 0.02, 250, 3, 2), ('ZAR', 0.1, 1200, 10, 2)
  ) v(code, min_price, max_price, min_order, decimals) WHERE v.code = upper(trim(COALESCE(p_code, '')))
$$;

ALTER TABLE public.bix_p2p_fiat_ads ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IDR', ADD COLUMN IF NOT EXISTS side text NOT NULL DEFAULT 'sell';
ALTER TABLE public.bix_p2p_fiat_ads ADD CONSTRAINT bix_p2p_fiat_ads_side_chk CHECK (side IN ('sell','buy'));
ALTER TABLE public.bix_p2p_fiat_orders ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IDR', ADD COLUMN IF NOT EXISTS taker_id uuid;
COMMENT ON COLUMN public.bix_p2p_fiat_ads.seller_id IS 'The advertiser. For side=buy this member buys BIX and pays the local currency.';
COMMENT ON COLUMN public.bix_p2p_fiat_ads.price_idr IS 'Price per BIX in the ad currency (legacy name).';
COMMENT ON COLUMN public.bix_p2p_fiat_ads.min_idr IS 'Minimum order in the ad currency (legacy name).';
COMMENT ON COLUMN public.bix_p2p_fiat_orders.price_idr IS 'Price per BIX in the order currency (legacy name).';
COMMENT ON COLUMN public.bix_p2p_fiat_orders.total_idr IS 'Order total in the order currency (legacy name).';
CREATE INDEX IF NOT EXISTS bix_p2p_fiat_ads_market_idx ON public.bix_p2p_fiat_ads (currency, side, status);
CREATE INDEX IF NOT EXISTS bix_p2p_fiat_orders_taker_idx ON public.bix_p2p_fiat_orders (taker_id);

CREATE TABLE public.bix_fiat_merchants (
  user_id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','released','rejected')),
  collateral_bix numeric NOT NULL CHECK (collateral_bix > 0),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
GRANT SELECT ON public.bix_fiat_merchants TO authenticated;
GRANT ALL ON public.bix_fiat_merchants TO service_role;
ALTER TABLE public.bix_fiat_merchants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "fiat merchants visible" ON public.bix_fiat_merchants FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR status = 'active' OR (SELECT public.bix_is_owner1()));
CREATE INDEX bix_fiat_merchants_status_idx ON public.bix_fiat_merchants (status);

CREATE OR REPLACE FUNCTION public.bix_fiat_rules()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'merchant_only', COALESCE((s.v->>'merchant_only')::boolean, false),
    'min_collateral_bix', GREATEST(COALESCE((s.v->>'min_collateral_bix')::numeric, 1000), 1))
  FROM (SELECT (SELECT value FROM public.app_settings WHERE key = 'fiat_gateway') AS v) s
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_is_merchant(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.bix_fiat_merchants WHERE user_id = p_user AND status = 'active')
$$;

-- Escrow: open sell ads, running orders and merchant collateral are all held out of the BIX balance.
CREATE OR REPLACE FUNCTION public.bix_p2p_bix_delta(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE((SELECT SUM(CASE WHEN buyer_id=p_user THEN amount_bix ELSE 0 END) - SUM(CASE WHEN seller_id=p_user THEN amount_bix ELSE 0 END) FROM public.bix_p2p_fills WHERE seller_id=p_user OR buyer_id=p_user),0)
   - COALESCE((SELECT SUM(remaining_bix) FROM public.bix_p2p_offers WHERE user_id=p_user AND side='SELL' AND status='open'),0)
   - COALESCE((SELECT SUM(remaining_bix) FROM public.bix_p2p_fiat_ads WHERE seller_id=p_user AND status='open' AND side='sell'),0)
   - COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders WHERE seller_id=p_user AND status IN ('pending_pay','paid','disputed','released')),0)
   + COALESCE((SELECT SUM(amount_bix) FROM public.bix_p2p_fiat_orders WHERE buyer_id=p_user AND status='released'),0)
   - COALESCE((SELECT collateral_bix FROM public.bix_fiat_merchants WHERE user_id=p_user AND status IN ('pending','active','suspended')),0)
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_me()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('open', public.bix_fiat_lane_open(auth.uid())) || public.bix_fiat_rules()
    || jsonb_build_object('merchant', (SELECT jsonb_build_object('status', status, 'collateral_bix', collateral_bix, 'note', note) FROM public.bix_fiat_merchants WHERE user_id = auth.uid()))
$$;

CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_admin()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  SELECT value INTO v FROM public.app_settings WHERE key = 'fiat_gateway';
  RETURN jsonb_build_object('admin1', public.bix_fiat_lane_allows(v, false), 'admin2', public.bix_fiat_lane_allows(v, true)) || public.bix_fiat_rules();
END $$;

-- Switches keep the merchant rules stored beside them.
CREATE OR REPLACE FUNCTION public.bix_fiat_gateway_set(p_admin1 boolean, p_admin2 boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_admin1 IS NULL OR p_admin2 IS NULL THEN RAISE EXCEPTION 'Nilai saklar tidak lengkap'; END IF;
  v := COALESCE((SELECT value FROM public.app_settings WHERE key = 'fiat_gateway'), '{}'::jsonb) || jsonb_build_object('admin1', p_admin1, 'admin2', p_admin2);
  UPDATE public.app_settings SET value = v WHERE key = 'fiat_gateway';
  IF NOT FOUND THEN INSERT INTO public.app_settings(key, value) VALUES ('fiat_gateway', v); END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_rules_set(p_merchant_only boolean, p_min_collateral numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  IF p_merchant_only IS NULL OR p_min_collateral IS NULL OR p_min_collateral::text IN ('NaN','Infinity','-Infinity') OR p_min_collateral < 1 OR p_min_collateral > 10000000 THEN
    RAISE EXCEPTION 'Agunan minimal harus 1 – 10.000.000 BIX'; END IF;
  v := COALESCE((SELECT value FROM public.app_settings WHERE key = 'fiat_gateway'), '{}'::jsonb)
    || jsonb_build_object('merchant_only', p_merchant_only, 'min_collateral_bix', round(p_min_collateral, 2));
  UPDATE public.app_settings SET value = v WHERE key = 'fiat_gateway';
  IF NOT FOUND THEN INSERT INTO public.app_settings(key, value) VALUES ('fiat_gateway', v); END IF;
  RETURN public.bix_fiat_rules();
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_merchant_apply(p_collateral numeric)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); v_min numeric; v_bal record; pp public.bix_p2p_pay_profiles; v_st text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id = me) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  IF NOT public.bix_fiat_lane_open(me) THEN RAISE EXCEPTION 'Pembayaran Bank/QRIS sedang ditutup untuk jaringan Anda'; END IF;
  v_min := (public.bix_fiat_rules()->>'min_collateral_bix')::numeric;
  IF p_collateral IS NULL OR p_collateral::text IN ('NaN','Infinity','-Infinity') OR p_collateral < v_min OR p_collateral > 10000000 THEN
    RAISE EXCEPTION 'Agunan minimal % BIX', trim_scale(v_min); END IF;
  SELECT * INTO pp FROM public.bix_p2p_pay_profiles WHERE user_id = me;
  IF pp.user_id IS NULL OR ((pp.bank_account = '' OR pp.bank_holder = '') AND pp.qris_path IS NULL) THEN RAISE EXCEPTION 'Isi profil pembayaran dulu'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(me::text));
  SELECT status INTO v_st FROM public.bix_fiat_merchants WHERE user_id = me FOR UPDATE;
  IF v_st IN ('pending','active','suspended') THEN RAISE EXCEPTION 'Pengajuan merchant Anda sudah tercatat'; END IF;
  PERFORM public.bix_assert_bix_unlocked(me, p_collateral);
  SELECT * INTO v_bal FROM public.bix_asset_balances(me);
  IF COALESCE(v_bal.bix_balance, 0) < p_collateral THEN RAISE EXCEPTION 'Saldo BIX tidak cukup untuk agunan'; END IF;
  INSERT INTO public.bix_fiat_merchants(user_id, status, collateral_bix) VALUES (me, 'pending', round(p_collateral, 2))
  ON CONFLICT (user_id) DO UPDATE SET status = 'pending', collateral_bix = EXCLUDED.collateral_bix, note = NULL, created_at = now(), reviewed_at = NULL, reviewed_by = NULL;
  RETURN 'pending';
END $$;

-- Ends the merchant role and returns the collateral; refused while an order is still running.
CREATE OR REPLACE FUNCTION public.bix_fiat_merchant_end(p_user uuid, p_status text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_only boolean := (public.bix_fiat_rules()->>'merchant_only')::boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.bix_p2p_fiat_orders WHERE (seller_id = p_user OR buyer_id = p_user) AND status IN ('pending_pay','paid','disputed')) THEN
    RAISE EXCEPTION 'Selesaikan pesanan yang masih berjalan dulu'; END IF;
  UPDATE public.bix_p2p_fiat_ads SET status = 'closed', updated_at = now() WHERE seller_id = p_user AND status IN ('open','filled') AND (side = 'buy' OR v_only);
  UPDATE public.bix_fiat_merchants SET status = p_status, note = p_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE user_id = p_user;
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_merchant_resign()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); v_st text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT status INTO v_st FROM public.bix_fiat_merchants WHERE user_id = me FOR UPDATE;
  IF v_st IS NULL OR v_st NOT IN ('pending','active') THEN RAISE EXCEPTION 'Tidak ada status merchant yang bisa dilepas. Akun yang dibekukan menunggu keputusan Admin 1.'; END IF;
  PERFORM public.bix_fiat_merchant_end(me, 'released', 'Dilepas atas permintaan sendiri');
  RETURN 'released';
END $$;

CREATE OR REPLACE FUNCTION public.bix_fiat_merchant_review(p_user uuid, p_action text, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_st text; v_note text := NULLIF(left(trim(COALESCE(p_note, '')), 200), '');
BEGIN
  IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 only'; END IF;
  SELECT status INTO v_st FROM public.bix_fiat_merchants WHERE user_id = p_user FOR UPDATE;
  IF v_st IS NULL THEN RAISE EXCEPTION 'Merchant tidak ditemukan'; END IF;
  IF p_action = 'approve' AND v_st = 'pending' THEN
    UPDATE public.bix_fiat_merchants SET status = 'active', note = v_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE user_id = p_user;
  ELSIF p_action = 'reject' AND v_st = 'pending' THEN
    PERFORM public.bix_fiat_merchant_end(p_user, 'rejected', v_note);
  ELSIF p_action = 'suspend' AND v_st = 'active' THEN
    -- Frozen: no new ads or orders, collateral stays held until Admin 1 decides.
    UPDATE public.bix_p2p_fiat_ads SET status = 'closed', updated_at = now() WHERE seller_id = p_user AND status IN ('open','filled');
    UPDATE public.bix_fiat_merchants SET status = 'suspended', note = v_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE user_id = p_user;
  ELSIF p_action = 'resume' AND v_st = 'suspended' THEN
    UPDATE public.bix_fiat_merchants SET status = 'active', note = v_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE user_id = p_user;
  ELSIF p_action = 'release' AND v_st IN ('pending','active','suspended') THEN
    PERFORM public.bix_fiat_merchant_end(p_user, 'released', v_note);
  ELSE RAISE EXCEPTION 'Aksi tidak berlaku untuk status ini'; END IF;
  RETURN p_action;
END $$;

DROP FUNCTION IF EXISTS public.bix_p2p_fiat_post(numeric, numeric, numeric, text[]);
CREATE OR REPLACE FUNCTION public.bix_p2p_fiat_post(p_price numeric, p_amount numeric, p_min numeric, p_methods text[], p_currency text DEFAULT 'IDR', p_side text DEFAULT 'sell')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); v_bal record; v_id uuid; pp public.bix_p2p_pay_profiles; m text; c record; v_side text := lower(COALESCE(p_side, 'sell')); v_merchant boolean; v_max integer := 5; v_only boolean;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id=me) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  SELECT * INTO c FROM public.bix_fiat_currency(p_currency);
  IF c.code IS NULL THEN RAISE EXCEPTION 'Mata uang tidak didukung'; END IF;
  IF v_side NOT IN ('sell','buy') THEN RAISE EXCEPTION 'Jenis iklan tidak valid'; END IF;
  v_merchant := public.bix_fiat_is_merchant(me);
  v_only := (public.bix_fiat_rules()->>'merchant_only')::boolean;
  IF v_merchant THEN v_max := 20; END IF;
  IF v_side = 'buy' AND NOT v_merchant THEN RAISE EXCEPTION 'Iklan beli hanya untuk Merchant Resmi'; END IF;
  IF v_only AND NOT v_merchant THEN RAISE EXCEPTION 'Saat ini hanya Merchant Resmi yang bisa memasang iklan'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_fiat_merchants WHERE user_id=me AND status='suspended') THEN RAISE EXCEPTION 'Status merchant Anda sedang dibekukan'; END IF;
  IF p_price IS NULL OR p_price::text IN ('NaN','Infinity','-Infinity') OR p_price < c.min_price OR p_price > c.max_price THEN
    RAISE EXCEPTION 'Harga per BIX harus % – % %', trim_scale(c.min_price), trim_scale(c.max_price), c.code; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount < 1 OR p_amount > 1000000 THEN RAISE EXCEPTION 'Jumlah 1 – 1.000.000 BIX'; END IF;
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
  IF v_side = 'sell' THEN
    PERFORM public.bix_assert_bix_unlocked(me, p_amount);
    SELECT * INTO v_bal FROM public.bix_asset_balances(me);
    IF COALESCE(v_bal.bix_balance,0) < p_amount THEN RAISE EXCEPTION 'Saldo BIX tidak cukup'; END IF;
  END IF;
  INSERT INTO public.bix_p2p_fiat_ads(seller_id, price_idr, amount_bix, remaining_bix, min_idr, methods, currency, side)
  VALUES (me, round(p_price, GREATEST(c.decimals, 2)), p_amount, p_amount, GREATEST(COALESCE(p_min, c.min_order), c.min_order), p_methods, c.code, v_side) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.bix_p2p_fiat_take(p_ad uuid, p_amount numeric, p_method text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE me uuid := auth.uid(); a public.bix_p2p_fiat_ads; v_id uuid; v_total numeric; v_dec integer; v_bal record; pp public.bix_p2p_pay_profiles;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  PERFORM public.bix_p2p_fiat_expire();
  IF EXISTS (SELECT 1 FROM public.bix_clone_accounts WHERE user_id=me) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  IF (SELECT count(*) FROM public.bix_p2p_fiat_orders WHERE COALESCE(taker_id, buyer_id)=me AND status IN ('pending_pay','paid','disputed')) >= 3 THEN RAISE EXCEPTION 'Selesaikan pesanan aktif Anda dulu (maks 3)'; END IF;
  SELECT * INTO a FROM public.bix_p2p_fiat_ads WHERE id=p_ad FOR UPDATE;
  IF a.id IS NULL OR a.status<>'open' THEN RAISE EXCEPTION 'Iklan sudah tidak tersedia'; END IF;
  IF a.seller_id=me THEN RAISE EXCEPTION 'Tidak bisa mengambil iklan sendiri'; END IF;
  IF NOT (p_method = ANY(a.methods)) THEN RAISE EXCEPTION 'Metode pembayaran tidak tersedia'; END IF;
  IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount <= 0 OR p_amount > a.remaining_bix THEN RAISE EXCEPTION 'Jumlah melebihi stok iklan'; END IF;
  SELECT decimals INTO v_dec FROM public.bix_fiat_currency(a.currency);
  v_total := round(p_amount*a.price_idr, COALESCE(v_dec, 0));
  IF v_total < a.min_idr THEN RAISE EXCEPTION 'Minimal pesanan % %', trim_scale(a.min_idr), a.currency; END IF;
  IF a.side = 'buy' THEN
    -- Cash-out: the member taking the ad is the BIX seller, paid to their own account.
    IF NOT public.bix_fiat_is_merchant(a.seller_id) THEN RAISE EXCEPTION 'Iklan sudah tidak tersedia'; END IF;
    SELECT * INTO pp FROM public.bix_p2p_pay_profiles WHERE user_id=me;
    IF p_method='bank' AND (pp.user_id IS NULL OR pp.bank_account='' OR pp.bank_holder='') THEN RAISE EXCEPTION 'Isi rekening bank Anda dulu di Profil Pembayaran'; END IF;
    IF p_method='qris' AND (pp.user_id IS NULL OR pp.qris_path IS NULL) THEN RAISE EXCEPTION 'Unggah QR Anda dulu di Profil Pembayaran'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext(me::text));
    PERFORM public.bix_assert_bix_unlocked(me, p_amount);
    SELECT * INTO v_bal FROM public.bix_asset_balances(me);
    IF COALESCE(v_bal.bix_balance,0) < p_amount THEN RAISE EXCEPTION 'Saldo BIX tidak cukup'; END IF;
    INSERT INTO public.bix_p2p_fiat_orders(ad_id, seller_id, buyer_id, taker_id, amount_bix, price_idr, total_idr, method, currency)
    VALUES (a.id, me, a.seller_id, me, p_amount, a.price_idr, v_total, p_method, a.currency) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.bix_p2p_fiat_orders(ad_id, seller_id, buyer_id, taker_id, amount_bix, price_idr, total_idr, method, currency)
    VALUES (a.id, a.seller_id, me, me, p_amount, a.price_idr, v_total, p_method, a.currency) RETURNING id INTO v_id;
  END IF;
  UPDATE public.bix_p2p_fiat_ads SET remaining_bix=remaining_bix-p_amount, status=CASE WHEN remaining_bix-p_amount<=0 THEN 'filled' ELSE 'open' END, updated_at=now() WHERE id=a.id;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.bix_fiat_rules(), public.bix_fiat_is_merchant(uuid), public.bix_fiat_merchant_end(uuid, text, text), public.bix_p2p_bix_delta(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bix_fiat_currency(text), public.bix_fiat_gateway_me(), public.bix_fiat_gateway_admin(), public.bix_fiat_gateway_set(boolean, boolean), public.bix_fiat_rules_set(boolean, numeric),
  public.bix_fiat_merchant_apply(numeric), public.bix_fiat_merchant_resign(), public.bix_fiat_merchant_review(uuid, text, text),
  public.bix_p2p_fiat_post(numeric, numeric, numeric, text[], text, text), public.bix_p2p_fiat_take(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bix_fiat_gateway_me(), public.bix_fiat_gateway_admin(), public.bix_fiat_gateway_set(boolean, boolean), public.bix_fiat_rules_set(boolean, numeric),
  public.bix_fiat_merchant_apply(numeric), public.bix_fiat_merchant_resign(), public.bix_fiat_merchant_review(uuid, text, text),
  public.bix_p2p_fiat_post(numeric, numeric, numeric, text[], text, text), public.bix_p2p_fiat_take(uuid, numeric, text) TO authenticated;

-- Regression on real rules, rolled back: collateral lock, merchant-only buy ads, MYR totals, cash-out escrow and its return.
DO $$
DECLARE v_owner uuid; v_m uuid; v_ad uuid; v_ord uuid; v_o0 numeric; v_m0 numeric; o public.bix_p2p_fiat_orders; v_refused boolean;
BEGIN
  IF (SELECT min_order FROM public.bix_fiat_currency('myr')) <> 3 THEN RAISE EXCEPTION 'currency catalogue'; END IF;
  IF EXISTS (SELECT 1 FROM public.bix_fiat_currency('USD')) THEN RAISE EXCEPTION 'unknown currency must be refused'; END IF;
  SELECT user_id INTO v_owner FROM public.user_roles WHERE role='admin' AND public.bix_is_owner1(user_id) LIMIT 1;
  SELECT r.user_id INTO v_m FROM public.referral_codes r WHERE r.user_id <> v_owner
    AND NOT EXISTS (SELECT 1 FROM public.bix_clone_accounts c WHERE c.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id=r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.user_id=r.user_id)
    AND public.bix_fiat_lane_open(r.user_id) ORDER BY r.user_id LIMIT 1;
  IF v_owner IS NULL OR v_m IS NULL OR NOT public.bix_fiat_lane_open(v_owner) THEN RAISE NOTICE 'fiat regression skipped'; RETURN; END IF;
  BEGIN
    v_o0 := public.bix_p2p_bix_delta(v_owner); v_m0 := public.bix_p2p_bix_delta(v_m);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM public.bix_p2p_set_pay('BCA', '1234567890', 'TEST OWNER', '');
    PERFORM public.bix_fiat_merchant_apply(1000);
    IF public.bix_p2p_bix_delta(v_owner) <> v_o0 - 1000 THEN RAISE EXCEPTION 'collateral must be held on apply'; END IF;
    IF public.bix_fiat_is_merchant(v_owner) THEN RAISE EXCEPTION 'pending is not a merchant'; END IF;
    PERFORM public.bix_fiat_merchant_review(v_owner, 'approve', NULL);
    v_ad := public.bix_p2p_fiat_post(2.2, 10, 3, ARRAY['bank'], 'MYR', 'sell');
    IF public.bix_p2p_bix_delta(v_owner) <> v_o0 - 1010 THEN RAISE EXCEPTION 'sell ad must be held'; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    v_refused := false;
    BEGIN PERFORM public.bix_p2p_fiat_post(2.2, 1, 3, ARRAY['bank'], 'MYR', 'buy'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'buy ads are merchant only'; END IF;
    v_refused := false;
    BEGIN PERFORM public.bix_fiat_merchant_review(v_m, 'approve', NULL); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'review is Owner 1 only'; END IF;
    v_ord := public.bix_p2p_fiat_take(v_ad, 5, 'bank');
    SELECT * INTO o FROM public.bix_p2p_fiat_orders WHERE id=v_ord;
    IF o.currency <> 'MYR' OR o.total_idr <> 11 OR o.buyer_id <> v_m THEN RAISE EXCEPTION 'MYR order total'; END IF;
    PERFORM public.bix_p2p_fiat_act(v_ord, 'paid', v_m::text || '/proof.jpg');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    PERFORM public.bix_p2p_fiat_act(v_ord, 'release', NULL);
    IF public.bix_p2p_bix_delta(v_m) <> v_m0 + 5 OR public.bix_p2p_bix_delta(v_owner) <> v_o0 - 1010 THEN RAISE EXCEPTION 'release must move exactly 5 BIX'; END IF;

    v_ad := public.bix_p2p_fiat_post(2, 10, 3, ARRAY['bank'], 'MYR', 'buy');
    IF public.bix_p2p_bix_delta(v_owner) <> v_o0 - 1010 THEN RAISE EXCEPTION 'buy ad must not hold BIX'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
    v_refused := false;
    BEGIN PERFORM public.bix_p2p_fiat_take(v_ad, 2, 'bank'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'cash-out needs the member account details'; END IF;
    PERFORM public.bix_p2p_set_pay('Maybank', '99887766', 'TEST MEMBER', '');
    v_refused := false;
    BEGIN PERFORM public.bix_p2p_fiat_take(v_ad, 9, 'bank'); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'cash-out cannot exceed the member BIX balance'; END IF;
    v_ord := public.bix_p2p_fiat_take(v_ad, 2, 'bank');
    SELECT * INTO o FROM public.bix_p2p_fiat_orders WHERE id=v_ord;
    IF o.seller_id <> v_m OR o.buyer_id <> v_owner OR public.bix_p2p_bix_delta(v_m) <> v_m0 + 3 THEN RAISE EXCEPTION 'cash-out must hold the member BIX'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    v_refused := false;
    BEGIN PERFORM public.bix_fiat_merchant_review(v_owner, 'release', NULL); EXCEPTION WHEN OTHERS THEN v_refused := true; END;
    IF NOT v_refused THEN RAISE EXCEPTION 'collateral stays while an order runs'; END IF;
    PERFORM public.bix_p2p_fiat_act(v_ord, 'cancel', NULL);
    IF public.bix_p2p_bix_delta(v_m) <> v_m0 + 5 THEN RAISE EXCEPTION 'cancelled cash-out must return the BIX'; END IF;
    PERFORM public.bix_fiat_merchant_review(v_owner, 'release', NULL);
    IF public.bix_p2p_bix_delta(v_owner) <> v_o0 - 10 THEN RAISE EXCEPTION 'release must return the collateral only'; END IF;
    RAISE EXCEPTION 'bix_fiat_test_rollback';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'bix_fiat_test_rollback' THEN RAISE; END IF;
  END;
END $$;