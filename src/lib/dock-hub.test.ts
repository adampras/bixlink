import { describe, expect, it } from 'vitest';
import { hubCobaltPreview } from './dock-hub';

describe('HUB Admin 1 preview audience', () => {
  it('shows the preview to authenticated Admin 1 only', () => {
    expect(hubCobaltPreview('admin1', true)).toBe(true);
    expect(hubCobaltPreview('admin2', false)).toBe(false);
    expect(hubCobaltPreview('admin1-network-member', false)).toBe(false);
  });
  it('keeps the standard look while access is unknown or signed out', () => {
    expect(hubCobaltPreview('member', undefined)).toBe(false);
    expect(hubCobaltPreview(undefined, true)).toBe(false);
    expect(hubCobaltPreview(undefined, undefined)).toBe(false);
  });
});
