import { z } from 'zod';

/** Member USDT transfers send from the Deposit pocket only: staking profit no longer travels along the sponsor line (owner decision 2026-12-20). The bix_usdt_member_send RPC enforces the same rule. */
export const USDT_TRANSFER_SOURCES = ['deposit'] as const;
export type UsdtTransferSource = (typeof USDT_TRANSFER_SOURCES)[number];

export const usdtSendSchema = z.object({
  code: z.string().trim().regex(/^BIX-\d{6}$/i),
  amount: z.number().finite().min(1).max(100000),
  bucket: z.enum(USDT_TRANSFER_SOURCES),
  note: z.string().max(120),
});
