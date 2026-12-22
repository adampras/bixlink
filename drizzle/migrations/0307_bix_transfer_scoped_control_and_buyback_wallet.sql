CREATE TABLE public.bix_transfer_control (id integer PRIMARY KEY DEFAULT 1 CHECK(id=1), network_open boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
GRANT ALL ON public.bix_transfer_control TO service_role;
ALTER TABLE public.bix_transfer_control ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bix_transfer_control(id,network_open) SELECT 1,COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key='bix_pay'),false);
CREATE TABLE public.bix_transfer_allowed (user_id uuid PRIMARY KEY, updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
GRANT ALL ON public.bix_transfer_allowed TO service_role;
ALTER TABLE public.bix_transfer_allowed ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.bix_transfer_open_for(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT CASE WHEN p_user IS NULL THEN false WHEN public.bix_growth_excluded(p_user) THEN COALESCE((SELECT network_open FROM public.bix_transfer_control WHERE id=1),false) OR EXISTS(SELECT 1 FROM public.bix_transfer_allowed WHERE user_id=p_user) ELSE COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key='bix_pay'),false) END
$$;
CREATE FUNCTION public.bix_transfer_open() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.bix_transfer_open_for(auth.uid()) $$;
CREATE FUNCTION public.bix_transfer_state(p_page integer DEFAULT 0) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_role text:=public.bix_cap_control_role(); v_total integer;
BEGIN
 IF v_role IS NULL THEN RETURN NULL; END IF;
 SELECT count(*) INTO v_total FROM public.bix_transfer_allowed;
 RETURN (SELECT jsonb_build_object('role',v_role,'open',network_open,'updated_at',updated_at,'total',v_total,'accounts',COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM (SELECT a.user_id,p.username,r.code FROM public.bix_transfer_allowed a LEFT JOIN public.profiles p ON p.user_id=a.user_id LEFT JOIN public.referral_codes r ON r.user_id=a.user_id ORDER BY a.updated_at DESC,a.user_id LIMIT 20 OFFSET greatest(0,least(COALESCE(p_page,0),10000))*20) t),'[]'::jsonb)) FROM public.bix_transfer_control WHERE id=1);
