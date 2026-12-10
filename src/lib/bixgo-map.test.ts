import { describe, expect, it } from 'vitest';
import { contributorRank, mapPointSchema, mapSettingsSchema, vaultProgress } from './bixgo-map';
const point = { name: 'Gerbang Melati', category: 'entrance', lat: -8.58, lng: 116.1, detail: '', note: '', photo: null, public: false };
describe('community map rules', () => {
  it('rejects coordinates outside earth bounds', () => { expect(mapPointSchema.safeParse({ ...point, lat: 91 }).success).toBe(false); expect(mapPointSchema.safeParse(point).success).toBe(true); });
  it('retains explicit private publication choice', () => { expect(mapPointSchema.parse(point).public).toBe(false); expect(mapPointSchema.safeParse({ ...point, public: undefined }).success).toBe(false); });
  it('rejects budgets above the 1,000,000 BIX marketing pool', () => { expect(mapSettingsSchema.safeParse({ enabled: true, reward: 1, limit: 5, budget: 1000001, auto: true, min: 100 }).success).toBe(false); });
  it('assigns contributor tiers using approved points only', () => { expect(contributorRank(0)).toBe('Community Contributor'); expect(contributorRank(5)).toBe('New Contributor'); expect(contributorRank(6)).toBe('Local Explorer'); expect(contributorRank(20)).toBe('Local Explorer'); expect(contributorRank(21)).toBe('Master Mapper'); });
  it('unlocks the map vault only from the 100 BIX minimum', () => { expect(vaultProgress(99.9, 100)).toEqual({ ready: false, missing: 0.1, pct: 99 }); expect(vaultProgress(100, 100).ready).toBe(true); expect(vaultProgress(0, 100)).toEqual({ ready: false, missing: 100, pct: 0 }); expect(vaultProgress(0, 0).ready).toBe(false); });
});