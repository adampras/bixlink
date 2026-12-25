-- One spendable BIXP figure: spins, gifts and conversion take the same per-member lock, and gifts also subtract BIXP already spent on spins.
-- Full bodies restated here so the spin deduction no longer exists only as a text patch.

CREATE OR REPLACE FUNCTION public.bix_mining_conversion_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE cfg jsonb; consumed numeric; credited numeric; pool_used numeric; bal numeric; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
SELECT value INTO cfg FROM public.app_settings WHERE key='mining_conversion'; SELECT coalesce(sum(amount_vbix),0),coalesce(sum(amount_bix),0) INTO consumed,credited FROM public.bix_mining_conversions WHERE user_id=auth.uid(); consumed:=consumed+public.bix_spin_vbix_spent(auth.uid()); pool_used:=public.bixgo_map_pool_used(); SELECT bix_balance INTO bal FROM public.bix_asset_balances(auth.uid());
RETURN jsonb_build_object('enabled',coalesce((cfg->>'enabled')::boolean,false),'vbixPerBix',(cfg->>'vbixPerBix')::numeric,'consumedVbix',consumed,'convertedBix',credited,'poolUsed',pool_used,'bixBalance',bal); END $function$;

CREATE OR REPLACE FUNCTION public.bix_mining_convert()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE cfg jsonb; rate numeric; available numeric; consumed numeric; credited numeric; pool_used numeric; amount numeric; allocation uuid; BEGIN PERFORM pg_advisory_xact_lock(hashtext('bix_vbix_spend:' || auth.uid()::text));
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid') THEN RAISE EXCEPTION 'Verifikasi email diperlukan'; END IF;
IF EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
PERFORM pg_advisory_xact_lock(hashtext('bix_mining_marketing_pool')); SELECT value INTO cfg FROM public.app_settings WHERE key='mining_conversion' FOR UPDATE;
IF NOT coalesce((cfg->>'enabled')::boolean,false) THEN RAISE EXCEPTION 'Konversi vBIX sedang ditutup'; END IF;
rate:=(cfg->>'vbixPerBix')::numeric; IF rate IS NULL OR rate<=0 OR rate>1000000000 OR rate::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Nilai konversi belum ditentukan'; END IF;
PERFORM public.bix_mining_settle(); SELECT coalesce(sum(amount_vbix),0),coalesce(sum(amount_bix),0) INTO consumed,credited FROM public.bix_mining_conversions WHERE user_id=auth.uid(); consumed:=consumed+public.bix_spin_vbix_spent(auth.uid()); pool_used:=public.bixgo_map_pool_used();
SELECT coalesce(sum(amount_vbix),0)-consumed INTO available FROM public.bix_vbix_ledger WHERE user_id=auth.uid(); amount:=trunc(greatest(0,least(available/rate,100-credited,1000000-pool_used)),6);
IF amount<=0 THEN RAISE EXCEPTION 'Saldo vBIX belum cukup atau batas konversi tercapai'; END IF;
INSERT INTO public.bix_allocations(user_id,amount_bix,note,created_by) VALUES(auth.uid(),amount,'Marketing & Community: vBIX conversion',auth.uid()) RETURNING id INTO allocation; INSERT INTO public.bix_mining_conversions(user_id,amount_vbix,amount_bix,vbix_per_bix,allocation_id) VALUES(auth.uid(),amount*rate,amount,rate,allocation); RETURN public.bix_mining_conversion_status(); END $function$;

