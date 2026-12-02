/** Real active bonuses still waiting in the Bonus Aktif card, as returned by the bix_bonus_vault RPC. */
export type BonusVault = {
  sponsor: { usdt: number; bix: number };
  matching: { usdt: number; bix: number };
  wd: { usdt: number };
  usdt: number; bix: number; n: number; locked: boolean;
};
