-- Solusi A + B: real cash is never absorbed by an ended loan; ended loans close their stake; a met target settles the loan.
ALTER TABLE public.stakes ADD COLUMN IF NOT EXISTS loan_closed_at timestamptz;
ALTER TABLE public.stakes ADD COLUMN IF NOT EXISTS loan_forfeit_usd numeric NOT NULL DEFAULT 0;
ALTER TABLE public.bix_leaders ADD COLUMN IF NOT EXISTS qualified_at timestamptz;
ALTER TABLE public.bix_profit_claims ADD COLUMN IF NOT EXISTS forfeited boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.stakes.loan_closed_at IS 'Set when a loan/support stake is closed because the leader support ended; the stake is refunded to the support pocket, never to real cash.';
COMMENT ON COLUMN public.stakes.loan_forfeit_usd IS 'Loan profit (USDT) forfeited when the loan stake was closed; fixed at closure so later deposits are never touched.';
COMMENT ON COLUMN public.bix_leaders.qualified_at IS 'When the turnover target was met: the loan is settled for good and loan profit restarts from zero.';
COMMENT ON COLUMN public.bix_profit_claims.forfeited IS 'True for a zero-payout row that resets a stake''s open profit (loan settled or reopened).';

CREATE TEMP TABLE _loan_old_bal ON COMMIT DROP AS
 SELECT l.user_id, l.virtual_usd, public.bix_wallet_balance_internal(l.user_id) AS bal
 FROM public.bix_leaders l WHERE l.status <> 'approved' AND l.expired_at IS NOT NULL AND l.virtual_usd > 0 AND NOT public.bix_is_owner1_user(l.user_id);

-- Support pocket: capital + vUSDT transfers - support-funded stakes (same terms as bix_vusdt_component).
CREATE OR REPLACE FUNCTION public.bix_assist_pocket(p_user uuid, p_capital numeric)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
 SELECT COALESCE(p_capital,0)
  + COALESCE((SELECT SUM(CASE WHEN recipient_id=p_user THEN amount_usd ELSE -amount_usd END) FROM public.vusdt_transfers WHERE sender_id=p_user OR recipient_id=p_user),0)
  - COALESCE((SELECT SUM(amount_usd - CASE WHEN status='unstaked' THEN refund_usd ELSE 0 END) FROM public.stakes WHERE user_id=p_user AND funded_vusdt AND NOT wallet_auto_debit AND NOT wallet_debit_preserved),0)
$fn$;
REVOKE ALL ON FUNCTION public.bix_assist_pocket(uuid, numeric) FROM PUBLIC, anon, authenticated;