END $$;
CREATE FUNCTION public.bix_transfer_set(p_open boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
 IF p_open IS NULL THEN RAISE EXCEPTION 'Invalid value'; END IF;
 UPDATE public.bix_transfer_control SET network_open=p_open,updated_at=now(),updated_by=auth.uid() WHERE id=1;
END $$;
CREATE FUNCTION public.bix_transfer_allow_set(p_identity text,p_allow boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid; v_identity text:=lower(trim(regexp_replace(trim(COALESCE(p_identity,'')),'^@','')));
BEGIN
 IF public.bix_cap_control_role() IS NULL THEN RAISE EXCEPTION 'Akses admin dengan izin Wallet diperlukan'; END IF;
 IF p_allow IS NULL OR length(v_identity)<1 OR length(v_identity)>120 THEN RAISE EXCEPTION 'Masukkan ID BIX atau username'; END IF;
 SELECT r.user_id INTO v_user FROM public.referral_codes r JOIN public.profiles p ON p.user_id=r.user_id WHERE lower(r.code)=v_identity;
 IF v_user IS NULL THEN SELECT user_id INTO v_user FROM public.profiles WHERE lower(username)=v_identity; END IF;
 IF v_user IS NULL OR NOT public.bix_growth_excluded(v_user) THEN RAISE EXCEPTION 'Akun tidak ditemukan dalam jaringan yang Anda kelola'; END IF;
 IF p_allow THEN INSERT INTO public.bix_transfer_allowed(user_id,updated_by) VALUES(v_user,auth.uid()) ON CONFLICT(user_id) DO UPDATE SET updated_at=now(),updated_by=auth.uid();
 ELSE DELETE FROM public.bix_transfer_allowed WHERE user_id=v_user; END IF;
END $$;
REVOKE ALL ON FUNCTION public.bix_transfer_open_for(uuid),public.bix_transfer_open(),public.bix_transfer_state(integer),public.bix_transfer_set(boolean),public.bix_transfer_allow_set(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bix_transfer_open_for(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bix_transfer_open(),public.bix_transfer_state(integer),public.bix_transfer_set(boolean),public.bix_transfer_allow_set(text,boolean) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.bix_pay_send(p_code text,p_amount numeric,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_to uuid; v_to_code text; v_from_code text; v_bix numeric; v_today numeric; v_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT public.bix_transfer_open_for(auth.uid()) THEN RAISE EXCEPTION 'BIX transfers are currently closed for this account.'; END IF;
 IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<0.0001 THEN RAISE EXCEPTION 'Minimum payment is 0.0001 BIX'; END IF;
 IF p_amount>100000 THEN RAISE EXCEPTION 'Maximum payment is 100,000 BIX per transaction'; END IF;
 SELECT user_id,code INTO v_to,v_to_code FROM public.referral_codes WHERE code=upper(trim(p_code));
 IF v_to IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
 IF v_to=auth.uid() THEN RAISE EXCEPTION 'You cannot pay yourself'; END IF;
 SELECT code INTO v_from_code FROM public.referral_codes WHERE user_id=auth.uid();
 IF v_from_code IS NULL THEN RAISE EXCEPTION 'Your member code is not ready yet'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text));
 SELECT bix_balance INTO v_bix FROM public.bix_asset_balances(auth.uid());
 IF COALESCE(v_bix,0)<p_amount THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
 SELECT COALESCE(sum(amount_bix),0) INTO v_today FROM public.bix_transfers WHERE sender_id=auth.uid() AND status='completed' AND created_at>now()-interval '24 hours';
 IF v_today+p_amount>500000 THEN RAISE EXCEPTION 'Daily BIX PAY limit (500,000 BIX) reached'; END IF;
 INSERT INTO public.bix_transfers(sender_id,recipient_id,sender_code,recipient_code,amount_bix,note) VALUES(auth.uid(),v_to,v_from_code,v_to_code,p_amount,NULLIF(left(trim(COALESCE(p_note,'')),120),'')) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
ALTER TABLE public.bix_buyback_details ADD COLUMN usdt_bep20_wallet text CHECK(usdt_bep20_wallet IS NULL OR (usdt_bep20_wallet ~ '^0x[0-9a-fA-F]{40}$' AND lower(usdt_bep20_wallet)<>'0x0000000000000000000000000000000000000000'));
COMMENT ON COLUMN public.bix_buyback_details.usdt_bep20_wallet IS 'Member-provided BEP-20 wallet recorded with request; informational only, does not change settlement or send on-chain funds. NULL for historical requests.';
CREATE OR REPLACE FUNCTION public.bix_buyback_request(p_amount numeric,p_method text,p_contact text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN RAISE EXCEPTION 'Enter your USDT BEP-20 wallet address and submit from the updated form.'; END $$;
CREATE FUNCTION public.bix_buyback_request(p_amount numeric,p_method text,p_contact text,p_wallet text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid:=auth.uid(); v_bal numeric; v_id uuid; v_wallet text:=trim(COALESCE(p_wallet,''));
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT (v_wallet ~ '^0x[0-9a-fA-F]{40}$') OR lower(v_wallet)='0x0000000000000000000000000000000000000000' THEN RAISE EXCEPTION 'Enter a valid USDT BEP-20 wallet address (0x + 40 hexadecimal characters).'; END IF;
 IF p_amount IS NULL OR p_amount<500 OR p_amount>1000000 OR p_amount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Amount must be 500 – 1,000,000 BIX'; END IF;
 IF p_method NOT IN ('email','telegram','whatsapp') OR p_method IS NULL OR length(trim(COALESCE(p_contact,'')))<3 OR length(p_contact)>120 THEN RAISE EXCEPTION 'Choose a confirmation contact'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('buyback'||v_user::text));
 IF (SELECT count(*) FROM public.swap_requests WHERE user_id=v_user AND channel='buyback' AND status='pending')>=3 THEN RAISE EXCEPTION 'You already have 3 pending buyback requests'; END IF;
 SELECT bix_balance INTO v_bal FROM public.bix_asset_balances(v_user);
 IF COALESCE(v_bal,0)<p_amount THEN RAISE EXCEPTION 'Insufficient BIX balance'; END IF;
 INSERT INTO public.swap_requests(user_id,direction,amount_in,amount_out,price_usd,status,channel) VALUES(v_user,'BIX_TO_USDT',p_amount,round(p_amount*0.25,6),0.25,'pending','buyback') RETURNING id INTO v_id;
 INSERT INTO public.bix_buyback_details(swap_id,user_id,contact_method,contact_value,source,usdt_bep20_wallet) VALUES(v_id,v_user,p_method,trim(p_contact),public.bix_buyback_source(v_user),v_wallet);
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bix_buyback_request(numeric,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bix_buyback_request(numeric,text,text,text) TO authenticated,service_role;
DO $$
DECLARE v_u uuid; v_other uuid; v_open boolean; v_ok boolean; v_code text;
BEGIN
 SELECT r.user_id,r.code INTO v_u,v_code FROM public.referral_codes r WHERE public.bix_growth_excluded(r.user_id) AND r.user_id<>public.bix_owner2_id() LIMIT 1;
 SELECT user_id INTO v_other FROM public.referral_codes WHERE NOT public.bix_growth_excluded(user_id) LIMIT 1;
 SELECT network_open INTO v_open FROM public.bix_transfer_control WHERE id=1;
 IF v_u IS NULL OR v_other IS NULL THEN RAISE EXCEPTION 'Missing sample accounts'; END IF;
 UPDATE public.bix_transfer_control SET network_open=false WHERE id=1;
 IF public.bix_transfer_open_for(v_u) THEN RAISE EXCEPTION 'FAIL closed member'; END IF;
 IF public.bix_transfer_open_for(v_other) IS DISTINCT FROM COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key='bix_pay'),false) THEN RAISE EXCEPTION 'FAIL central changed'; END IF;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',v_u,'role','authenticated')::text,true);
 v_ok:=false; BEGIN PERFORM public.bix_pay_send('BIX-000000',1,''); EXCEPTION WHEN OTHERS THEN v_ok:=SQLERRM='BIX transfers are currently closed for this account.'; END;
 IF NOT v_ok THEN RAISE EXCEPTION 'FAIL closed send'; END IF;
 v_ok:=false; BEGIN PERFORM public.bix_transfer_set(true); EXCEPTION WHEN OTHERS THEN v_ok:=SQLERRM='Akses admin dengan izin Wallet diperlukan'; END;
 IF NOT v_ok THEN RAISE EXCEPTION 'FAIL unauthorized switch'; END IF;
 INSERT INTO public.bix_transfer_allowed(user_id) VALUES(v_u);
 IF NOT public.bix_transfer_open_for(v_u) THEN RAISE EXCEPTION 'FAIL selected exception'; END IF;
 DELETE FROM public.bix_transfer_allowed WHERE user_id=v_u;
 UPDATE public.bix_transfer_control SET network_open=true WHERE id=1;
 IF NOT public.bix_transfer_open_for(v_u) THEN RAISE EXCEPTION 'FAIL open member'; END IF;
 v_ok:=false; BEGIN PERFORM public.bix_buyback_request(500,'email','test@example.invalid','0xBAD'); EXCEPTION WHEN OTHERS THEN v_ok:=SQLERRM LIKE 'Enter a valid USDT BEP-20%'; END;
 IF NOT v_ok THEN RAISE EXCEPTION 'FAIL invalid wallet'; END IF;
 UPDATE public.bix_transfer_control SET network_open=v_open WHERE id=1;
 PERFORM set_config('request.jwt.claims','',true);
END $$;