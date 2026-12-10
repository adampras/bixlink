import { useEffect, useState } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { useDesignAccess } from '@/lib/design-release';
import { entranceAllowed } from '@/lib/polish-fx';
import { applySovereign, refCode, refDecision, rememberedSovereign, sovereignVisible, useSovereign } from '@/lib/sovereign-lux';
import { BIXGO_COUNTRIES } from '@/lib/bixgo-regions';
import { LANGUAGES } from '@/lib/i18n';
import { AnimatedNumber } from '@/components/AnimatedNumber';
import { ECO_PILLARS, EcoPillars } from '@/components/EcoPillars';
import './sovereign-lux.css';

const REF_SEEN = 'bix-sov-ref';

/** Mounted once at the root: turns the Sovereign look on or off for this document. Presentation only. */
export function SovereignScope() {
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUid(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  const design = useDesignAccess(uid ?? undefined);
  const path = useRouterState({ select: s => s.location.pathname });

  useEffect(() => { document.documentElement.dataset['sovFx'] = entranceAllowed(path) ? 'on' : 'off'; }, [path]);

  useEffect(() => {
    if (uid === undefined) return;
    const show = sovereignVisible(!!uid, uid ? design.data : null, rememberedSovereign());
    if (show !== null) applySovereign(show, !!uid);
  }, [uid, design.data]);

  // Signed-out visitor who arrived with an invitation code: the server says which network that code belongs to.
  useEffect(() => {
    if (uid !== null) return;
    let stored: string | null = null; let seen: string | null = null;
    try { stored = window.localStorage.getItem('bixlink-ref'); seen = window.sessionStorage.getItem(REF_SEEN); } catch { /* private mode */ }
    const code = refCode(window.location.search, stored);
    if (!code || seen === code) return;
    let live = true;
    void supabase.rpc('bix_sovereign_ref', { p_code: code }).then(({ data, error }) => {
      if (!live || error) return;
      try { window.sessionStorage.setItem(REF_SEEN, code); } catch { /* private mode */ }
      const answer = refDecision(data);
      if (answer) applySovereign(answer === 'on', true);
    });
    return () => { live = false; };
  }, [uid, path]);

  return null;
}

/** Telemetry strip with rolling digits. Every figure is a fixed fact of the app, never an activity or earnings claim. */
export function SovereignHud({ bixPrice, member = false }: { bixPrice: number; member?: boolean }) {
  const on = useSovereign();
  if (!on) return null;
  const cells: Array<{ label: string; value: number; digits: number; prefix?: string }> = [
    ...(member ? [{ label: 'BIX reference', value: bixPrice, digits: 4, prefix: '$' }] : []),
    { label: 'BIXGO countries', value: BIXGO_COUNTRIES.length, digits: 0 },
    { label: 'Ecosystem pillars', value: ECO_PILLARS.length, digits: 0 },
    { label: 'Languages', value: LANGUAGES.length, digits: 0 },
  ];
  return <section className="svx-hud" aria-label="Sovereign network overview">
    <div className="svx-hud-in">
      <div className="svx-hud-top"><span className="svx-badge" data-no-translate>✦ SOVEREIGN NETWORK</span><span className="svx-note">Exclusive access</span></div>
      <dl className="svx-cells" style={{ '--svx-n': cells.length } as React.CSSProperties}>
        {cells.map(c => <div key={c.label} className="svx-cell">
          <dd className="numeric" data-no-translate>{c.prefix}<AnimatedNumber value={c.value} digits={c.digits}/></dd>
          <dt>{c.label}</dt>
        </div>)}
      </dl>
    </div>
  </section>;
}

/** Slow gold and amethyst orbit rings behind the landing emblem. Decorative. */
export function SovereignOrbit() {
  const on = useSovereign();
  return on ? <span className="svx-orbit" aria-hidden><i/><i/><i/></span> : null;
}

/** The seven tilt cards of the ecosystem, shown on the landing for the Sovereign audience. */
export function SovereignPillars() {
  const on = useSovereign();
  return on ? <div className="svx-pillars"><EcoPillars/></div> : null;
}