CREATE OR REPLACE FUNCTION public.bix_spin_play(p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid := auth.uid(); c public.bix_spin_control; v_day date := public.bix_spin_day(); v_stake numeric; v_spins int;
  v_free int; v_bixp int; v_remaining numeric; v_total bigint; v_r bigint; v_seg int; v_prize numeric; v_bal numeric; v_cost numeric := 0; v_alloc uuid;
BEGIN PERFORM pg_advisory_xact_lock(hashtext('bix_vbix_spend:' || auth.uid()::text));
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF p_source IS NULL OR p_source NOT IN ('free','bixp') THEN RAISE EXCEPTION 'Invalid spin type'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL AND lower(email) NOT LIKE '%@wallet.bixlink.invalid') THEN RAISE EXCEPTION 'Verifikasi email diperlukan'; END IF;
  IF EXISTS(SELECT 1 FROM public.bix_clone_accounts WHERE user_id = v_uid) THEN RAISE EXCEPTION 'Not available for this account'; END IF;
  IF NOT public.bix_spin_open_for(v_uid) THEN RAISE EXCEPTION 'BIX SPIN belum dibuka'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bix_spin_pool'));
  SELECT * INTO c FROM public.bix_spin_control WHERE id = 1 FOR UPDATE;
  v_remaining := c.budget_bix - c.used_bix;
  IF v_remaining <= 0 THEN RAISE EXCEPTION 'Kuota hadiah SPIN sedang habis'; END IF;
  SELECT stake, spins INTO v_stake, v_spins FROM public.bix_spin_quota(v_uid);
  SELECT count(*) FILTER (WHERE source = 'free'), count(*) FILTER (WHERE source = 'bixp') INTO v_free, v_bixp FROM public.bix_spin_plays WHERE user_id = v_uid AND day = v_day;
  IF p_source = 'free' THEN
    IF v_free >= v_spins THEN RAISE EXCEPTION 'Jatah putaran gratis hari ini sudah habis'; END IF;
  ELSE
    IF v_free < v_spins THEN RAISE EXCEPTION 'Gunakan jatah putaran gratis terlebih dahulu'; END IF;
    IF v_bixp >= c.vbix_daily_max THEN RAISE EXCEPTION 'Batas putaran BIXP hari ini tercapai'; END IF;
    PERFORM public.bix_mining_settle();
    v_bal := COALESCE((SELECT sum(amount_vbix) FROM public.bix_vbix_ledger WHERE user_id = v_uid), 0)
           - COALESCE((SELECT sum(amount_vbix) FROM public.bix_mining_conversions WHERE user_id = v_uid), 0)
           - public.bix_spin_vbix_spent(v_uid);
    IF v_bal < c.vbix_cost THEN RAISE EXCEPTION 'BIXP belum cukup untuk satu putaran'; END IF;
    v_cost := c.vbix_cost;
  END IF;
  SELECT COALESCE(sum((s->>'w')::bigint), 0) INTO v_total FROM jsonb_array_elements(c.segments) s WHERE (s->>'bix')::numeric <= v_remaining;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Kuota hadiah SPIN sedang habis'; END IF;
  v_r := (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % v_total;
  SELECT q.idx, q.bix INTO v_seg, v_prize FROM (
    SELECT (o - 1)::int AS idx, (s->>'bix')::numeric AS bix, sum((s->>'w')::bigint) OVER (ORDER BY o) AS acc
    FROM jsonb_array_elements(c.segments) WITH ORDINALITY x(s, o) WHERE (s->>'bix')::numeric <= v_remaining) q
  WHERE q.acc > v_r ORDER BY q.acc, q.idx LIMIT 1;
  IF v_seg IS NULL THEN RAISE EXCEPTION 'Spin could not be drawn'; END IF;
  IF v_prize > 0 THEN
    INSERT INTO public.bix_allocations(user_id, amount_bix, note, created_by) VALUES (v_uid, v_prize, 'BIX SPIN: hadiah putaran', v_uid) RETURNING id INTO v_alloc;
  END IF;
  INSERT INTO public.bix_spin_plays(user_id, day, source, vbix_spent, prize_bix, segment, allocation_id) VALUES (v_uid, v_day, p_source, v_cost, v_prize, v_seg, v_alloc);
  UPDATE public.bix_spin_control SET used_bix = used_bix + v_prize WHERE id = 1;
  RETURN jsonb_build_object('segment', v_seg, 'prize', v_prize, 'state', public.bix_spin_state());
END $function$;

CREATE OR REPLACE FUNCTION public.bixtok_send_gift(p_gift uuid, p_live uuid, p_video uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.bixtok_config; g public.bixtok_gifts; v_to uuid; v_bal numeric; v_from_code text; v_to_code text; v_name text; v_id uuid;
BEGIN PERFORM pg_advisory_xact_lock(hashtext('bix_vbix_spend:' || auth.uid()::text));
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO c FROM public.bixtok_config WHERE id = 1;
  IF NOT c.enabled OR NOT c.gifts_enabled THEN RAISE EXCEPTION 'Gifts are closed right now'; END IF;
  SELECT * INTO g FROM public.bixtok_gifts WHERE id = p_gift AND enabled;
  IF g.id IS NULL THEN RAISE EXCEPTION 'Gift not available'; END IF;
  IF g.currency = 'BIXP' AND NOT COALESCE((c.features->>'bixp_gifts')::boolean, true) THEN RAISE EXCEPTION 'BIXP gifts are closed'; END IF;
  IF g.currency = 'BIX' AND NOT COALESCE((c.features->>'bix_gifts')::boolean, true) THEN RAISE EXCEPTION 'BIX gifts are closed'; END IF;
  IF p_live IS NOT NULL THEN SELECT host_id INTO v_to FROM public.bixtok_lives WHERE id = p_live AND status = 'live';
  ELSIF p_video IS NOT NULL THEN SELECT creator_id INTO v_to FROM public.bixtok_videos WHERE id = p_video AND enabled; END IF;
  IF v_to IS NULL THEN RAISE EXCEPTION 'This creator cannot receive gifts yet'; END IF;
  IF v_to = auth.uid() THEN RAISE EXCEPTION 'You cannot gift yourself'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text));
  IF g.currency = 'BIXP' THEN
    SELECT COALESCE(SUM(amount_vbix),0) INTO v_bal FROM public.bix_vbix_ledger WHERE user_id = auth.uid(); v_bal := v_bal - public.bix_spin_vbix_spent(auth.uid());
    IF v_bal < g.price THEN RAISE EXCEPTION 'Insufficient BIXP'; END IF;
    INSERT INTO public.bix_vbix_ledger(user_id, source_user, kind, level, amount_vbix) VALUES (auth.uid(), v_to, 'bixtok', 0, -g.price), (v_to, auth.uid(), 'bixtok', 0, g.price);
  ELSE
    SELECT bix_balance INTO v_bal FROM public.bix_asset_balances(auth.uid());
    IF COALESCE(v_bal,0) < g.price THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
    SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id = auth.uid();
    SELECT code INTO v_to_code FROM public.referral_codes WHERE user_id = v_to;
    IF v_from_code IS NULL OR v_to_code IS NULL THEN RAISE EXCEPTION 'Member code not ready'; END IF;
    INSERT INTO public.bix_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_bix, note) VALUES (auth.uid(), v_to, v_from_code, v_to_code, g.price, 'BIXTOK gift: ' || g.name);
  END IF;
  INSERT INTO public.bixtok_gift_tx(sender_id, recipient_id, gift_id, gift_name, currency, amount, live_id, video_id) VALUES (auth.uid(), v_to, g.id, g.name, g.currency, g.price, p_live, p_video) RETURNING id INTO v_id;
  IF p_live IS NOT NULL THEN
    SELECT COALESCE(NULLIF(username,''),'member') INTO v_name FROM public.profiles WHERE user_id = auth.uid();
    INSERT INTO public.bixtok_live_messages(live_id, user_id, name, body, kind) VALUES (p_live, auth.uid(), COALESCE(v_name,'member'), g.emoji || ' sent ' || g.name || ' · ' || g.price || ' ' || g.currency, 'gift');
  END IF;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.bixtok_send_gift_to(p_gift uuid, p_live uuid, p_video uuid, p_to uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.bixtok_config; g public.bixtok_gifts; v_to uuid; v_host uuid; v_bal numeric; v_from_code text; v_to_code text; v_owner uuid; v_owner_code text; v_name text; v_to_name text; v_id uuid; v_net numeric; v_fee numeric;
BEGIN PERFORM pg_advisory_xact_lock(hashtext('bix_vbix_spend:' || auth.uid()::text));
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT * INTO c FROM public.bixtok_config WHERE id = 1;
  IF NOT c.enabled OR NOT c.gifts_enabled THEN RAISE EXCEPTION 'Gifts are closed right now'; END IF;
  SELECT * INTO g FROM public.bixtok_gifts WHERE id = p_gift AND enabled;
  IF g.id IS NULL THEN RAISE EXCEPTION 'Gift not available'; END IF;
  IF g.currency = 'BIXP' AND NOT COALESCE((c.features->>'bixp_gifts')::boolean, true) THEN RAISE EXCEPTION 'BIXP gifts are closed'; END IF;
  IF g.currency = 'BIX' AND NOT COALESCE((c.features->>'bix_gifts')::boolean, true) THEN RAISE EXCEPTION 'BIX gifts are closed'; END IF;
  IF p_live IS NOT NULL THEN
    SELECT host_id INTO v_host FROM public.bixtok_lives WHERE id = p_live AND status = 'live';
    IF v_host IS NULL THEN RAISE EXCEPTION 'LIVE not active'; END IF;
    IF p_to IS NULL OR p_to = v_host THEN v_to := v_host;
    ELSIF EXISTS (SELECT 1 FROM public.bixtok_stage_requests WHERE live_id = p_live AND user_id = p_to AND status = 'approved') THEN v_to := p_to;
    ELSE RAISE EXCEPTION 'Recipient is not on stage'; END IF;
    IF auth.uid() = v_host AND NOT COALESCE(c.host_gifts, true) THEN RAISE EXCEPTION 'Host gifts are closed'; END IF;
  ELSIF p_video IS NOT NULL THEN SELECT creator_id INTO v_to FROM public.bixtok_videos WHERE id = p_video AND enabled; END IF;
  IF v_to IS NULL THEN RAISE EXCEPTION 'This creator cannot receive gifts yet'; END IF;
  IF v_to = auth.uid() THEN RAISE EXCEPTION 'You cannot gift yourself'; END IF;
  v_net := round(g.price * COALESCE(c.creator_share_pct, 90) / 100, 6);
  v_fee := g.price - v_net;
  PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text));
  IF g.currency = 'BIXP' THEN
    SELECT COALESCE(SUM(amount_vbix),0) INTO v_bal FROM public.bix_vbix_ledger WHERE user_id = auth.uid(); v_bal := v_bal - public.bix_spin_vbix_spent(auth.uid());
    IF v_bal < g.price THEN RAISE EXCEPTION 'Insufficient BIXP'; END IF;
    -- Sender pays the full price; creator is credited the net share on withdrawal; the fee stays out of circulation.
    INSERT INTO public.bix_vbix_ledger(user_id, source_user, kind, level, amount_vbix) VALUES (auth.uid(), v_to, 'bixtok', 0, -g.price);
  ELSE
    SELECT bix_balance INTO v_bal FROM public.bix_asset_balances(auth.uid());
    IF COALESCE(v_bal,0) < g.price THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
    SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id = auth.uid();
    SELECT code INTO v_to_code FROM public.referral_codes WHERE user_id = v_to;
    IF v_from_code IS NULL OR v_to_code IS NULL THEN RAISE EXCEPTION 'Member code not ready'; END IF;
    INSERT INTO public.bix_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_bix, note) VALUES (auth.uid(), v_to, v_from_code, v_to_code, v_net, 'BIXTOK gift: ' || g.name);
    IF v_fee > 0 THEN
      SELECT id INTO v_owner FROM auth.users WHERE lower(email)='bixdevpras@gmail.com' LIMIT 1;
      SELECT code INTO v_owner_code FROM public.referral_codes WHERE user_id = v_owner;
      IF v_owner IS NULL OR v_owner_code IS NULL OR v_owner = auth.uid() THEN
        v_net := g.price; v_fee := 0;
        UPDATE public.bix_transfers SET amount_bix = g.price WHERE id = (SELECT id FROM public.bix_transfers WHERE sender_id = auth.uid() AND recipient_id = v_to ORDER BY created_at DESC LIMIT 1);
      ELSE
        INSERT INTO public.bix_transfers(sender_id, recipient_id, sender_code, recipient_code, amount_bix, note) VALUES (auth.uid(), v_owner, v_from_code, v_owner_code, v_fee, 'BIXTOK platform fee: ' || g.name);
      END IF;
    END IF;
  END IF;
  INSERT INTO public.bixtok_gift_tx(sender_id, recipient_id, gift_id, gift_name, currency, amount, gross_amount, live_id, video_id) VALUES (auth.uid(), v_to, g.id, g.name, g.currency, v_net, g.price, p_live, p_video) RETURNING id INTO v_id;
  IF p_live IS NOT NULL THEN
    SELECT COALESCE(NULLIF(username,''),'member') INTO v_name FROM public.profiles WHERE user_id = auth.uid();
    SELECT COALESCE(NULLIF(username,''),'member') INTO v_to_name FROM public.profiles WHERE user_id = v_to;
    INSERT INTO public.bixtok_live_messages(live_id, user_id, name, body, kind) VALUES (p_live, auth.uid(), COALESCE(v_name,'member'),
      g.emoji || ' sent ' || g.name || CASE WHEN v_to <> v_host THEN ' to @' || COALESCE(v_to_name,'guest') ELSE '' END || ' · ' || g.price || ' ' || g.currency, 'gift');
  END IF;
  RETURN v_id;
END $function$;
