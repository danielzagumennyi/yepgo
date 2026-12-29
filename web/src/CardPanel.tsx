import { useEffect, useRef, useState } from 'react';
import { AI_COLUMNS, MY_COLUMNS, STATUS_NAME, sizeText, type CardFull, type FileKind, type Project, type Status } from '../../shared/types.ts';
import { api, copyText, filesOf, goodFiles, openClaude, pastedFiles } from './api.ts';
import { Select } from './Controls.tsx';
import { Icon } from './Icon.tsx';
import { Md } from './Md.tsx';

export function Dialog({ title, close, children, side }: { title: string; close: () => void; children: React.ReactNode; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onMouseDown={(e) => { if (e.target === ref.current) close(); }}
    className={`bg-ground text-ink backdrop:bg-black/45 p-0 m-0 ${side ? 'fixed inset-y-0 left-auto right-0 h-dvh max-h-none w-full max-w-none md:w-[640px]' : 'fixed inset-x-0 mx-auto top-[8dvh] w-[calc(100%-24px)] max-w-lg max-h-[84dvh] rounded-xl'}`}>
    {children}
  </dialog>;
}
/** While a dialog is open, files can be dropped anywhere on the board. Without preventDefault the browser would leave the board and open the file. */
export function DropFiles({ add }: { add: (files: File[]) => void }) {
  const [over, setOver] = useState(false), latest = useRef(add);
  latest.current = add;
  useEffect(() => {
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const drag = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; setOver(true); };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); latest.current(filesOf(e.dataTransfer)); };
    const on = { dragenter: drag, dragover: drag, dragleave: leave, drop } as Record<string, any>;
    for (const k in on) document.addEventListener(k, on[k]);
    return () => { for (const k in on) document.removeEventListener(k, on[k]); };
  }, []);
  return over ? <div className="pointer-events-none fixed inset-0 z-10 grid place-items-center bg-black/60 p-3"><p className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-act bg-card px-6 py-5 text-[16px] font-semibold"><Icon name="upload" size={28} className="text-act" />Drop to attach</p></div> : null;
}
const when = (s: string) => new Date(s).toLocaleString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Deleting takes two clicks: a file cannot be restored. The button resets after a few seconds. */
function DeleteFile({ id, name, fail, short }: { id: number; name: string; short?: boolean; fail: (m: string) => void }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { if (!sure || busy) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t); }, [sure, busy]);
  const go = async () => { if (!sure) return setSure(true); setBusy(true); try { await api(`/images/${id}/delete`, {}); } catch (e: any) { fail(e.message); setBusy(false); setSure(false); } };
  return <button className={`btn btn-bare ${short ? 'shrink-0' : 'w-full'} ${sure ? '!text-bad' : ''}`} disabled={busy} aria-label={sure ? `Really delete “${name}”?` : `Delete “${name}”`} onClick={go}><Icon name="delete" />{sure ? 'Really delete?' : 'Delete'}</button>;
}
/** Videos play right in the card. Formats the browser cannot play can be downloaded. */
function Video({ src, name, children }: { src: string; name: string; children: React.ReactNode }) {
  const [bad, setBad] = useState(false);
  return <div className="col-span-2 overflow-hidden rounded-lg border border-line bg-card">
    {bad ? <p className="p-3">The browser cannot play “{name}”. <a className="underline text-act" href={src} download={name}>Download the video</a></p>
      : <video src={src + '#t=0.001'} aria-label={name} controls playsInline preload="metadata" onError={() => setBad(true)} className="max-h-[60dvh] w-full bg-black" />}{children}</div>;
}

/** A file the board does not display: a click downloads it. */
function OtherFile({ src, name, size, children }: { src: string; name: string; size: number; children: React.ReactNode }) {
  return <div className="col-span-2 flex items-center gap-1 rounded-lg border border-line bg-card pr-1">
    <a href={src} download={name} title={`Download “${name}”`} className="flex min-w-0 flex-1 items-center gap-2.5 p-3"><Icon name="doc" size={20} className="text-soft" /><span className="min-w-0 truncate">{name}</span>
      <span className="shrink-0 text-[13px] text-soft">{sizeText(size)}</span><Icon name="download" className="ml-auto text-soft" /></a>{children}</div>;
}

