import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { AI_COLUMNS, MY_COLUMNS, STATUS_NAME, type Agent, type Card, type CardFull, type Executor, type FileKind, type Image, type Note, type Option, type Project, type Status } from '../shared/types.ts';

export class Refused extends Error {
  status: 400 | 404 | 409 | 413;
  constructor(message: string, status: 400 | 404 | 409 | 413 = 409) { super(message); this.status = status; }
}

const now = () => new Date().toISOString();
const text = (v: unknown, max = 100_000) => String(v ?? '').trim().slice(0, max);

export function cleanOptions(v: unknown): Option[] {
  if (!Array.isArray(v)) return [];
  const out: Option[] = [];
  for (const o of v) {
    const key = text(o?.key, 12), t = text(o?.text, 4000);
    if (!key || !t) continue;
    if (out.some((x) => x.key === key)) throw new Refused(`Option “${key}” is listed twice`, 400);
    out.push({ key, text: t });
  }
  return out;
}

const MAX_IMAGE = 20 * 1024 ** 2, MAX_FILE = 1024 ** 3;
const kindByExt = (file: string): FileKind => /\.(mp4|mov|webm)$/.test(file) ? 'video' : file.endsWith('.bin') ? 'file' : 'image';
/** Detects the file type from its first bytes: names and declared types are not trusted. Anything unknown is stored as .bin and never opens inside the board. */
function kindOf(h: Buffer): { ext: string; kind: FileKind } {
  const at = (a: number, b: number) => h.toString('latin1', a, b), image = (ext: string) => ({ ext, kind: 'image' as const }), video = (ext: string) => ({ ext, kind: 'video' as const }), other = { ext: 'bin', kind: 'file' as const };
  if (h.length < 12) return other;
  if (h.readUInt32BE(0) === 0x89504e47) return image('png');
  if (h[0] === 0xff && h[1] === 0xd8) return image('jpg');
  if (at(0, 4) === 'GIF8') return image('gif');
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return image('webp');
  if (h.readUInt32BE(0) === 0x1a45dfa3 && at(0, 64).includes('webm')) return video('webm');
  if (['moov', 'mdat', 'wide'].includes(at(4, 8))) return video('mov');
  // HEIC and AVIF share the MP4 container but are images, and not every browser can show them.
  if (at(4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avi)/.test(at(8, 12))) return video(at(8, 10) === 'qt' ? 'mov' : 'mp4');
  return other;
}

export class Store {
  db: DatabaseSync;
  dir: string;
  onChange: () => void = () => {};

