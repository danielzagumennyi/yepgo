import type { InputHTMLAttributes } from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  AlertCircleIcon, Archive02Icon, ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowTurnBackwardIcon, Attachment01Icon, BubbleChatQuestionIcon, Cancel01Icon, CheckmarkCircle02Icon,
  CheckmarkSquare02Icon, CircleIcon, CloudUploadIcon, Copy01Icon, Delete02Icon, Download01Icon, File02Icon, FolderAddIcon, HourglassIcon, KanbanIcon,
  LinkSquare02Icon, PencilEdit02Icon, PlayCircleIcon, PlusSignIcon, Robot01Icon, Search01Icon, SentIcon, Settings01Icon, SmartPhone01Icon, ThumbsUpIcon,
  Tick02Icon, UserIcon, ViewIcon, WifiDisconnected01Icon,
} from '@hugeicons/core-free-icons';
import type { Status } from '../../shared/types.ts';

/** All board icons (Hugeicons). One action always uses the same icon. */
const ICONS = {
  add: PlusSignIcon, ai: Robot01Icon, alert: AlertCircleIcon, archive: Archive02Icon, ask: BubbleChatQuestionIcon, back: ArrowLeft01Icon, board: KanbanIcon,
  close: Cancel01Icon, copy: Copy01Icon, delete: Delete02Icon, doc: File02Icon, down: ArrowDown01Icon, edit: PencilEdit02Icon, download: Download01Icon, file: Attachment01Icon, folder: FolderAddIcon,
  me: UserIcon, more: ArrowRight01Icon, offline: WifiDisconnected01Icon, open: LinkSquare02Icon, phone: SmartPhone01Icon, return: ArrowTurnBackwardIcon,
  search: Search01Icon, select: CheckmarkSquare02Icon, send: SentIcon, settings: Settings01Icon, start: PlayCircleIcon, tick: Tick02Icon, upload: CloudUploadIcon,
} satisfies Record<string, IconSvgElement>;
export type IconName = keyof typeof ICONS;
const STATUS: Record<Status, IconSvgElement> = {
  waiting: HourglassIcon, approved: ThumbsUpIcon, todo: CircleIcon, doing: PlayCircleIcon, review: ViewIcon, done: CheckmarkCircle02Icon, archived: Archive02Icon,
};
/** Icons only support a label, so they are hidden from screen readers. A button without a label needs aria-label. */
export function Icon({ name, status, size = 16, className = '' }: { name?: IconName; status?: Status; size?: number; className?: string }) {
  return <HugeiconsIcon icon={status ? STATUS[status] : ICONS[name!]} size={size} strokeWidth={1.75} aria-hidden className={`shrink-0 ${className}`} />;
}
export function Search({ className = '', ...input }: InputHTMLAttributes<HTMLInputElement>) {
  return <div className={`relative ${className}`}><Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-soft" /><input type="search" className="!pl-8" {...input} /></div>;
}
