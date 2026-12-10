import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ClientOnly, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Camera, Check, Crosshair, Gift, Loader2, MapPin, PenLine, RefreshCw, ScanSearch, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useMember } from '@/lib/useMember';
import { useBixgoText } from '@/lib/useBixgoText';
import { addressAt, getDevicePosition, nearbyPlaces } from '@/lib/geo';
import { AUTO_PICK_METERS, categoryLabel, contributorRank, MAP_CATEGORIES, mapPointSchema, vaultProgress, type NearbyPlace } from '@/lib/bixgo-map';
import { claimBixgoMap, getBixgoMap, submitBixgoMap } from '@/lib/bixgo-map.functions';
import { BixgoProfilePhoto } from '@/components/BixgoProfilePhoto';

const Map = lazy(() => import('@/components/BixgoLiveMap'));
export const mapStatus: Record<string,string> = { pending:'Pending review', approved:'Verified', rejected:'Rejected', archived:'Archived' };
export function BixgoCommunityMap() {
  const { user } = useMember();
  const text = useBixgoText();
  const fetchMap = useServerFn(getBixgoMap), claim = useServerFn(claimBixgoMap);
  const qc = useQueryClient();
  const query = useQuery({ queryKey:['bixgo-map',user?.id,false],queryFn:()=>fetchMap({data:{admin:false}}), enabled:!!user, staleTime:15000,refetchInterval:30000 });
  const [open,setOpen] = useState(false), [busy,setBusy] = useState(false);
  if (!user) return <div className="px-4 py-5"><Button asChild variant="outline"><Link to="/auth"><MapPin/>{text('Sign in to contribute')}</Link></Button></div>;
  if (query.isPending) return <p className="px-4 py-5 text-sm text-muted-foreground">{text('Loading rewards…')}</p>;
  if (!query.data || query.isError) return <div className="px-4 py-5"><p className="text-sm text-destructive">{text('Mapping data unavailable. Retry.')}</p><Button variant="outline" onClick={()=>void query.refetch()}><RefreshCw/>{text('Retry')}</Button></div>;
  const {config,summary,points,claims} = query.data, vault = vaultProgress(summary.available, config.min_claim_bix);
  return <div className="px-4 pt-4" data-no-translate>
    <BixgoProfilePhoto userId={user.id}/>
    <section className="mt-5 rounded-2xl border border-primary/40 bg-card p-4 shadow-[0_0_28px_-14px_var(--primary)]" aria-label={text('Map reward vault')}>
      <div className="flex items-center justify-between gap-2"><h3 className="flex min-w-0 items-center gap-2 text-base font-bold"><Gift className="h-5 w-5 shrink-0 text-primary"/><span className="truncate">{text('Map reward vault')}</span></h3><Button size="icon" variant="ghost" title={text('Refresh')} aria-label={text('Refresh')} onClick={()=>void query.refetch()}><RefreshCw className="h-4 w-4"/></Button></div>
      <p className="mt-3 text-xs text-muted-foreground">{text('Collected')}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{summary.available.toLocaleString()} <small className="text-sm font-semibold text-muted-foreground">/ {config.min_claim_bix.toLocaleString()} BIX</small></p>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={text('Progress to minimum transfer')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={vault.pct}><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{width:`${vault.pct}%`}}/></div>
      <p className={`mt-2 flex items-start gap-1.5 text-xs leading-relaxed ${vault.ready?'font-semibold text-primary':'text-muted-foreground'}`}>{vault.ready?<><Check className="mt-0.5 h-3.5 w-3.5 shrink-0"/>{text('Target reached. Ready to move to your main Wallet.')}</>:<>{vault.missing.toLocaleString()} BIX {text('more to unlock transfer to your main Wallet.')}</>}</p>
      {summary.pending>0&&<p className="mt-1 text-[11px] text-muted-foreground">{text('Pending estimate')}: {summary.pending.toLocaleString()} BIX</p>}
      <Button className="mt-4 h-auto min-h-10 w-full whitespace-normal" disabled={busy||!vault.ready} onClick={async()=>{setBusy(true);try{const r=await claim();toast.success(`${r.claimed} BIX · ${text('Transferred to Wallet')}`);await Promise.all([qc.invalidateQueries({queryKey:['bixgo-map']}),qc.invalidateQueries({queryKey:['my-bixlink']}),qc.invalidateQueries({queryKey:['bix-mining-conversion']})]);}catch(e){toast.error(e instanceof Error?e.message:text('Transfer failed'));}finally{setBusy(false);}}}><Wallet className="h-4 w-4"/>{text(busy?'Transferring…':'Transfer to main Wallet')}</Button>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{text('Minimum transfer')} {config.min_claim_bix.toLocaleString()} BIX. {text('Map rewards only. Pending estimates cannot be spent. Trip and store payments keep their existing settlement.')}</p>
    </section>
    <Button variant="ghost" className="mt-3 h-auto w-full justify-between gap-3 rounded-none px-0 py-3 text-left" onClick={()=>setOpen(true)}><span className="flex min-w-0 items-center gap-3"><MapPin className="h-6 w-6 shrink-0 text-primary"/><span className="whitespace-normal"><b className="block text-sm">{text('Community Map')}</b><small className="text-muted-foreground">{text('Contribute a place · Earn BIX')}</small></span></span><span className="shrink-0 text-xs text-primary">{config.reward_bix} BIX</span></Button>
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4"/>{text(contributorRank(summary.approved))} · {summary.approved} {text('approved points')}</p>
    <details className="mt-4 border-t border-border py-3"><summary className="cursor-pointer text-sm font-semibold">{text('My contributions')} ({summary.submitted})</summary><div className="mt-3 space-y-2">{!points.length&&<p className="text-xs text-muted-foreground">{text('No contributions yet.')}</p>}{points.map(p=><div key={p.id} className="rounded-lg border border-border bg-card p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{p.name}</b><span className="shrink-0 text-[10px] text-primary">{text(mapStatus[p.status]??p.status)}</span></div><p className="mt-1 text-xs text-muted-foreground">{p.reward_bix} BIX · {text(p.claimed_at?'Transferred':p.status==='pending'?'Estimate':'Reward')} · {text(p.is_public?'Public point':'Private point')}</p>{p.review_note&&<p className="mt-1 text-xs">{p.review_note}</p>}</div>)}</div></details>
    <details className="border-t border-border py-3"><summary className="cursor-pointer text-sm font-semibold">{text('Transfer history')} · {summary.transferred} BIX</summary>{claims.map(c=><p key={c.id} className="mt-2 flex justify-between gap-2 text-xs"><span>{new Date(c.created_at).toLocaleDateString()}</span><b>{c.amount_bix} BIX</b></p>)}</details>
    <MapContribution open={open} onOpenChange={setOpen} uid={user.id} enabled={config.enabled} reward={config.reward_bix} limit={config.daily_limit} auto={config.auto_approve} onSaved={()=>void qc.invalidateQueries({queryKey:['bixgo-map']})}/>
  </div>;
}

function MapContribution({open,onOpenChange,uid,enabled,reward,limit,auto,onSaved}:{open:boolean;onOpenChange:(v:boolean)=>void;uid:string;enabled:boolean;reward:number;limit:number;auto:boolean;onSaved:()=>void}) {
  const text=useBixgoText(),submit=useServerFn(submitBixgoMap);
  const [point,setPoint]=useState<{lat:number;lng:number}|null>(null),[name,setName]=useState(''),[category,setCategory]=useState<typeof MAP_CATEGORIES[number]>('entrance'),[detail,setDetail]=useState(''),[note,setNote]=useState(''),[publish,setPublish]=useState(false),[file,setFile]=useState<File|null>(null),[photoUrl,setPhotoUrl]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
  useEffect(()=>{if(!file){setPhotoUrl('');return;}const url=URL.createObjectURL(file);setPhotoUrl(url);return()=>URL.revokeObjectURL(url);},[file]);
  const [near,setNear]=useState<NearbyPlace[]>([]),[scan,setScan]=useState(false),[pick,setPick]=useState<string|null>(null);
  // What detection filled in, so a new point replaces only its own text and never what the member typed.
  const filled=useRef({name:'',detail:''}),now=useRef({name,detail}),seq=useRef(0),nameBox=useRef<HTMLInputElement>(null);
  now.current={name,detail};
  const choose=(n:NearbyPlace)=>{setName(n.name);setCategory(n.category);filled.current.name=n.name;setPick(n.id);};
  const manual=()=>{if(now.current.name===filled.current.name)setName('');filled.current.name='';setPick('');nameBox.current?.focus();};
  const detect=async(p:{lat:number;lng:number})=>{
    const run=++seq.current;setScan(true);setNear([]);setPick(null);
    const [list,addr]=await Promise.all([nearbyPlaces(p.lat,p.lng),addressAt(p.lat,p.lng)]);
    if(run!==seq.current)return;
    setScan(false);setNear(list);
    if(addr&&(!now.current.detail.trim()||now.current.detail===filled.current.detail)){setDetail(addr);filled.current.detail=addr;}
    const untouched=!now.current.name.trim()||now.current.name===filled.current.name,first=list[0];
    if(untouched&&first&&first.meters<=AUTO_PICK_METERS)choose(first);
    else if(untouched){setName('');filled.current.name='';if(!list.length)setPick('');}
  };
  const place=(p:{lat:number;lng:number})=>{setPoint(p);void detect(p);};
  const locate=async()=>{setBusy('gps');setError('');try{const p=await getDevicePosition();place({lat:p.lat,lng:p.lng});}catch(e){setError(e instanceof Error?e.message:'GPS unavailable');}finally{setBusy('');}};
  return <Dialog open={open} onOpenChange={v=>{if(!busy)onOpenChange(v);}}><DialogContent className="!z-[1500] !max-h-[90dvh] !overflow-y-auto !bg-background" data-no-translate><DialogTitle>{text('Community Map')}</DialogTitle><DialogDescription>{enabled?`${reward} BIX · ${text(auto?'per verified point':'per approved point')} · ${limit} ${text('submissions per day (UTC)')}`:text('Community mapping is closed')}</DialogDescription>
    <form className="min-w-0 space-y-3 [&_input]:min-w-0 [&_select]:min-w-0 [&_textarea]:min-w-0 [&_label]:min-w-0 [&_label]:break-words" onSubmit={async e=>{e.preventDefault();setError('');if(!point){setError(text('Choose a map position first'));return;}const parsed=mapPointSchema.safeParse({name,category,...point,detail,note,photo:null,public:publish});if(!parsed.success){setError(text('Complete the location details'));return;}setBusy('submit');let path:string|null=null;let submitted=false;try{if(file){const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';path=`${uid}/${crypto.randomUUID()}.${ext}`;const upload=await supabase.storage.from('bixgo-map').upload(path,file,{contentType:file.type});if(upload.error)throw new Error(text('Photo upload failed. Retry.'));}const sent=await submit({data:{...parsed.data,photo:path}});submitted=true;onSaved();toast.success(text(sent.verified?'Point verified. Reward added to your map vault.':'Point sent for review'));setName('');setDetail('');setNote('');setFile(null);setPublish(false);setNear([]);setPick(null);filled.current={name:'',detail:''};onOpenChange(false);}catch(er){setError(er instanceof Error?er.message:text('Submission failed'));if(path&&!submitted)await supabase.storage.from('bixgo-map').remove([path]);}finally{setBusy('');}}}>
      <Button type="button" variant="outline" disabled={!!busy||!enabled} className="w-full" onClick={()=>void locate()}>{busy==='gps'?<Loader2 className="h-4 w-4 animate-spin"/>:<Crosshair className="h-4 w-4"/>}{text('Use my GPS position')}</Button>
      <div className="relative h-48 overflow-hidden rounded-lg border border-border"><ClientOnly fallback={<p className="p-4 text-xs">{text('Loading map…')}</p>}><Suspense fallback={<p className="p-4 text-xs">{text('Loading map…')}</p>}><Map from={point} to={null} active="from" onPick={p=>{if(!busy&&enabled)place({lat:p.lat,lng:p.lng});}}/></Suspense></ClientOnly></div>
      {point&&<p className="text-[11px] text-muted-foreground">{point.lat.toFixed(6)}, {point.lng.toFixed(6)}</p>}
      {point&&<div className="rounded-lg border border-border bg-card p-3" aria-live="polite">
        <p className="flex items-center gap-2 text-xs font-semibold"><ScanSearch className="h-4 w-4 shrink-0 text-primary"/>{text('Places detected here')}</p>
        {scan?<p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin"/>{text('Detecting place and address…')}</p>:<>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{text(near.length?'Tap the place you are at. Name and category fill in by themselves.':'No named place found here. Type the name yourself.')}</p>
          <div className="mt-2 grid gap-1.5">
            {near.map(n=><Button key={n.id} type="button" variant="outline" aria-pressed={pick===n.id} onClick={()=>choose(n)} className={`h-auto min-h-11 w-full justify-between gap-2 whitespace-normal px-3 py-2 text-left ${pick===n.id?'border-primary bg-primary/10':''}`}><span className="min-w-0"><b className="block break-words text-sm">{n.name}</b><small className="text-[11px] font-normal text-muted-foreground">{text(categoryLabel[n.category])} · {n.meters} m</small></span>{pick===n.id&&<Check className="h-4 w-4 shrink-0 text-primary"/>}</Button>)}
            <Button type="button" variant="outline" aria-pressed={pick===''} onClick={manual} className={`h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-3 py-2 text-left text-xs ${pick===''?'border-primary bg-primary/10':''}`}><PenLine className="h-4 w-4 shrink-0"/>{text('Place has no name — type it myself')}</Button>
          </div></>}
      </div>}
      <label className="block text-xs font-semibold">{text('Place name')}<input ref={nameBox} placeholder={pick===''?text('e.g. Blue gate house, Gang Melati 3'):undefined} className="form-input mt-1" required minLength={3} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-xs font-semibold">{text('Category')}<select className="form-input mt-1" value={category} onChange={e=>{const parsed=mapPointSchema.shape.category.safeParse(e.target.value);if(parsed.success)setCategory(parsed.data);}}>{MAP_CATEGORIES.map(c=><option key={c} value={c}>{text(categoryLabel[c])}</option>)}</select></label>
      <label className="block text-xs font-semibold">{text('Detailed address')}<input className="form-input mt-1" maxLength={200} value={detail} onChange={e=>setDetail(e.target.value)}/>{!!detail&&detail===filled.current.detail&&<small className="mt-1 block text-[11px] font-normal text-muted-foreground">{text('Address filled from the map. Correct it if needed.')}</small>}</label>
      <label className="block text-xs font-semibold">{text('Driver directions')}<textarea className="form-input mt-1" rows={2} maxLength={120} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <label className="flex cursor-pointer items-center gap-2 text-xs"><Camera className="h-4 w-4"/>{text('Landmark photo (optional)')}<input aria-label={text('Landmark photo')} type="file" accept="image/jpeg,image/png,image/webp" className="min-w-0 max-w-[55%] text-[10px]" onChange={e=>{const f=e.target.files?.[0];if(!f){setFile(null);return;}if(f.size>3*1024*1024||!['image/jpeg','image/png','image/webp'].includes(f.type)){setError(text('Use JPG, PNG or WebP up to 3 MB'));e.target.value='';return;}setFile(f);setError('');}}/></label>
      {photoUrl&&<img src={photoUrl} alt={text('Landmark photo')} className="h-28 w-full rounded-lg object-contain"/>}
      <label className="flex items-start gap-2 text-xs leading-relaxed"><input type="checkbox" checked={publish} onChange={e=>setPublish(e.target.checked)} className="mt-1 shrink-0"/>{text('I have permission to publish this location and directions for everyone. Photos remain private to me and Admin 1.')}</label>
      <p className="text-[11px] text-muted-foreground">{text(auto?'Unchecked locations stay private and do not appear in public search. Valid points are verified at once; fake or duplicate points can be removed by Admin 1.':'Unchecked locations stay private and do not appear in public search. Rewards require Admin 1 approval; duplicates may be rejected.')}</p>
      {error&&<p role="alert" className="text-xs text-destructive">{text(error)}</p>}
      <Button disabled={!enabled||!!busy||!point} type="submit" className="w-full">{busy==='submit'?<Loader2 className="h-4 w-4 animate-spin"/>:<Check className="h-4 w-4"/>}{text('Submit location')}</Button>
    </form>
  </DialogContent></Dialog>;
}