import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../../shared/types.ts';
import { api } from './api.ts';
import { Icon, Search } from './Icon.tsx';
import { Md } from './Md.tsx';

interface Section { title: string; level: number; text: string; group: number }
/** Split by level 1–3 headings, ignoring hash signs inside code. */
export function split(md: string): Section[] {
  const out: Section[] = [{ title: '', level: 1, text: '', group: 0 }];
  let fence = '';
  for (const l of md.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')) {
    const f = l.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (f) { if (!fence) fence = f; else if (f[0] === fence[0] && f.length >= fence.length) fence = ''; }
    const h = !fence && l.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (h) out.push({ title: h[2].replace(/[*`]/g, ''), level: h[1].length, text: '', group: out.length });
    else out[out.length - 1].text += l + '\n';
  }
  return out.filter((s) => s.title || s.text.trim());
}
/** When searching, keep only matching table rows; the header and separator stay. */
export function onlyHits(text: string, needle: string) {
  const l = text.split('\n'), row = (s?: string) => !!s && /^\s*\|/.test(s), rule = (s?: string) => !!s && /^\s*\|[\s:|-]+$/.test(s);
  return l.filter((s, i) => !row(s) || rule(s) || rule(l[i + 1]) || s.toLowerCase().includes(needle)).join('\n');
}
export function join(base: string, rel: string) {
  const p = base.split('/').slice(0, -1);
  for (const x of decodeURIComponent(rel.split('#')[0]).split('/')) x === '..' ? p.pop() : x && x !== '.' && p.push(x);
  return p.join('/');
}
export function Docs({ project, path, go }: { project: Project; path: string | null; go: (p: Record<string, string | null>) => void }) {
  const [files, setFiles] = useState<{ path: string; size: number }[] | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ path: string; line: string; count: number }[] | null>(null);
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [inside, setInside] = useState('');
  const needle = useDeferredValue(inside.trim().toLowerCase());
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { setFiles(null); setError(''); api(`/docs/${project.id}`).then(setFiles, (e) => setError(e.message)); }, [project.id]);
  useEffect(() => {
    setText(null); setInside(''); setShown(new Set());
    if (path) { setError(''); api<{ text: string }>(`/docs/${project.id}/file?path=${encodeURIComponent(path)}`).then((r) => setText(r.text), (e) => setError(e.message)); }
  }, [project.id, path]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return; }
    let live = true;
    const t = setTimeout(() => api(`/docs/${project.id}/search?q=${encodeURIComponent(q)}`).then((r) => live && setFound(r), (e) => live && setError(e.message)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, project.id]);
  const sections = useMemo(() => (text == null ? [] : split(text)), [text]);
  const small = (text?.length ?? 0) < 6000;
  const hits = needle.length > 1 ? sections.map((s) => (s.title + '\n' + s.text).toLowerCase().includes(needle)) : null;
  const isOpen = (i: number) => (hits ? hits[i] : small || i === 0 || shown.has(i));
  useEffect(() => {
    const H = (window as any).Highlight, reg = (CSS as any).highlights;
    if (!H || !reg) return;
    reg.delete('find');
    if (needle.length < 2 || !body.current) return;
    const ranges: Range[] = [], w = document.createTreeWalker(body.current, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()) && ranges.length < 2000;) {
      const t = n.textContent!.toLowerCase();
      for (let i = t.indexOf(needle); i >= 0; i = t.indexOf(needle, i + needle.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + needle.length); ranges.push(r); }
    }
    reg.set('find', new H(...ranges));
    return () => reg.delete('find');
  }, [needle, sections]);
  const jump = (i: number) => { setInside(''); setShown((s) => new Set(s).add(i)); setTimeout(() => document.getElementById(`s${i}`)?.scrollIntoView({ block: 'start' }), 30); };
  const list = found ?? files?.map((f) => ({ path: f.path, line: '', count: 0 }));
  return <main className="flex-1 min-h-0 flex gap-3 px-3 pb-3">
    <nav aria-label="Documents" className={`${path ? 'hidden md:flex' : 'flex'} w-full md:w-72 shrink-0 flex-col rounded-xl bg-panel p-2`}>
      <Search value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all documents" aria-label="Search all documents" />
      <ul className="mt-2 flex-1 overflow-y-auto">{list?.map((f) => <li key={f.path}><button aria-current={f.path === path}
        onClick={() => { go({ doc: f.path }); if (found) setTimeout(() => setInside(q), 60); }}
        className={`w-full rounded-lg px-3 py-2 text-left ${f.path === path ? 'bg-card font-semibold' : 'hover:bg-card/60'}`}>
        <span className="break-words">{f.path.split('/').pop()}</span>{f.count > 0 && <span className="text-soft tabular-nums"> {f.count}</span>}
        <span className="block text-[13px] text-soft break-words">{f.line || f.path.split('/').slice(0, -1).join('/')}</span></button></li>)}
        {list && !list.length && <li className="p-3 text-soft">{found ? 'Nothing found' : 'No .md files in this project'}</li>}</ul>
    </nav>
    <div className={`${path || error ? 'block' : 'hidden md:block'} flex-1 min-w-0 overflow-y-auto rounded-xl bg-card`}>
      {error && <p className="p-5 text-bad">{error}</p>}
      {!path && !error && <p className="p-5 text-soft">Pick a document on the left.</p>}
      {path && text != null && <>
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-card px-4 py-2">
          <button className="btn md:hidden" onClick={() => go({ doc: null })}><Icon name="back" />Back to list</button>
          <b className="break-all">{path}</b>
          <Search className="w-0 min-w-40 flex-1 md:flex-none md:w-60 md:ml-auto" value={inside} onChange={(e) => setInside(e.target.value)} placeholder="Search in document" aria-label="Search in document" />
          {!small && !hits && <button className="btn" onClick={() => setShown(shown.size ? new Set() : new Set(sections.map((_, i) => i)))}>{shown.size ? 'Collapse all' : 'Expand all'}</button>}
        </div>
        <div className="xl:flex">
          <div ref={body} className="flex-1 min-w-0 max-w-[860px] px-4 py-3">
            {hits && !hits.some(Boolean) && <p className="py-3 text-soft">Not found in this document.</p>}
            {sections.map((s, i) => (hits && !hits[i] ? null : <section key={i} id={`s${i}`} className="scroll-mt-28 md:scroll-mt-16" style={{ paddingLeft: s.level === 3 ? 18 : 0 }}>
              {s.title && <button aria-expanded={isOpen(i)} onClick={() => setShown((o) => { const n = new Set(o); n.has(i) ? n.delete(i) : n.add(i); return n; })}
                className={`w-full text-left py-2 font-bold flex gap-2 ${s.level === 1 ? 'text-xl' : s.level === 2 ? 'text-lg' : ''}`}>
                <Icon name="more" className={`mt-[.25em] text-soft transition-transform ${isOpen(i) ? 'rotate-90' : ''} ${s.text.trim() ? '' : 'invisible'}`} /><span className="min-w-0 break-words">{s.title}</span></button>}
              {isOpen(i) && s.text.trim() && <div className="pb-4 pl-4"><Md text={hits ? onlyHits(s.text, needle) : s.text} image={(src) => `/api/docs/${project.id}/image?path=${encodeURIComponent(join(path, src))}`}
                link={(h) => (/^[a-z]+:/i.test(h) || !/\.md(#|$)/i.test(h) ? null : `#${new URLSearchParams({ view: 'docs', project: project.id, doc: join(path, h) })}`)} /></div>}
            </section>))}
          </div>
          {sections.length > 3 && <nav aria-label="Contents" className="hidden xl:block w-64 shrink-0 sticky top-16 self-start max-h-[calc(100dvh-140px)] overflow-y-auto py-4 pr-3">
            <div className="label">Contents</div>{sections.map((s, i) => s.title && <button key={i} onClick={() => jump(i)} className="block w-full text-left py-1 text-[14px] text-soft hover:text-ink break-words" style={{ paddingLeft: (s.level - 1) * 10 }}>{s.title}</button>)}</nav>}
        </div></>}
    </div>
  </main>;
}
