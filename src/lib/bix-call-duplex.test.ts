import { describe, expect, it } from 'vitest';
import { LOOP, loopStep, type LoopState } from './bix-call-duplex';

const run = (levels: [number, number][]) => {
  let s: LoopState = { both: 0, hold: 0 }; const ducks: boolean[] = [];
  for (const [me, remote] of levels) { const n = loopStep(s, me, remote); s = n; ducks.push(n.duck); }
  return ducks;
};

describe('BIX CALL two-way talk', () => {
  it('never lowers the other voice while both people talk at once', () => {
    // 15 s of both sides speaking at a normal-to-loud level.
    expect(run(Array.from({ length: 100 }, () => [0.5, 0.55] as [number, number])).some(Boolean)).toBe(false);
  });
  it('never lowers it for loud overlapping speech that has natural pauses', () => {
    const talk = Array.from({ length: 120 }, (_, i) => (i % 12 === 11 ? [0.2, 0.9] : [0.95, 0.9]) as [number, number]);
    expect(run(talk).some(Boolean)).toBe(false);
  });
  it('lowers playback only for an unbroken very loud loop, then restores it', () => {
    const loop = Array.from({ length: LOOP.ticks }, () => [0.95, 0.95] as [number, number]);
    const ducks = run([...loop, ...Array.from({ length: LOOP.holdTicks + 1 }, () => [0.1, 0.1] as [number, number])]);
    expect(ducks.slice(0, LOOP.ticks - 1).some(Boolean)).toBe(false);
    expect(ducks[LOOP.ticks - 1]).toBe(true);
    expect(ducks[ducks.length - 1]).toBe(false);
  });
});
