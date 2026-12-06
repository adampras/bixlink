import { useEffect, useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
/** Official Android APK location, offered only from Profile (never as a pop-up). */
export const APK_URL = 'https://github.com/adampras/bixlink/releases/latest/download/bixlink.apk';

/** Always-available Profile install action (manifest-only; no offline caching). */
export function InstallAppButton({ wallet = false }: { wallet?: boolean }) {
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [mode, setMode] = useState<'hidden' | 'ios' | 'android' | 'manual'>('hidden');
  const [tip, setTip] = useState(false);
  const [apk, setApk] = useState(false);
  useEffect(() => {
    const native = !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    setApk(!native && /android/i.test(navigator.userAgent));
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
    if (standalone) return;
    setMode(/iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : 'manual');
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent); setMode('android'); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);
  if (mode === 'hidden' && !apk) return null;
  return <div className="rounded-2xl border border-primary/40 bg-card/70 p-3">
    {apk && <><Button asChild className="w-full"><a href={APK_URL} download><Smartphone/> Unduh Aplikasi Resmi Android (.APK)</a></Button>
    <p className="mt-2 text-xs text-muted-foreground">Panggilan BIX CALL berdering walau layar terkunci. Izinkan "Instal dari sumber ini" bila diminta.</p></>}
    {mode !== 'hidden' && <Button variant="outline" className={apk ? 'mt-3 w-full' : 'w-full'} onClick={async () => { if (evt) { await evt.prompt(); await evt.userChoice; setEvt(null); } else setTip(true); }}><Download/> {wallet ? 'Install BIX Wallet' : 'Install BIXLINK app'}</Button>}
    {tip && <p className="mt-2 text-xs text-muted-foreground">{mode === 'ios' ? <>Tap <Share size={12} className="inline"/> <b>Share</b> in Safari, then <b>Add to Home Screen</b>.</> : <>Open the browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>.</>}</p>}
  </div>;
}
