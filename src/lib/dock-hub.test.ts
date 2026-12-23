import { describe, expect, it } from 'vitest';
import { hubCobaltPreview } from './dock-hub';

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
