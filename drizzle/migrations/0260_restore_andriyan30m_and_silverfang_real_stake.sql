-- Owner-1 approved correction (2026-12-03):
-- 1) andriyan30m: the expired loan record is restored (same effect as bix_leader_extend_30d + access 'open'),
--    so the active TITAN loan stake debit is balanced again and the verified $5,000 on-chain deposit is intact.
-- 2) silverfang: the $100 stake was paid by a verified $99.94 on-chain deposit plus a 0.06 vUSDT top-up from Owner 1;
--    it is classified as real with the historical wallet debit preserved (balance-neutral).
-- 3) Held bonuses of that stake are released to the uplines. No balance is created.
DO $$
DECLARE
 v_leader uuid := '98aa8bbf-eea4-4e6b-bb95-b265b6bb3e73';
 v_member uuid := 'b08bf5c3-9008-43ef-83d3-16378e09c536';
 v_stake uuid := '2223526e-d5f8-4748-a854-cf2882c9b650';
 v_dep uuid := '9d2d1baa-d78d-458f-889f-760b72cb1654';
 v_owner1 uuid := 'aa258723-df2c-4f7d-85d0-3089e8eacb9b';
 v_before numeric; v_after numeric; v_bal numeric; n integer; v_led jsonb;
BEGIN
 v_before := public.bix_wallet_balance_internal(v_member);

 UPDATE public.bix_leaders
  SET status='approved', expired_at=NULL, reviewed_at=now(), owner_access='open',
      owner_access_note='Owner 1 · dipulihkan setelah deposit on-chain $5.000 terverifikasi', owner_access_at=now()
  WHERE user_id=v_leader AND status='rejected' AND expired_at IS NOT NULL AND virtual_usd=5000;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 1 THEN RAISE EXCEPTION 'FAIL: leader record not in the expected expired state'; END IF;

 v_bal := public.bix_wallet_balance_internal(v_leader);
 IF abs(v_bal - 5347.53) > 0.02 THEN RAISE EXCEPTION 'FAIL: leader balance is % instead of 5347.53', v_bal; END IF;

 EXECUTE 'ALTER TABLE public.stakes DISABLE TRIGGER stakes_funding_reconciliation_guard';
 UPDATE public.stakes s
  SET funded_vusdt=false, wallet_debit_preserved=true,
      funding_reconciliation=jsonb_build_object('original_funded_vusdt',true,
        'reason','Verified on-chain deposit 99.94 USDT preceded the stake; 0.06 covered by Owner 1 vUSDT top-up; historical debit preserved',
        'reviewed_at',now(),'reviewed_by',v_owner1,'verified_deposit_id',d.id,'verified_usdt',d.net_usd)
  FROM public.wallet_transactions d
  WHERE s.id=v_stake AND d.id=v_dep AND s.user_id=v_member AND d.user_id=v_member
    AND s.funded_vusdt AND NOT s.wallet_auto_debit AND NOT s.wallet_debit_preserved AND s.status='active'
    AND d.type='deposit' AND d.status='approved' AND d.verified_at IS NOT NULL AND d.tx_hash ~ '^0x[0-9a-fA-F]{64}$'
    AND d.created_at < s.created_at AND d.net_usd >= s.amount_usd - 0.10
    AND NOT EXISTS (SELECT 1 FROM public.stakes x WHERE x.id<>s.id AND x.funding_reconciliation->>'verified_deposit_id'=d.id::text);
 GET DIAGNOSTICS n = ROW_COUNT;
 EXECUTE 'ALTER TABLE public.stakes ENABLE TRIGGER stakes_funding_reconciliation_guard';
 IF n <> 1 THEN RAISE EXCEPTION 'FAIL: stake correction did not apply'; END IF;

 v_after := public.bix_wallet_balance_internal(v_member);
 IF v_after IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'FAIL: member balance changed from % to %', v_before, v_after; END IF;
 IF NOT public.bix_active_bonus_real_source(v_member, v_stake) THEN RAISE EXCEPTION 'FAIL: stake is not recognised as a real source'; END IF;

 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses b WHERE b.source_stake_id=v_stake AND b.archived_at IS NULL
            AND NOT public.bix_network_bonus_can_release(b.user_id,b.member_id,b.source_stake_id)) THEN
  RAISE EXCEPTION 'FAIL: a held bonus of this stake is still not releasable';
 END IF;

 WITH eligible AS MATERIALIZED (
  SELECT b.* FROM public.bix_pending_network_bonuses b WHERE b.source_stake_id=v_stake AND b.archived_at IS NULL FOR UPDATE
 ), inserted AS (
  INSERT INTO public.bix_usdt_network_bonuses(id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at)
  SELECT id,user_id,member_id,source_stake_id,kind,level,bonus_date,base_usd,rate_pct,total_usd,usdt_amount,bix_amount,bix_price_usd,created_at FROM eligible
  ON CONFLICT DO NOTHING RETURNING id
 )
 DELETE FROM public.bix_pending_network_bonuses b USING inserted i WHERE b.id=i.id;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 13 THEN RAISE EXCEPTION 'FAIL: released % held bonuses instead of 13', n; END IF;
 IF EXISTS (SELECT 1 FROM public.bix_pending_network_bonuses WHERE source_stake_id=v_stake) THEN RAISE EXCEPTION 'FAIL: bonuses of the stake are still held'; END IF;
 IF (SELECT count(*) FROM public.bix_usdt_network_bonuses WHERE source_stake_id=v_stake AND user_id=v_leader AND claimed_at IS NULL) <> 7 THEN
  RAISE EXCEPTION 'FAIL: leader bonuses are not waiting in the active bonus vault';
 END IF;

 -- Releasing into the vault must not move the main balance until the leader claims.
 v_bal := public.bix_wallet_balance_internal(v_leader);
 IF abs(v_bal - 5347.53) > 0.02 THEN RAISE EXCEPTION 'FAIL: leader balance moved to % after release', v_bal; END IF;
 v_led := public.bix_balance_ledger(v_leader);
 IF v_led IS NOT NULL AND abs((v_led->>'withdrawable_usdt')::numeric - v_bal) > 0.02 THEN
  RAISE EXCEPTION 'FAIL: withdrawable % differs from balance %', v_led->>'withdrawable_usdt', v_bal;
 END IF;
END $$;