/** The card as plain text, to paste into a chat and ask about it. */
export const asText = (c: CardFull, project?: string) => {
  const said = c.notes.filter((n) => n.kind === 'comment').map((n) => `${n.author === 'me' ? 'Me' : 'AI'}, ${when(n.createdAt)}: ${n.text}`);
  const count = (k: FileKind) => c.images.filter((i) => i.kind === k).length;
  return [`Card #${c.id} “${c.title}” (${[project, STATUS_NAME[c.status], c.executor === 'me' ? 'my task' : 'AI task'].filter(Boolean).join(', ')})`,
    c.body, c.options.length && ['Options:', ...c.options.map((o) => `${o.key}. ${o.text}${c.chosen === o.key ? ' (chosen)' : ''}`)].join('\n'),
    said.length && ['Comments:', ...said].join('\n'), count('image') && `Images in the card: ${count('image')}`, count('video') && `Videos in the card: ${count('video')}`, count('file') && `Files in the card: ${c.images.filter((i) => i.kind === 'file').map((i) => i.name).join(', ')}`].filter(Boolean).join('\n\n') + '\n';
};

export function CardPanel({ id, projects, version, mac, close, open, fail }: { id: number; mac: boolean; projects: Project[]; version: number; close: () => void; open: (id: number) => void; fail: (m: string) => void }) {
  const [card, setCard] = useState<CardFull | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [edit, setEdit] = useState<{ title: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null), [copied, setCopied] = useState(false), [loading, setLoading] = useState(false);
  const file = useRef<HTMLInputElement>(null), last = useRef<HTMLLIElement>(null), sent = useRef(false), left = useRef(0), queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => { setChosen(null); setComment(''); setEdit(null); setCard(null); }, [id]);
  useEffect(() => { let live = true; api<CardFull>(`/cards/${id}`).then((c) => live && setCard(c), (e) => { fail(e.message); close(); }); return () => { live = false; }; }, [id, version]);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(t); }, [copied]);
  // A sent comment is visible right away: the history scrolls to it.
  useEffect(() => { if (sent.current) { sent.current = false; last.current?.scrollIntoView({ block: 'nearest' }); } }, [card?.notes.length]);
  const act = async (path: string, body: unknown, shut = false) => {
    setBusy(true);
    try { await api(`/cards/${id}/${path}`, body); if (['comment', 'approve', 'return'].includes(path)) setComment(''); if (shut) close(); return true; }
    catch (e: any) { fail(e.message); return false; } finally { setBusy(false); }
  };
  const send = async () => { if (busy || !comment.trim()) return; sent.current = true; if (!await act('comment', { text: comment })) sent.current = false; };
  // Files added during an upload are queued.
  const upload = (files: File[]) => { const good = goodFiles(files, fail); if (!good.length) return; left.current += good.length; setLoading(true);
    for (const f of good) queue.current = queue.current.then(async () => { await act(`image?name=${encodeURIComponent(f.name)}`, f); if (!--left.current) setLoading(false); }); };
  if (!card) return <Dialog title="Card" close={close} side><p className="p-5 text-soft">Opening…</p></Dialog>;
  const ai = card.executor === 'ai', waiting = ai && card.status === 'waiting', review = ai && card.status === 'review';
  const helper = card.helpers.find((h) => h.executor === 'me' && !['done', 'archived'].includes(h.status));
  const columns: Status[] = [...(ai ? AI_COLUMNS : MY_COLUMNS), 'archived'];
  const mustChoose = card.options.length > 0 && !chosen && !comment.trim();
  return <Dialog title={card.title} close={close} side>
    <div className="flex h-full flex-col" onPaste={(e) => { const f = pastedFiles(e.nativeEvent); if (f.length) { e.preventDefault(); upload(f); } }}>
      <header className="flex flex-wrap items-center justify-end gap-2 border-b border-line px-4 py-2">
        <span className="mr-auto whitespace-nowrap text-soft">#{card.id}, {projects.find((p) => p.id === card.project)?.name}</span>
        <button className="btn" onClick={async (e) => { if (await copyText(asText(card, projects.find((p) => p.id === card.project)?.name), e.currentTarget)) setCopied(true); else fail('Could not copy'); }}><Icon name={copied ? 'tick' : 'copy'} /><span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span></button>
        {mac && <button className="btn" onClick={() => openClaude(card.id, fail, true)}><Icon name="ask" />Ask in Claude</button>}
        <button className="btn btn-bare !px-2" aria-label="Close" title="Close" onClick={close}><Icon name="close" size={18} /></button>
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        {edit ? <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await act('edit', edit)) setEdit(null); }}>
          <label className="block"><span className="label">Title</span><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
          <label className="block"><span className="label">Description</span><textarea rows={10} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
          <div className="flex gap-2"><button className="btn btn-main" disabled={busy}>Save</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </form> : <div>
          <h1 className="text-xl font-bold leading-snug break-words">{card.title}</h1>
          {card.body && <div className="mt-3"><Md text={card.body} doc={(d) => `#${new URLSearchParams({ view: 'docs', project: card.project, doc: d })}`} /></div>}
          <button className="btn btn-bare -ml-3.5 mt-1" onClick={() => setEdit({ title: card.title, body: card.body })}><Icon name="edit" />Edit</button>
        </div>}

        {card.forCard && <p>The result is needed by <button className="underline text-act" onClick={() => open(card.forCard!)}>AI card #{card.forCard}</button>. Finish this task and the AI can continue.</p>}
        {helper && <p>The AI is waiting for your task: <button className="underline text-act" onClick={() => open(helper.id)}>#{helper.id} {helper.title}</button></p>}

        {card.options.length > 0 && <fieldset><legend className="label">{waiting ? 'Pick an option' : 'Options'}</legend>
          <div className="space-y-2">{card.options.map((o) => { const on = (waiting ? chosen : card.chosen) === o.key; return <label key={o.key}
            className={`flex gap-3 rounded-lg border bg-card p-3 ${on ? 'border-act ring-1 ring-act' : 'border-line'} ${waiting ? 'cursor-pointer' : ''}`}>
            <input type="radio" name="option" className="mt-0.5" disabled={!waiting} checked={on} onChange={() => setChosen(o.key)} />
            <span className="min-w-0"><b>{o.key}.</b> {o.text}</span></label>; })}</div></fieldset>}

        <div>
          {card.images.length > 0 && <div className="grid grid-cols-2 gap-2 mb-2">{[...card.images].sort((a, b) => Number(a.kind === 'file') - Number(b.kind === 'file')).map((i) => i.kind === 'file' ? <OtherFile key={i.id} src={`/api/images/${i.id}`} name={i.name} size={i.size}><DeleteFile id={i.id} name={i.name} fail={fail} short /></OtherFile> : i.kind === 'video' ? <Video key={i.id} src={`/api/images/${i.id}`} name={i.name}><DeleteFile id={i.id} name={i.name} fail={fail} /></Video> : <div key={i.id} className="rounded-lg overflow-hidden border border-line bg-card"><button className="block w-full" onClick={() => setZoom(i.id)}>
            <img src={`/api/images/${i.id}`} alt={i.name} className="w-full h-40 object-contain" /></button><DeleteFile id={i.id} name={i.name} fail={fail} /></div>)}</div>}
          <input ref={file} type="file" multiple hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <button className="btn" disabled={loading} onClick={() => file.current!.click()}><Icon name="file" /><span aria-live="polite">{loading ? 'Uploading…' : 'Attach a file'}</span></button>
          <span className="keys ml-3 text-[13px] text-soft">drop into the window or paste: {/Mac/.test(navigator.platform) ? '⌘V' : 'Ctrl V'}</span>
        </div>

        {card.notes.length > 0 && <section><h2 className="label">History</h2><ol className="space-y-3">{card.notes.map((n, i) => n.kind === 'event'
          ? <li ref={i === card.notes.length - 1 ? last : undefined} key={n.id} className="text-[13px] text-soft">{n.author === 'me' ? 'You' : 'AI'}: {n.text}, {when(n.createdAt)}</li>
          : <li ref={i === card.notes.length - 1 ? last : undefined} key={n.id} className={`rounded-lg bg-card border border-line p-3 ${n.author === 'me' ? 'typed' : ''}`}><div className="text-[13px] text-soft mb-1"><b className="text-ink">{n.author === 'me' ? 'You' : 'AI'}</b>, {when(n.createdAt)}</div><Md text={n.text} /></li>)}</ol></section>}
      </div>
      <footer className="border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] space-y-3">
        <div className="composer">
        <textarea rows={2} aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          placeholder={review ? 'What to fix, or a note' : waiting && card.options.length ? 'Your own answer, or details about the option' : 'Write a comment'} />
          <div className="flex items-center justify-end gap-3 px-2 pb-2">
            <span className="keys text-[13px] text-soft" aria-hidden>{/Mac/.test(navigator.platform) ? '⌘ Enter' : 'Ctrl Enter'}</span>
            <button className="btn" disabled={busy || !comment.trim()} onClick={send}><Icon name="send" />Send</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {waiting && !helper && <button className="btn btn-main" disabled={busy || mustChoose} onClick={() => act('approve', { chosen, comment }, true)}><Icon name="tick" />{chosen ? `Approve ${chosen}` : 'Approve'}</button>}
          {waiting && !helper && mac && <button className="btn" disabled={busy || mustChoose} onClick={async () => { if (await act('approve', { chosen, comment }, true)) openClaude(card.id, fail); }}><Icon name="open" />Approve and open in Claude</button>}
          {ai && card.status === 'approved' && mac && <button className="btn btn-main" onClick={() => openClaude(card.id, fail)}><Icon name="open" />Open in Claude</button>}
          {review && <><button className="btn btn-main" disabled={busy} onClick={async () => { if (!comment.trim() || await act('comment', { text: comment })) act('move', { status: 'done' }, true); }}><Icon name="tick" />Done</button>
            <button className="btn" disabled={busy || !comment.trim()} onClick={() => act('return', { comment }, true)}><Icon name="return" />Send back</button>
            {mac && <button className="btn" disabled={busy || !comment.trim()} onClick={async () => { if (await act('return', { comment }, true)) openClaude(card.id, fail); }}><Icon name="open" />Send back and open in Claude</button>}</>}
          {!ai && card.status === 'todo' && <button className="btn btn-main" disabled={busy} onClick={() => act('move', { status: 'doing' })}><Icon name="start" />Start</button>}
          {!ai && card.status === 'doing' && <button className="btn btn-main" disabled={busy} onClick={async () => { if (!comment.trim() || await act('comment', { text: comment })) act('move', { status: 'done' }, true); }}><Icon name="tick" />Done</button>}
          {card.status !== 'archived' && card.status !== 'done' && <button className="btn" disabled={busy} onClick={() => act('hand', { to: ai ? 'me' : 'ai' }, true)}><Icon name={ai ? 'me' : 'ai'} />{ai ? 'Do it myself' : 'Hand to AI'}</button>}
          <Select label="Column" className="ml-auto" value={card.status} disabled={busy} onChange={(status) => act('move', { status })} options={columns.map((s) => ({ value: s, label: STATUS_NAME[s], status: s }))} />
        </div>
      </footer>
    </div>
    <DropFiles add={upload} />
    {zoom != null && <button aria-label="Close image" onClick={() => setZoom(null)} className="fixed inset-0 bg-black/85 grid place-items-center p-3"><img src={`/api/images/${zoom}`} alt="" className="max-h-full max-w-full object-contain" /></button>}
  </Dialog>;
}
