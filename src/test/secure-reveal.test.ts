import { describe, expect, it } from 'vitest';
import { concealOnKey, watermarkLabel } from '@/lib/secure-reveal';

describe('deposit address shield', () => {
  it('stamps the member code and the UTC minute it was opened', () => {
    expect(watermarkLabel('BIX-411365', new Date('2026-12-01T08:13:45Z'))).toBe('BIX-411365 · 2026-12-01 08:13 UTC');
  });
  it('falls back to the brand when the member code is not loaded', () => {
    expect(watermarkLabel(null, new Date('2026-12-01T08:13:45Z'))).toBe('BIXLINK · 2026-12-01 08:13 UTC');
  });
  it('closes on screenshot keys even while the pointer is held', () => {
    expect(concealOnKey('PrintScreen', false)).toBe(true);
    expect(concealOnKey('Meta', false)).toBe(true);
    expect(concealOnKey('s', true)).toBe(true);
  });
  it('stays open only for the key that is holding it', () => {
    expect(concealOnKey(' ', true)).toBe(false);
    expect(concealOnKey('Enter', true)).toBe(false);
    expect(concealOnKey(' ', false)).toBe(true);
  });
});
