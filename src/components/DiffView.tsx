import React, { useMemo } from 'react';
import { computeDiff, diffStats } from '../engine/diff';

interface DiffViewProps {
  leftTitle: string;
  rightTitle: string;
  leftText: string;
  rightText: string;
  mode?: 'word' | 'line';
}

export const DiffView: React.FC<DiffViewProps> = ({
  leftTitle,
  rightTitle,
  leftText,
  rightText,
  mode = 'word',
}) => {
  const segments = useMemo(() => computeDiff(leftText, rightText, mode), [leftText, rightText, mode]);
  const stats = useMemo(() => diffStats(segments), [segments]);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-zinc-800 bg-zinc-900/70 text-xs">
        <div className="flex items-center gap-2 text-zinc-300 font-medium">
          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/25">
            {leftTitle}
          </span>
          <span className="text-zinc-500">→</span>
          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
            {rightTitle}
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="text-emerald-400">+{stats.added} chars</span>
          <span className="text-rose-400">-{stats.removed} chars</span>
        </div>
      </div>
      <div className="p-3.5 font-mono-code text-xs leading-relaxed whitespace-pre-wrap break-words max-h-80 overflow-y-auto">
        {segments.length === 0 ? (
          <span className="text-zinc-500 italic">No content to compare.</span>
        ) : (
          segments.map((seg, idx) => {
            if (seg.type === 'add') {
              return (
                <span
                  key={idx}
                  className="bg-emerald-500/20 text-emerald-200 rounded-xs px-0.5 border-b border-emerald-500/40"
                >
                  {seg.text}
                </span>
              );
            }
            if (seg.type === 'remove') {
              return (
                <span
                  key={idx}
                  className="bg-rose-500/20 text-rose-300 line-through decoration-rose-400/70 rounded-xs px-0.5"
                >
                  {seg.text}
                </span>
              );
            }
            return (
              <span key={idx} className="text-zinc-300">
                {seg.text}
              </span>
            );
          })
        )}
      </div>
    </div>
  );
};
