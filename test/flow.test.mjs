import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'board-')));
const game = path.join(tmp, 'game'), copy = path.join(tmp, 'copy'), PORT = 5801, U = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, CLAUDE_CODE_SESSION_ID: '', YEPGO_DIR: path.join(tmp, 'data'), YEPGO_PORT: String(PORT), YEPGO_OPEN: path.join(tmp, 'open.sh') };
let srv;
const start = async () => { srv = spawn('node', ['--disable-warning=ExperimentalWarning', path.join(root, 'dist/server.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => srv.stdout.once('data', r)); };
const post = async (p, b, base = U, h = {}) => { const r = await fetch(base + '/api' + p, { method: 'POST', headers: { 'x-board': '1', 'content-type': 'application/json', ...h }, body: JSON.stringify(b) }); return { code: r.status, ...(await r.json()), cookie: r.headers.get('set-cookie') }; };
const get = async (p) => (await fetch(U + '/api' + p)).json();
const cliS = (session, cwd, ...a) => { const r = spawnSync('node', [path.join(root, 'dist/cli.js'), ...a], { cwd, env: { ...env, CLAUDE_CODE_SESSION_ID: session }, encoding: 'utf8' }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
const cli = (cwd, ...a) => { const r = spawnSync('node', [path.join(root, 'dist/cli.js'), ...a], { cwd, env, encoding: 'utf8' }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
before(async () => {
  fs.writeFileSync(env.YEPGO_OPEN, `#!/bin/sh\n[ -f '${tmp}/fail' ] && exit 1\nprintf '%s' "$1" > '${tmp}/opened'\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(game, 'docs'), { recursive: true }); fs.writeFileSync(path.join(game, 'docs/A.md'), '# Hello\ntext'); fs.writeFileSync(path.join(tmp, 'secret.md'), 'secret');
  fs.symlinkSync(path.join(tmp, 'secret.md'), path.join(game, 'docs/link.md'));
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: game, stdio: 'ignore' });
  g('init'); g('add', 'docs/A.md'); g('commit', '-m', 'x'); g('worktree', 'add', copy);
  await start(); assert.equal((await post('/projects', { id: 'g', name: 'Game', path: game })).code, 200);
});
after(() => { srv.kill(); fs.rmSync(tmp, { recursive: true }); });

test('AI question: only the human approves, then work and review', async () => {
  assert.match(cli(game, 'ask', 'Belt', '--text', 'How?', '--option', 'A: automatic', '--option', 'B: a node').out, /#1 \[Needs decision\]/);
  assert.match(cli(game, 'next').out, /No approved tasks/);
  assert.equal((await post('/cards/1/approve', {})).code, 400);
  assert.equal((await post('/cards/1/move', { status: 'approved' })).code, 400);
  assert.equal((await post('/cards/1/approve', { chosen: 'B', comment: 'with a highlight' })).status, 'approved');
  const n = cli(copy, 'next'); assert.match(n.out, /The human chose: B/); assert.match(n.out, /with a highlight/);
  assert.equal(cli(game, 'done', '1', '--text', 'me').ok, false, 'another worktree cannot hand it in');
  assert.match(cli(copy, 'done', '1', '--text', 'done').out, /Review/);
  assert.equal((await post('/cards/1/return', { comment: '' })).code, 400);
  assert.equal((await post('/cards/1/return', { comment: 'it flickers' })).status, 'approved');
  assert.match(cli(copy, 'next').out, /it flickers/); cli(copy, 'done', '1', '--text', 'fixed');
  assert.equal((await post('/cards/1/move', { status: 'done' })).status, 'done');
});
test('the human takes a task over and the AI finds out', async () => {
  const c = await post('/cards', { project: 'g', title: 'Icon', executor: 'ai' }); assert.equal(c.status, 'approved');
  cli(game, 'next'); assert.equal((await post(`/cards/${c.id}/hand`, { to: 'me' })).status, 'todo');
  const r = cli(game, 'done', String(c.id), '--text', 'x'); assert.equal(r.ok, false); assert.match(r.out, /handled by the human/);
  assert.match(cli(game, 'next').out, /No approved tasks/);
  assert.equal((await post(`/cards/${c.id}/hand`, { to: 'ai' })).status, 'approved'); await post(`/cards/${c.id}/move`, { status: 'archived' });
});
test('human task: the AI card waits and comes back by itself', async () => {
  const c = await post('/cards', { project: 'g', title: 'Takeoff', executor: 'ai' }); cli(game, 'next');
  const a = cli(game, 'assign', 'Check on a phone', '--for', String(c.id)); assert.ok(a.ok, a.out);
  const h = (await get(`/cards/${c.id}`)).helpers[0]; assert.equal(h.createdBy, 'ai'); assert.equal((await get(`/cards/${c.id}`)).status, 'waiting');
  await post(`/cards/${h.id}/move`, { status: 'done' }); assert.equal((await get(`/cards/${c.id}`)).status, 'approved');
  await post(`/cards/${c.id}/move`, { status: 'archived' });
});
test('a session takes a task in the main folder and hands it in from a worktree', async () => {
  const c = await post('/cards', { project: 'g', title: 'Move', executor: 'ai' }); assert.equal(c.folder, game);
  assert.ok(cliS('s1', game, 'next', String(c.id)).ok);
  assert.equal(cliS('s2', copy, 'comment', String(c.id), '--text', 'ok').ok, true);
  assert.equal(cliS('s2', copy, 'done', String(c.id), '--text', 'not mine').ok, false);
  const d = cliS('s1', copy, 'done', String(c.id), '--text', 'done'); assert.ok(d.ok, d.out);
  assert.equal((await post(`/cards/${c.id}/return`, { comment: 'more' })).folder, copy, 'continue where the work is');
  assert.equal(cliS('s1', copy, 'done', String(c.id), '--text', 'x').ok, false, 'after a return it must be taken again');
  await post(`/cards/${c.id}/move`, { status: 'archived' });
});
test('two agents never take the same task', async () => {
  for (const t of ['one', 'two']) await post('/cards', { project: 'g', title: t, executor: 'ai' });
  const r = await Promise.all([1, 2, 3].map((i) => post('/ai/next', { project: 'g', worker: 'w' + i })));
  const ids = r.map((x) => x.id).filter(Boolean); assert.equal(ids.length, 2); assert.notEqual(ids[0], ids[1]);
});
test('card order', async () => {
  const ids = []; for (const t of 'abc') ids.push((await post('/cards', { project: 'g', title: t, executor: 'me' })).id);
  await post(`/cards/${ids[2]}/move`, { status: 'todo', after: ids[0] }); await post(`/cards/${ids[1]}/move`, { status: 'todo', after: null });
  const l = (await get('/state')).cards.filter((c) => c.status === 'todo').map((c) => c.id); assert.deepEqual(l, [ids[1], ids[0], ids[2]]);
});
test('documents stay inside the project folder', async () => {
  assert.deepEqual((await get('/docs/g')).map((d) => d.path), ['docs/A.md']);
  assert.match((await get('/docs/g/file?path=docs/A.md')).text, /Hello/);
  for (const p of ['../secret.md', 'docs/link.md', path.join(tmp, 'secret.md')]) assert.ok((await get(`/docs/g/file?path=${encodeURIComponent(p)}`)).error);
});
test('foreign requests', async () => {
  assert.equal((await fetch(U + '/api/cards', { method: 'POST', body: '{}' })).status, 403);
  const bad = spawnSync('curl', ['-s', '--noproxy', '*', '-H', 'Host: evil.com', '-o', '/dev/null', '-w', '%{http_code}', U + '/api/state'], { encoding: 'utf8' }); assert.equal(bad.stdout, '403');
});
test('phone: password only, no AI commands or settings; the database survives a restart', async () => {
  const L = `http://127.0.0.1:${PORT + 1}`;
  await assert.rejects(fetch(L + '/api/state')); assert.equal((await post('/phone', { on: true })).code, 400);
  assert.equal((await post('/phone', { on: true, password: 'long-password' })).on, true);
  assert.equal((await fetch(L + '/api/state')).status, 401); assert.equal((await post('/login', { password: 'no' }, L)).code, 401);
  const cookie = (await post('/login', { password: 'long-password' }, L)).cookie.split(';')[0];
  assert.equal((await fetch(L + '/api/state', { headers: { cookie } })).status, 200);
  assert.equal((await post('/phone', { on: false }, L, { cookie })).code, 404); assert.equal((await post('/ai/next', { project: 'g', worker: 'w' }, L, { cookie })).code, 404);
  const n = (await get('/state')).cards.length; srv.kill(); await new Promise((r) => srv.once('exit', r)); await start(); await new Promise((r) => setTimeout(r, 300));
  assert.equal((await get('/state')).cards.length, n); assert.equal((await fetch(L + '/api/state', { headers: { cookie } })).status, 200);
  assert.equal(fs.readdirSync(path.join(tmp, 'data/backups')).length, 1);
  await post('/phone', { on: false }); await assert.rejects(fetch(L + '/api/state'));
});
test('phone without a password: explicit setting only, the password can be restored', async () => {
  const L = `http://127.0.0.1:${PORT + 1}`, code = async (p = '/api/state', o) => (await fetch(L + p, o)).status;
  assert.equal((await post('/phone', { on: true })).open, false); assert.equal(await code(), 401, 'the password never turns off by itself');
  const p = await post('/phone', { on: true, open: true }); assert.equal(p.open, true); assert.equal(await code(), 200);
  assert.equal((await post('/phone', { on: true, open: true }, L)).code, 404, 'settings cannot be changed from a phone');
  assert.equal((await post('/ai/next', { project: 'g', worker: 'w' }, L)).code, 404);
  assert.equal(await code('/api/cards', { method: 'POST', body: '{}' }), 403, 'a foreign page cannot write');
  const evil = spawnSync('curl', ['-s', '--noproxy', '*', '-H', 'Host: evil.com', '-o', '/dev/null', '-w', '%{http_code}', L + '/api/state'], { encoding: 'utf8' }); assert.equal(evil.stdout, '403');
  srv.kill(); await new Promise((r) => srv.once('exit', r)); await start(); await new Promise((r) => setTimeout(r, 300)); assert.equal(await code(), 200, 'the setting survives a restart');
  assert.equal((await post('/phone', { on: true, open: false })).open, false); assert.equal(await code(), 401);
  await post('/phone', { on: false }); await assert.rejects(fetch(L + '/api/state'));
});
test('“Open in Claude”: the board itself opens the link, not available from a phone', async () => {
  const c = await post('/cards', { project: 'g', title: 'Button “A&B” $(id)', executor: 'ai' });
  assert.equal((await post(`/cards/${c.id}/open`, {})).ok, true);
  const u = new URL(fs.readFileSync(path.join(tmp, 'opened'), 'utf8')); assert.equal(u.protocol + u.host + u.pathname, 'claude:code/new');
  assert.equal(u.searchParams.get('folder'), game); assert.match(u.searchParams.get('q'), new RegExp(`yepgo next ${c.id}`)); assert.ok(u.searchParams.get('q').includes('Button “A&B” $(id)'));
  assert.equal((await post('/cards/9999/open', {})).code, 404);
  fs.writeFileSync(path.join(tmp, 'fail'), ''); const bad = await post(`/cards/${c.id}/open`, {}); assert.equal(bad.code, 409); assert.match(bad.error, /Claude/); fs.rmSync(path.join(tmp, 'fail'));
  await post('/phone', { on: true, open: true }); assert.equal((await post(`/cards/${c.id}/open`, {}, `http://127.0.0.1:${PORT + 1}`)).code, 404); await post('/phone', { on: false, open: false });
});
test('“Ask in Claude”: a prompt for a talk, not for work, human tasks included', async () => {
  const c = await post('/cards', { project: 'g', title: 'My own task', executor: 'me' });
  assert.equal((await post(`/cards/${c.id}/open`, { ask: true })).ok, true);
  const q = new URL(fs.readFileSync(path.join(tmp, 'opened'), 'utf8')).searchParams.get('q');
  assert.match(q, new RegExp(`yepgo show ${c.id}`)); assert.doesNotMatch(q, /yepgo next/); assert.match(q, /do not take/i); assert.match(q, /Question: $/);
  assert.match(cli(game, 'show', String(c.id)).out, /My own task/); assert.equal((await get(`/cards/${c.id}`)).status, 'todo');
});
test('video: uploads and is served in ranges', async () => {
  const c = await post('/cards', { project: 'g', title: 'Clip', executor: 'me' }), size = 25 * 1024 * 1024;
  const send = async (data, name) => { const r = await fetch(`${U}/api/cards/${c.id}/image?name=${name}`, { method: 'POST', headers: { 'x-board': '1' }, body: data }); return { code: r.status, ...(await r.json()) }; };
  const box = (brand, n = 64) => { const b = Buffer.alloc(n, 7); b.writeUInt32BE(32, 0); b.write('ftyp' + brand, 4, 'latin1'); return b; };
  const film = box('isom', size); film[1000] = 42; film[size - 1] = 43;
  const f = await send(film, 'a.mp4'); assert.equal(f.code, 200); assert.deepEqual(f.images.map((i) => [i.name, i.kind, i.size]), [['a.mp4', 'video', size]]);
  assert.match(f.notes.at(-1).text, /video/);
  const url = `${U}/api/images/${f.images[0].id}`, part = async (range) => { const r = await fetch(url, { headers: { range } }); return { code: r.status, range: r.headers.get('content-range'), data: Buffer.from(await r.arrayBuffer()) }; };
  const whole = await fetch(url); assert.equal(whole.headers.get('content-type'), 'video/mp4'); assert.equal(whole.headers.get('accept-ranges'), 'bytes'); assert.ok(Buffer.from(await whole.arrayBuffer()).equals(film));
  const a = await part('bytes=1000-1001'); assert.equal(a.code, 206); assert.equal(a.range, `bytes 1000-1001/${size}`); assert.deepEqual([...a.data], [42, 7]);
  assert.deepEqual([...(await part(`bytes=${size - 2}-`)).data], [7, 43]); assert.deepEqual([...(await part('bytes=-1')).data], [43]);
  assert.equal((await part(`bytes=${size}-`)).code, 416);
  assert.equal((await send(box('qt  '), 'b.mov')).images.at(-1).kind, 'video');
  assert.equal((await send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('....webm........')]), 'c.webm')).images.at(-1).kind, 'video');
  for (const [d, n] of [[box('heic'), 'd.heic'], [box('avif'), 'e.avif'], [Buffer.from('<html>this is not a video</html>'), 'f.mp4']]) assert.equal((await send(d, n)).images.at(-1).kind, 'file', n);
  const big = Buffer.alloc(size); big.writeUInt32BE(0x89504e47, 0); assert.equal((await send(big, 'g.png')).code, 413, 'image over 20 MB');
  assert.equal((await get(`/cards/${c.id}`)).images.length, 6); assert.deepEqual(fs.readdirSync(path.join(tmp, 'data/images')).filter((x) => x.endsWith('.part')), []);
  assert.match(cli(game, 'show', String(c.id)).out, /Videos:\n {2}a\.mp4: http/);
});
test('any file: accepted, download-only, keeps its name', async () => {
  const c = await post('/cards', { project: 'g', title: 'Files', executor: 'ai' }), name = "Büdget (1) 'final'.pdf", data = Buffer.from('%PDF-1.7 content');
  const send = async (d, n) => { const r = await fetch(`${U}/api/cards/${c.id}/image?name=${encodeURIComponent(n)}`, { method: 'POST', headers: { 'x-board': '1' }, body: d }); return { code: r.status, ...(await r.json()) }; };
  const f = await send(data, name); assert.equal(f.code, 200); assert.deepEqual(f.images.map((i) => [i.name, i.kind, i.size]), [[name, 'file', data.length]]); assert.ok(f.notes.at(-1).text.includes(`added the file “${name}”`));
  const load = async (id) => { const r = await fetch(`${U}/api/images/${id}`); return { type: r.headers.get('content-type'), sniff: r.headers.get('x-content-type-options'), save: r.headers.get('content-disposition'), data: Buffer.from(await r.arrayBuffer()) }; };
  const got = await load(f.images[0].id); assert.ok(got.data.equals(data)); assert.match(got.save, /^attachment; filename\*=UTF-8''[\w.%~!-]+$/); assert.equal(decodeURIComponent(got.save.split("''")[1]), name);
  // A page or an SVG with code never opens inside the board, even when named like an image.
  for (const [d, n] of [['<svg onload=alert(1)>', 'x.png'], ['<script>alert(1)</script>', 'y.html']]) { const g = await load((await send(d, n)).images.at(-1).id); assert.equal(g.type, 'application/octet-stream', n); assert.equal(g.sniff, 'nosniff'); assert.match(g.save, /^attachment/); }
  assert.equal((await send('hi', 'small.txt')).images.at(-1).kind, 'file', 'a short file is not empty'); assert.equal((await send('', 'zero.txt')).code, 400);
  fs.writeFileSync(path.join(tmp, 'n.csv'), 'a,b\n1,2\n'); assert.ok(cli(game, 'file', String(c.id), '--file', path.join(tmp, 'n.csv')).ok); assert.match(cli(game, 'show', String(c.id)).out, /Files:[\s\S]*n\.csv: http/);
  const r = await post(`/images/${f.images[0].id}/delete`, {}); assert.ok(r.notes.at(-1).text.includes(`deleted the file “${name}”`));
});
test('batch to Claude: work only on approved cards of one project, questions on any', async () => {
  const a = await post('/cards', { project: 'g', title: 'First', executor: 'ai' }), b = await post('/cards', { project: 'g', title: 'Second', executor: 'ai' }), mine = await post('/cards', { project: 'g', title: 'Mine', executor: 'me' });
  const asked = () => { const u = new URL(fs.readFileSync(path.join(tmp, 'opened'), 'utf8')); return [u.searchParams.get('q'), u.searchParams.get('folder')]; };
  assert.equal((await post('/open', { ids: [b.id, a.id] })).ok, true);
  let [q, folder] = asked(); assert.equal(folder, game); assert.ok(q.indexOf(`yepgo next ${b.id}`) >= 0 && q.indexOf(`yepgo next ${b.id}`) < q.indexOf(`yepgo next ${a.id}`), 'the order is kept'); assert.match(q, /“First”/);
  assert.match((await post('/open', { ids: [a.id, mine.id] })).error, new RegExp(`#${mine.id}`), 'an unapproved card cannot be sent to work');
  assert.equal((await post('/open', { ids: [a.id, mine.id], ask: true })).ok, true);
  [q] = asked(); assert.ok(q.includes(`yepgo show ${a.id}`) && q.includes(`yepgo show ${mine.id}`)); assert.doesNotMatch(q, /yepgo next/); assert.match(q, /do not take/i); assert.match(q, /Question: $/);
  assert.equal((await post('/open', { ids: [] })).code, 400); assert.equal((await post('/open', { ids: [a.id, 9999], ask: true })).code, 404);
  await post('/projects', { id: 'h', name: 'Other', path: copy }); const h = await post('/cards', { project: 'h', title: 'Foreign', executor: 'ai' });
  assert.equal((await post('/open', { ids: [a.id, h.id] })).code, 400); assert.equal((await post('/open', { ids: [a.id, h.id], ask: true })).ok, true);
  assert.equal((await get(`/cards/${a.id}`)).status, 'approved', 'sending alone does not change the card');
});
test('only the human deletes a file from a card, along with the file on disk', async () => {
  const c = await post('/cards', { project: 'g', title: 'Extra file', executor: 'ai' }), png = Buffer.alloc(100); png.writeUInt32BE(0x89504e47, 0);
  const add = async (name) => (await (await fetch(`${U}/api/cards/${c.id}/image?name=${name}`, { method: 'POST', headers: { 'x-board': '1' }, body: png })).json()).images.at(-1).id;
  const dir = path.join(tmp, 'data/images'), before = fs.readdirSync(dir).length, a = await add('a.png'), b = await add('b.png');
  assert.equal(fs.readdirSync(dir).length, before + 2);
  assert.equal((await fetch(`${U}/api/images/${a}/delete`, { method: 'POST' })).status, 403, 'a foreign page cannot delete');
  assert.equal((await post(`/ai/images/${a}/delete`, {})).code, 404);
  const r = await post(`/images/${a}/delete`, {}); assert.deepEqual(r.images.map((i) => i.id), [b]); assert.match(r.notes.at(-1).text, /deleted the image “a\.png”/);
  assert.equal(fs.readdirSync(dir).length, before + 1); assert.equal((await fetch(`${U}/api/images/${a}`)).status, 404); assert.equal((await fetch(`${U}/api/images/${b}`)).status, 200);
  assert.equal((await post(`/images/${a}/delete`, {})).code, 404);
});
test("a choice made in chat: the AI records it in the human's words but still cannot close the card", async () => {
  const ask = (...a) => Number(cli(game, 'ask', ...a).out.match(/#(\d+)/)[1]), id = ask('How many stacks', '--option', 'A: 12', '--option', 'B: 4');
  for (const a of [['A'], ['--text', 'go'], ['Z', '--text', 'go'], ['A', '--text', ' ']]) { const r = cli(copy, 'agreed', String(id), ...a); assert.equal(r.ok, false, a.join(' ')); }
  assert.equal((await get(`/cards/${id}`)).status, 'waiting', "nothing changes without an option or the human's words");
  assert.match(cli(copy, 'agreed', String(id), 'A', '--text', 'go with the first').out, /In progress[\s\S]*The human chose: A/);
  const c = await get(`/cards/${id}`); assert.deepEqual([c.status, c.chosen, c.worker], ['doing', 'A', copy]);
  assert.ok(c.notes.some((n) => n.author === 'ai' && n.text === 'recorded your choice from chat: option A, “go with the first”'));
  assert.equal((await post(`/cards/${id}/approve`, { chosen: 'B' })).code, 409, 'no second choice'); assert.equal(cli(copy, 'agreed', String(id), 'B', '--text', 'no').ok, false);
  assert.match(cli(copy, 'done', String(id), '--text', 'done').out, /Review/); assert.equal(cli(copy, 'agreed', String(id), 'A', '--text', 'done').ok, false, 'review cannot be passed this way');
  const plan = ask('Plan', '--text', 'no options'); assert.equal(cli(game, 'agreed', String(plan), 'A', '--text', 'do it').ok, false); assert.match(cli(game, 'agreed', String(plan), '--text', 'do it').out, /In progress/);
  assert.equal((await get(`/cards/${plan}`)).chosen, null);
  const mine = await post('/cards', { project: 'g', title: 'Mine', executor: 'me' }); assert.equal(cli(game, 'agreed', String(mine.id), '--text', 'do it').ok, false);
  cli(game, 'assign', 'Send the sound', '--text', 'x', '--for', String(plan)); assert.equal(cli(game, 'agreed', String(plan), '--text', 'do it').ok, false, 'waiting for a human task');
});
test('yepgo init: adds the folder as a project once, from a subfolder or a worktree too', async () => {
  const names = async () => (await get('/state')).projects.map((p) => p.path), dir = path.join(tmp, 'My App'), sub = path.join(dir, 'src'), wt = path.join(tmp, 'app-wt'), plain = path.join(tmp, 'plain');
  fs.mkdirSync(sub, { recursive: true }); fs.mkdirSync(plain); fs.writeFileSync(path.join(dir, 'a'), '');
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'ignore' }); g('init'); g('add', 'a'); g('commit', '-m', 'x'); g('worktree', 'add', wt); const n = (await names()).length;
  assert.match(cli(sub, 'list').out, /yepgo init/, 'an unknown folder points to init');
  const r = cli(wt, 'init'); assert.ok(r.ok, r.out); assert.match(r.out, /My App/); assert.deepEqual((await names()).slice(n), [dir], 'the main folder, not the worktree');
  const again = cli(sub, 'init'); assert.ok(again.ok); assert.match(again.out, /already/); assert.equal((await names()).length, n + 1);
  assert.ok(cli(sub, 'list').ok);
  assert.equal(cli(plain, 'init', '--name', 'My App').ok, false, 'the name is taken'); assert.ok(cli(plain, 'init', '--name', 'Other').ok); assert.equal((await names()).at(-1), plain);
  const home = path.join(tmp, 'home'); fs.mkdirSync(home);
  assert.equal(spawnSync('node', [path.join(root, 'dist/cli.js'), 'init'], { cwd: home, env: { ...env, HOME: home } }).status, 1, 'never the whole home folder'); assert.equal((await names()).length, n + 2);
});
