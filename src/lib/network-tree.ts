export type NetworkNode = { user_id: string; parent_id: string | null; depth: number; username?: string | null; full_name?: string | null; member_code?: string | null; top_package?: string | null; stake_value_usd?: number | null; total_turnover_usd?: number | null };
export type NetworkStatus = { user_id: string; real_usd: number; milestone_usd: number; loan: boolean; vip: number };
export type NetworkDesign = { show: boolean; nodes: NetworkStatus[] };
export function memberKind(s: NetworkStatus | undefined, bix: number): 'real' | 'loan' | 'free' | 'milestone' | 'unknown' {
  if (!s) return 'unknown';
  if (s.loan) return 'loan';
  if (Number(s.real_usd) > 0 || bix > 0) return 'real';
  if (Number(s.milestone_usd) > 0) return 'milestone';
  return 'free';
}
export function childIndex(nodes: NetworkNode[]): Map<string, NetworkNode[]> {
  const index = new Map<string, NetworkNode[]>();
  for (const n of nodes) if (n.parent_id && n.parent_id !== n.user_id) index.set(n.parent_id, [...(index.get(n.parent_id) ?? []), n]);
  return index;
}
/** Direct members of one card; anyone already on the path above is skipped so a cycle can never repeat a branch. */
export function branchChildren(index: ReadonlyMap<string, NetworkNode[]>, parent: string, path: ReadonlySet<string>): NetworkNode[] {
  return (index.get(parent) ?? []).filter(n => !path.has(n.user_id));
}
