export type Executor = 'me' | 'ai';
export type Status = 'waiting' | 'approved' | 'todo' | 'doing' | 'review' | 'done' | 'archived';
export interface Option { key: string; text: string }
export interface Project { id: string; name: string; path: string }
export interface Card {
  id: number; project: string; title: string; body: string;
  executor: Executor; status: Status;
  options: Option[]; chosen: string | null;
  createdBy: Executor;
  /** The AI card that waits for the result of this task. */
  forCard: number | null;
  /** The worktree where the agent holds the task. */
  worker: string | null;
  /** Where to open Claude: the folder of the previous work if it still exists, otherwise the project folder. */
  folder: string;
  pos: number; createdAt: string; updatedAt: string;
}
export interface Note { id: number; cardId: number; author: Executor; kind: 'comment' | 'event'; text: string; createdAt: string }
/** file: any other file, which the board only stores and offers for download. */
export type FileKind = 'image' | 'video' | 'file';
export interface Image { id: number; cardId: number; name: string; kind: FileKind; size: number }
export const sizeText = (n: number) => { const [v, u] = n < 1024 ** 2 ? [n / 1024, 'KB'] : n < 1024 ** 3 ? [n / 1024 ** 2, 'MB'] : [n / 1024 ** 3, 'GB']; return `${v < 10 ? Math.max(0.1, Math.round(v * 10) / 10).toLocaleString('en') : Math.round(v)} ${u}`; };
export interface CardFull extends Card { notes: Note[]; images: Image[]; helpers: Card[] }
/** Who runs the command: the worktree and, if known, the Claude Code session. */
export interface Agent { worker: string; session?: string | null }
export const AI_COLUMNS: Status[] = ['waiting', 'approved', 'doing', 'review', 'done'];
export const MY_COLUMNS: Status[] = ['todo', 'doing', 'done'];
export const STATUS_NAME: Record<Status, string> = {
  waiting: 'Needs decision', approved: 'Approved', todo: 'To do', doing: 'In progress',
  review: 'Review', done: 'Done', archived: 'Archived',
};
