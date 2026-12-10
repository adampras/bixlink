import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useSession } from '@/lib/useMember';
import { daysUntil, type PriceMe } from '@/lib/price-plan';
import './price-plan.css';

/** The signed-in member's own internal BIX reference (server-decided: scheduled price or base price). */
export function useBixPrice() {
  const { user } = useSession();
  return useQuery({
    queryKey: ['bix-price-me', user?.id ?? 'public'], enabled: !!user, staleTime: 60_000, refetchInterval: 5 * 60_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('bix_price_me' as never); if (error) throw error; return data as unknown as PriceMe; },
  });
}

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Stage badge for members who follow the scheduled reference price. Renders nothing for everyone else. */
export function PricePlanBadge({ className = '' }: { className?: string }) {
  const { data } = useBixPrice();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); }, [data?.next_at]);
  if (!data?.in_scope || data.stage === undefined || !data.target) return null;
  const last = data.last_stage ?? 0; const days = now === null ? null : daysUntil(data.next_at, now);
  const pct = last > 0 ? Math.min(100, Math.round(data.stage / last * 100)) : 100;
  return <section className={`ppl ${className}`} aria-label="Scheduled BIX reference price">
    <div className="ppl-top"><span className="ppl-tag"><TrendingUp size={13}/> STAGE {data.stage + 1} / {last + 1}</span><span className="ppl-note">Internal reference</span></div>
    <div className="ppl-row"><strong className="numeric">{usd(data.price)}<small> / BIX</small></strong>
      {data.next_price ? <span className="ppl-next numeric">Next {usd(data.next_price)}{days !== null && <b> · {days === 0 ? 'today' : `in ${days} days`}</b>}</span> : <span className="ppl-next">Final stage</span>}</div>
    <div className="ppl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Monthly schedule progress"><i style={{ width: `${Math.max(pct, 3)}%` }}/></div>
    <div className="ppl-ends numeric"><span>{usd(data.price)}</span><span>Schedule endpoint {usd(data.target)}</span></div>
    <p className="ppl-fine">Scheduled internal ledger reference, not a market price. A $5 DEX price is only an optional developer idea, not a promised price or listing.</p>
  </section>;
}