  constructor(dir: string) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'images'), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(path.join(dir, 'images'))) if (f.endsWith('.part')) fs.rmSync(path.join(dir, 'images', f)); // uploads cut short by a restart
    this.db = new DatabaseSync(path.join(dir, 'nodboard.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS cards(
        id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL REFERENCES projects(id),
        title TEXT NOT NULL, body TEXT NOT NULL, executor TEXT NOT NULL, status TEXT NOT NULL,
        options TEXT NOT NULL DEFAULT '[]', chosen TEXT, created_by TEXT NOT NULL,
        for_card INTEGER REFERENCES cards(id), worker TEXT, pos REAL NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS cards_status ON cards(status, pos);
      CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL REFERENCES cards(id),
        author TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS images(id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL REFERENCES cards(id),
        name TEXT NOT NULL, file TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // Databases from the first version: add missing columns, keep the cards.
    const have = new Set((this.db.prepare('PRAGMA table_info(cards)').all() as any[]).map((c) => c.name));
    for (const c of ['session', 'last_folder']) if (!have.has(c)) this.db.exec(`ALTER TABLE cards ADD COLUMN ${c} TEXT`);
  }

  /** All or nothing: a failure midway never leaves a card half changed. */
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      this.onChange();
      return r;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ---------- reads
  private row(r: any): Card {
    const folder = r.last_folder && fs.existsSync(r.last_folder) ? r.last_folder : (this.db.prepare('SELECT path FROM projects WHERE id=?').get(r.project) as any).path;
    return {
      folder,
      id: r.id, project: r.project, title: r.title, body: r.body, executor: r.executor, status: r.status,
      options: JSON.parse(r.options), chosen: r.chosen, createdBy: r.created_by, forCard: r.for_card,
      worker: r.worker, pos: r.pos, createdAt: r.created_at, updatedAt: r.updated_at,
    };
  }
  projects(): Project[] { return this.db.prepare('SELECT id,name,path FROM projects ORDER BY rowid').all() as any; }
  project(id: string): Project {
    const p = this.db.prepare('SELECT id,name,path FROM projects WHERE id=?').get(id) as any;
    if (!p) throw new Refused(`No project “${id}”`, 404);
    return p;
  }
  cards(): Card[] { return this.db.prepare('SELECT * FROM cards ORDER BY pos, id').all().map((r) => this.row(r)); }
  card(id: number): Card {
    const r = Number.isInteger(id) ? this.db.prepare('SELECT * FROM cards WHERE id=?').get(id) : null;
    if (!r) throw new Refused(`No card #${id}`, 404);
    return this.row(r);
  }
  full(id: number): CardFull {
    const notes = this.db.prepare('SELECT id, card_id cardId, author, kind, text, created_at createdAt FROM notes WHERE card_id=? ORDER BY id').all(id) as any as Note[];
    const images = (this.db.prepare('SELECT id, card_id cardId, name, file FROM images WHERE card_id=? ORDER BY id').all(id) as any[]).map(({ file, ...i }) => ({ ...i, kind: kindByExt(file), size: fs.statSync(path.join(this.dir, 'images', file), { throwIfNoEntry: false })?.size ?? 0 })) as Image[];
    const helpers = this.db.prepare('SELECT * FROM cards WHERE for_card=? ORDER BY id').all(id).map((r) => this.row(r));
    return { ...this.card(id), notes, images, helpers };
  }

  // ---------- shared pieces
  note(cardId: number, author: Executor, kind: Note['kind'], t: string) {
    this.db.prepare('INSERT INTO notes(card_id,author,kind,text,created_at) VALUES(?,?,?,?,?)').run(cardId, author, kind, t, now());
    this.db.prepare('UPDATE cards SET updated_at=? WHERE id=?').run(now(), cardId);
  }
  private edge(status: Status, side: 'top' | 'bottom'): number {
    const r = this.db.prepare(`SELECT ${side === 'top' ? 'MIN' : 'MAX'}(pos) p FROM cards WHERE status=?`).get(status) as any;
    return r.p == null ? 0 : side === 'top' ? r.p - 1024 : r.p + 1024;
  }
  private put(id: number, status: Status, side: 'top' | 'bottom', extra: { executor?: Executor; agent?: Agent } = {}) {
    const c = this.card(id);
    this.db.prepare('UPDATE cards SET status=?, pos=?, executor=?, worker=?, session=?, last_folder=COALESCE(?, last_folder), updated_at=? WHERE id=?')
      .run(status, this.edge(status, side), extra.executor ?? c.executor, extra.agent?.worker ?? null, extra.agent?.session ?? null, extra.agent?.worker ?? null, now(), id);
  }
  addProject(v: any): Project {
    const name = text(v.name, 80), dir = path.resolve(text(v.path, 1000).replace(/^~(?=\/|$)/, process.env.HOME ?? '~'));
    if (!name || !text(v.path)) throw new Refused('A project needs a name and a folder', 400);
    const id = text(v.id, 40) || name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
    if (!id) throw new Refused('The name needs letters or digits', 400);
    if (this.db.prepare('SELECT 1 FROM projects WHERE id=?').get(id)) throw new Refused('This project already exists', 400);
    this.db.prepare('INSERT INTO projects(id,name,path) VALUES(?,?,?)').run(id, name, dir);
    this.onChange();
    return this.project(id);
  }
  create(v: any, by: Executor, status: Status, executor: Executor, forCard: number | null = null): Card {
    const title = text(v.title, 300);
    if (!title) throw new Refused('A title is required', 400);
    this.project(v.project);
    const t = now();
    const r = this.db.prepare(`INSERT INTO cards(project,title,body,executor,status,options,created_by,for_card,pos,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(v.project, title, text(v.body), executor, status, JSON.stringify(cleanOptions(v.options)),
      by, forCard, this.edge(status, 'bottom'), t, t);
    const id = Number(r.lastInsertRowid);
    this.note(id, by, 'event', `created the card in “${STATUS_NAME[status]}”`);
    return this.card(id);
  }

  // ---------- human actions
  userCreate(v: any) {
    const executor: Executor = v.executor === 'ai' ? 'ai' : 'me';
    if (cleanOptions(v.options).length) throw new Refused('Options are added by the AI', 400);
    return this.tx(() => this.create(v, 'me', executor === 'ai' ? 'approved' : 'todo', executor));
  }
  userEdit(id: number, v: any) {
    return this.tx(() => {
      const c = this.card(id), title = text(v.title ?? c.title, 300);
      if (!title) throw new Refused('A title is required', 400);
      this.db.prepare('UPDATE cards SET title=?, body=? WHERE id=?').run(title, text(v.body ?? c.body), id);
      this.note(id, 'me', 'event', 'edited the description');
      return this.card(id);
    });
  }
  /** The key decision: this is the only way a card with a question reaches “Approved”. */
  userApprove(id: number, chosen: string | null, comment = '') {
    return this.tx(() => {
      const c = this.card(id);
      if (c.executor !== 'ai' || c.status !== 'waiting') throw new Refused('This card is no longer waiting for a decision');
      this.choose(c, chosen, comment);
      if (text(comment)) this.note(id, 'me', 'comment', text(comment));
      this.note(id, 'me', 'event', chosen ? `approved option ${chosen}` : 'approved');
      this.put(id, 'approved', 'bottom');
      return this.card(id);
    });
  }
  private choose(c: Card, chosen: string | null, comment = '') {
    if (!c.options.length) return;
    if (!chosen && !text(comment)) throw new Refused('Pick an option or write your own answer', 400);
    if (chosen && !c.options.some((o) => o.key === chosen)) throw new Refused(`There is no option “${chosen}”`, 400);
    this.db.prepare('UPDATE cards SET chosen=? WHERE id=?').run(chosen, c.id);
  }
  /** From “Review” back to the AI, with a remark. */
  userReturn(id: number, comment: string) {
    return this.tx(() => {
      const c = this.card(id);
      if (c.executor !== 'ai' || c.status !== 'review') throw new Refused('Only cards in “Review” can be sent back');
      if (!text(comment)) throw new Refused('Say what needs fixing', 400);
      this.note(id, 'me', 'comment', text(comment));
      this.note(id, 'me', 'event', 'sent it back for changes');
      this.put(id, 'approved', 'top');
      return this.card(id);
    });
  }
  /** Move by mouse or button. after: the card to place it under; null: top of the column. */
  userMove(id: number, status: Status, after: number | null | undefined) {
    return this.tx(() => {
      const c = this.card(id);
      const allowed = c.executor === 'ai' ? AI_COLUMNS : MY_COLUMNS;
      if (status !== 'archived' && !allowed.includes(status)) throw new Refused('This card cannot go to that column', 400);
      if (c.status === 'waiting' && status !== 'waiting' && status !== 'archived' && c.options.length && !c.chosen)
        throw new Refused('Pick an option first', 400);
      let pos = after === undefined ? this.edge(status, status === 'done' ? 'top' : 'bottom') : this.edge(status, 'top');
      if (after != null) {
        const a = this.card(after);
        if (a.status !== status) throw new Refused('The column has just changed, please try again');
        const next = this.db.prepare('SELECT pos FROM cards WHERE status=? AND pos>? AND id<>? ORDER BY pos LIMIT 1').get(status, a.pos, id) as any;
        pos = next ? (a.pos + next.pos) / 2 : a.pos + 1024;
      }
      this.db.prepare('UPDATE cards SET status=?, pos=?, worker=?, session=CASE WHEN status=? THEN session END, updated_at=? WHERE id=?')
        .run(status, pos, c.status === status ? c.worker : null, status, c.status === status ? c.updatedAt : now(), id);
      if (c.status !== status) {
        this.note(id, 'me', 'event', `${STATUS_NAME[c.status]} → ${STATUS_NAME[status]}`);
        if (c.executor === 'me' && status === 'done') this.resume(c);
      }
      return this.card(id);
    });
  }
  /** The human finished what the AI was waiting for: the AI card returns to “Approved”. */
  private resume(helper: Card) {
    if (!helper.forCard) return;
    const parent = this.card(helper.forCard);
    this.note(parent.id, 'me', 'event', `finished task #${helper.id} “${helper.title}”`);
    const open = this.db.prepare("SELECT 1 FROM cards WHERE for_card=? AND executor='me' AND status NOT IN ('done','archived')").get(parent.id);
    const question = parent.options.length > 0 && !parent.chosen;
    if (parent.executor === 'ai' && parent.status === 'waiting' && !open && !question) this.put(parent.id, 'approved', 'top');
  }
  userHand(id: number, to: Executor) {
    return this.tx(() => {
      const c = this.card(id);
      if (c.executor === to) return c;
      if (c.status === 'archived') throw new Refused('The card is archived');
      this.note(id, 'me', 'event', to === 'ai' ? 'handed it to the AI' : c.status === 'doing' ? 'took it over while the AI was working' : 'took it over');
      this.put(id, to === 'ai' ? 'approved' : 'todo', 'top', { executor: to });
      return this.card(id);
    });
  }
  userComment(id: number, t: string) {
    if (!text(t)) throw new Refused('The comment is empty', 400);
    return this.tx(() => { this.card(id); this.note(id, 'me', 'comment', text(t)); return this.full(id); });
  }

  // ---------- AI actions
  /** A task belongs to the same session or the same folder: a session may move to a worktree after nodboard next. */
  private mine(id: number, me: Agent): Card {
    const c = this.card(id);
    if (c.executor === 'me') throw new Refused(`#${id} is now handled by the human. Stop and leave its files alone.`);
    if (c.status !== 'doing') throw new Refused(`#${id} is in “${STATUS_NAME[c.status]}”, not in progress. Stop and take the task again with nodboard next.`);
    const { session } = this.db.prepare('SELECT session FROM cards WHERE id=?').get(id) as any;
    if (c.worker !== me.worker && !(session && session === me.session)) throw new Refused(`#${id} was taken by another agent (${c.worker ?? 'unknown'}). Stop.`);
    this.db.prepare('UPDATE cards SET worker=?, last_folder=? WHERE id=?').run(me.worker, me.worker, id);
    return c;
  }
  aiNext(project: string, me: Agent, id?: number): CardFull | null {
    this.project(project);
    const found = this.tx(() => {
      let c: Card | undefined;
      if (id != null) {
        c = this.card(id);
        if (c.project !== project) throw new Refused(`#${id} belongs to another project`);
        if (c.executor !== 'ai' || c.status !== 'approved') throw new Refused(`#${id} cannot be taken: ${c.executor === 'me' ? 'the human is doing it' : `it is in “${STATUS_NAME[c.status]}”`}`);
      } else {
        const r = this.db.prepare("SELECT * FROM cards WHERE project=? AND executor='ai' AND status='approved' ORDER BY pos,id LIMIT 1").get(project);
        c = r ? this.row(r) : undefined;
      }
      if (!c) return null;
      this.put(c.id, 'doing', 'bottom', { agent: me });
      this.note(c.id, 'ai', 'event', `started work (${me.worker})`);
      return c.id;
    });
    return found == null ? null : this.full(found);
  }
  /** The human decided in chat: the AI records it in their words and takes the card right away. Review and closing cannot be passed this way. */
  aiAgreed(id: number, me: Agent, chosen: string | null, words: string): CardFull {
    const said = text(words, 1000);
    if (!said) throw new Refused('Quote the answer from the chat word for word: --text "…"', 400);
    return this.tx(() => {
      const c = this.full(id);
      if (c.executor !== 'ai' || c.status !== 'waiting') throw new Refused(`#${id} is not waiting for a decision: ${c.executor === 'me' ? 'the human is doing it' : `it is in “${STATUS_NAME[c.status]}”`}`);
      if (c.helpers.some((h) => h.executor === 'me' && !['done', 'archived'].includes(h.status))) throw new Refused(`#${id} is waiting for a human task, not for a decision`);
      if (c.options.length && !chosen) throw new Refused(`Name an option: ${c.options.map((o) => o.key).join(', ')}`, 400);
      if (chosen && !c.options.some((o) => o.key === chosen)) throw new Refused(c.options.length ? `There is no option “${chosen}”. Available: ${c.options.map((o) => o.key).join(', ')}` : 'This card has no options, only --text is needed', 400);
      this.db.prepare('UPDATE cards SET chosen=? WHERE id=?').run(chosen, id);
      this.note(id, 'ai', 'event', chosen ? `recorded your choice from chat: option ${chosen}, “${said}”` : `recorded your approval from chat: “${said}”`);
      this.put(id, 'doing', 'bottom', { agent: me });
      this.note(id, 'ai', 'event', `started work (${me.worker})`);
      return this.full(id);
    });
  }
  aiAsk(v: any) { return this.tx(() => this.create(v, 'ai', 'waiting', 'ai')); }
  /** A question during work: the card moves to “Needs decision”. */
  aiWait(id: number, me: Agent, question: string, options: unknown) {
    if (!text(question)) throw new Refused('The question text is required', 400);
    return this.tx(() => {
      this.mine(id, me);
      this.db.prepare('UPDATE cards SET options=?, chosen=NULL WHERE id=?').run(JSON.stringify(cleanOptions(options)), id);
      this.note(id, 'ai', 'comment', text(question));
      this.note(id, 'ai', 'event', 'is waiting for an answer');
      this.put(id, 'waiting', 'bottom');
      return this.card(id);
    });
  }
  aiAssign(v: any, me: Agent) {
    return this.tx(() => {
      const parent = v.forCard != null ? this.mine(Number(v.forCard), me) : null;
      if (parent && parent.project !== v.project) throw new Refused('The card belongs to another project', 400);
      const c = this.create({ ...v, options: [] }, 'ai', 'todo', 'me', parent?.id ?? null);
      if (parent) {
        // The earlier choice stays in the history; the card now waits for a result, not a decision.
        this.db.prepare("UPDATE cards SET options='[]', chosen=NULL WHERE id=?").run(parent.id);
        this.note(parent.id, 'ai', 'event', `is waiting for task #${c.id} “${c.title}”`);
        this.put(parent.id, 'waiting', 'bottom');
      }
      return c;
    });
  }
  aiDone(id: number, me: Agent, report: string) {
    if (!text(report)) throw new Refused('A short report is required: what was done and how to check it', 400);
    return this.tx(() => {
      this.mine(id, me);
      this.note(id, 'ai', 'comment', text(report));
      this.note(id, 'ai', 'event', 'handed it in for review');
      this.put(id, 'review', 'bottom');
      return this.card(id);
    });
  }
  aiRelease(id: number, me: Agent, why: string) {
    return this.tx(() => {
      this.mine(id, me);
      if (text(why)) this.note(id, 'ai', 'comment', text(why));
      this.note(id, 'ai', 'event', 'gave up the task');
      this.put(id, 'approved', 'top');
      return this.card(id);
    });
  }
  aiComment(id: number, t: string) {
    if (!text(t)) throw new Refused('The comment is empty', 400);
    return this.tx(() => { this.card(id); this.note(id, 'ai', 'comment', text(t)); return this.card(id); });
  }

  // ---------- images, videos and other files
  /** The file is written to disk as it arrives: it can be large, so it is never held in memory whole. */
  async addFile(cardId: number, author: Executor, name: string, body: AsyncIterable<Uint8Array>) {
    this.card(cardId);
    const id = `${cardId}-${crypto.randomUUID()}`, part = path.join(this.dir, 'images', id + '.part');
    const out = await fs.promises.open(part, 'w', 0o600);
    let head = Buffer.alloc(0), size = 0, kind: ReturnType<typeof kindOf> | null = null, bad: Refused | null = null;
    try {
      for await (const chunk of body) {
        size += chunk.length;
        if (bad) continue; // keep reading so the page gets an answer, not a dropped connection
        if (!kind && head.length < 64) { head = Buffer.concat([head, chunk]); if (head.length >= 64) kind = kindOf(head); }
        if (kind?.kind === 'image' && size > MAX_IMAGE) bad = new Refused('The image is over 20 MB', 413);
        else if (size > MAX_FILE) bad = new Refused('The file is over 1 GB', 413);
        else await out.appendFile(chunk);
      }
      if (bad) throw bad;
      if (!size) throw new Refused('The file is empty', 400);
      kind ??= kindOf(head);
      await out.close();
      const file = `${id}.${kind.ext}`, title = text(path.basename(name), 200) || file, added = { image: 'added an image', video: 'added a video', file: `added the file “${title}”` }[kind.kind];
      return this.tx(() => {
        this.card(cardId);
        this.db.prepare('INSERT INTO images(card_id,name,file) VALUES(?,?,?)').run(cardId, title, file);
        this.note(cardId, author, 'event', added);
        fs.renameSync(part, path.join(this.dir, 'images', file));
        return this.full(cardId);
      });
    } finally { await out.close().catch(() => {}); fs.rmSync(part, { force: true }); }
  }
  /** Permanent: database backups do not contain the files themselves. */
  userDeleteFile(id: number) {
    const { file, kind } = this.imageFile(id);
    const card = this.tx(() => {
      const r = this.db.prepare('SELECT card_id, name FROM images WHERE id=?').get(id) as any;
      this.db.prepare('DELETE FROM images WHERE id=?').run(id);
      this.note(r.card_id, 'me', 'event', `deleted the ${{ image: 'image', video: 'video', file: 'file' }[kind]} “${r.name}”`);
      return this.full(r.card_id);
    });
    fs.rmSync(file, { force: true });
    return card;
  }
  imageFile(id: number): { file: string; name: string; kind: FileKind } {
    const r = this.db.prepare('SELECT file, name FROM images WHERE id=?').get(id) as any;
    if (!r) throw new Refused('No such file', 404);
    return { file: path.join(this.dir, 'images', r.file), name: r.name, kind: kindByExt(r.file) };
  }

  // ---------- settings and backups
  get(key: string): string | null { return (this.db.prepare('SELECT value FROM settings WHERE key=?').get(key) as any)?.value ?? null; }
  set(key: string, value: string | null) {
    if (value == null) this.db.prepare('DELETE FROM settings WHERE key=?').run(key);
    else this.db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
  }
  backup() {
    const dir = path.join(this.dir, 'backups'), file = path.join(dir, `nodboard-${now().slice(0, 10)}.db`);
    if (fs.existsSync(file)) return;
    this.db.prepare('VACUUM INTO ?').run(file);
    const old = fs.readdirSync(dir).filter((f) => /^nodboard-.*\.db$/.test(f)).sort().slice(0, -14);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
  }
}
