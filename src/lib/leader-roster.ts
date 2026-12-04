// Pure rules for the Owner 1 leader/loan roster: lane (Admin 1 vs Admin 2), state and summary.
export type Lane = 'owner1' | 'owner2';
export type RosterState = 'active' | 'expired' | 'qualified' | 'other';
export type RosterRow = { user_id: string; status: string; expired_at?: string | null; qualified_at?: string | null; virtual_usd: number | string; stats?: { qualified?: boolean } | null };

/** "expired" = closed automatically by the 30-day rule; a manual rejection has no expired_at. */
export function rosterState(l: RosterRow): RosterState {
  if (l.status === 'rejected') return l.expired_at ? 'expired' : 'other';
  if (l.status !== 'approved') return 'other';
  return l.qualified_at || l.stats?.qualified ? 'qualified' : 'active';
}

export function laneOf(lanes: Record<string, string> | undefined, userId: string): Lane {
  return lanes?.[userId] === 'owner2' ? 'owner2' : 'owner1';
}

export type LaneSummary = { capital: number; active: number; expired: number; qualified: number };

/** Running capital counts only approved accounts; expired packages are closed. */
export function rosterSummary(rows: RosterRow[], lanes: Record<string, string> | undefined): Record<Lane, LaneSummary> {
  const out: Record<Lane, LaneSummary> = { owner1: { capital: 0, active: 0, expired: 0, qualified: 0 }, owner2: { capital: 0, active: 0, expired: 0, qualified: 0 } };
  for (const l of rows) {
    const s = rosterState(l); if (s === 'other') continue;
    const t = out[laneOf(lanes, l.user_id)];
    t[s] += 1;
    if (s !== 'expired') t.capital += Number(l.virtual_usd) || 0;
  }
  return out;
}
