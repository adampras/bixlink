import { Globe2 } from 'lucide-react';
import { LuxMarquee } from '@/components/LuxMarquee';

/** Rollout status per region. A service passes the country codes it has actually opened (`liveCc`);
 *  without it the default phases apply, so a service never shows a country as live before it is. */
export const REGION_PHASES = [
  { cc: 'ID', flag: '🇮🇩', name: 'Indonesia', phase: 'Live' },
  { cc: 'MY', flag: '🇲🇾', name: 'Malaysia', phase: 'Beta' },
  { cc: 'SG', flag: '🇸🇬', name: 'Singapore', phase: 'Pre-registration' },
  { cc: 'AE', flag: '🇦🇪', name: 'UAE', phase: 'Pre-registration' },
  { cc: 'TH', flag: '🇹🇭', name: 'Thailand', phase: 'Pre-registration' },
  { cc: 'PH', flag: '🇵🇭', name: 'Philippines', phase: 'Pre-registration' },
] as const;

export function GlobalRegions({ service, liveCc }: { service: string; liveCc?: readonly string[] }) {
  const rows = REGION_PHASES.map(r => ({ ...r, phase: liveCc?.includes(r.cc) ? 'Live' : r.phase }));
  const live = rows.filter(r => r.phase === 'Live').length;
  return <section className="mx-3 mt-3 rounded-2xl border border-primary/25 bg-card/70 p-3" aria-label={`${service} global coverage`}>
    <div className="flex items-center justify-between text-[11px]"><b className="flex items-center gap-1 uppercase tracking-widest text-primary"><Globe2 className="h-3.5 w-3.5"/>{service} Global</b><span className="text-muted-foreground">{live > 1 ? `Live in ${live} countries` : 'Launching first in Indonesia'}</span></div>
    <LuxMarquee label={`${service} countries`} seconds={24} className="mt-2">{rows.map(r => <span key={r.cc} className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold ${r.phase === 'Live' ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground'}`}>{r.flag} {r.name} · {r.phase}</span>)}</LuxMarquee>
  </section>;
}
