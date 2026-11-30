export function matchesLeaderSearch(member: { code?: string | null; username?: string | null }, search: string): boolean {
  const query = search.trim().replace(/^@/, '').toLowerCase();
  if (!query) return true;
  return [member.code, member.username].some(value => (value ?? '').toLowerCase().includes(query));
}