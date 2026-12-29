import fs from 'node:fs';
import path from 'node:path';
import { Refused } from './store.ts';

const SKIP = new Set(['Library', 'Temp', 'Logs', 'obj', 'Packages', 'Builds', 'node_modules', 'worktrees', 'Plugins', 'ThirdParty', 'dist', 'build']);
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

function readable<T>(fn: () => T): T {
  try { return fn(); } catch (e: any) {
    if (e instanceof Refused) throw e;
    if (e.code === 'EPERM' || e.code === 'EACCES')
      throw new Refused('macOS does not let the board into this folder. Open System Settings → Privacy & Security → Files & Folders and allow access for node.', 409);
    throw new Refused('File or folder not found', 404);
  }
}
export function listDocs(root: string) {
  return readable(() => {
    const out: { path: string; size: number }[] = [];
    const walk = (dir: string, depth: number) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { if (depth < 6 && !SKIP.has(e.name)) walk(full, depth + 1); }
        else if (/\.md$/i.test(e.name)) out.push({ path: path.relative(root, full), size: fs.statSync(full).size });
      }
    };
    walk(root, 0);
    return out.sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  });
}
/** Only paths inside the project folder, symbolic links included. */
function inside(root: string, rel: string, ok: RegExp) {
  return readable(() => {
    const base = fs.realpathSync(root), full = fs.realpathSync(path.resolve(base, rel));
    const r = path.relative(base, full);
    if (r.startsWith('..') || path.isAbsolute(r) || r.split(path.sep).some((p) => p.startsWith('.')) || !ok.test(full)) throw new Refused('This file cannot be opened', 404);
    return full;
  });
}
export const readDoc = (root: string, rel: string) => readable(() => fs.readFileSync(inside(root, rel, /\.md$/i), 'utf8'));
export const docImage = (root: string, rel: string) => inside(root, rel, IMAGE);
export function searchDocs(root: string, q: string) {
  const needle = q.toLowerCase(), out: { path: string; line: string; count: number }[] = [];
  for (const d of listDocs(root)) {
    const lines = readDoc(root, d.path).split('\n').filter((l) => l.toLowerCase().includes(needle));
    if (lines.length) {
      const at = lines[0].toLowerCase().indexOf(needle);
      out.push({ path: d.path, line: lines[0].slice(Math.max(0, at - 40), at + 120), count: lines.length });
    }
  }
  return out.sort((a, b) => b.count - a.count);
}
