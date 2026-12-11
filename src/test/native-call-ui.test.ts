import { describe, expect, it } from 'vitest';
import { callIsDataOnly, callUiVersion } from '@/lib/native-capabilities';

describe('native incoming-call screen', () => {
  it('reads the call-screen version only from an APK that announces it', () => {
    expect(callUiVersion('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36 BixCallUI/2')).toBe(2);
    expect(callUiVersion('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36')).toBe(0);
  });
  it('sends data-only calls only to phones with the native call screen', () => {
    expect(callIsDataOnly('call', 2)).toBe(true);
    expect(callIsDataOnly('call_end', 2)).toBe(true);
    expect(callIsDataOnly('call', 0)).toBe(false); // older APK keeps the ringing tray notification
    expect(callIsDataOnly('chat', 2)).toBe(false); // messages still show as normal notifications
  });
});
