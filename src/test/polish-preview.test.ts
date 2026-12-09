import { describe, expect, it } from 'vitest';
import { polishVisible } from '@/lib/polish-preview';

describe('Owner 1 polish preview', () => {
  it('shows the new look to a signed-in Owner 1', () => {
    expect(polishVisible(true, true, false)).toBe(true);
  });
  it('hides it from every other signed-in member, even on a device Owner 1 used', () => {
    expect(polishVisible(true, false, true)).toBe(false);
    expect(polishVisible(true, undefined, true)).toBe(false);
  });
  it('hides it from signed-out visitors on any other device', () => {
    expect(polishVisible(false, undefined, false)).toBe(false);
  });
  it('keeps it on the login screens of the device Owner 1 last used', () => {
    expect(polishVisible(false, undefined, true)).toBe(true);
  });
});
