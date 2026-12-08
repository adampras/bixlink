import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { previewable } from './bix-link';
import { readLinkPreview } from './bix-link.server';

/** Share card (title, description, picture) for a link in a BIX CALL message. Signed-in members only; public https pages only. */
export const getLinkPreview = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { url: string }) => {
    if (!input || typeof input.url !== 'string' || input.url.length > 600 || !previewable(input.url)) throw new Error('Invalid link');
    return { url: input.url };
  })
  .handler(async ({ data }) => ({ preview: await readLinkPreview(data.url) }));