-- Part of an ended loan's capital that still has an open support stake: never charged to real cash.
CREATE OR REPLACE FUNCTION public.bix_loan_shortfall(p_user uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
 SELECT COALESCE((SELECT LEAST(GREATEST(-public.bix_assist_pocket(p_user,0),0),
     GREATEST(l.virtual_usd - COALESCE((SELECT SUM(amount_usd) FROM public.stakes WHERE user_id=p_user AND loan_closed_at IS NOT NULL),0),0))
   FROM public.bix_leaders l WHERE l.user_id=p_user AND l.status<>'approved' AND l.expired_at IS NOT NULL),0)
$fn$;
REVOKE ALL ON FUNCTION public.bix_loan_shortfall(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_wallet_balance_internal(p_user uuid)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
$function$;

-- Resets a stake's open profit to zero with a zero-payout row.
CREATE OR REPLACE FUNCTION public.bix_profit_forfeit_open(p_stake uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE s record; v_price numeric; v_avail numeric;
BEGIN
 SELECT id,user_id,amount_usd,apy,activated_at,lock_days INTO s FROM public.stakes WHERE id=p_stake AND activated_at IS NOT NULL;
 IF NOT FOUND THEN RETURN 0; END IF;
 v_avail := round(s.amount_usd*s.apy/100*LEAST(EXTRACT(EPOCH FROM (now()-s.activated_at))/86400, s.lock_days)/365
   - COALESCE((SELECT SUM(profit_usd) FROM public.bix_profit_claims WHERE stake_id=s.id),0),6);
 IF v_avail <= 0 THEN RETURN 0; END IF;
 SELECT COALESCE(NULLIF((value->>'priceUsd')::numeric,0),0.84291) INTO v_price FROM public.app_settings WHERE key='bix_market';
 INSERT INTO public.bix_profit_claims(user_id,stake_id,profit_usd,usdt_amount,bix_amount,price_usd,source,forfeited)
  VALUES (s.user_id,s.id,v_avail,0,0,COALESCE(v_price,0.84291),'bantuan',true);
 RETURN v_avail;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_profit_forfeit_open(uuid) FROM PUBLIC, anon, authenticated;

-- Closes the support stakes covered by an ended loan (oldest first, within the capital).
CREATE OR REPLACE FUNCTION public.bix_loan_close(p_user uuid, p_capital numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE r record; v_left numeric := COALESCE(p_capital,0); v_n int := 0; v_sum numeric := 0; v_first uuid; v_claimed numeric := 0; v_bal numeric; v_forfeit numeric := 0;
BEGIN
 IF p_user IS NULL OR v_left <= 0 THEN RETURN jsonb_build_object('closed',0,'usd',0,'forfeit',0); END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vusdt'||p_user::text));
 FOR r IN SELECT id, amount_usd FROM public.stakes WHERE user_id=p_user AND status='active' AND funded_vusdt AND NOT wallet_auto_debit AND NOT wallet_debit_preserved AND payment_mode='usdt' ORDER BY created_at, id FOR UPDATE LOOP
  CONTINUE WHEN r.amount_usd > v_left;
  UPDATE public.stakes SET status='unstaked', unstaked_at=now(), penalty_pct=0, refund_usd=r.amount_usd, loan_closed_at=now() WHERE id=r.id;
  UPDATE public.bix_nft_cards SET status='burned' WHERE stake_id=r.id AND status='minted';
  v_left := v_left - r.amount_usd; v_sum := v_sum + r.amount_usd; v_n := v_n + 1; v_first := COALESCE(v_first, r.id);
  v_claimed := v_claimed + COALESCE((SELECT SUM(usdt_amount) FROM public.bix_profit_claims WHERE stake_id=r.id AND NOT forfeited),0);
 END LOOP;
 IF v_first IS NOT NULL AND v_claimed > 0 AND NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=p_user AND owner_access='open') THEN
  v_bal := public.bix_wallet_balance_internal(p_user);
  v_forfeit := round(LEAST(v_claimed, GREATEST(v_bal,0)),6);
  IF v_forfeit > 0 THEN UPDATE public.stakes SET loan_forfeit_usd = v_forfeit WHERE id=v_first; END IF;
 END IF;
 RETURN jsonb_build_object('closed',v_n,'usd',v_sum,'forfeit',v_forfeit);
END $fn$;
REVOKE ALL ON FUNCTION public.bix_loan_close(uuid, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_leader_loan_close_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
 IF OLD.status='approved' AND NEW.status<>'approved' THEN
  PERFORM public.bix_loan_close(NEW.user_id, GREATEST(OLD.virtual_usd, NEW.virtual_usd));
 END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_leader_loan_close_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bix_leaders_zz_loan_close ON public.bix_leaders;
CREATE TRIGGER bix_leaders_zz_loan_close AFTER UPDATE OF status ON public.bix_leaders FOR EACH ROW EXECUTE FUNCTION public.bix_leader_loan_close_trg();

-- Loan capital already used by a running stake cannot be reduced below it.
CREATE OR REPLACE FUNCTION public.bix_leader_capital_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
 IF OLD.status='approved' AND NEW.status='approved' AND NEW.virtual_usd < OLD.virtual_usd
    AND public.bix_assist_pocket(NEW.user_id, NEW.virtual_usd) < 0 THEN
  RAISE EXCEPTION 'Modal pinjaman sudah dipakai staking; tidak bisa dikurangi di bawah nilai paket yang berjalan';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_leader_capital_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bix_leaders_capital_guard ON public.bix_leaders;
CREATE TRIGGER bix_leaders_capital_guard BEFORE UPDATE OF virtual_usd ON public.bix_leaders FOR EACH ROW EXECUTE FUNCTION public.bix_leader_capital_guard();

-- Leader status: a settled loan stays qualified; expose settlement and closure to the app.
DO $patch$
DECLARE d text; n text;
BEGIN
 d := pg_get_functiondef('public.bix_leader_status_raw(uuid)'::regprocedure);
 n := replace(d, 'WHEN NOT EXISTS (SELECT 1 FROM l WHERE status=''approved'') THEN true',
   'WHEN NOT EXISTS (SELECT 1 FROM l WHERE status=''approved'') THEN true
                    WHEN EXISTS (SELECT 1 FROM l WHERE qualified_at IS NOT NULL) THEN true');
 IF n = d THEN RAISE EXCEPTION 'Pattern 1 not found in bix_leader_status_raw'; END IF;
 d := n;
 n := replace(d, '''qualified'', (SELECT v FROM q))',
   '''qualified_at'', (SELECT qualified_at FROM l), ''loan_closed'', EXISTS (SELECT 1 FROM public.stakes WHERE user_id = p_user AND loan_closed_at IS NOT NULL), ''qualified'', (SELECT v FROM q))');
 IF n = d THEN RAISE EXCEPTION 'Pattern 2 not found in bix_leader_status_raw'; END IF;
 EXECUTE n;
END $patch$;

-- Target met: the loan is settled once, locked loan profit restarts from zero.
CREATE OR REPLACE FUNCTION public.bix_loan_settle(p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE l public.bix_leaders%ROWTYPE; st jsonb; r record;
BEGIN
 IF p_user IS NULL THEN RETURN false; END IF;
 SELECT * INTO l FROM public.bix_leaders WHERE user_id=p_user AND status='approved' AND support_kind='loan' AND require_turnover
   AND qualified_at IS NULL AND owner_access<>'closed' AND virtual_usd>0 FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 st := public.bix_leader_status_raw(p_user);
 IF COALESCE((st->>'base')::numeric,0) <= 0
    OR NOT ((st->>'personal_turnover')::numeric >= (st->>'personal_target')::numeric OR (st->>'turnover')::numeric >= (st->>'target')::numeric) THEN
  RETURN false;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('profit'||p_user::text));
 FOR r IN SELECT s.id FROM public.stakes s JOIN public.bix_profit_sources(p_user) src ON src.stake_id=s.id
          WHERE s.user_id=p_user AND s.status='active' AND src.source='bantuan' LOOP
  PERFORM public.bix_profit_forfeit_open(r.id);
 END LOOP;
 UPDATE public.bix_leaders SET qualified_at=now() WHERE user_id=p_user;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_loan_settle(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bix_loan_settle_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
BEGIN
 -- Staking must never fail because of settlement; the daily job settles anything missed here.
 BEGIN
  PERFORM public.bix_loan_settle(NEW.user_id);
  PERFORM public.bix_loan_settle((SELECT referred_by FROM public.referral_codes WHERE user_id=NEW.user_id));
 EXCEPTION WHEN OTHERS THEN NULL;
 END;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION public.bix_loan_settle_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS stakes_zy_loan_settle ON public.stakes;
CREATE TRIGGER stakes_zy_loan_settle AFTER INSERT OR UPDATE OF status, funded_vusdt ON public.stakes
 FOR EACH ROW WHEN (NEW.status='active' AND NOT NEW.funded_vusdt) EXECUTE FUNCTION public.bix_loan_settle_trg();

-- Daily job: settle met targets first, then end loans that missed the 30-day 10% rule (the status trigger closes their stake).
CREATE OR REPLACE FUNCTION public.bix_expire_conditional_leaders()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; p jsonb; n int := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
  FOR r IN SELECT user_id FROM bix_leaders WHERE status='approved' AND support_kind='loan' AND require_turnover AND qualified_at IS NULL LOOP
    PERFORM public.bix_loan_settle(r.user_id);
  END LOOP;
  FOR r IN SELECT user_id FROM bix_leaders WHERE status='approved' AND require_turnover AND expired_at IS NULL AND qualified_at IS NULL
           AND COALESCE(reviewed_at, created_at) < now() - interval '30 days' LOOP
    SELECT jsonb_build_object('a', x->'achieved', 'q', x->'required') INTO p FROM (SELECT public.bix_leader_30d_progress(r.user_id) x) s;
    IF p IS NOT NULL AND (p->>'a')::numeric < (p->>'q')::numeric THEN
      UPDATE bix_leaders SET status='rejected', expired_at=now(), reviewed_at=now() WHERE user_id=r.user_id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $function$;

-- Owner 1 extension reopens a closed loan package; its profit starts again from zero.
CREATE OR REPLACE FUNCTION public.bix_leader_extend_30d(p_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v timestamptz; r record;
BEGIN
 IF NOT public.bix_is_owner1() THEN RAISE EXCEPTION 'Owner 1 access required'; END IF;
 UPDATE public.bix_leaders SET status='approved', expired_at=NULL, reviewed_at=now()
  WHERE user_id=p_user AND (status='approved' OR expired_at IS NOT NULL) RETURNING reviewed_at INTO v;
 IF v IS NULL THEN RAISE EXCEPTION 'Sponsored account not found or rejected manually'; END IF;
 FOR r IN SELECT id FROM public.stakes WHERE user_id=p_user AND loan_closed_at IS NOT NULL AND status='unstaked' FOR UPDATE LOOP
  UPDATE public.stakes SET status='active', unstaked_at=NULL, refund_usd=0, penalty_pct=0, loan_closed_at=NULL, loan_forfeit_usd=0 WHERE id=r.id;
  UPDATE public.bix_nft_cards SET status='minted' WHERE stake_id=r.id AND status='burned';
  PERFORM public.bix_profit_forfeit_open(r.id);
 END LOOP;
 RETURN jsonb_build_object('user_id',p_user,'deadline',v+interval '30 days');
END $function$;

-- Existing ended loans: close their packages under the same rule.
DO $backfill$
DECLARE r record; v_new numeric;
BEGIN
 FOR r IN SELECT * FROM _loan_old_bal LOOP
  PERFORM public.bix_loan_close(r.user_id, r.virtual_usd);
  v_new := public.bix_wallet_balance_internal(r.user_id);
  IF v_new < r.bal - 0.01 THEN RAISE EXCEPTION 'FAIL: balance of % fell from % to %', r.user_id, r.bal, v_new; END IF;
  IF v_new > r.bal + r.virtual_usd + 0.01 THEN RAISE EXCEPTION 'FAIL: balance of % rose from % to % (loan %)', r.user_id, r.bal, v_new, r.virtual_usd; END IF;
 END LOOP;
 -- Nobody else may move.
 IF EXISTS (SELECT 1 FROM public.bix_leaders l WHERE l.status='approved' AND public.bix_loan_shortfall(l.user_id) <> 0) THEN RAISE EXCEPTION 'FAIL: active loan received a shortfall credit'; END IF;
 IF EXISTS (SELECT 1 FROM public.bix_leaders WHERE qualified_at IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: unexpected settlement'; END IF;
END $backfill$;

-- Self-check with temporary accounts; everything inside rolls back.
DO $test$
DECLARE a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); d uuid := gen_random_uuid(); pkg text; s_a uuid; s_b uuid; denied boolean := false; v numeric;
BEGIN
 BEGIN
  SELECT id INTO pkg FROM public.packages WHERE enabled AND NOT retired LIMIT 1;
  IF pkg IS NULL THEN RAISE EXCEPTION 'FAIL: package fixture required'; END IF;
  -- A) ended loan never eats real cash; claimed loan profit is forfeited, not released.
  INSERT INTO public.bix_leaders(user_id,status,virtual_usd,require_turnover,turnover_multiple,created_at,support_kind,owner_access)
   VALUES (a,'approved',1000,true,5,now()-interval '40 days','loan','normal'),(b,'approved',100,true,5,now()-interval '5 days','loan','normal');
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (a,pkg,1000,36.5,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',false) RETURNING id INTO s_a;
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,created_at) VALUES (a,'reward',550,550,'approved',now()-interval '2 days');
  INSERT INTO public.bix_profit_claims(user_id,stake_id,profit_usd,usdt_amount,bix_amount,price_usd,source) VALUES (a,s_a,7,5,2,1,'bantuan'),(a,s_a,60,45,15,1,'bantuan');
  v := public.bix_wallet_balance_internal(a);
  IF v <> 550 THEN RAISE EXCEPTION 'FAIL: fixture balance %', v; END IF;
  BEGIN UPDATE public.bix_leaders SET virtual_usd=500 WHERE user_id=a; EXCEPTION WHEN OTHERS THEN denied := true; END;
  IF NOT denied THEN RAISE EXCEPTION 'FAIL: loan capital reduced below its running package'; END IF;
  UPDATE public.bix_leaders SET status='rejected', expired_at=now(), reviewed_at=now() WHERE user_id=a;
  IF NOT EXISTS (SELECT 1 FROM public.stakes WHERE id=s_a AND status='unstaked' AND loan_closed_at IS NOT NULL AND refund_usd=1000) THEN RAISE EXCEPTION 'FAIL: ended loan package still open'; END IF;
  v := public.bix_wallet_balance_internal(a);
  IF v <> 500 THEN RAISE EXCEPTION 'FAIL: balance after ended loan is % instead of 500 (550 - 50 loan profit)', v; END IF;
  INSERT INTO public.wallet_transactions(user_id,type,amount_usd,net_usd,status,created_at) VALUES (a,'reward',1000,1000,'approved',now());
  v := public.bix_wallet_balance_internal(a);
  IF v <> 1500 THEN RAISE EXCEPTION 'FAIL: new cash after ended loan shows % instead of 1500', v; END IF;
  -- B) target met: loan settled once, locked loan profit restarts from zero and stays qualified.
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (b,pkg,100,36.5,360,'active',now()-interval '10 days',now()-interval '10 days',true,'usdt',false) RETURNING id INTO s_b;
  IF public.bix_loan_settle(b) THEN RAISE EXCEPTION 'FAIL: settled without turnover'; END IF;
  INSERT INTO public.referral_codes(user_id,code,referred_by) VALUES (d,'TST-'||left(d::text,8),b);
  INSERT INTO public.stakes(user_id,package_id,amount_usd,apy,lock_days,status,activated_at,created_at,funded_vusdt,payment_mode,wallet_auto_debit)
   VALUES (d,pkg,500,36.5,360,'active',now(),now(),false,'usdt',false);
  IF NOT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id=b AND qualified_at IS NOT NULL) THEN
   PERFORM public.bix_loan_settle(b);
   RAISE EXCEPTION 'FAIL: 5x turnover did not settle the loan on staking';
  END IF;
  SELECT profit_usd INTO v FROM public.bix_profit_claims WHERE stake_id=s_b AND forfeited AND usdt_amount=0 AND bix_amount=0;
  IF v IS NULL OR abs(v-1) > 0.01 THEN RAISE EXCEPTION 'FAIL: locked loan profit not reset (%)', v; END IF;
  IF public.bix_profit_forfeit_open(s_b) > 0.001 THEN RAISE EXCEPTION 'FAIL: profit did not restart from zero'; END IF;
  IF NOT (public.bix_leader_status_raw(b)->>'qualified')::boolean THEN RAISE EXCEPTION 'FAIL: settled loan not qualified'; END IF;
  UPDATE public.stakes SET status='unstaked', unstaked_at=now() WHERE user_id=d;
  IF NOT (public.bix_leader_status_raw(b)->>'qualified')::boolean THEN RAISE EXCEPTION 'FAIL: settlement was not permanent'; END IF;
  IF public.bix_loan_settle(b) THEN RAISE EXCEPTION 'FAIL: loan settled twice'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX002', MESSAGE='Rollback temporary loan fixtures';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL;
 END;
END $test$;