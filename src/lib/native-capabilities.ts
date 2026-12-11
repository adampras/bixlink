export type NativeCapabilities = {
  platform: string; push: boolean; backgroundGps: boolean;
};

/** Capability detection only; a WebView alone cannot provide background execution. */
export function nativeCapabilities(platform: string, native: boolean, available: (name: string) => boolean): NativeCapabilities {
  return {
    platform: native ? platform : 'web',
    push: native && available('PushNotifications'),
    backgroundGps: native && available('BixBackgroundLocation'),
  };
}

export function validGps(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function callFcmData(id: string, kind: string, createdAt: string) {
  return { type: 'call', callId: id, kind, path: '/call', expiresAt: String(new Date(createdAt).getTime() + 75000) };
}

/** Version of the APK's native incoming-call screen, read from the marker the APK adds to its browser name (0 = none). */
export function callUiVersion(userAgent: string) {
  const m = /BixCallUI\/(\d)\b/.exec(userAgent);
  return m ? Number(m[1]) : 0;
}

/** Calls reach phones with the native call screen as data-only messages, so the APK rings and draws the lock-screen call itself. */
export function callIsDataOnly(type: string | undefined, callUi: number) {
  return (type === 'call' || type === 'call_end') && callUi >= 2;
}
