CREATE OR REPLACE FUNCTION public.bix_group_candidates()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH RECURSIVE down AS (
    SELECT r.user_id, 1 AS depth FROM referral_codes r WHERE r.referred_by = auth.uid()
    UNION
    SELECT r.user_id, d.depth + 1 FROM referral_codes r JOIN down d ON r.referred_by = d.user_id WHERE d.depth < 30
  ), up AS (SELECT referred_by AS user_id FROM referral_codes WHERE user_id = auth.uid() AND referred_by IS NOT NULL),
  ids AS (SELECT user_id, min(depth) AS depth FROM down GROUP BY user_id UNION ALL SELECT user_id, 0 FROM up)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.user_id, 'code', rc.code, 'name', coalesce(p.username, p.full_name, rc.code), 'avatar_path', p.avatar_path, 'depth', i.depth) ORDER BY i.depth, rc.code), '[]'::jsonb)
  FROM (SELECT * FROM ids ORDER BY depth LIMIT 5000) i
  LEFT JOIN referral_codes rc ON rc.user_id = i.user_id
  LEFT JOIN profiles p ON p.user_id = i.user_id
  WHERE auth.uid() IS NOT NULL AND i.user_id <> auth.uid();
$function$;