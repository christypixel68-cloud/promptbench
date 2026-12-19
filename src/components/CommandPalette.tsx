import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Search } from 'lucide-react';
import { t } from '../i18n';
import type { Locale } from '../types';

export interface PaletteAction {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  locale: Locale;
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  locale,
  open,
  actions,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => (filtered.length ? (c + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => (filtered.length ? (c - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[cursor]) {
        e.preventDefault();
        filtered[cursor].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, cursor, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-[14vh] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border pb-border pb-panel shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b pb-border">
          <Search className="w-4 h-4 pb-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(locale, 'palettePlaceholder')}
            className="flex-1 bg-transparent text-sm pb-text focus:outline-none placeholder:text-zinc-500"
          />
          <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono pb-surface pb-muted border pb-border">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs pb-muted">{t(locale, 'paletteEmpty')}</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs transition cursor-pointer ${
                  idx === cursor
                    ? 'bg-indigo-500/15 text-indigo-400 font-medium'
                    : 'pb-text-soft hover:bg-indigo-500/5'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded pb-surface pb-muted shrink-0">
                    {item.group}
                  </span>
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.shortcut && (
                    <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono pb-surface pb-muted border pb-border">
                      {item.shortcut}
                    </kbd>
                  )}
                  {idx === cursor && <CornerDownLeft className="w-3 h-3 text-indigo-400" />}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t pb-border pb-surface flex items-center justify-between text-[10px] pb-muted">
          <span className="flex items-center gap-1">
            <Command className="w-3 h-3" /> {t(locale, 'paletteFooterTitle')}
          </span>
          <span>{t(locale, 'paletteFooterNav')}</span>
        </div>
      </div>
    </div>
  );
};
