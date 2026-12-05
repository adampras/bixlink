// Client hint for the staking dialog. The server guard (bix_assert_real_stake_funds) decides; this only warns.
export type AllowanceCheck = 'none' | 'match' | 'terms' | 'wrong';
export const ALLOWANCE_DAYS = 360;

/** match = spends the assistance package; terms = right amount, wrong duration/payment (refused); wrong = another amount (cancels the package). */
export function allowanceCheck(allowance: number, price: number, days: number, mode: 'usdt' | 'hybrid'): AllowanceCheck {
  if (!(allowance > 0)) return 'none';
  if (Math.abs(price - allowance) > 0.004) return 'wrong';
  return mode === 'usdt' && days === ALLOWANCE_DAYS ? 'match' : 'terms';
}

/** Another amount never uses the assistance package, so only the member's own USDT counts. */
export function spendableUsdt(balance: number, allowance: number, check: AllowanceCheck): number {
  return check === 'wrong' ? Math.max(0, balance - allowance) : balance;
}
