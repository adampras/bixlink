import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import * as Dialog from '@radix-ui/react-dialog';
import { Bot, Headset, Send, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useI18n } from '@/lib/i18n';
import { buildTicket, describeRecords, deskForOperator, deskLang, findTxid, type Desk, type DeskChip, type DeskLang, type DeskOperator, type OwnRecord } from '@/lib/cs-desk';

type Msg = { role: 'user' | 'assistant'; content: string };
const T = {
  id: { bot: 'Asisten otomatis · bukan nasihat keuangan', placeholder: 'Tulis kendala Anda…', send: 'Kirim', forward: 'Teruskan ke CS', forwarding: 'Mengirim tiket…', needText: 'Pilih topik atau tulis kendala Anda dulu.', noOp: 'Operator sedang istirahat. Coba lagi sebentar.', busy: 'Asisten sedang sibuk. Anda bisa langsung meneruskan kendala ini ke CS.', sendFail: 'Tiket belum terkirim. Coba lagi.', op: 'Operator', txBad: 'TxID belum lengkap. TxID harus diawali `0x` dan berjumlah 66 karakter. Salin ulang dari riwayat dompet pengirim Anda.', txFound: 'TxID ini tercatat di akun Anda:', txNone: 'Format TxID benar, tetapi belum tercatat di akun Anda. Ketuk **Teruskan ke CS** — tiket berisi TxID ini langsung masuk ke operator.' },
  en: { bot: 'Automated assistant · not financial advice', placeholder: 'Describe your issue…', send: 'Send', forward: 'Forward to CS', forwarding: 'Sending ticket…', needText: 'Pick a topic or describe your issue first.', noOp: 'Operators are resting. Please try again shortly.', busy: 'The assistant is busy. You can forward this issue to CS right away.', sendFail: 'Ticket not sent. Please try again.', op: 'Operator', txBad: 'That TxID is incomplete. A TxID starts with `0x` and has 66 characters. Copy it again from your sending wallet history.', txFound: 'This TxID is recorded on your account:', txNone: 'The TxID format is correct, but it is not recorded on your account yet. Tap **Forward to CS** — a ticket with this TxID goes straight to the operator.' },
} as const;

