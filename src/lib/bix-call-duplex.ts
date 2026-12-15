/** BIX CALL two-way talk: both voices stay at full level while people talk over each other.
 * Playback is lowered only for a real speaker-to-microphone loop: both sides very loud with no pause at all for ~3 s,
 * which speech (it always has gaps) does not produce. One step = one 150 ms tick of the call screen's level timer. */
export const LOOP = { level: 0.7, ticks: 20, holdTicks: 10, duck: 0.75 } as const;
export type LoopState = { both: number; hold: number };

export function loopStep(s: LoopState, me: number, remote: number): LoopState & { duck: boolean } {
  const both = me >= LOOP.level && remote >= LOOP.level ? Math.min(LOOP.ticks, s.both + 1) : 0;
  const hold = both >= LOOP.ticks ? LOOP.holdTicks : Math.max(0, s.hold - 1);
  return { both, hold, duck: hold > 0 };
}

/** A peer that drops for a moment (signal change, Wi-Fi ⇄ data) rejoins the same room; the call ends only if it stays away this long. */
export const PEER_GRACE_MS = 8000;
