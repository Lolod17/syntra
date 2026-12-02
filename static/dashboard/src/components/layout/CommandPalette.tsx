import { ArrowRight, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../app/router';
import type { Snapshot } from '../../domain/types';
import { cx } from '../../lib/format';
import { SeverityBadge, SourceIcon } from '../ui/badges';
import { NAV } from './nav';

interface Item { id: string; group: string; label: string; hint?: string; to: string; icon: React.ReactNode }

export function CommandPalette({ open, onClose, snapshot }: { open: boolean; onClose: () => void; snapshot: Snapshot }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); setQ(''); setIndex(0); setTimeout(() => input.current?.focus(), 0); }
    if (!open && d.open) d.close();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...NAV.map(({ to, label, Icon }) => ({ id: to, group: 'Navigate', label, to, icon: <Icon size={14} aria-hidden /> })),
      ...snapshot.drifts.map((d) => ({ id: d.id, group: 'Drifts', label: d.title, hint: d.key, to: `/drifts/${d.id}`, icon: <SeverityBadge severity={d.severity} compact /> })),
      ...snapshot.issues.map((i) => ({ id: i.key, group: 'Jira issues', label: i.summary, hint: i.key, to: `/graph?focus=${i.key}`, icon: <SourceIcon kind="jira" /> })),
      ...snapshot.pages.map((p) => ({ id: p.id, group: 'Confluence pages', label: p.title, hint: p.space, to: `/graph?focus=page:${p.id}`, icon: <SourceIcon kind="confluence" /> })),
    ];
    const term = q.trim().toLowerCase();
    if (!term) return all.slice(0, 14);
    return all.filter((i) => `${i.label} ${i.hint ?? ''}`.toLowerCase().includes(term)).slice(0, 30);
  }, [q, snapshot]);

  const go = (item?: Item) => { if (!item) return; navigate(item.to); onClose(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    if (e.key === 'Enter') { e.preventDefault(); go(items[index]); }
  };

  let lastGroup = '';
  return (
    <dialog ref={ref} className="palette" aria-label="Command palette" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="palette__input">
        <Search size={15} aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setIndex(0); }}
          onKeyDown={onKeyDown}
          placeholder="Search drifts, issues, pages…"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={items[index] ? `pal-${items[index].id}` : undefined}
        />
      </div>
      <ul id="palette-list" className="palette__list" role="listbox">
        {items.length === 0 && <li className="palette__empty">No matches for “{q}”.</li>}
        {items.map((item, i) => {
          const header = item.group !== lastGroup ? (lastGroup = item.group) : null;
          return (
            <li key={item.group + item.id} role="presentation">
              {header && <div className="palette__group" role="presentation">{header}</div>}
              <div
                id={`pal-${item.id}`}
                role="option"
                aria-selected={i === index}
                className={cx('palette__item', i === index && 'is-active')}
                onMouseEnter={() => setIndex(i)}
                onClick={() => go(item)}
              >
                <span className="palette__icon">{item.icon}</span>
                <span className="palette__label">{item.label}</span>
                {item.hint && <span className="palette__hint">{item.hint}</span>}
                <ArrowRight size={13} className="palette__go" aria-hidden />
              </div>
            </li>
          );
        })}
      </ul>
    </dialog>
  );
}
