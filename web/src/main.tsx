import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sizeText, type CardFull, type Executor, type Project, type Status } from '../../shared/types.ts';
import { api, copyText, goodFiles, kindOf, openClaudeMany, pastedFiles, useBoard, useRoute } from './api.ts';
import { Board } from './Board.tsx';
import { CardPanel, Dialog, DropFiles, asText } from './CardPanel.tsx';
import { Segmented, Select, Switch } from './Controls.tsx';
import { Docs } from './Docs.tsx';
import { Icon, Search } from './Icon.tsx';
import './style.css';

function Login({ done }: { done: () => void }) {
  const [password, set] = useState(''), [error, setError] = useState('');
  return <form className="mx-auto max-w-sm p-6 pt-[20dvh] space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api('/login', { password }); done(); } catch (x: any) { setError(x.message); } }}>
    <h1 className="text-2xl font-bold">Yepgo</h1>
    <label className="block"><span className="label">Password</span><input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => set(e.target.value)} /></label>
    {error && <p role="alert" className="text-bad">{error}</p>}<button className="btn btn-main w-full">Sign in</button></form>;
}
function NewCard({ projects, project, executor, close, open, fail }: { open: (id: number) => void; projects: { id: string; name: string }[]; project: string | null; executor: Executor; close: () => void; fail: (m: string) => void }) {
  const [v, set] = useState({ title: '', body: '', project: project ?? projects[0]?.id, executor });
  const [images, setImages] = useState<{ file: File; url: string }[]>([]), [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const picker = useRef<HTMLInputElement>(null), urls = useRef<string[]>([]);
  const add = (files: File[]) => {
    if (lock.current) return; // the task is already being created
    const good = goodFiles(files, fail).map((file) => ({ file, url: URL.createObjectURL(file) }));
    urls.current.push(...good.map((i) => i.url));
    setImages((x) => [...x, ...good]);
  };
  // Listen on the whole window: pasting works even when no field is focused.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = pastedFiles(e);
      if (files.length) { e.preventDefault(); add(files); }
    };
    document.addEventListener('paste', paste);
    return () => { document.removeEventListener('paste', paste); urls.current.forEach((u) => URL.revokeObjectURL(u)); };
  }, []);
  const create = async () => {
    if (busy) return;
    setBusy(true); lock.current = true;
    let id: number;
    try { id = (await api('/cards', v)).id; } catch (x: any) { fail(x.message); setBusy(false); lock.current = false; return; }
    // The card already exists: on failure open it, so pressing “Create” again does not make a second one.
    try { for (const { file } of images) await api(`/cards/${id}/image?name=${encodeURIComponent(file.name)}`, file); close(); }
    catch (x: any) { open(id); setTimeout(() => fail(`The task was created, but some files were not added. ${x.message}`), 150); } // after the card, so the message lands on top of it
  };
  return <Dialog title="New task" close={close}><form className="p-5 space-y-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
    <h1 className="text-xl font-bold">New task</h1>
    <label className="block"><span className="label">Title</span><input autoFocus required value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></label>
    <label className="block"><span className="label">Description</span><textarea rows={5} value={v.body} onChange={(e) => set({ ...v, body: e.target.value })} /></label>
    <div>
      {images.length > 0 && <ul className="mb-2 grid grid-cols-3 gap-2">{images.map((i) => <li key={i.url} className="overflow-hidden rounded-lg border border-line bg-card">
        {kindOf(i.file) === 'file' ? <p className="flex h-24 flex-col items-center justify-center gap-1 px-2 text-center text-[13px]" title={i.file.name}><Icon name="doc" size={22} className="text-soft" /><span className="w-full truncate">{i.file.name}</span><span className="text-soft">{sizeText(i.file.size)}</span></p> : kindOf(i.file) === 'video' ? <video src={i.url + '#t=0.001'} aria-label={i.file.name} muted playsInline preload="metadata" className="h-24 w-full object-contain" /> : <img src={i.url} alt={i.file.name} className="h-24 w-full object-contain" />}
        <button type="button" className="btn btn-bare w-full" disabled={busy} onClick={() => setImages((x) => x.filter((y) => y !== i))}><Icon name="delete" />Remove</button></li>)}</ul>}
      <input ref={picker} type="file" multiple hidden onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><button type="button" className="btn" disabled={busy} onClick={() => picker.current!.click()}><Icon name="file" />Attach a file</button>
        <span className="keys text-[13px] text-soft">drop into the window or paste: {/Mac/.test(navigator.platform) ? '⌘V' : 'Ctrl V'}</span></div>
    </div>
    <div><span className="label">Project</span><Select label="Project" value={v.project ?? ''} options={projects.map((p) => ({ value: p.id, label: p.name }))} onChange={(project) => set({ ...v, project })} /></div>
    <fieldset><legend className="label">Who does it</legend><Segmented name="executor" value={v.executor} options={[{ value: 'me', label: 'Me', icon: 'me' }, { value: 'ai', label: 'AI', icon: 'ai' }]} onChange={(executor) => set({ ...v, executor })} />
      {v.executor === 'ai' && <p className="mt-2 text-soft">Goes straight to “Approved”: the AI may take it.</p>}</fieldset>
    <div className="flex gap-2"><button className="btn btn-main" disabled={busy}>{!busy ? 'Create' : images.length ? 'Uploading…' : 'Creating…'}</button><button type="button" className="btn" onClick={close}>Cancel</button></div></form>
    <DropFiles add={add} /></Dialog>;
}
interface Phone { on: boolean; hasPassword: boolean; open: boolean; canChange: boolean; urls: string[] }
function Settings({ close, fail, archived, open }: { close: () => void; fail: (m: string) => void; archived: { id: number; title: string }[]; open: (id: number) => void }) {
  const [phone, setPhone] = useState<Phone | null>(null), [password, setPassword] = useState(''), [noPass, setNoPass] = useState(false), [p, setP] = useState({ name: '', path: '' });
  const show = (x: Phone) => { setPhone(x); setNoPass(x.open); };
  useEffect(() => { api('/phone').then(show, (e) => fail(e.message)); }, []);
  const save = async (b: unknown) => { try { show(await api('/phone', b)); setPassword(''); } catch (e: any) { fail(e.message); } };
  return <Dialog title="Settings" close={close}><div className="p-5 space-y-7">
    <div className="flex items-center"><h1 className="text-xl font-bold">Settings</h1><button className="btn btn-bare !px-2 ml-auto" aria-label="Close" title="Close" onClick={close}><Icon name="close" size={18} /></button></div>
    {phone && <section className="space-y-3"><h2 className="label label-icon"><Icon name="phone" />Phone access</h2>
      {phone.on ? <><p>On{phone.open ? ', no password' : ''}. Open this on a phone in the same Wi-Fi network:</p>{phone.urls.length ? phone.urls.map((u) => <p key={u} className="font-mono select-all">{u}</p>) : <p className="text-soft">The Mac is not on a home network right now.</p>}</> : <p>Off. The board opens only on this Mac.</p>}
      {phone.canChange && <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save({ on: true, open: noPass, password: noPass ? undefined : password || undefined }); }}>
        <Switch on={noPass} change={setNoPass}>No password</Switch>
        {noPass ? <p className="text-soft">Anyone on the same network will be able to open and change the board. Turn access off on networks you do not trust.</p> : <>
        <label className="block"><span className="label">{phone.hasPassword ? 'New password' : 'Phone password'}</span><input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <p className="text-soft">At least 8 characters. The connection is not encrypted, so use it only on your own network and do not reuse a password from another service.</p></>}
        <div className="flex flex-wrap gap-2">{(!phone.on || noPass !== phone.open || (!noPass && password)) && <button className="btn btn-main" disabled={!noPass && !phone.hasPassword && !password}>{!phone.on ? 'Turn on' : noPass ? 'Remove password' : phone.open ? 'Require password' : 'Change password'}</button>}{phone.on && <button type="button" className="btn" onClick={() => save({ on: false })}>Turn off</button>}</div></form>}</section>}
    <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api('/projects', p); setP({ name: '', path: '' }); } catch (x: any) { fail(x.message); } }}>
      <h2 className="label label-icon"><Icon name="folder" />Add a project</h2>
      <input required aria-label="Project name" placeholder="Name" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
      <input required aria-label="Project folder" placeholder="~/code/my-app" value={p.path} onChange={(e) => setP({ ...p, path: e.target.value })} />
      <button className="btn">Add</button></form>
    {archived.length > 0 && <section><h2 className="label label-icon"><Icon name="archive" />Archive</h2><ul>{archived.map((c) => <li key={c.id}><button className="py-1.5 text-left underline text-act" onClick={() => open(c.id)}>#{c.id} {c.title}</button></li>)}</ul></section>}
  </div></Dialog>;
}
/** The bar at the bottom while cards are being selected: send the whole batch to Claude or copy it. */
function PickBar({ ids, allApproved, mac, projects, version, done, fail }: { ids: number[]; allApproved: boolean; mac: boolean; projects: Project[]; version: number; done: () => void; fail: (m: string) => void }) {
  const [full, setFull] = useState<CardFull[]>([]), [copied, setCopied] = useState(false), key = ids.join();
  // Load in advance: on a phone, copying only works right on the tap.
  useEffect(() => { let live = true; setCopied(false); Promise.all(ids.map((i) => api<CardFull>(`/cards/${i}`))).then((x) => live && setFull(x), (e) => live && fail(e.message)); return () => { live = false; }; }, [key, version]);
  const ready = ids.length > 0 && full.map((c) => c.id).join() === key;
  const [busy, setBusy] = useState(false);
  const send = async (ask: boolean) => { setBusy(true); try { await openClaudeMany(ids, ask); done(); } catch (e: any) { fail(e.message); setBusy(false); } };
  return <div role="region" aria-label="Selected cards" className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-3 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]">
    <span aria-live="polite" className="mr-auto">{ids.length ? <>Selected: <b className="tabular-nums">{ids.length}</b></> : 'Click the cards you need'}</span>
    {mac && allApproved && <button className="btn btn-main" disabled={busy} onClick={() => send(false)}><Icon name="open" />Open in Claude</button>}
    {mac && <button className={`btn ${allApproved ? '' : 'btn-main'}`} disabled={busy || !ids.length} onClick={() => send(true)}><Icon name="ask" />Ask in Claude</button>}
    <button className="btn" disabled={!ready} onClick={async (e) => { const t = full.map((c) => asText(c, projects.find((p) => p.id === c.project)?.name)).join('\n---\n\n'); if (await copyText(t, e.currentTarget)) setCopied(true); else fail('Could not copy'); }}><Icon name={copied ? 'tick' : 'copy'} /><span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span></button>
    <button className="btn btn-bare" onClick={done}>Cancel</button>
  </div>;
}
function App() {
  const { state, setState, login, offline, load, version } = useBoard();
  const [q, go] = useRoute();
  const [error, setError] = useState(''), [dialog, setDialog] = useState<'new' | 'settings' | null>(null), [query, setQuery] = useState('');
  const [picked, setPicked] = useState<number[] | null>(null);
  const pick = (id: number) => setPicked((p) => (p?.includes(id) ? p.filter((x) => x !== id) : [...(p ?? []), id]));
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(''), 6000); return () => clearTimeout(t); }, [error]);
  useEffect(() => { if (!q.get('card')) setError(''); }, [q]);
  const picking = !!picked && !q.get('card') && !dialog;
  useEffect(() => { if (!picking) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [picking]);
  if (login) return <Login done={load} />;
  if (!state) return <p className="p-6 text-soft">{offline ? 'The board is not responding. Check that it is running on the Mac.' : 'Opening the board…'}</p>;
  const view = q.get('view') ?? 'ai';
  const project = state.projects.some((p) => p.id === q.get('project')) ? q.get('project') : null;
  const inScope = state.cards.filter((c) => !project || c.project === project);
  const count = { ai: inScope.filter((c) => c.executor === 'ai' && (c.status === 'waiting' || c.status === 'review')).length, me: inScope.filter((c) => c.executor === 'me' && (c.status === 'todo' || c.status === 'doing')).length };
  const cardId = Number(q.get('card')) || null;
  const open = (id: number) => { setDialog(null); go({ card: String(id) }); };
  const move = async (id: number, status: Status, after: number | null) => {
    const card = state.cards.find((c) => c.id === id)!;
    if (card.status === 'waiting' && status !== 'waiting' && card.options.length && !card.chosen) { setError('Pick an option first'); open(id); return; }
    const rest = state.cards.filter((c) => c.id !== id), moved = { ...card, status };
    const at = after == null ? rest.findIndex((c) => c.status === status) : rest.findIndex((c) => c.id === after) + 1;
    setState({ ...state, cards: [...rest.slice(0, Math.max(at, 0)), moved, ...rest.slice(Math.max(at, 0))] });
    try { await api(`/cards/${id}/move`, { status, after }); } catch (e: any) { setError(e.message); load(); }
  };
  const docProject = state.projects.find((p) => p.id === project) ?? state.projects[0];
  return <div className="h-dvh flex flex-col">
    <header className="flex flex-wrap items-center gap-2 px-3 py-2 pt-[max(8px,env(safe-area-inset-top))]">
      <nav className="flex gap-1" aria-label="Sections">{([['ai', 'AI board', count.ai, 'board'], ['my', 'My tasks', count.me, 'me'], ['docs', 'Documents', 0, 'doc']] as const).map(([k, n, x, icon]) =>
        <button key={k} aria-current={view === k ? 'page' : undefined} onClick={() => go({ view: k, card: null })} className={`min-h-11 px-2 md:px-3 rounded-lg font-bold whitespace-nowrap text-[14px] md:text-[15px] ${view === k ? 'bg-panel' : 'text-soft hover:text-ink'}`}><Icon name={icon} className="mr-1.5 hidden md:inline-block align-[-3px]" />{n}
          {x > 0 && <span className={`ml-1.5 inline-block rounded px-1.5 text-[13px] tabular-nums ${k === 'ai' ? 'bg-minebg text-mineink' : 'text-soft'}`} title={k === 'ai' ? 'Waiting for you: decisions and reviews' : undefined}>{x}</span>}</button>)}</nav>
      <div className="flex w-full flex-wrap justify-end md:w-auto md:flex-nowrap md:ml-auto items-center gap-2">
        <Select label="Project" className="basis-full md:basis-auto md:w-44" value={(view === 'docs' ? docProject?.id : project) ?? ''} onChange={(id) => go({ project: id || null, doc: null })}
          options={[...(view === 'docs' ? [] : [{ value: '', label: 'All projects' }]), ...state.projects.map((p) => ({ value: p.id, label: p.name }))]} />
        {view !== 'docs' && <Search className="hidden md:block md:w-52" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search cards" />}
        {view !== 'docs' && <button className="btn" aria-pressed={!!picked} onClick={() => setPicked(picked ? null : [])}><Icon name="select" />Select</button>}
        <button className="btn !px-2.5" aria-label="Settings" title="Settings" onClick={() => setDialog('settings')}><Icon name="settings" size={18} /></button>
        <button className="btn btn-main" onClick={() => setDialog('new')} disabled={!state.projects.length}><Icon name="add" />Add</button>
      </div>
    </header>
    {offline && <p role="status" className="mx-3 mb-2 flex items-center gap-2 rounded-lg bg-minebg px-3 py-2 text-mineink"><Icon name="offline" />No connection to the board. It will refresh when the connection is back.</p>}
    {!state.projects.length && <div className="flex flex-wrap items-center gap-3 px-3 pb-3"><p>Start by adding a project. Open its folder in Claude Code and say “add this project to the board”, or add it here.</p><button className="btn btn-main" onClick={() => setDialog('settings')}><Icon name="folder" />Add a project</button></div>}
    {view === 'docs' ? docProject && <Docs project={docProject} path={q.get('doc')} go={go} />
      : <Board state={state} executor={view === 'my' ? 'me' : 'ai'} project={project} query={query} open={open} move={move} fail={setError} picked={picked} pick={pick} />}
    {picked && view !== 'docs' && <PickBar ids={picked} mac={state.mac} projects={state.projects} version={version} done={() => setPicked(null)} fail={setError}
      allApproved={picked.length > 0 && picked.every((i) => state.cards.some((c) => c.id === i && c.executor === 'ai' && c.status === 'approved'))} />}
    {cardId && <CardPanel mac={state.mac} key={cardId} id={cardId} projects={state.projects} version={version} close={() => go({ card: null })} open={open} fail={setError} />}
    {dialog === 'new' && <NewCard projects={state.projects} project={project} executor={view === 'ai' ? 'ai' : 'me'} close={() => setDialog(null)} open={open} fail={setError} />}
    {dialog === 'settings' && <Settings close={() => setDialog(null)} fail={setError} open={open} archived={state.cards.filter((c) => c.status === 'archived')} />}
    {error && <Toast text={error} />}
  </div>;
}
/** popover, so the message shows above an open dialog. */
function Toast({ text }: { text: string }) {
  return <div role="alert" popover="manual" ref={(e) => { if (e && !e.matches(':popover-open')) e.showPopover(); }} className="fixed inset-x-0 bottom-auto top-4 mx-auto w-fit max-w-[calc(100%-24px)] rounded-lg bg-bad px-4 py-3 font-semibold text-white dark:text-black"><div className="flex items-center gap-2"><Icon name="alert" size={18} /><span className="min-w-0">{text}</span></div></div>;
}
createRoot(document.getElementById('root')!).render(<App />);
