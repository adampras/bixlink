/** BIX CALL per-network call rule (mirrors public.bix_comm_lane_allows): a network that is not "paid" calls freely. */
export type CommLane = { paid: boolean; voiceMin: number; videoMin: number };
export const laneAllows = (paid: boolean, min: number, stake: number) => !paid || min <= 0 || stake >= min;
export const laneLabel = (l: CommLane) => l.paid ? `Berbayar · suara $${l.voiceMin} · video $${l.videoMin}` : 'Gratis untuk semua';
