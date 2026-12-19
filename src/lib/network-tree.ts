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
export function branchRows(nodes: NetworkNode[], root: string, open: ReadonlySet<string>): { node: NetworkNode; indent: number }[] {
  const children = new Map<string, NetworkNode[]>();
  for (const n of nodes) if (n.parent_id) children.set(n.parent_id, [...(children.get(n.parent_id) ?? []), n]);
  const rows: { node: NetworkNode; indent: number }[] = [];
  const seen = new Set<string>([root]);
  function walk(parent: string, indent: number) {
    for (const node of children.get(parent) ?? []) {
      if (seen.has(node.user_id)) continue;
      seen.add(node.user_id); rows.push({ node, indent });
      if (open.has(node.user_id)) walk(node.user_id, indent + 1);
    }
  }
  walk(root, 0); return rows;
}
