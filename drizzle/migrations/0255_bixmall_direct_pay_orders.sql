CREATE TABLE public.bix_mall_pay_profiles (
  user_id uuid PRIMARY KEY,
  accept_qris boolean NOT NULL DEFAULT false,
  accept_bank boolean NOT NULL DEFAULT false,
  qris_path text,
  bank_name text NOT NULL DEFAULT '',
  bank_account text NOT NULL DEFAULT '',
  bank_holder text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.bix_mall_pay_profiles TO authenticated;
GRANT ALL ON public.bix_mall_pay_profiles TO service_role;
ALTER TABLE public.bix_mall_pay_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own mall pay profile" ON public.bix_mall_pay_profiles FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

CREATE TABLE public.bix_mall_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  product_id uuid REFERENCES public.bix_member_products(id) ON DELETE SET NULL,
  title text NOT NULL,
  qty integer NOT NULL,
  price_usd numeric NOT NULL,
  total_usd numeric NOT NULL,
  total_idr numeric NOT NULL,
  pay_method text NOT NULL,
  recipient text NOT NULL,
  phone text NOT NULL,
  address text NOT NULL,
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  pay_ref text NOT NULL DEFAULT '',
  paid_confirmed_at timestamptz,
  courier text NOT NULL DEFAULT '',
  tracking_number text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bix_mall_orders_buyer_idx ON public.bix_mall_orders (buyer_id, created_at DESC);
CREATE INDEX bix_mall_orders_seller_idx ON public.bix_mall_orders (seller_id, created_at DESC);
CREATE INDEX bix_mall_orders_product_idx ON public.bix_mall_orders (product_id);
GRANT SELECT ON public.bix_mall_orders TO authenticated;
GRANT ALL ON public.bix_mall_orders TO service_role;
ALTER TABLE public.bix_mall_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mall order parties read" ON public.bix_mall_orders FOR SELECT TO authenticated
  USING (buyer_id = (select auth.uid()) OR seller_id = (select auth.uid()) OR (select public.bix_is_owner1()));

-- Seller saves own bank account / QR.
CREATE OR REPLACE FUNCTION public.bix_mall_pay_set(p_qris boolean, p_bank boolean, p_qris_path text, p_bank_name text, p_bank_account text, p_bank_holder text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); v_path text := nullif(trim(coalesce(p_qris_path,'')),'');
  v_name text := trim(coalesce(p_bank_name,'')); v_acc text := trim(coalesce(p_bank_account,'')); v_holder text := trim(coalesce(p_bank_holder,''));
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF v_path IS NOT NULL AND (length(v_path) > 200 OR v_path NOT LIKE me::text || '/%') THEN RAISE EXCEPTION 'Upload your own QR image'; END IF;
  IF coalesce(p_qris,false) AND v_path IS NULL THEN RAISE EXCEPTION 'Upload your QR image first'; END IF;
  IF coalesce(p_bank,false) AND (length(v_name) < 2 OR length(v_name) > 40 OR v_acc !~ '^[0-9][0-9 -]{4,29}$' OR length(v_holder) < 2 OR length(v_holder) > 80) THEN
    RAISE EXCEPTION 'Complete the bank name, account number and account holder';
  END IF;
  IF length(v_name) > 40 OR length(v_acc) > 30 OR length(v_holder) > 80 THEN RAISE EXCEPTION 'Bank details are too long'; END IF;
  INSERT INTO bix_mall_pay_profiles (user_id, accept_qris, accept_bank, qris_path, bank_name, bank_account, bank_holder, updated_at)
  VALUES (me, coalesce(p_qris,false), coalesce(p_bank,false), v_path, v_name, v_acc, v_holder, now())
  ON CONFLICT (user_id) DO UPDATE SET accept_qris = EXCLUDED.accept_qris, accept_bank = EXCLUDED.accept_bank, qris_path = EXCLUDED.qris_path,
    bank_name = EXCLUDED.bank_name, bank_account = EXCLUDED.bank_account, bank_holder = EXCLUDED.bank_holder, updated_at = now();
END $$;

-- Which sellers accept direct payment (flags only, never the account details) plus the Rupiah reference rate.
CREATE OR REPLACE FUNCTION public.bix_mall_sellers()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'rate', coalesce((SELECT nullif(value->>'usdtIdr','')::numeric FROM app_settings WHERE key = 'bixgo'), 16000),
    'sellers', coalesce((SELECT jsonb_object_agg(p.user_id, jsonb_build_object('qris', p.accept_qris AND p.qris_path IS NOT NULL, 'bank', p.accept_bank AND p.bank_account <> ''))
      FROM bix_mall_pay_profiles p WHERE (p.accept_qris OR p.accept_bank)
        AND EXISTS (SELECT 1 FROM bix_member_products m WHERE m.user_id = p.user_id AND m.status = 'approved')), '{}'::jsonb))
