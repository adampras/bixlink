import { useState } from 'react';
import { Gem, Gift, LineChart, Shuffle, SlidersHorizontal } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { YieldControlPanel } from '@/components/YieldControlPanel';
import { AdminMarketTab } from '@/components/AdminMarketTab';
import { AdminDurationPackages } from '@/components/AdminDurationPackages';
import { AdminStakingSkin } from '@/components/AdminStakingSkin';
import { AdminStakePromo } from '@/components/AdminStakePromo';
import { AdminPricePlan } from '@/components/AdminPricePlan';

type View = 'daily' | 'packages' | 'market' | 'skin' | 'promo' | 'plan';
/** One staking workspace: bulk daily updates, package terms, market, or network-scoped design. */
export function AdminStakingControls({ onMessage }: { onMessage: (message: string) => void }) {
  const [view, setView] = useState<View>('daily');
  const owner = useQuery({ queryKey: ['stake-promo-owner'], retry: false, queryFn: async () => {
    const { data, error } = await supabase.rpc('bix_is_owner1');
    if (error) throw error;
    return data === true;
  } });
  const tab = (v: View, icon: React.ReactNode, label: string) => <Button variant={view === v ? 'default' : 'outline'} aria-pressed={view === v} className="h-auto min-h-11 whitespace-normal" onClick={() => setView(v)}>{icon}{label}</Button>;
  return <section className="mt-6 min-w-0">
    <div role="group" aria-label="Staking controls" className="grid grid-cols-2 gap-2 border-b border-border pb-4 sm:grid-cols-3 lg:grid-cols-5">
      {tab('daily', <Shuffle size={16}/>, 'Profit harian')}
      {tab('packages', <SlidersHorizontal size={16}/>, 'Edit paket')}
      {tab('market', <LineChart size={16}/>, 'Price & chart')}
      {tab('skin', <Gem size={16}/>, 'Network design')}
      {owner.data === true && tab('promo', <Gift size={16}/>, 'Promo BIX')}
      {owner.data === true && tab('plan', <LineChart size={16}/>, 'Jadwal harga BIX')}
    </div>
    {view === 'plan' && owner.data === true ? <AdminPricePlan onMessage={onMessage}/> : view === 'promo' && owner.data === true ? <AdminStakePromo onMessage={onMessage}/> : view === 'market' ? <AdminMarketTab onMessage={onMessage}/> : view === 'daily' ? <YieldControlPanel market={false}/> : view === 'skin' ? <AdminStakingSkin onMessage={onMessage}/> : <AdminDurationPackages onMessage={onMessage}/>}
  </section>;
}