/** AI-first CS desk: quick topics and TxID checks cost nothing; free text goes to the focused assistant; one tap hands a complete ticket to the human operator. */
export function CsTriage({ desk, lang, operator, onClose, onForwarded }: { desk: Desk; lang: DeskLang; operator: DeskOperator | null; onClose: () => void; onForwarded?: () => void }) {
  const c = T[lang];
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: desk.hello[lang] }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const [topic, setTopic] = useState('');
  const [txid, setTxid] = useState('');
  const me = useRef<{ id: string; username: string; code: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let on = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      const id = data.session?.user.id; if (!id || !on) return;
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('username').eq('user_id', id).maybeSingle(),
        supabase.from('referral_codes').select('code').eq('user_id', id).maybeSingle(),
      ]);
      if (on) me.current = { id, username: p.data?.username ?? '', code: r.data?.code ?? '' };
    });
    return () => { on = false; };
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);

  const records = async (type: 'deposit' | 'withdraw', hash?: string): Promise<OwnRecord[]> => {
    const id = me.current?.id ?? (await supabase.auth.getSession()).data.session?.user.id;
    if (!id) return [];
    let q = supabase.from('wallet_transactions').select('type,status,amount_usd,created_at,tx_hash').eq('user_id', id).eq('type', type);
    if (hash) q = q.ilike('tx_hash', hash);
    const { data } = await q.order('created_at', { ascending: false }).limit(3);
    return (data ?? []) as OwnRecord[];
  };

  const pick = async (chip: DeskChip) => {
    if (busy) return;
    const label = chip.label[lang];
    setTopic(label); setNote('');
    const next: Msg[] = [...msgs, { role: 'user', content: label }];
    if (chip.lookup === 'withdraw') {
      setBusy(true); setMsgs([...next, { role: 'assistant', content: '' }]);
      const rows = await records('withdraw');
      setMsgs([...next, { role: 'assistant', content: `${chip.answer[lang]}\n\n${describeRecords(rows, lang)}` }]); setBusy(false);
      return;
    }
    setMsgs([...next, { role: 'assistant', content: chip.answer[lang] }]);
  };

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput(''); setNote('');
    const next: Msg[] = [...msgs, { role: 'user', content: text }];
    const found = findTxid(text);
    if (found.state === 'invalid') { setMsgs([...next, { role: 'assistant', content: c.txBad }]); return; }
    setBusy(true); setMsgs([...next, { role: 'assistant', content: '' }]);
    try {
      if (found.state === 'valid') {
        setTxid(found.value); if (!topic) setTopic(desk.chips[0]?.label[lang] ?? '');
        const rows = await records('deposit', found.value);
        setMsgs([...next, { role: 'assistant', content: rows.length ? `${c.txFound}\n\n${describeRecords(rows, lang)}` : c.txNone }]);
        return;
      }
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/cs-triage', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({ desk: desk.id, messages: next.slice(1) }),
      });
      if (!res.ok || !res.body) throw new Error('busy');
      const reader = res.body.getReader(); const dec = new TextDecoder(); let acc = '';
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        acc += dec.decode(value, { stream: true });
        setMsgs([...next, { role: 'assistant', content: acc }]);
      }
      if (!acc.trim()) throw new Error('busy');
    } catch { setMsgs([...next, { role: 'assistant', content: c.busy }]); }
    finally { setBusy(false); }
  };

  const mine = msgs.filter(m => m.role === 'user').map(m => m.content);
  const forward = async () => {
    if (sending) return;
    if (!mine.length) { setNote(c.needText); return; }
    if (!operator) { setNote(c.noOp); return; }
    setSending(true); setNote('');
    const body = buildTicket({ desk: desk.id, topic: topic || mine[0]!.slice(0, 80), username: me.current?.username ?? '', memberCode: me.current?.code ?? '', ...(txid ? { txid } : {}), notes: mine.filter(m => m !== topic).slice(-4) });
    const { error } = await supabase.rpc('bix_chat_send' as never, { p_to: operator.id, p_body: body } as never);
    if (error) { setSending(false); setNote(c.sendFail); return; }
    if (onForwarded) { onForwarded(); return; }
    window.location.assign(`/call?chat=${operator.id}&n=${encodeURIComponent(operator.name)}`);
  };

  return <Dialog.Root open onOpenChange={o => { if (!o) onClose(); }}>
    <Dialog.Portal>
    <Dialog.Overlay className="cs-triage-veil"/>
    <Dialog.Content className="cs-triage">
      <Dialog.Close aria-label={lang === 'id' ? 'Tutup' : 'Close'} className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X size={16}/></Dialog.Close>
      <header className="flex items-center gap-2 border-b border-border px-3 py-2.5 pr-11">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Bot size={18}/></span>
        <div className="min-w-0 text-left">
          <Dialog.Title className="truncate text-sm font-bold">{desk.code} · {desk.title[lang]}</Dialog.Title>
          <Dialog.Description className="truncate text-[11px]">{c.bot}</Dialog.Description>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-sm" aria-live="polite">
        {msgs.map((m, i) => m.role === 'user'
          ? <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3 py-2 text-primary-foreground">{m.content}</div>
          : <div key={i} className="cs-md w-fit max-w-[92%] rounded-2xl rounded-bl-md border border-border bg-muted/50 px-3 py-2"><ReactMarkdown>{m.content || '…'}</ReactMarkdown></div>)}
        <div ref={end}/>
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-t border-border px-3 py-2">
        {desk.chips.map(chip => <button key={chip.id} type="button" disabled={busy} onClick={() => void pick(chip)} className="shrink-0 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{chip.label[lang]}</button>)}
      </div>
      <form className="flex gap-2 px-3" onSubmit={e => { e.preventDefault(); void send(); }}>
        <input value={input} onChange={e => setInput(e.target.value)} placeholder={c.placeholder} aria-label={c.placeholder} maxLength={1200} className="form-input min-w-0 flex-1 text-sm"/>
        <button type="submit" disabled={busy || !input.trim()} aria-label={c.send} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"><Send size={16}/></button>
      </form>
      <div className="grid gap-1 p-3">
        <button type="button" onClick={() => void forward()} disabled={sending} className="flex items-center justify-center gap-2 rounded-full border border-primary/50 py-2 text-xs font-bold text-primary disabled:opacity-60"><Headset size={14}/>{sending ? c.forwarding : c.forward}{operator ? ` · @${operator.name}` : ''}</button>
        {note && <p role="status" className="text-center text-[11px] text-destructive">{note}</p>}
      </div>
    </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

/** Inside BIX CALL: a member who opens an official CS chat meets the desk assistant first; closing it leaves the normal chat untouched. */
export function CsDeskGate({ me, peer }: { me: string; peer: { id: string; name: string } }) {
  const { language } = useI18n();
  const lang = deskLang(language);
  const [open, setOpen] = useState(false);
  const ops = useQuery({ queryKey: ['cs-desk-operators'], staleTime: 60_000, queryFn: async () => { const { data } = await supabase.rpc('bix_support_operators_list' as never); return ((data ?? []) as unknown as DeskOperator[]); } });
  const list = ops.data ?? [];
  const desk = deskForOperator(peer.id, list);
  const staff = list.some(o => o.id === me);
  const key = `bix-cs-ai-${peer.id}`;
  useEffect(() => {
    if (!desk || staff) return;
    let seen = false; try { seen = sessionStorage.getItem(key) === '1'; } catch { /* optional */ }
    if (!seen) setOpen(true);
  }, [desk?.id, staff, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!desk || staff) return null;
  const shut = () => { setOpen(false); try { sessionStorage.setItem(key, '1'); } catch { /* optional */ } };
  const operator = list.find(o => o.id === peer.id) ?? null;
  return open
    ? <CsTriage desk={desk} lang={lang} operator={operator} onClose={shut} onForwarded={shut}/>
    : <button type="button" onClick={() => setOpen(true)} className="cs-desk-pill"><Bot size={14}/>{lang === 'id' ? 'Asisten CS' : 'CS assistant'}</button>;
}
