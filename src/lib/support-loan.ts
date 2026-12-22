/** CS-approved loan terms shown to the operator before approving: fixed 360-day stake, 5× team turnover target, 10% real turnover in the first 30 days. */
export const SUPPORT_LOAN_DAYS = 360;
export const loanTerms = (usd: number) => ({ usd, days: SUPPORT_LOAN_DAYS, targetUsd: usd * 5, first30Usd: usd * 0.1 });
export const usd0 = (n: number) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
