import { useEffect, useId, useRef, useState } from 'react';
import type { Status } from '../../shared/types.ts';
import { Icon, type IconName } from './Icon.tsx';

interface Choice { value: string; label: string; status?: Status }
/** Dropdown list. Focus stays on the button; the list lives in the top layer, so it shows above an open card too. */
export function Select({ label, value, options, onChange, disabled, className = '' }: { label: string; value: string; options: Choice[]; onChange: (value: string) => void; disabled?: boolean; className?: string }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false), [at, setAt] = useState(0);
  const chosen = options.find((o) => o.value === value);
  const hide = () => menu.current?.hidePopover();
  const take = (i: number) => { hide(); if (options[i] && options[i].value !== value) onChange(options[i].value); };
  const place = () => {
    const r = button.current!.getBoundingClientRect(), s = menu.current!.style, below = innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < Math.min(options.length * 44 + 14, 320) && above > below, right = r.left > innerWidth / 2;
    s.minWidth = `${r.width}px`; s.maxHeight = `${Math.min(up ? above : below, 420)}px`;
    s.top = up ? 'auto' : `${r.bottom + 4}px`; s.bottom = up ? `${innerHeight - r.top + 4}px` : 'auto';
    s.left = right ? 'auto' : `${r.left}px`; s.right = right ? `${innerWidth - r.right}px` : 'auto';
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!(e.target instanceof Node && menu.current?.contains(e.target))) hide(); };
    addEventListener('resize', away); addEventListener('scroll', away, true);
    return () => { removeEventListener('resize', away); removeEventListener('scroll', away, true); };
  }, [open]);
  useEffect(() => { if (open) menu.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [open, at]);
  const key = (e: React.KeyboardEvent) => {
    const last = options.length - 1, eat = () => { e.preventDefault(); e.stopPropagation(); };
    if (!open) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { eat(); menu.current!.showPopover(); } return; }
    if (e.key === 'Escape') { eat(); hide(); }
    else if (e.key === 'ArrowDown') { eat(); setAt(Math.min(at + 1, last)); }
    else if (e.key === 'ArrowUp') { eat(); setAt(Math.max(at - 1, 0)); }
    else if (e.key === 'Home') { eat(); setAt(0); }
    else if (e.key === 'End') { eat(); setAt(last); }
    else if (e.key === 'Enter' || e.key === ' ') { eat(); take(at); }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) { // type-ahead
      eat();
      const t = typed.current; t.text = e.timeStamp - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase(); t.at = e.timeStamp;
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(t.text)); if (i >= 0) setAt(i);
    }
  };
  return <div className={`min-w-0 ${className}`}>
    <button ref={button} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-activedescendant={open ? `${id}-${at}` : undefined}
      popoverTarget={id} disabled={disabled} onKeyDown={key} onBlur={hide} className="btn select w-full">
      {chosen?.status && <Icon status={chosen.status} className="text-soft" />}<span className="min-w-0 flex-1 truncate text-left">{chosen?.label}</span><Icon name="down" className="text-soft" /></button>
    <div ref={menu} id={id} popover="auto" role="listbox" aria-label={label} className="menu" onMouseDown={(e) => e.preventDefault()}
      onBeforeToggle={(e) => { if (e.newState === 'open') { place(); setAt(Math.max(options.findIndex((o) => o.value === value), 0)); } }} onToggle={(e) => setOpen(e.newState === 'open')}>
      {options.map((o, i) => <div key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} data-at={i === at || undefined} onMouseMove={() => { if (at !== i) setAt(i); }} onClick={() => take(i)}>
        {o.status && <Icon status={o.status} className="text-soft" />}<span className="min-w-0 flex-1 truncate">{o.label}</span>
        <Icon name="tick" className={`text-act ${o.value === value ? '' : 'invisible'}`} /></div>)}
    </div>
  </div>;
}
/** A switch in a settings row: label on the left, switch on the right. */
export function Switch({ on, change, children }: { on: boolean; change: (on: boolean) => void; children: React.ReactNode }) {
  return <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3">{children}<button type="button" role="switch" aria-checked={on} className="switch" onClick={() => change(!on)}><span /></button></label>;
}
/** A choice of two or three values. Plain radios inside, so arrow keys just work. */
export function Segmented<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: { value: T; label: string; icon: IconName }[]; onChange: (value: T) => void }) {
  return <div className="segmented">{options.map((o) => <label key={o.value}><input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} /><Icon name={o.icon} />{o.label}</label>)}</div>;
}
