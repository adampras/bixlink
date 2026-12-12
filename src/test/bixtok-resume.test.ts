import { describe, expect, it } from 'vitest';
import { liveResumeStep } from '@/lib/bixtok-resume';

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
