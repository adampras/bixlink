export type ProfitSource = 'real' | 'bantuan';
export type ProfitGate = 'open' | 'target' | 'closed';
export type ProfitLeader = { status?: string | null; qualified?: boolean; owner_access?: string | null; exempt?: string | null } | null | undefined;

/** Stake profit group. The server decides; the stake flag is only the fallback while that answer loads. */
export function profitSourceOf(server: string | null | undefined, fundedVusdt?: boolean | null): ProfitSource {
  if (server === 'real' || server === 'bantuan') return server;
  return fundedVusdt === false ? 'real' : 'bantuan';
}

/** Button hint only: every withdrawal is checked again on the server. */
export function profitGate(source: ProfitSource, leader: ProfitLeader): ProfitGate {
  if (!leader || leader.exempt) return 'open';
  if (leader.owner_access === 'closed') return 'closed';
  if (source === 'bantuan' && leader.status === 'approved' && !leader.qualified) return 'target';
  return 'open';
}

/** Assistance profit is shown only to accounts that received support: an approved leader or any assistance stake. */
export function showsAssistance(assistanceStakes: number, leader: ProfitLeader): boolean {
  return assistanceStakes > 0 || leader?.status === 'approved';
}
