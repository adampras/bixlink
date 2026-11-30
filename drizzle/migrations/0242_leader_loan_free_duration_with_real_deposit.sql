CREATE OR REPLACE FUNCTION public.bix_requires_360(p_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bix_leaders WHERE user_id = p_user AND status IN ('pending','approved'))
     AND NOT EXISTS (
       SELECT 1 FROM public.wallet_transactions
       WHERE user_id = p_user AND type = 'deposit' AND status = 'approved'
         AND verified_at IS NOT NULL AND tx_hash ~ '^0x[0-9a-fA-F]{64}$'
     )
$$;
REVOKE ALL ON FUNCTION public.bix_requires_360(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.bix_requires_360(uuid) TO authenticated;