$$;

-- Buyer places an order; the server recomputes the price from the listing.
CREATE OR REPLACE FUNCTION public.bix_mall_order_place(p_product uuid, p_qty integer, p_method text, p_recipient text, p_phone text, p_address text, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); pr record; pf record; m text := lower(coalesce(p_method,'')); rate numeric; usd numeric; new_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_qty IS NULL OR p_qty < 1 OR p_qty > 99 THEN RAISE EXCEPTION 'Quantity must be 1 to 99'; END IF;
  IF m NOT IN ('qris','bank') THEN RAISE EXCEPTION 'Choose QR or bank transfer'; END IF;
  IF length(trim(coalesce(p_recipient,''))) NOT BETWEEN 2 AND 80 OR length(trim(coalesce(p_phone,''))) NOT BETWEEN 6 AND 30
     OR length(trim(coalesce(p_address,''))) NOT BETWEEN 10 AND 400 OR length(coalesce(p_note,'')) > 300 THEN
    RAISE EXCEPTION 'Complete the recipient name, phone and full address';
  END IF;
  SELECT * INTO pr FROM bix_member_products WHERE id = p_product AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Product is not available'; END IF;
  IF pr.user_id = me THEN RAISE EXCEPTION 'You cannot buy your own product'; END IF;
  SELECT * INTO pf FROM bix_mall_pay_profiles WHERE user_id = pr.user_id;
  IF NOT FOUND OR (m = 'qris' AND NOT (pf.accept_qris AND pf.qris_path IS NOT NULL)) OR (m = 'bank' AND NOT (pf.accept_bank AND pf.bank_account <> '')) THEN
    RAISE EXCEPTION 'The seller does not accept this payment method';
  END IF;
  IF (SELECT count(*) FROM bix_mall_orders WHERE buyer_id = me AND status = 'pending') >= 5 THEN
    RAISE EXCEPTION 'Pay or cancel your waiting orders first (max 5)';
  END IF;
  rate := coalesce((SELECT nullif(value->>'usdtIdr','')::numeric FROM app_settings WHERE key = 'bixgo'), 16000);
  usd := round(pr.price_usd * p_qty, 2);
  INSERT INTO bix_mall_orders (buyer_id, seller_id, product_id, title, qty, price_usd, total_usd, total_idr, pay_method, recipient, phone, address, note)
  VALUES (me, pr.user_id, pr.id, pr.title, p_qty, pr.price_usd, usd, ceil(usd * rate / 100) * 100, m, trim(p_recipient), trim(p_phone), trim(p_address), trim(coalesce(p_note,'')))
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- Where to pay: shown only to the two parties, and only while the order waits for payment.
CREATE OR REPLACE FUNCTION public.bix_mall_order_payee(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE o record; pf record; show boolean;
BEGIN
  SELECT * INTO o FROM bix_mall_orders WHERE id = p_id AND (buyer_id = auth.uid() OR seller_id = auth.uid());
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO pf FROM bix_mall_pay_profiles WHERE user_id = o.seller_id;
  show := o.status IN ('pending','paid');
  RETURN jsonb_build_object('method', o.pay_method, 'total_idr', o.total_idr, 'status', o.status,
    'qris_path', CASE WHEN show AND o.pay_method = 'qris' THEN pf.qris_path END,
    'bank_name', CASE WHEN show AND o.pay_method = 'bank' THEN pf.bank_name END,
    'bank_account', CASE WHEN show AND o.pay_method = 'bank' THEN pf.bank_account END,
    'bank_holder', CASE WHEN show AND o.pay_method = 'bank' THEN pf.bank_holder END);
END $$;

-- One status flow for both roles.
CREATE OR REPLACE FUNCTION public.bix_mall_order_set(p_id uuid, p_action text, p_ref text DEFAULT '', p_courier text DEFAULT '', p_tracking text DEFAULT '')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); o record; a text := lower(coalesce(p_action,'')); nxt text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO o FROM bix_mall_orders WHERE id = p_id AND (buyer_id = me OR seller_id = me) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF length(coalesce(p_ref,'')) > 60 OR length(coalesce(p_courier,'')) > 40 OR length(coalesce(p_tracking,'')) > 60 THEN RAISE EXCEPTION 'Text is too long'; END IF;
  IF o.buyer_id = me AND a = 'paid' AND o.status = 'pending' THEN
    UPDATE bix_mall_orders SET status = 'paid', paid_at = now(), pay_ref = trim(coalesce(p_ref,'')), updated_at = now() WHERE id = p_id; nxt := 'paid';
  ELSIF o.buyer_id = me AND a = 'cancel' AND o.status = 'pending' THEN
    UPDATE bix_mall_orders SET status = 'cancelled', updated_at = now() WHERE id = p_id; nxt := 'cancelled';
  ELSIF o.buyer_id = me AND a = 'received' AND o.status = 'shipped' THEN
    UPDATE bix_mall_orders SET status = 'completed', updated_at = now() WHERE id = p_id; nxt := 'completed';
  ELSIF o.seller_id = me AND a = 'confirm' AND o.status IN ('pending','paid') THEN
    UPDATE bix_mall_orders SET status = 'processing', paid_confirmed_at = now(), updated_at = now() WHERE id = p_id; nxt := 'processing';
  ELSIF o.seller_id = me AND a = 'reject' AND o.status IN ('pending','paid') THEN
    UPDATE bix_mall_orders SET status = 'rejected', updated_at = now() WHERE id = p_id; nxt := 'rejected';
  ELSIF o.seller_id = me AND a = 'ship' AND o.status = 'processing' THEN
    IF length(trim(coalesce(p_courier,''))) < 2 THEN RAISE EXCEPTION 'Enter the courier name'; END IF;
    UPDATE bix_mall_orders SET status = 'shipped', courier = trim(p_courier), tracking_number = trim(coalesce(p_tracking,'')), updated_at = now() WHERE id = p_id; nxt := 'shipped';
  ELSE
    RAISE EXCEPTION 'This step is not available for the order now';
  END IF;
  RETURN nxt;
END $$;

-- Buyer may open the seller QR image only for an own order that waits for QR payment.
CREATE OR REPLACE FUNCTION public.bix_mall_qr_visible(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM bix_mall_pay_profiles p JOIN bix_mall_orders o ON o.seller_id = p.user_id
    WHERE p.qris_path = p_name AND o.buyer_id = auth.uid() AND o.pay_method = 'qris' AND o.status IN ('pending','paid'))
$$;

REVOKE EXECUTE ON FUNCTION public.bix_mall_pay_set(boolean, boolean, text, text, text, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.bix_mall_sellers() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.bix_mall_order_place(uuid, integer, text, text, text, text, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.bix_mall_order_payee(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.bix_mall_order_set(uuid, text, text, text, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.bix_mall_qr_visible(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.bix_mall_pay_set(boolean, boolean, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_mall_sellers() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_mall_order_place(uuid, integer, text, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_mall_order_payee(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_mall_order_set(uuid, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bix_mall_qr_visible(text) TO authenticated, service_role;

CREATE POLICY "bixmall buyers read seller qr" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bixgo-merchant' AND public.bix_mall_qr_visible(name));