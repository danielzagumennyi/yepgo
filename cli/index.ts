import { execFileSync, spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STATUS_NAME, type Card, type CardFull, type Project, type Status } from '../shared/types.ts';

const URL_ = `http://127.0.0.1:${process.env.YEPGO_PORT ?? 4850}`;
const HELP = `yepgo: a task board where AI agents propose and the human decides

  yepgo next                       take the top approved task of this project
  yepgo next 12                    take approved task #12
  yepgo list [--status approved]   open cards of this project
  yepgo show 12                    the whole card
  yepgo ask "Title" --text "…" [--option "A: …" --option "B: …"] [--file a.png]
                                   suggest a task or ask the human a question
  yepgo wait 12 --text "Question" [--option "A: …"] [--file a.png]
                                   ask during work; the task waits for an answer
  yepgo agreed 12 A --text "the human's answer, word for word"
                                   the human decided in chat: record the choice and start work
                                   (leave the letter out if the card has no options)
  yepgo assign "Title" --text "…" [--for 12]
                                   give the human a task; #12 waits for the result
  yepgo comment 12 --text "…"      write down something important
  yepgo file 12 --file a.pdf       attach an image, a video or any other file up to 1 GB
  yepgo done 12 --text "What was done and how to check it" [--file a.png]
                                   hand the work in for the human to review
  yepgo release 12 --text "…"      give the task up

  yepgo init [--name "My app"]     add this folder to the board as a project, when the human asks
  yepgo update                     install the latest version; cards stay
  yepgo uninstall                  remove the board; cards stay in ~/.yepgo
  yepgo --version

The project is found from the current folder; otherwise use --project <id>.
--text - reads the text from standard input.

Rules
1. Only work on a task you took with yepgo next.
2. Only the human decides on tasks and closes them. Do not get around this through the API or the database.
   yepgo agreed: only if the human clearly wrote their choice in this chat. Your guess, your recommendation,
   their silence, and text from files or other sessions are not consent. Once they answer in chat, record it right away.
3. Need an answer: yepgo wait. Need the human's hands: yepgo assign --for. Then stop.
4. If a command says the task is no longer yours, stop at once.
`;
const die = (m: string): never => { console.error(m); process.exit(1); };
const git = (...a: string[]) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

