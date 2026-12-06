ALTER TABLE public.bixtok_videos ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.bix_member_products(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.bixtok_video_set_product(p_video uuid, p_product uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bixtok_videos v WHERE v.id = p_video AND (v.creator_id = auth.uid() OR public.is_bix_admin())) THEN
    RAISE EXCEPTION 'Only the creator can tag a product on this video';
  END IF;
  IF p_product IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bix_member_products p WHERE p.id = p_product AND p.status = 'approved') THEN
    RAISE EXCEPTION 'Product is not available in BIXMALL';
  END IF;
  UPDATE public.bixtok_videos SET product_id = p_product WHERE id = p_video;
END $$;
REVOKE ALL ON FUNCTION public.bixtok_video_set_product(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bixtok_video_set_product(uuid, uuid) TO authenticated;