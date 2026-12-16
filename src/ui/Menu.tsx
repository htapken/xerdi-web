import { Check, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Pt } from '../render/geometry';

export interface MenuItem { label?: string; keys?: string; run?: () => void; disabled?: boolean; checked?: boolean; items?: MenuItem[] }
export const SEP: MenuItem = {};

export function MenuList({ items, at, onClose, label, sub }: { items: MenuItem[]; at?: Pt; onClose: (all?: boolean) => void; label?: string; sub?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [open, setOpen] = useState<number>(), [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    if (at) setPos({ x: Math.max(4, Math.min(at.x, innerWidth - r.width - 8)), y: Math.max(4, Math.min(at.y, innerHeight - r.height - 8)) });
    else if (sub && r.right > innerWidth) ref.current!.classList.add('flip');
    ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }, [at, sub]);
  const key = (e: React.KeyboardEvent) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>(':scope > .row > button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key === 'Home') all[0]?.focus();
    else if (e.key === 'End') all.at(-1)?.focus();
    else if (e.key === 'ArrowRight' && all[i]?.getAttribute('aria-haspopup')) all[i].click();
    else if ((e.key === 'ArrowLeft' && sub) || e.key === 'Escape') onClose(e.key === 'Escape' && !sub);
    else if (e.key === 'Tab') { onClose(true); return; } else return;
    e.preventDefault(); e.stopPropagation();
  };
  return <div ref={ref} role="menu" aria-label={label} className={`menu${at ? ' fixed' : ''}${sub ? ' sub' : ''}`} style={pos ? { left: pos.x, top: pos.y } : undefined} onKeyDown={key}>
    {items.map((m, i) => (m.label === undefined ? <hr key={i} /> : <div key={i} className="row" onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(m.items ? i : undefined)}>
      <button type="button" role={m.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.checked} aria-haspopup={m.items ? 'menu' : undefined} disabled={m.disabled}
        onClick={() => { if (m.items) setOpen(i); else { onClose(true); m.run?.(); } }}>
        <span className="mark">{m.checked && <Check size={14} />}</span><span className="text">{m.label}</span>{m.keys && <kbd>{m.keys}</kbd>}{m.items && <ChevronRight size={14} />}
      </button>
      {m.items && open === i && <MenuList items={m.items} sub label={m.label} onClose={(all) => { setOpen(undefined); if (all) onClose(true); else (ref.current?.querySelectorAll<HTMLElement>(':scope > .row > button')[items.slice(0, i).filter((x) => x.label !== undefined).length])?.focus(); }} />}
    </div>))}
  </div>;
}

export function MenuBar({ menus }: { menus: { label: string; items: () => MenuItem[] }[] }) {
  const [open, setOpen] = useState<number>(), ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open === undefined) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(undefined); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  const focus = (i: number) => ref.current?.querySelectorAll<HTMLElement>('.top > button')[i]?.focus();
  return <nav ref={ref} className="menubar" role="menubar" onKeyDown={(e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d && open !== undefined) { const n = (open + d + menus.length) % menus.length; setOpen(n); e.preventDefault(); }
  }}>
    {menus.map((m, i) => <div key={i} className="top">
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === i} onClick={() => setOpen(open === i ? undefined : i)} onPointerEnter={() => open !== undefined && setOpen(i)}>{m.label}</button>
      {open === i && <MenuList key={i} items={m.items()} label={m.label} onClose={() => { setOpen(undefined); focus(i); }} />}
    </div>)}
  </nav>;
}

export function ContextMenu({ at, items, onClose }: { at: Pt; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('pointerdown', off, true);
    return () => window.removeEventListener('pointerdown', off, true);
  }, [onClose]);
  return <div ref={ref}><MenuList at={at} items={items} onClose={onClose} /></div>;
}
