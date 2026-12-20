import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Crown, ChevronDown, ChevronRight, CornerDownRight, GitBranch, Target } from 'lucide-react';
import { BixAvatar } from './BixAvatar';
import { CallButtons } from './BixCall';
import { Button } from './ui/button';
import { money, number } from '@/lib/bixlink';
import { branchChildren, childIndex, memberKind, type NetworkNode, type NetworkStatus } from '@/lib/network-tree';
import './network-solid-tree.css';
const labels = { real: 'Real staking', loan: 'Loan account', free: 'Free member', milestone: 'Milestone', unknown: 'Status unavailable' };
type Kind = keyof typeof labels;
const PAGE = 12;
/** Rows opened inside one another before a branch opens as the new top of the tree, so cards never get too narrow on a phone. */
const NEST_MAX = 2;
export function NetworkSolidTree({ nodes, root, rootName, statuses, search, generation, metrics, onBranch, renderBonus }: { nodes: NetworkNode[]; root: string; rootName: string; statuses: NetworkStatus[]; search: string; generation: number | null; metrics: Map<string, { stake_bix: number; turnover_bix: number }>; onBranch: (id: string) => void; renderBonus: (id: string) => ReactNode }) {
 const [open, setOpen] = useState<Set<string>>(new Set());
 const [details, setDetails] = useState<string | null>(null);
 const [filter, setFilter] = useState<Kind | null>(null);
 const [limits, setLimits] = useState<Record<string, number>>({});
 const statusMap = useMemo(() => new Map(statuses.map(s => [s.user_id, s])), [statuses]);
 const index = useMemo(() => childIndex(nodes), [nodes]);
 const name = (n: NetworkNode) => n.username || n.full_name || n.member_code || n.user_id.slice(0,8);
 const kindOf = (n: NetworkNode): Kind => memberKind(statusMap.get(n.user_id), Number(metrics.get(n.user_id)?.stake_bix ?? 0));
 const term = search.trim().toLowerCase();
 const flat = !!(term || generation || filter);
 const flatRows = flat ? nodes.filter(n => (!term || `${name(n)} ${n.member_code ?? ''}`.toLowerCase().includes(term)) && (!generation || n.depth===generation) && (!filter || kindOf(n)===filter)) : [];
 const kinds = [...new Set(nodes.map(kindOf))].filter(k => k!=='unknown');
 const rootPath = new Set([root]);
 const directCount = branchChildren(index, root, rootPath).length;
 const toggle = (id: string) => setOpen(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
 const level = (parent: string, path: ReadonlySet<string>, nest: number): ReactNode => {
  const all = flat ? flatRows : branchChildren(index, parent, path);
  const key = flat ? 'flat' : parent; const limit = limits[key] ?? PAGE;
  return <>
   <div className="nst-grid" data-nest={nest} style={{ '--count': Math.min(all.length, limit) } as CSSProperties}>{all.slice(0, limit).map(n => {
    const s = statusMap.get(n.user_id); const m = metrics.get(n.user_id); const kind = kindOf(n); const vip = Number(s?.vip ?? 0);
    const count = branchChildren(index, n.user_id, new Set([...path, n.user_id])).length;
    const inline = !flat && nest < NEST_MAX; const isOpen = inline && open.has(n.user_id); const showDetails = details===n.user_id;
    return <Fragment key={n.user_id}>
     <article className="nst-card" data-kind={kind} data-open={isOpen || showDetails ? 'true' : undefined}>
      <button className="nst-summary" type="button" aria-label={`Member details ${name(n)}`} aria-expanded={showDetails} onClick={() => setDetails(showDetails ? null : n.user_id)}>
       <span className="nst-face"><BixAvatar userId={n.user_id} name={name(n)} ring={false} className="nst-avatar"/>{vip>0 && <span className="nst-vip" aria-label={`VIP ${vip}`}><Crown size={11}/><b>VIP {vip}</b></span>}</span>
       <b className="nst-name">{name(n)}</b>
       <small className="nst-code">L{n.depth} · {n.member_code ?? n.user_id.slice(0,8)}</small>
       <span className="nst-amount">{kind==='free' ? 'No active stake' : money(Number(n.stake_value_usd ?? 0))}{Number(m?.stake_bix ?? 0)>0 && <small>{number(Number(m?.stake_bix), { maximumFractionDigits: 2 })} BIX</small>}</span>
       <span className="nst-status">{labels[kind]}</span>
      </button>
      {count>0 ? <button className="nst-expand" type="button" aria-label={`Expand branch ${name(n)}`} aria-expanded={isOpen} onClick={() => { if (inline) toggle(n.user_id); else onBranch(n.user_id); }}>{isOpen ? <ChevronDown size={13}/> : <ChevronRight size={13}/>} {count} direct members</button> : <span className="nst-leaf" aria-hidden="true">—</span>}
     </article>
     {(showDetails || isOpen) && <div className="nst-panel">
      {showDetails && <div className="nst-details"><dl><div><dt>Package</dt><dd>{n.top_package && n.top_package!=='NONE' ? n.top_package : 'No USDT package'}</dd></div><div><dt>Real stake</dt><dd>{money(Number(s?.real_usd ?? 0))}</dd></div><div><dt>Team USDT</dt><dd>{money(Number(n.total_turnover_usd ?? 0))}</dd></div><div><dt>Team BIX</dt><dd>{number(Number(m?.turnover_bix ?? 0), { maximumFractionDigits: 2 })} BIX</dd></div></dl>{renderBonus(n.user_id)}<div className="nst-contact">BIX CALL <CallButtons peerId={n.user_id} peerName={name(n)}/></div>{count>0 && <button type="button" className="nst-focus" onClick={() => onBranch(n.user_id)}><Target size={13}/> Open as top of tree</button>}</div>}
      {isOpen && <><p className="nst-panel-head"><CornerDownRight size={13}/><b>{name(n)}</b><span>{count} direct members</span></p>{level(n.user_id, new Set([...path, n.user_id]), nest+1)}</>}
     </div>}
    </Fragment>;
   })}</div>
   {all.length>limit && <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setLimits(v => ({ ...v, [key]: limit+PAGE }))}>Show more members</Button>}
   {!all.length && <p className="nst-empty">No members in this branch.</p>}
  </>;
 };
 return <section className="nst" aria-label="Branching network tree">
  {kinds.length>1 && <div className="nst-legend" role="group" aria-label="Filter by status">{kinds.map(k => <button key={k} type="button" data-kind={k} aria-pressed={filter===k} onClick={() => setFilter(filter===k ? null : k)}>{labels[k]}</button>)}</div>}
  {flat ? <div className="nst-root"><GitBranch size={16}/><b>Network branches</b><span>{flatRows.length} members</span></div>
   : <div className="nst-top" data-has={directCount>0 ? 'true' : undefined}><div className="nst-topcard"><GitBranch size={15}/><span><small>Top of this tree</small><b>{rootName}</b></span><em>{directCount} direct members</em></div></div>}
  {level(root, rootPath, 0)}
 </section>;
}
