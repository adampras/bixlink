import { describe, expect, it } from 'vitest';
import { hubCobaltPreview, hubCsVisible } from './dock-hub';

describe('HUB flagship audience', () => {
  it('shows the look only on the server yes for a signed-in account', () => {
    expect(hubCobaltPreview('admin1', true)).toBe(true);
    expect(hubCobaltPreview('admin2', false)).toBe(false);
  });
  it('keeps the standard look while access is unknown or signed out', () => {
    expect(hubCobaltPreview('member', undefined)).toBe(false);
    expect(hubCobaltPreview(undefined, true)).toBe(false);
    expect(hubCobaltPreview(undefined, undefined)).toBe(false);
  });
});

describe('HUB CS controls', () => {
  it('shows controls only for a signed-in owner, not design-network members', () => {
    expect(hubCsVisible('admin1', true)).toBe(true);
    expect(hubCsVisible('admin1-member', false)).toBe(false);
    expect(hubCsVisible('newincome', false)).toBe(false);
    expect(hubCsVisible('pasiveincome', false)).toBe(false);
    expect(hubCsVisible('admin2', false)).toBe(false);
    expect(hubCsVisible('member', undefined)).toBe(false);
    expect(hubCsVisible(undefined, true)).toBe(false);
  });
});
