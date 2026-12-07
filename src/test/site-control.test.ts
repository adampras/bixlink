import { describe, it, expect } from 'vitest';
import { effectiveSettings, isBlockedByMaintenance, maintenanceMessage } from '@/lib/site-control';

describe('site control', () => {
  const live = { readiness: { theme: 'new' } };
  const snap = { readiness: { theme: 'old' } };
  it('members see the snapshot while admin preview is on', () => {
    expect(effectiveSettings(live, { maintenance: false, staging: true }, snap, false)['readiness'].theme).toBe('old');
  });
  it('admins see live changes while admin preview is on', () => {
    expect(effectiveSettings(live, { maintenance: false, staging: true }, snap, true)['readiness'].theme).toBe('new');
  });
  it('everyone sees live changes when admin preview is off', () => {
    expect(effectiveSettings(live, { maintenance: false, staging: false }, snap, false)['readiness'].theme).toBe('new');
  });
  it('maintenance blocks members but not admins or the sign-in page', () => {
    const c = { maintenance: true, staging: false };
    expect(isBlockedByMaintenance(c, false, '/wallet')).toBe(true);
    expect(isBlockedByMaintenance(c, true, '/wallet')).toBe(false);
    expect(isBlockedByMaintenance(c, false, '/auth')).toBe(false);
  });
  it('Admin 1 maintenance does not close the Admin 2 network', () => {
    const c = { maintenance: false, staging: false, maintenanceAdmin1: true };
    expect(isBlockedByMaintenance(c, false, '/wallet', 'admin1')).toBe(true);
    expect(isBlockedByMaintenance(c, false, '/wallet', 'admin2')).toBe(false);
  });
  it('Admin 2 maintenance does not close the Admin 1 network', () => {
    const c = { maintenance: false, staging: false, maintenanceAdmin2: true };
    expect(isBlockedByMaintenance(c, false, '/call', 'admin2')).toBe(true);
    expect(isBlockedByMaintenance(c, false, '/call', 'admin1')).toBe(false);
  });
  it('both network switches off restore access', () => {
    const c = { maintenance: false, staging: false, maintenanceAdmin1: false, maintenanceAdmin2: false };
    expect(isBlockedByMaintenance(c, false, '/wallet', 'admin1')).toBe(false);
    expect(isBlockedByMaintenance(c, false, '/wallet', 'admin2')).toBe(false);
  });
  it('network maintenance leaves public visitors and sign-in accessible', () => {
    const c = { maintenance: false, staging: false, maintenanceAdmin1: true, maintenanceAdmin2: true };
    expect(isBlockedByMaintenance(c, false, '/', null)).toBe(false);
    expect(isBlockedByMaintenance(c, false, '/auth', 'admin2')).toBe(false);
    expect(isBlockedByMaintenance(c, false, '/reset-password', 'admin1')).toBe(false);
  });
  it('validated operators bypass both network switches', () => {
    const c = { maintenance: false, staging: false, maintenanceAdmin1: true, maintenanceAdmin2: true };
    expect(isBlockedByMaintenance(c, true, '/wallet', 'admin1')).toBe(false);
    expect(isBlockedByMaintenance(c, true, '/wallet', 'admin2')).toBe(false);
  });
  it('each network sees its own message while global maintenance takes precedence', () => {
    const c = { maintenance: false, staging: false, message: 'Global', messageAdmin1: 'Jalur 1', messageAdmin2: 'Jalur 2' };
    expect(maintenanceMessage(c, 'admin1')).toBe('Jalur 1');
    expect(maintenanceMessage(c, 'admin2')).toBe('Jalur 2');
    expect(maintenanceMessage({ ...c, maintenance: true }, 'admin2')).toBe('Global');
  });
});

import { isLandingClosedFor } from '@/lib/site-control';
describe('landing close', () => {
  const c = { maintenance: false, staging: false, landingClosed: true };
  it('visitors see the closed screen', () => expect(isLandingClosedFor(c, false, false)).toBe(true));
  it('admin preview sees the real landing', () => expect(isLandingClosedFor(c, true, true)).toBe(false));
  it('non-admin cannot bypass with preview flag', () => expect(isLandingClosedFor(c, false, true)).toBe(true));
  it('open landing shows to everyone', () => expect(isLandingClosedFor({ ...c, landingClosed: false }, false, false)).toBe(false));
});
