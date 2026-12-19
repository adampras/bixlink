import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Crown, ChevronDown, ChevronRight, GitBranch, UserRound } from 'lucide-react';
import { BixAvatar } from './BixAvatar';
import { CallButtons } from './BixCall';
import { Button } from './ui/button';
import { money, number } from '@/lib/bixlink';
import { branchRows, memberKind, type NetworkNode, type NetworkStatus } from '@/lib/network-tree';
import './network-solid-tree.css';
const labels = { real: 'Real staking', loan: 'Loan account', free: 'Free member', milestone: 'Milestone', unknown: 'Status unavailable' };
export function NetworkSolidTree({ nodes, root, statuses, search, generation, metrics, onBranch, renderBonus }: { nodes: NetworkNode[]; root: string; statuses: NetworkStatus[]; search: string; generation: number | null; metrics: Map<string, { stake_bix: number; turnover_bix: number }>; onBranch: (id: string) => void; renderBonus: (id: string) => ReactNode }) {
 const [open, setOpen] = useState<Set<string>>(new Set());
 const [details, setDetails] = useState<string | null>(null);
 const [limit, setLimit] = useState(40);
 const statusMap = useMemo(() => new Map(statuses.map(s => [s.user_id, s])), [statuses]);
 const name = (n: NetworkNode) => n.username || n.full_name || n.member_code || n.user_id.slice(0,8);
 const term = search.trim().toLowerCase();
 const rows = term || generation ? nodes.filter(n => (!term || `${name(n)} ${n.member_code ?? ''}`.toLowerCase().includes(term)) && (!generation || n.depth===generation)).map(node => ({node, indent: 0})) : branchRows(nodes, root, open);
 const kinds = [...new Set(nodes.map(n => memberKind(statusMap.get(n.user_id), Number(metrics.get(n.user_id)?.stake_bix ?? 0))))];
 return <section className="nst" aria-label="Branching network tree">
  <div className="nst-legend">{kinds.filter(k => k!=='unknown').map(k => <span key={k} data-kind={k}>{labels[k]}</span>)}</div>
  <div className="nst-root"><GitBranch size={16}/><b>Network branches</b><span>{rows.length} members</span></div>
  <div className="nst-branches">{rows.slice(0,limit).map(({node:n,indent}) => {
    const s = statusMap.get(n.user_id); const m = metrics.get(n.user_id); const kind = memberKind(s, Number(m?.stake_bix ?? 0));
    const count = nodes.filter(x => x.parent_id===n.user_id && x.user_id!==n.user_id).length;
    const isOpen = open.has(n.user_id); const showDetails = details===n.user_id;
    return <div className="nst-branch" key={n.user_id} style={{ '--branch-indent': `${Math.min(indent,3)*12}px` } as CSSProperties}>
     <article className="nst-card" data-kind={kind}>
      <button className="nst-summary" type="button" aria-label={`Member details ${name(n)}`} aria-expanded={showDetails} onClick={() => setDetails(showDetails ? null : n.user_id)}>
       <BixAvatar userId={n.user_id} name={name(n)} ring={false} className="nst-avatar"/>
       <span className="nst-identity"><b>{name(n)}</b><small>L{n.depth} · {n.member_code ?? n.user_id.slice(0,8)}</small></span>
       {Number(s?.vip ?? 0)>0 && <span className="nst-vip" aria-label={`VIP ${s?.vip}`}><Crown size={16}/><b>VIP {s?.vip}</b></span>}
       <span className="nst-status"><UserRound size={11}/>{labels[kind]}</span>
       <span className="nst-amount">{kind==='free' ? 'No active stake' : money(Number(n.stake_value_usd ?? 0))}{Number(m?.stake_bix ?? 0)>0 && <small>{number(Number(m?.stake_bix), { maximumFractionDigits: 2 })} BIX</small>}</span>
      </button>
      {count>0 && <button className="nst-expand" type="button" aria-label={`Expand branch ${name(n)}`} aria-expanded={isOpen} onClick={() => {if(term || generation) { onBranch(n.user_id); return; } setOpen(prev => {const next=new Set(prev); if(next.has(n.user_id)) next.delete(n.user_id); else next.add(n.user_id); return next;});}}>{isOpen ? <ChevronDown size={14}/> : <ChevronRight size={14}/>} {count} direct members</button>}
      {showDetails && <div className="nst-details"><dl><div><dt>Package</dt><dd>{n.top_package && n.top_package!=='NONE' ? n.top_package : 'No USDT package'}</dd></div><div><dt>Real stake</dt><dd>{money(Number(s?.real_usd ?? 0))}</dd></div><div><dt>Team USDT</dt><dd>{money(Number(n.total_turnover_usd ?? 0))}</dd></div><div><dt>Team BIX</dt><dd>{number(Number(m?.turnover_bix ?? 0), { maximumFractionDigits: 2 })} BIX</dd></div></dl>{renderBonus(n.user_id)}<div className="nst-contact">BIX CALL <CallButtons peerId={n.user_id} peerName={name(n)}/></div></div>}
     </article>
    </div>;
  })}</div>
  {rows.length>limit && <Button variant="ghost" size="sm" className="w-full" onClick={() => setLimit(v => v+40)}>Show more members</Button>}
  {!rows.length && <p className="nst-empty">No members in this branch.</p>}
 </section>;
}
