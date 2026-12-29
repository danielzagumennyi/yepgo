import { useCallback, useEffect, useState } from 'react';
import type { Card, FileKind, Project } from '../../shared/types.ts';
export class NeedLogin extends Error {}
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const file = body instanceof Blob;
  let r: Response;
  try {
    r = await fetch('/api' + path, body === undefined ? {} : { method: 'POST', headers: { 'x-board': '1', 'content-type': file ? 'application/octet-stream' : 'application/json' }, body: file ? body : JSON.stringify(body) });
  } catch { throw new Error('The board is not responding. Check that it is running on the Mac.'); }
  const j = await r.json();
  if (j?.login) throw new NeedLogin();
  if (!r.ok) throw new Error(j.error ?? 'Error');
  return j;
}
export interface State { projects: Project[]; cards: Card[]; mac: boolean }
export function useBoard() {
  const [state, setState] = useState<State | null>(null);
  const [login, setLogin] = useState(false);
  const [offline, setOffline] = useState(false);
  const [version, setVersion] = useState(0);
  const load = useCallback(async () => {
    try { setState(await api<State>('/state')); setLogin(false); setOffline(false); setVersion((v) => v + 1); }
    catch (e) { if (e instanceof NeedLogin) setLogin(true); else setOffline(true); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (login) return;
    const es = new EventSource('/api/events');
    es.addEventListener('change', load);
    es.onerror = () => setOffline(true);
    es.onopen = () => setOffline(false);
    return () => es.close();
  }, [login, load]);
  return { state, setState, login, offline, load, version };
}
/** Opens Claude Code on this Mac with a ready prompt or, with ask, the start of a question. The human sends it. */
export const openClaude = (id: number, fail: (m: string) => void, ask = false) => api(`/cards/${id}/open`, { ask }).catch((e) => fail(e.message));
/** One session for several cards. */
export const openClaudeMany = (ids: number[], ask: boolean) => api('/open', { ids, ask });
export const kindOf = (f: File): FileKind => ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(f.type) ? 'image' : ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'].includes(f.type) ? 'video' : 'file';
/** A folder arrives disguised as a file but cannot be read. Remember these to tell the human. */
const folders = new WeakSet<File>();
export function filesOf(d: DataTransfer | null) {
  const files = [...(d?.files ?? [])];
  [...(d?.items ?? [])].filter((i) => i.kind === 'file').forEach((i, n) => { if (files[n] && i.webkitGetAsEntry?.()?.isDirectory) folders.add(files[n]); });
  return files;
}
/** Keeps suitable files and reports the rest. The server checks sizes again. */
export function goodFiles(files: File[], fail: (m: string) => void) {
  const real = files.filter((f) => !folders.has(f)), full = real.filter((f) => f.size), good = full.filter((f) => f.size <= (kindOf(f) === 'image' ? 20 : 1024) * 1024 ** 2);
  if (real.length < files.length) fail('Folders cannot be attached. Compress the folder and attach the archive.');
  else if (full.length < real.length) fail('Empty files cannot be attached');
  else if (good.length < full.length) fail('The file is too large: images up to 20 MB, everything else up to 1 GB');
  return good;
}
/** Files from the clipboard. If real text was copied along with them and the cursor is in a field, the text is pasted. File names that Finder adds do not count as text. */
export function pastedFiles(e: ClipboardEvent) {
  const files = filesOf(e.clipboardData), said = e.clipboardData?.getData('text/plain').trim() ?? '';
  const names = said.split(/[\r\n]+/).every((l) => files.some((f) => f.name.normalize() === l.trim().split('/').pop()!.normalize()));
  return files.length && (!said || names || !(e.target as HTMLElement).matches?.('input,textarea')) ? files : [];
}
/** Copies text. On a phone the board is opened over http, where navigator.clipboard is missing, hence the fallback. */
export async function copyText(text: string, near: HTMLElement) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fallback below */ }
  const t = document.createElement('textarea');
  t.value = text; t.readOnly = true; t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  near.append(t); t.select(); t.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy');
  t.remove(); near.focus({ preventScroll: true });
  return ok;
}
/** The address after #: view, project and open card survive a reload. */
export function useRoute() {
  const read = () => new URLSearchParams(location.hash.slice(1));
  const [q, setQ] = useState(read);
  useEffect(() => { const f = () => setQ(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const go = useCallback((patch: Record<string, string | null>) => {
    const n = read();
    for (const [k, v] of Object.entries(patch)) v == null ? n.delete(k) : n.set(k, v);
    location.hash = n.toString();
  }, []);
  return [q, go] as const;
}
