/** Bank/QRIS availability per network. The database decides (bix_fiat_lane_open); this mirrors it for labels and switches. */
export type FiatGateway = { admin1: boolean; admin2: boolean };
export type FiatLane = keyof FiatGateway;

/** A lane is open unless Admin 1 has explicitly closed it. */
export function readFiatGateway(value: unknown): FiatGateway {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { admin1: v['admin1'] !== false, admin2: v['admin2'] !== false };
}

export const fiatLaneOpen = (value: unknown, lane: FiatLane) => readFiatGateway(value)[lane];
export const FIAT_LANES: { lane: FiatLane; label: string }[] = [
  { lane: 'admin1', label: 'Bank / QRIS · Jaringan Admin 1' },
  { lane: 'admin2', label: 'Bank / QRIS · Jaringan Admin 2' },
];
