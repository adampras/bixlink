import { z } from 'zod';

// Address format only: this cannot prove ownership or that the sender selected BEP-20 in their wallet.
export const buybackWalletSchema = z.string().trim().regex(/^0x[0-9a-fA-F]{40}$/, 'Enter a valid USDT BEP-20 wallet address (0x + 40 hexadecimal characters).')
  .refine(value => !/^0x0{40}$/i.test(value), 'The zero address cannot receive payment.');
