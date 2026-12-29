import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { streamSSE } from 'hono/streaming';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Refused, Store } from './store.ts';
import type { Agent, Card } from '../shared/types.ts';
import { docImage, listDocs, readDoc, searchDocs } from './docs.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.NODBOARD_PORT ?? 4850), LAN_PORT = PORT + 1;
const store = new Store(process.env.NODBOARD_DIR ?? path.join(os.homedir(), '.nodboard'));

const listeners = new Set<() => void>();
store.onChange = () => { for (const l of listeners) l(); };

const backup = () => { try { store.backup(); } catch (e) { console.error('Database backup failed:', e); } };
backup();
setInterval(backup, 3600_000).unref();

// ---------- phone sign-in
const digest = (pw: string, salt: string) => scryptSync(pw, salt, 32);
let sessions = new Set<string>(JSON.parse(store.get('sessions') ?? '[]'));
const saveSessions = () => store.set('sessions', JSON.stringify([...sessions].slice(-20)));
let failures = 0, blockedUntil = 0;

function makeApp(lan: boolean) {
  const app = new Hono();
  app.onError((e, c) => {
    if (e instanceof Refused) return c.json({ error: e.message }, e.status);
    if (e instanceof SyntaxError) return c.json({ error: 'Could not parse the request' }, 400);
    console.error(e);
    return c.json({ error: 'Internal board error, see the log for details' }, 500);
  });

  // A foreign page in the browser must not control the board: check the address and the origin of each request.
  app.use('*', async (c, next) => {
    const host = (c.req.header('host') ?? '').replace(/:\d+$/, '');
    const okHost = lan ? /^(\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+\.local)$/i.test(host) : host === 'localhost' || host === '127.0.0.1';
    if (!okHost) return c.text('Wrong address', 403);
    if (c.req.method !== 'GET' && c.req.header('x-board') !== '1') return c.json({ error: 'The request did not come from the board' }, 403);
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
  });
  const small = bodyLimit({ maxSize: 20 * 1024 * 1024, onError: (c) => c.json({ error: 'The request is too large' }, 413) });
  app.use('/api/*', (c, next) => (c.req.path.endsWith('/image') ? next() : small(c, next))); // store.addFile checks file sizes

  if (lan) {
    app.post('/api/login', async (c) => {
      if (Date.now() < blockedUntil) return c.json({ error: 'Too many attempts, wait a minute' }, 429);
      const { password } = await c.req.json<any>();
      const [salt, hash] = (store.get('password') ?? ':').split(':');
      const ok = !!hash && timingSafeEqual(digest(String(password ?? '').slice(0, 200), salt), Buffer.from(hash, 'hex'));
      if (!ok) {
        if (++failures >= 5) { failures = 0; blockedUntil = Date.now() + 60_000; }
        return c.json({ error: 'Wrong password' }, 401);
      }
      failures = 0;
      const token = randomBytes(32).toString('hex');
      sessions.add(token); saveSessions();
      setCookie(c, 'nodboard', token, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 90 * 86400 });
      return c.json({ ok: true });
    });
    app.use('/api/*', async (c, next) => {
      if (!store.get('open') && !sessions.has(getCookie(c, 'nodboard') ?? '')) return c.json({ error: 'Password required', login: true }, 401);
      await next();
    });
  }

  const who = (b: any): Agent => {
    if (typeof b.worker !== 'string' || !b.worker) throw new Refused('No working folder given', 400);
    return { worker: b.worker, session: typeof b.session === 'string' && b.session ? b.session.slice(0, 200) : null };
  };
  const id = (c: Context) => Number(c.req.param('id'));
  const image = async (c: Context, by: 'me' | 'ai') => {
    if (!c.req.raw.body) throw new Refused('The file is empty', 400);
    return c.json(await store.addFile(id(c), by, c.req.query('name') ?? '', c.req.raw.body as any));
  };
  const file = (c: Context, f: string, saveAs?: string) => {
    if (!fs.existsSync(f)) return c.notFound();
    const type: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.webmanifest': 'application/manifest+json' };
    const mime = type[path.extname(f).toLowerCase()] ?? 'application/octet-stream';
    // Unknown files are download-only: a page or an SVG opened straight from the board could act on the human's behalf.
    if (saveAs != null) c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(saveAs).replace(/['()*]/g, (x) => '%' + x.charCodeAt(0).toString(16).toUpperCase())}`);
    else if (!mime.startsWith('video/')) return c.body(fs.readFileSync(f), 200, { 'Content-Type': mime });
    // Videos and files are streamed in ranges: large files never sit in memory, and without ranges videos cannot seek and Safari will not play them at all.
    const size = fs.statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? ''), ranged = !!m && !!(m[1] || m[2]);
    const from = !ranged ? 0 : m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = ranged && m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (from > to) return c.body(null, 416, { 'Content-Range': `bytes */${size}` });
    return c.body(Readable.toWeb(fs.createReadStream(f, { start: from, end: to })) as any, ranged ? 206 : 200, { 'Content-Type': mime, 'Accept-Ranges': 'bytes',
      'Content-Length': String(to - from + 1), ...(ranged ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
  };

  // ---------- reads
  app.get('/api/state', (c) => c.json({ projects: store.projects(), cards: store.cards(), mac: !lan }));
  app.get('/api/cards/:id', (c) => c.json(store.full(id(c))));
  app.get('/api/images/:id', (c) => { const f = store.imageFile(id(c)); return file(c, f.file, f.kind === 'file' ? f.name : undefined); });
  app.get('/api/docs/:p', (c) => c.json(listDocs(store.project(c.req.param('p')).path)));
  app.get('/api/docs/:p/file', (c) => c.json({ text: readDoc(store.project(c.req.param('p')).path, c.req.query('path') ?? '') }));
  app.get('/api/docs/:p/image', (c) => file(c, docImage(store.project(c.req.param('p')).path, c.req.query('path') ?? '')));
  app.get('/api/docs/:p/search', (c) => {
    const q = (c.req.query('q') ?? '').trim();
    return c.json(q.length < 2 ? [] : searchDocs(store.project(c.req.param('p')).path, q));
  });
  app.get('/api/events', (c) => streamSSE(c, async (s) => {
    let wake = () => {}, dirty = true;
    const l = () => { dirty = true; wake(); };
    listeners.add(l);
    s.onAbort(() => { listeners.delete(l); wake(); });
    while (!s.aborted) {
      if (dirty) { dirty = false; await s.writeSSE({ event: 'change', data: '1' }); }
      else await s.writeSSE({ event: 'ping', data: '1' });
      if (!dirty && !s.aborted) await new Promise<void>((r) => { const t = setTimeout(r, 20_000); wake = () => { clearTimeout(t); r(); }; });
    }
  }));

  // ---------- human
  app.post('/api/projects', async (c) => c.json(store.addProject(await c.req.json<any>())));
  app.post('/api/cards', async (c) => c.json(store.userCreate(await c.req.json<any>())));
  app.post('/api/cards/:id/edit', async (c) => c.json(store.userEdit(id(c), await c.req.json<any>())));
  app.post('/api/cards/:id/approve', async (c) => { const b = await c.req.json<any>(); return c.json(store.userApprove(id(c), b.chosen ?? null, b.comment)); });
  app.post('/api/cards/:id/return', async (c) => c.json(store.userReturn(id(c), (await c.req.json<any>()).comment)));
  app.post('/api/cards/:id/move', async (c) => { const b = await c.req.json<any>(); return c.json(store.userMove(id(c), b.status, b.after)); });
  app.post('/api/cards/:id/hand', async (c) => c.json(store.userHand(id(c), (await c.req.json<any>()).to === 'ai' ? 'ai' : 'me')));
  app.post('/api/cards/:id/comment', async (c) => c.json(store.userComment(id(c), (await c.req.json<any>()).text)));
  app.post('/api/cards/:id/image', (c) => image(c, 'me'));
  app.post('/api/images/:id/delete', (c) => c.json(store.userDeleteFile(id(c))));

  // ---------- phone settings: can only be changed on the Mac itself
  const phone = () => ({ on: !!lanServer, hasPassword: !!store.get('password'), open: !!store.get('open'), canChange: !lan, urls: Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)).map((n) => `http://${n!.address}:${LAN_PORT}`) });
  app.get('/api/phone', (c) => c.json(phone()));
  if (!lan) {
    // Opens Claude Code on this Mac with a ready prompt or, with ask, the start of a question about the card; the human sends it. The server opens the link, not the page:
    // the Browser pane in the Claude app silently blocks claude:// links.
    const openChat = (q: string, folder: string) => new Promise<void>((ok, bad) => execFile(process.env.NODBOARD_OPEN ?? '/usr/bin/open', [`claude://code/new?q=${encodeURIComponent(q)}&folder=${encodeURIComponent(folder)}`],
      { timeout: 10_000 }, (e) => e ? bad(new Refused('Could not open the Claude app. Check that it is installed.')) : ok()));
    const tool = 'If the command is not found: `~/.local/bin/nodboard`.', named = (x: Card) => `#${x.id} “${x.title.replace(/\s+/g, ' ')}”`;
    app.post('/api/cards/:id/open', async (c) => {
      const card = store.full(id(c)), { ask } = await c.req.json<any>();
      const name = named(card);
      const q = ask ? `I want to discuss card ${name} from the task board. Read it: \`nodboard show ${card.id}\`. ${tool} Do not take it and do not change anything, just answer.\n\nQuestion: `
        : `Take card ${name} from the board: run \`nodboard next ${card.id}\` and work on it. ${tool} Rules: \`nodboard help\`.`;
      await openChat(q, card.folder);
      return c.json({ ok: true });
    });
    // The same for several cards at once: one session for the whole batch.
    app.post('/api/open', async (c) => {
      const { ids, ask } = await c.req.json<any>();
      if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw new Refused('Select 1 to 50 cards', 400);
      const cards = [...new Set(ids.map(Number))].map((x) => store.card(x));
      if (!ask) {
        const no = cards.filter((x) => x.executor !== 'ai' || x.status !== 'approved');
        if (no.length) throw new Refused(`Not in “Approved”: ${no.map((x) => `#${x.id}`).join(', ')}`, 400);
        if (new Set(cards.map((x) => x.project)).size > 1) throw new Refused('Send cards from different projects separately', 400);
      }
      const list = cards.map((x) => `- ${named(x)}: \`nodboard ${ask ? 'show' : 'next'} ${x.id}\``).join('\n');
      await openChat(ask ? `I want to discuss cards from the task board. Read each one:\n${list}\n\n${tool} Do not take them and do not change anything, just answer.\n\nQuestion: `
        : `Do these tasks from the board one by one, in this order:\n${list}\n\nTake the next one only after handing in the current one. ${tool} Rules: \`nodboard help\`.`, store.project(cards[0].project).path);
      return c.json({ ok: true });
    });
    app.post('/api/phone', async (c) => {
      const b = await c.req.json<any>();
      const open = typeof b.open === 'boolean' ? b.open : !!store.get('open');
      if (b.on && !open && !b.password && !store.get('password')) throw new Refused('Set a password first', 400);
      if (b.password) {
        if (String(b.password).length < 8) throw new Refused('The password needs at least 8 characters', 400);
        const salt = randomBytes(16).toString('hex');
        store.set('password', `${salt}:${digest(String(b.password).slice(0, 200), salt).toString('hex')}`);
        sessions = new Set(); saveSessions();
      }
      store.set('open', open ? '1' : null);
      store.set('lan', b.on ? '1' : null);
      await setLan(!!b.on);
      return c.json(phone());
    });

    // ---------- AI: there is deliberately no “send back” or “done” here, and “approve” only with the human's words from chat
    app.post('/api/ai/next', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiNext(b.project, who(b), b.id)); });
    app.post('/api/ai/ask', async (c) => c.json(store.aiAsk(await c.req.json<any>())));
    app.post('/api/ai/assign', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiAssign(b, who(b))); });
    app.post('/api/ai/:id/agreed', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiAgreed(id(c), who(b), b.chosen ? String(b.chosen) : null, b.text)); });
    app.post('/api/ai/:id/wait', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiWait(id(c), who(b), b.text, b.options)); });
    app.post('/api/ai/:id/done', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiDone(id(c), who(b), b.text)); });
    app.post('/api/ai/:id/release', async (c) => { const b = await c.req.json<any>(); return c.json(store.aiRelease(id(c), who(b), b.text)); });
    app.post('/api/ai/:id/comment', async (c) => c.json(store.aiComment(id(c), (await c.req.json<any>()).text)));
    app.post('/api/ai/:id/image', (c) => image(c, 'ai'));
  }
  app.all('/api/*', (c) => c.json({ error: 'No such command' }, 404));

  const pub = path.join(here, 'public');
  app.get('*', (c) => {
    const f = path.join(pub, path.normalize(decodeURIComponent(new URL(c.req.url).pathname)));
    return file(c, f.startsWith(pub + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(pub, 'index.html'));
  });
  return app;
}

const UPLOAD_TIME = 30 * 60_000; // a large video from a phone over Wi-Fi; Node's default limit is 5 minutes
let lanServer: ReturnType<typeof serve> | null = null;
async function setLan(on: boolean) {
  if (!on && lanServer) { const s = lanServer as any; lanServer = null; s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  if (on && !lanServer) {
    await new Promise<void>((ok, fail) => {
      const s = serve({ fetch: makeApp(true).fetch, port: LAN_PORT, hostname: '0.0.0.0' }, () => { lanServer = s; ok(); });
      (s as any).requestTimeout = UPLOAD_TIME;
      s.on('error', () => fail(new Refused(`Port ${LAN_PORT} is in use`)));
    });
  }
}
const main = serve({ fetch: makeApp(false).fetch, port: PORT, hostname: '127.0.0.1' }, () => console.log(`Board: http://localhost:${PORT}`));
(main as any).requestTimeout = UPLOAD_TIME;
main.on('error', (e: any) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use: is the board already running?` : e); process.exit(1); });
if (store.get('lan')) setLan(true).catch((e) => console.error(e.message));
