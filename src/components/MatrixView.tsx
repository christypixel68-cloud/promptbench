import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coins,
  GitCompare,
  Play,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import type { CellEvalResult, EvalSuite, VariantSummary } from '../types';
import { formatUsd } from '../engine/tokens';
import { DiffView } from './DiffView';

interface MatrixViewProps {
  suite: EvalSuite;
  results: CellEvalResult[];
  summaries: VariantSummary[];
  running: boolean;
  progress: { completed: number; total: number };
  onRun: () => void;
}

export const MatrixView: React.FC<MatrixViewProps> = ({
  suite,
  results,
  summaries,
  running,
  progress,
  onRun,
}) => {
  const [selectedCell, setSelectedCell] = useState<CellEvalResult | null>(null);
  const [showDiffInDrawer, setShowDiffInDrawer] = useState(false);

  const baselineSummary = summaries[0];
  const bestSummary = summaries.reduce<VariantSummary | null>(
    (best, cur) => (!best || cur.passRate > best.passRate || (cur.passRate === best.passRate && cur.avgScore > best.avgScore) ? cur : best),
    null
  );

  const baselineCellForDrawer = selectedCell
    ? results.find(
        (r) => r.testCaseId === selectedCell.testCaseId && r.variantId === suite.variants[0]?.id
      )
    : undefined;

  return (
    <div className="space-y-4">
      {/* Live Run Progress Bar */}
      {running && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs text-indigo-200">
            <span className="font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
              Evaluating prompt variants across test cases...
            </span>
            <span className="font-mono">
              {progress.completed} / {progress.total}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-zinc-900 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
              style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Variant Leaderboard Cards */}
      {summaries.length > 0 && results.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {summaries.map((s, idx) => {
            const delta =
              idx === 0 || !baselineSummary
                ? null
                : Math.round((s.passRate - baselineSummary.passRate) * 10) / 10;
            const isWinner = bestSummary?.variantId === s.variantId && s.passRate > 0;
            return (
              <div
                key={s.variantId}
                className={`rounded-xl border p-4 transition ${
                  isWinner
                    ? 'border-emerald-500/40 bg-emerald-500/[0.06]'
                    : 'border-zinc-800 bg-zinc-900/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{s.variantName}</span>
                      {isWinner && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          BEST
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      {s.passed}/{s.total} test cases passed
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-xl font-bold font-mono tabular-nums ${
                        s.passRate >= 80
                          ? 'text-emerald-400'
                          : s.passRate >= 50
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {s.passRate}%
                    </div>
                    {delta !== null && (
                      <div
                        className={`inline-flex items-center gap-0.5 text-[11px] font-mono ${
                          delta > 0
                            ? 'text-emerald-400'
                            : delta < 0
                            ? 'text-rose-400'
                            : 'text-zinc-500'
                        }`}
                      >
                        {delta > 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : delta < 0 ? (
                          <TrendingDown className="w-3 h-3" />
                        ) : null}
                        {delta > 0 ? `+${delta}%` : `${delta}%`} vs v1
                      </div>
                    )}
                  </div>
                </div>

                {/* Progress strip */}
                <div className="mt-3 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      s.passRate >= 80
                        ? 'bg-emerald-500'
                        : s.passRate >= 50
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                    style={{ width: `${s.passRate}%` }}
                  />
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-400 font-mono">
                  <span className="flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-indigo-400" />
                    Score {s.avgScore}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-zinc-500" />
                    {s.avgLatencyMs}ms
                  </span>
                  <span className="flex items-center gap-1">
                    <Coins className="w-3 h-3 text-amber-400" />
                    {formatUsd(s.totalCostUsd)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Evaluation Matrix Table */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse xl:table-fixed">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-900/80">
                <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wider text-zinc-400 w-44">
                  Test Case
                </th>
                {suite.variants.map((v) => (
                  <th
                    key={v.id}
                    className="py-3 px-3.5 text-xs font-semibold text-zinc-200 min-w-[210px] border-l border-zinc-800/80"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>{v.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-mono text-zinc-400 uppercase">
                        {v.tag}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {suite.testCases.map((tc) => (
                <tr key={tc.id} className="hover:bg-zinc-900/40 transition-colors">
                  <td className="py-3.5 px-4 align-top">
                    <div className="text-xs font-semibold text-zinc-100">{tc.name}</div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {tc.tags.map((t) => (
                        <span
                          key={t}
                          className="px-1.5 py-0.5 rounded bg-zinc-800/90 text-[10px] text-zinc-400"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                    <div className="mt-2 text-[11px] text-zinc-500 line-clamp-2 font-mono-code">
                      {Object.values(tc.variables)[0]}
                    </div>
                  </td>

                  {suite.variants.map((v) => {
                    const cell = results.find(
                      (r) => r.variantId === v.id && r.testCaseId === tc.id
                    );
                    if (!cell) {
                      return (
                        <td
                          key={v.id}
                          className="py-3.5 px-4 align-top border-l border-zinc-800/70"
                        >
                          <div className="h-24 rounded-lg border border-dashed border-zinc-800 flex items-center justify-center text-xs text-zinc-600">
                            {running ? 'Queued...' : 'Not run yet'}
                          </div>
                        </td>
                      );
                    }

                    const passedCount = cell.assertions.filter((a) => a.passed).length;
                    return (
                      <td
                        key={v.id}
                        className="py-3.5 px-4 align-top border-l border-zinc-800/70"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCell(cell);
                            setShowDiffInDrawer(false);
                          }}
                          className={`w-full text-left rounded-lg border p-3 transition cursor-pointer group ${
                            cell.passed
                              ? 'border-emerald-500/25 bg-emerald-500/[0.04] hover:border-emerald-500/50'
                              : 'border-rose-500/30 bg-rose-500/[0.05] hover:border-rose-500/55'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                cell.passed
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {cell.passed ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                              {cell.passed ? 'PASS' : 'FAIL'} · {cell.score}
                            </span>
                            <span className="text-[11px] font-mono text-zinc-500">
                              {cell.latencyMs}ms · {cell.promptTokens + cell.completionTokens}t
                            </span>
                          </div>

                          <pre className="font-mono-code text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-all line-clamp-4 bg-zinc-950/75 rounded-md p-2 border border-zinc-800/80 overflow-hidden">
                            {cell.error ? `ERROR: ${cell.error}` : cell.output}
                          </pre>

                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="text-zinc-400">
                              Assertions: {passedCount}/{cell.assertions.length}
                            </span>
                            <span className="text-indigo-400 opacity-0 group-hover:opacity-100 transition">
                              Inspect →
                            </span>
                          </div>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {results.length === 0 && !running && (
          <div className="p-8 text-center border-t border-zinc-800/80">
            <p className="text-sm text-zinc-400 mb-3">
              Run this suite to evaluate all prompt variants against your assertions.
            </p>
            <button
              type="button"
              onClick={onRun}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run Benchmark Now
            </button>
          </div>
        )}
      </div>

      {/* Cell Inspector Modal / Slide-over */}
      {selectedCell && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedCell(null)}
        >
          <div
            className="w-full max-w-2xl bg-zinc-950 border-l border-zinc-800 h-full overflow-y-auto p-5 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-800">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                      selectedCell.passed
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {selectedCell.passed ? 'PASS' : 'FAIL'} ({selectedCell.score}/100)
                  </span>
                  <span className="text-sm font-semibold text-zinc-100">
                    {suite.variants.find((v) => v.id === selectedCell.variantId)?.name}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Case: {suite.testCases.find((t) => t.id === selectedCell.testCaseId)?.name} ·{' '}
                  {selectedCell.model} · {selectedCell.latencyMs}ms ·{' '}
                  {selectedCell.promptTokens}+{selectedCell.completionTokens} tok ·{' '}
                  {formatUsd(selectedCell.estimatedCostUsd)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="p-1.5 rounded-lg border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Assertion Breakdown */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Assertion Breakdown
              </h4>
              <div className="space-y-1.5">
                {selectedCell.assertions.map((a) => (
                  <div
                    key={a.ruleId}
                    className={`flex items-start justify-between gap-3 rounded-lg border p-2.5 text-xs ${
                      a.passed
                        ? 'border-emerald-500/20 bg-emerald-500/[0.06]'
                        : 'border-rose-500/30 bg-rose-500/[0.08]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {a.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-medium text-zinc-100">{a.label}</div>
                        <div className="text-zinc-400 mt-0.5">{a.message}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-300">{a.score}%</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Raw Output or Diff vs Baseline */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Model Output
                </h4>
                {baselineCellForDrawer && baselineCellForDrawer.id !== selectedCell.id && (
                  <button
                    type="button"
                    onClick={() => setShowDiffInDrawer((d) => !d)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-800 bg-zinc-900 text-xs text-indigo-300 hover:border-indigo-500/50 cursor-pointer"
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                    {showDiffInDrawer ? 'Show Raw Output' : 'Diff vs Baseline'}
                  </button>
                )}
              </div>

              {showDiffInDrawer && baselineCellForDrawer ? (
                <DiffView
                  leftTitle="Baseline Output"
                  rightTitle="Selected Output"
                  leftText={baselineCellForDrawer.output}
                  rightText={selectedCell.output}
                  mode="word"
                />
              ) : (
                <pre className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 font-mono-code text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-words">
                  {selectedCell.error ? `ERROR: ${selectedCell.error}` : selectedCell.output}
                </pre>
              )}
            </div>

            {/* Rendered Prompt */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Rendered Prompt Sent to Model
              </h4>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2.5 text-xs">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-zinc-500 mb-1">
                    System
                  </div>
                  <pre className="font-mono-code text-zinc-300 whitespace-pre-wrap break-words">
                    {selectedCell.renderedSystem}
                  </pre>
                </div>
                <div className="pt-2 border-t border-zinc-800/80">
                  <div className="text-[10px] font-semibold uppercase text-zinc-500 mb-1">
                    User
                  </div>
                  <pre className="font-mono-code text-zinc-300 whitespace-pre-wrap break-words">
                    {selectedCell.renderedUser}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
