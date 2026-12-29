import { useEffect, useMemo, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, KeyboardSensor, closestCorners, pointerWithin, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AI_COLUMNS, MY_COLUMNS, STATUS_NAME, type Card, type Executor, type Status } from '../../shared/types.ts';
import { openClaude, type State } from './api.ts';
import { Icon } from './Icon.tsx';

const EMPTY: Partial<Record<Status, string>> = {
  waiting: 'Nothing needs your decision', approved: 'Tasks the AI may take will appear here', todo: 'You have no tasks',
  doing: 'Nobody is working right now', review: 'Nothing to review', done: 'Empty so far',
};
/** Under the pointer look for a card first, then a column. The keyboard has no pointer, so use the closest. */
const underPointer: CollisionDetection = (a) => {
  const hits = pointerWithin(a);
  if (!hits.length) return a.pointerCoordinates ? [] : closestCorners(a);
  const cards = hits.filter((h) => typeof h.id === 'number');
  return cards.length ? cards : hits;
};
export function CardFace({ card, project, lifted, on }: { card: Card; project?: string; lifted?: boolean; on?: boolean }) {
  return <div className={`rounded-lg bg-card p-3 text-left border ${on ? 'border-act ring-1 ring-act' : 'border-line'} ${lifted ? 'shadow-xl rotate-1' : ''}`}>
    <div className="flex gap-2">
      {on != null && <input type="checkbox" checked={on} readOnly tabIndex={-1} aria-hidden className="mt-0.5 pointer-events-none" />}
      <div className="min-w-0 font-semibold leading-snug break-words">{card.title}</div>
    </div>
    <div className="mt-1.5 flex flex-wrap gap-x-3 text-[13px] text-soft">
      <span className="tabular-nums">#{card.id}</span>
      {project && <span>{project}</span>}
      {card.status === 'waiting' && card.options.length > 0 && <span className="text-mineink font-semibold">{card.options.length} options</span>}
      {card.executor === 'me' && card.createdBy === 'ai' && <span className="text-mineink font-semibold">From AI</span>}
      {card.executor === 'me' && card.forCard && <span>needed by #{card.forCard}</span>}
      {card.chosen && <span>Option {card.chosen}</span>}
    </div>
  </div>;
}
interface Pick { picked: number[] | null; pick: (id: number) => void }
function Item({ card, project, open, mac, fail, picked, pick }: Pick & { fail: (m: string) => void; card: Card; project?: string; open: () => void; mac: boolean }) {
  const s = useSortable({ id: card.id, disabled: !!picked }), on = picked ? picked.includes(card.id) : undefined;
  return <li ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition, opacity: s.isDragging ? 0.35 : 1 }}>
    <div {...s.attributes} {...s.listeners} role="button" aria-disabled={false} aria-pressed={on} onClick={(e) => { if (picked || e.metaKey || e.ctrlKey || e.shiftKey) pick(card.id); else open(); }}
      onKeyDown={(e) => { if (picked) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(card.id); } } else if (e.key === 'Enter') { e.preventDefault(); open(); } else (s.listeners as any)?.onKeyDown?.(e); }}
      className="rounded-lg cursor-pointer hover:brightness-[.98] dark:hover:brightness-110"><CardFace card={card} project={project} on={on} /></div>
    {mac && !picked && card.status === 'approved' && <button className="btn w-full mt-1" onClick={() => openClaude(card.id, fail)}><Icon name="open" />Open in Claude</button>}
  </li>;
}
function Column({ status, cards, names, open, active, all, more, mac, fail, picked, pick }: Pick & { fail: (m: string) => void; mac: boolean; status: Status; cards: Card[]; names: Map<string, string> | null; open: (id: number) => void; active: boolean; all: number; more: () => void }) {
  const d = useDroppable({ id: status });
  const hot = status === 'waiting' || status === 'review';
  return <section ref={d.setNodeRef} aria-label={STATUS_NAME[status]} className={`${active ? 'flex' : 'hidden'} md:flex min-h-0 flex-1 md:min-w-[230px] flex-col rounded-xl bg-panel ${d.isOver ? 'ring-2 ring-act' : ''}`}>
    <h2 className="hidden md:flex items-center gap-2 px-3 pt-3 pb-1 font-bold">
      <Icon status={status} className={hot && all ? 'text-mineink' : 'text-soft'} />{STATUS_NAME[status]}<span className={`tabular-nums font-semibold ${hot && all ? 'text-mineink' : 'text-soft'}`}>{all}</span>
    </h2>
    <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
      <ul className="flex-1 min-h-24 overflow-y-auto p-2 space-y-2">
        {cards.map((c) => <Item key={c.id} card={c} project={names?.get(c.project)} open={() => open(c.id)} mac={mac} fail={fail} picked={picked} pick={pick} />)}
        {!cards.length && <li className="px-2 py-3 text-soft">{EMPTY[status]}</li>}
        {all > cards.length && <li><button className="btn btn-bare w-full" onClick={more}>Show {all - cards.length} more</button></li>}
      </ul>
    </SortableContext>
  </section>;
}
export function Board({ state, executor, project, open, move, query, fail, picked, pick }: Pick & { fail: (m: string) => void; state: State; executor: Executor; project: string | null; query: string; open: (id: number) => void; move: (id: number, status: Status, after: number | null) => void }) {
  const columns = executor === 'ai' ? AI_COLUMNS : MY_COLUMNS;
  const [tab, setTab] = useState<Status>(columns[0]);
  const [drag, setDrag] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string, number[]> | null>(null);
  const [allDone, setAllDone] = useState(false);
  useEffect(() => setTab(columns[0]), [executor]);
  const byId = useMemo(() => new Map(state.cards.map((c) => [c.id, c])), [state]);
  const base = useMemo(() => {
    const q = query.trim().toLowerCase(), out: Record<string, number[]> = {};
    for (const s of columns) out[s] = [];
    for (const c of state.cards)
      if (c.executor === executor && (!project || c.project === project) && out[c.status] && (!q || `#${c.id} ${c.title} ${c.body}`.toLowerCase().includes(q))) out[c.status].push(c.id);
    return out;
  }, [state, executor, project, query]);
  const lists = draft ?? base;
  const names = project ? null : new Map(state.projects.map((p) => [p.id, p.name]));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const phone = !matchMedia('(min-width:768px)').matches;
  const where = (id: unknown, l: Record<string, number[]>) => (typeof id === 'string' ? id : columns.find((s) => l[s].includes(id as number)));
  const over = (e: DragOverEvent) => {
    if (!e.over) return;
    const l = draft ?? base, id = e.active.id as number, from = where(id, l), to = where(e.over.id, l);
    if (!from || !to || from === to) return;
    const at = typeof e.over.id === 'string' ? l[to].length : l[to].indexOf(e.over.id as number);
    setDraft({ ...l, [from]: l[from].filter((x) => x !== id), [to]: [...l[to].slice(0, at), id, ...l[to].slice(at)] });
  };
  const end = (e: DragEndEvent) => {
    const l = { ...(draft ?? base) }, id = e.active.id as number, to = where(id, l);
    setDrag(null); setDraft(null);
    if (!to || !e.over) return;
    if (typeof e.over.id === 'number' && l[to].includes(e.over.id)) l[to] = arrayMove(l[to], l[to].indexOf(id), l[to].indexOf(e.over.id));
    const at = l[to].indexOf(id);
    if (byId.get(id)?.status === to && base[to].indexOf(id) === at) return;
    move(id, to as Status, at > 0 ? l[to][at - 1] : null);
  };
  return <DndContext sensors={phone ? [] : sensors} collisionDetection={underPointer} onDragStart={(e) => { setDrag(e.active.id as number); setDraft(base); }}
    onDragOver={over} onDragEnd={end} onDragCancel={() => { setDrag(null); setDraft(null); }}>
    <div role="tablist" aria-label="Columns" className="md:hidden flex gap-1 overflow-x-auto px-3 pb-2">
      {columns.map((s) => <button key={s} role="tab" aria-selected={tab === s} onClick={() => setTab(s)}
        className={`shrink-0 min-h-11 px-3 rounded-lg font-semibold ${tab === s ? 'bg-act text-actink' : 'text-soft'}`}>{STATUS_NAME[s]} <span className="tabular-nums">{base[s].length}</span></button>)}
    </div>
    <main className="flex-1 min-h-0 flex gap-3 px-3 pb-3 md:overflow-x-auto">
      {columns.map((s) => <Column picked={picked} pick={pick} fail={fail} mac={state.mac} key={s} status={s} active={tab === s} open={open} names={names} all={lists[s].length} more={() => setAllDone(true)}
        cards={(s === 'done' && !allDone ? lists[s].slice(0, 30) : lists[s]).flatMap((i) => byId.get(i) ?? [])} />)}
    </main>
    <DragOverlay>{drag != null && byId.get(drag) && <CardFace card={byId.get(drag)!} lifted />}</DragOverlay>
  </DndContext>;
}
