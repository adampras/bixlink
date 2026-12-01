CREATE OR REPLACE FUNCTION public.bix_deposit_onchain_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'deposit' AND NEW.status = 'approved' AND NEW.verified_at IS NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    IF NEW.tx_hash IS NOT NULL THEN
      RAISE EXCEPTION 'Deposit TxID is not verified on-chain';
    END IF;
    -- Reported transfer without a TxID: manual approval only while Owner 1 has opened the switch (missing = locked).
    IF NOT COALESCE((SELECT (value->>'enabled')::boolean FROM public.app_settings WHERE key = 'deposit_manual_approve'), false) THEN
      RAISE EXCEPTION 'Manual approval of deposits without a TxID is locked';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.bix_deposit_onchain_gate() FROM PUBLIC, anon, authenticated;