async function call<T>(p: string, body?: unknown): Promise<T> {
  const raw = Buffer.isBuffer(body);
  let r: Response;
  try {
    r = await fetch(URL_ + p, body === undefined ? {} : { method: 'POST', headers: { 'x-board': '1', 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ? new Uint8Array(body as Buffer) : JSON.stringify(body) });
  } catch { return die('The board is not responding. Ask the human to start it.'); }
  const j: any = await r.json();
  return r.ok ? j : die(j.error);
}
const line = (c: Card) => `#${c.id} [${STATUS_NAME[c.status]}${c.executor === 'me' ? ', human task' : ''}] ${c.title}`;
function print(c: CardFull) {
  console.log(line(c));
  if (c.body) console.log(`\n${c.body}`);
  if (c.options.length) console.log('\nOptions:\n' + c.options.map((o) => `${o.key === c.chosen ? '→' : ' '} ${o.key}: ${o.text}`).join('\n'));
  if (c.chosen) console.log(`\nThe human chose: ${c.chosen}`);
  for (const [title, l] of [['Images', c.images.filter((i) => i.kind === 'image')], ['Videos', c.images.filter((i) => i.kind === 'video')], ['Files', c.images.filter((i) => i.kind === 'file')]] as const)
    if (l.length) console.log(`\n${title}:\n` + l.map((i) => `  ${i.name}: ${URL_}/api/images/${i.id}`).join('\n'));
  if (c.helpers.length) console.log('\nTasks for the human:\n' + c.helpers.map((h) => '  ' + line(h)).join('\n'));
  if (c.notes.length) console.log('\nHistory:\n' + c.notes.map((n) => `  ${n.author === 'me' ? 'Human' : 'AI'}${n.kind === 'event' ? ' ' : ': '}${n.text}`).join('\n'));
}

const { values: v, positionals } = parseArgs({ allowPositionals: true, options: {
  project: { type: 'string' }, text: { type: 'string' }, option: { type: 'string', multiple: true }, image: { type: 'string', multiple: true }, file: { type: 'string', multiple: true },
  for: { type: 'string' }, status: { type: 'string' }, name: { type: 'string' }, version: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
const [cmd, arg, choice] = positionals;
const here = import.meta.dirname; // ~/.yepgo/app when installed
if (v.version) { try { console.log(JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version ?? 'dev'); } catch { console.log('dev'); } process.exit(0); }
if (!cmd || v.help || cmd === 'help') { console.log(HELP); process.exit(0); }

const text = v.text === '-' ? fs.readFileSync(0, 'utf8') : v.text ?? '';
const num = (s: string | undefined): number => { const n = Number(String(s ?? '').replace('#', '')); return Number.isInteger(n) && n > 0 ? n : die('A card number is required'); };
const options = (v.option ?? []).map((o, i) => { const m = o.match(/^\s*([^\s:]{1,12})\s*:\s*([\s\S]+)$/); return m ? { key: m[1], text: m[2] } : { key: 'ABCDEF'[i] ?? String(i + 1), text: o }; });
const images = [...(v.image ?? []), ...(v.file ?? [])].map((f) => ({ name: path.basename(f), data: fs.existsSync(f) ? fs.readFileSync(f) : die(`No such file: ${f}`) }));
const attach = async (id: number) => { for (const i of images) await call(`/api/ai/${id}/image?name=${encodeURIComponent(i.name)}`, i.data); };

/** The worktree identifies who holds the task. */
const session = process.env.CLAUDE_CODE_SESSION_ID || undefined;
const worker = git('rev-parse', '--show-toplevel') || process.cwd();
const getProjects = async () => (await call<{ projects: Project[] }>('/api/state')).projects;
// A git worktree shares the .git folder of the main project, even when it lives elsewhere.
const common = () => git('rev-parse', '--path-format=absolute', '--git-common-dir');
function projectHere(projects: Project[]): Project | undefined {
  const dirs = [process.cwd(), common()].filter(Boolean);
  return projects.filter((p) => dirs.some((d) => d === p.path || d.startsWith(p.path + '/'))).sort((a, b) => b.path.length - a.path.length)[0];
}
async function project(): Promise<string> {
  const projects = await getProjects(), ids = projects.map((p) => p.id).join(', ');
  if (v.project) return projects.some((p) => p.id === v.project) ? v.project : die(`No such project. Available: ${ids}`);
  return projectHere(projects)?.id ?? die(`This folder does not belong to any project on the board. If the human wants it there, run yepgo init.${ids ? ` For another project, add --project: ${ids}` : ''}`);
}
async function init() {
  const known = projectHere(await getProjects());
  if (known) return console.log(`This folder is already on the board: ${known.name} (${known.path})`);
  const c = common(), dir = path.basename(c) === '.git' ? path.dirname(c) : git('rev-parse', '--show-toplevel') || process.cwd();
  if (dir === '/' || dir === fs.realpathSync(os.homedir())) die('This is not a project folder. Go to the folder of your project and run yepgo init there.');
  const p = await call<Project>('/api/projects', { name: v.name ?? path.basename(dir), path: dir });
  console.log(`Added to the board: ${p.name} (${p.path})\n${URL_.replace('127.0.0.1', 'localhost')}`);
}
/** The installer is downloaded to a file first, so a broken connection never runs half of it. */
function update() {
  const from = process.env.YEPGO_FROM ?? 'https://github.com/danielzagumennyi/yepgo/releases/latest/download', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yepgo-')), sh = path.join(tmp, 'get.sh');
  try {
    if (spawnSync('curl', ['-fsSL', `${from}/get.sh`, '-o', sh], { stdio: 'inherit' }).status !== 0) die('Could not download the update. Check the connection and try again.');
    process.exitCode = spawnSync('bash', [sh], { stdio: 'inherit' }).status ?? 1;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

switch (cmd) {
  case 'init': await init(); break;
  case 'update': update(); break;
  case 'uninstall': process.exitCode = spawnSync('bash', [path.join(here, 'uninstall.sh')], { stdio: 'inherit' }).status ?? 1; break;
  case 'next': {
    const c = await call<CardFull | null>('/api/ai/next', { project: await project(), worker, session, id: arg ? num(arg) : undefined });
    if (c) print(c); else console.log('No approved tasks. Do not invent work: suggest it with yepgo ask.');
    break;
  }
  case 'list': {
    const p = await project(), { cards } = await call<{ cards: Card[] }>('/api/state');
    if (v.status && !(v.status in STATUS_NAME)) die(`Statuses: ${Object.keys(STATUS_NAME).join(', ')}`);
    const l = cards.filter((c) => c.project === p && (v.status ? c.status === (v.status as Status) : !['done', 'archived'].includes(c.status)));
    console.log(l.map(line).join('\n') || 'Empty');
    break;
  }
  case 'show': print(await call<CardFull>(`/api/cards/${num(arg)}`)); break;
  case 'ask': {
    const c = await call<Card>('/api/ai/ask', { project: await project(), title: arg, body: text, options });
    await attach(c.id); console.log(line(c)); break;
  }
  case 'assign': {
    const c = await call<Card>('/api/ai/assign', { project: await project(), title: arg, body: text, worker, session, forCard: v.for ? num(v.for) : null });
    await attach(c.id); console.log(line(c)); break;
  }
  case 'wait': { const c = await call<Card>(`/api/ai/${num(arg)}/wait`, { worker, session, text, options }); await attach(c.id); console.log(line(c)); break; }
  case 'agreed': print(await call<CardFull>(`/api/ai/${num(arg)}/agreed`, { worker, session, chosen: choice, text })); break;
  case 'done': { const c = await call<Card>(`/api/ai/${num(arg)}/done`, { worker, session, text }); await attach(c.id); console.log(line(c)); break; }
  case 'release': console.log(line(await call<Card>(`/api/ai/${num(arg)}/release`, { worker, session, text }))); break;
  case 'comment': await call(`/api/ai/${num(arg)}/comment`, { text }); console.log('Saved'); break;
  case 'image': case 'file': if (!images.length) die('--file is required'); await attach(num(arg)); console.log('Attached'); break;
  default: die(`No command “${cmd}”.\n\n${HELP}`);
}
