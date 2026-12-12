import { describe, expect, it } from 'vitest';
import { hostCameraStep, liveResumeStep } from '@/lib/bixtok-resume';

describe('LIVE picture after returning from another app', () => {
  it('plays a paused video again at once', () => {
    expect(liveResumeStep({ paused: true, moved: false, stalledMs: 0, tried: 0 })).toBe('play');
  });
  it('leaves a moving picture alone', () => {
    expect(liveResumeStep({ paused: false, moved: true, stalledMs: 0, tried: 3 })).toBe('none');
  });
  it('re-attaches a frozen picture after 4 seconds, then asks the server after 8', () => {
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 3000, tried: 0 })).toBe('none');
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 4000, tried: 0 })).toBe('rebind');
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 7000, tried: 1 })).toBe('none');
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 8000, tried: 1 })).toBe('refresh');
  });
  it('does not reconnect in a loop while the host camera itself is paused', () => {
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 20000, tried: 2 })).toBe('none');
    expect(liveResumeStep({ paused: false, moved: false, stalledMs: 38000, tried: 2 })).toBe('refresh');
  });
});

describe('host camera after returning from another app', () => {
  const ok = { ended: false, muted: false, moved: true, sinceBackMs: 0, tried: 0 };
  it('leaves a camera that shows a moving picture alone', () => {
    expect(hostCameraStep(ok)).toBe('none');
  });
  it('opens a camera the phone closed again at once', () => {
    expect(hostCameraStep({ ...ok, ended: true, moved: false })).toBe('reopen');
  });
  it('gives a black picture 2.5 seconds, then opens the camera again', () => {
    expect(hostCameraStep({ ...ok, moved: false, sinceBackMs: 2000 })).toBe('wait');
    expect(hostCameraStep({ ...ok, moved: false, sinceBackMs: 2500 })).toBe('reopen');
    expect(hostCameraStep({ ...ok, muted: true, sinceBackMs: 2500 })).toBe('reopen');
  });
  it('stops after two attempts per return', () => {
    expect(hostCameraStep({ ...ok, ended: true, moved: false, tried: 2 })).toBe('none');
  });
});
