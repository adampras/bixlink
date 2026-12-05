import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { QrScanner } from '@/components/QrScanner';
import foxLogo from '@/assets/bixlink-fox.webp';

/** BIX CALL member pass shown under the live scanner: compact so the camera keeps the screen. */
function MemberPass({ code, tier }: { code: string; tier: string }) {
  const [name, setName] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id; if (!uid) return;
      const { data } = await supabase.from('profiles').select('full_name, username').eq('user_id', uid).maybeSingle();
      if (live) setName(data?.full_name || data?.username || 'BIXLINK Member');
    })();
    return () => { live = false; };
  }, []);
  return <section className="bx-pass" aria-label="Sovereign Member Pass">
    <div className="bx-pass__avatar"><img src={foxLogo} alt="" /></div>
    <div className="bx-pass__info">
      <b className="bx-pass__name">{name || 'Memuat…'}</b>
      <small>{code || '—'} · {tier || 'Member'}</small>
      <em><ShieldCheck size={11} /> Active</em>
    </div>
    <div className="bx-pass__qrbox">{code ? <QRCodeSVG value={code} size={56} level="M" marginSize={0} /> : <span />}</div>
  </section>;
}

export function BixIdentityScanner({ code, tier, msg, onResult, onClose }: { code: string; tier: string; msg?: string; onResult: (v: string) => void; onClose: () => void }) {
  return <QrScanner variant="identity" title="Scan Identity" continuous onClose={onClose} onResult={onResult}>
    {msg && <p role="status" className="bx-idscan__msg">{msg}</p>}
    <MemberPass code={code} tier={tier} />
  </QrScanner>;
}
