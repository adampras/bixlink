CREATE TABLE public.bix_deposit_fraud_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tx_hash text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('lookalike','not_found')),
  matched_hash text,
  matched_user uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.bix_deposit_fraud_attempts TO authenticated;
GRANT ALL ON public.bix_deposit_fraud_attempts TO service_role;
ALTER TABLE public.bix_deposit_fraud_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner 1 reads deposit fraud attempts" ON public.bix_deposit_fraud_attempts
  FOR SELECT TO authenticated USING ((SELECT public.bix_is_owner1()));
CREATE INDEX bix_deposit_fraud_attempts_user_idx ON public.bix_deposit_fraud_attempts (user_id, created_at DESC);
CREATE INDEX bix_deposit_fraud_attempts_created_idx ON public.bix_deposit_fraud_attempts (created_at DESC);

-- One gate for every approval path: a deposit that carries a TxID may only become approved once it is verified on-chain.
CREATE OR REPLACE FUNCTION public.bix_deposit_onchain_gate() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.type = 'deposit' AND NEW.status = 'approved' AND NEW.tx_hash IS NOT NULL AND NEW.verified_at IS NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    RAISE EXCEPTION 'Deposit TxID is not verified on-chain';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bix_deposit_onchain_gate BEFORE INSERT OR UPDATE ON public.wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION public.bix_deposit_onchain_gate();

-- Legacy unverified deposit request: closed so a typed TxID can never enter the review queue without an on-chain check.
CREATE OR REPLACE FUNCTION public.request_bix_deposit(p_amount numeric, p_tx_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'Deposits are verified on-chain. Please use the deposit form in Wallet.';
END $$;
REVOKE EXECUTE ON FUNCTION public.request_bix_deposit(numeric, text) FROM PUBLIC, anon;