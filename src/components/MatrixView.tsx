import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Coins,
  Filter,
  GitCompare,
  Pin,
  PinOff,
  Play,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wand2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { t } from '../i18n';
import type {
  CellEvalResult,
  ColumnSummary,
  EvalSuite,
  Locale,
  PromptVariant,
  ProviderConfig,
  RegressionDelta,
} from '../types';
import { makeColumnKey } from '../engine/runner';
import { formatUsd } from '../engine/tokens';
import { DiffView } from './DiffView';

interface MatrixViewProps {
  locale: Locale;
  suite: EvalSuite;
  activeProviders: ProviderConfig[];
  results: CellEvalResult[];
  summaries: ColumnSummary[];
  regressionMap: Record<string, RegressionDelta>;
  hasBaselinePinned: boolean;
  running: boolean;
  optimizing: boolean;
  progress: { completed: number; total: number };
  onRun: () => void;
  onPinBaseline: () => void;
  onClearBaseline: () => void;
  onAutoOptimize: (variantId?: string) => void;
}

export const MatrixView: React.FC<MatrixViewProps> = ({
  locale,
  suite,
  activeProviders,
  results,
  summaries,
  regressionMap,
  hasBaselinePinned,
  running,
  optimizing,
  progress,
  onRun,
  onPinBaseline,
  onClearBaseline,
  onAutoOptimize,
}) => {
  const [selectedCell, setSelectedCell] = useState<CellEvalResult | null>(null);
  const [activeTrialIdx, setActiveTrialIdx] = useState<number>(1);
  const [compareColumnKey, setCompareColumnKey] = useState<string>('');
  const [showDiffInDrawer, setShowDiffInDrawer] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const [compact, setCompact] = useState(false);

  const columns = useMemo(() => {
    const cols: Array<{ columnKey: string; variant: PromptVariant; provider: ProviderConfig }> = [];
    for (const v of suite.variants) {
      for (const p of activeProviders) {
        cols.push({ columnKey: makeColumnKey(v.id, p.id), variant: v, provider: p });
      }
    }
    return cols;
  }, [suite.variants, activeProviders]);

  const baselineSummary = summaries[0];
  const hasAnyFailure = results.some((r) => !r.streaming && !r.passed);

  const filteredTestCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return suite.testCases.filter((tc) => {
      const rowCells = results.filter((r) => r.testCaseId === tc.id && !r.streaming);
      if (statusFilter === 'failed' && rowCells.length > 0 && rowCells.every((r) => r.passed)) {
        return false;
      }
      if (statusFilter === 'passed' && rowCells.length > 0 && rowCells.some((r) => !r.passed)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        tc.name,
        ...tc.tags,
        ...Object.values(tc.variables),
        ...rowCells.map((r) => r.output),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [suite.testCases, results, searchQuery, statusFilter]);

  const drawerRowPeers = useMemo(() => {
    if (!selectedCell) return [];
    return results.filter(
      (r) => r.testCaseId === selectedCell.testCaseId && r.id !== selectedCell.id && !r.streaming
    );
  }, [selectedCell, results]);

  const compareCellForDrawer = useMemo(() => {
    if (!selectedCell) return undefined;
    if (compareColumnKey) {
      const exact = drawerRowPeers.find((r) => r.columnKey === compareColumnKey);
      if (exact) return exact;
    }
    return drawerRowPeers[0];
  }, [selectedCell, compareColumnKey, drawerRowPeers]);

  // Arrow-key navigation across matrix cells + Esc inside Cell Inspector Drawer
  useEffect(() => {
    if (!selectedCell) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSelectedCell(null);
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const rowIdx = filteredTestCases.findIndex((tc) => tc.id === selectedCell.testCaseId);
      const colIdx = columns.findIndex((c) => c.columnKey === selectedCell.columnKey);
      if (rowIdx === -1 || colIdx === -1) return;

      let nextRow = rowIdx;
      let nextCol = colIdx;
      if (e.key === 'ArrowLeft') nextCol = Math.max(0, colIdx - 1);
      if (e.key === 'ArrowRight') nextCol = Math.min(columns.length - 1, colIdx + 1);
      if (e.key === 'ArrowUp') nextRow = Math.max(0, rowIdx - 1);
      if (e.key === 'ArrowDown') nextRow = Math.min(filteredTestCases.length - 1, rowIdx + 1);

      if (nextRow === rowIdx && nextCol === colIdx) return;
      const targetTc = filteredTestCases[nextRow];
      const targetCol = columns[nextCol];
      const nextCell = results.find(
        (r) => r.testCaseId === targetTc.id && r.columnKey === targetCol.columnKey && !r.streaming
      );
      if (nextCell) {
        e.preventDefault();
        setSelectedCell(nextCell);
        setActiveTrialIdx(nextCell.representativeTrialIndex ?? 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedCell, filteredTestCases, columns, results]);

  return (
    <div className="space-y-4">
      {/* Live Streaming Progress Bar */}
      {running && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs text-indigo-400">
            <span className="font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
              {t(locale, 'liveStreaming')}
            </span>
            <span className="font-mono">
              {progress.completed} / {progress.total}
            </span>
          </div>
          <div className="h-1.5 rounded-full pb-code overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
              style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Variant × Model Leaderboard Cards */}
      {summaries.length > 0 && results.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {summaries.map((s, idx) => {
            const delta =
              idx === 0 || !baselineSummary
                ? null
                : Math.round((s.passRate - baselineSummary.passRate) * 10) / 10;
            const isBestQuality = s.badges.includes('best-quality');
            const isFastest = s.badges.includes('fastest');
            const isBestValue = s.badges.includes('best-value');
            return (
              <div
                key={s.columnKey}
                className={`rounded-xl border p-4 transition ${
                  isBestQuality
                    ? 'border-emerald-500/45 bg-emerald-500/[0.06]'
                    : 'pb-border pb-panel'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold pb-text truncate">{s.variantName}</span>
                      {isBestQuality && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-500 border border-emerald-500/30">
                          {t(locale, 'bestQuality')}
                        </span>
                      )}
                      {isFastest && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-sky-500/15 text-sky-500 border border-sky-500/30">
                          {t(locale, 'fastest')}
                        </span>
                      )}
                      {isBestValue && !isBestQuality && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                          {t(locale, 'bestValue')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] pb-muted mt-0.5 font-mono truncate">
                      {s.model} · {s.passed}/{s.total} {t(locale, 'passedCases')}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-xl font-bold font-mono tabular-nums ${
                        s.passRate >= 80
                          ? 'text-emerald-500'
                          : s.passRate >= 50
                          ? 'text-amber-500'
                          : 'text-rose-500'
                      }`}
                    >
                      {s.passRate}%
                    </div>
                    {delta !== null && (
                      <div
                        className={`inline-flex items-center gap-0.5 text-[11px] font-mono ${
                          delta > 0 ? 'text-emerald-500' : delta < 0 ? 'text-rose-500' : 'pb-muted'
                        }`}
                      >
                        {delta > 0 ? (
                          <TrendingUp className="w-3 h-3" />
                        ) : delta < 0 ? (
                          <TrendingDown className="w-3 h-3" />
                        ) : null}
                        {delta > 0 ? `+${delta}%` : `${delta}%`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Progress strip */}
                <div className="mt-3 h-1.5 rounded-full pb-surface overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      s.passRate >= 80
                        ? 'bg-emerald-500'
                        : s.passRate >= 50
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                    style={{ width: `${s.passRate}%` }}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] pb-muted font-mono">
                  <span className="flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-indigo-400" />
                    {t(locale, 'score')} {s.avgScore}
                  </span>
                  <span className="flex items-center gap-1" title="Time to first token / Avg Latency">
                    <Zap className="w-3 h-3 text-sky-400" />
                    {s.avgTtftMs}ms · {s.avgTokensPerSec}t/s
                  </span>
                  {s.flakyCount > 0 ? (
                    <span className="flex items-center gap-1 text-amber-500">
                      <Activity className="w-3 h-3" />
                      {s.flakyCount} {t(locale, 'flaky')}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <Coins className="w-3 h-3 text-amber-400" />
                      {formatUsd(s.totalCostUsd)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Matrix Action & Filter Toolbar */}
      <div
        data-tour="matrix-toolbar"
        className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-xl border pb-border pb-panel"
      >
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 pb-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(locale, 'searchCells')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg pb-code border pb-border text-xs pb-text focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="inline-flex rounded-lg border pb-border pb-surface p-0.5 text-xs">
            {(['all', 'passed', 'failed'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                  statusFilter === mode
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'pb-muted hover:text-indigo-400'
                }`}
              >
                {mode === 'all'
                  ? t(locale, 'filterAll')
                  : mode === 'passed'
                  ? t(locale, 'filterPassed')
                  : t(locale, 'filterFailed')}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setCompact((c) => !c)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border pb-border pb-surface text-[11px] pb-text-soft hover:border-indigo-500/40 cursor-pointer"
          >
            <Filter className="w-3 h-3" />
            {compact ? t(locale, 'expandedView') : t(locale, 'compactView')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {results.length > 0 && !running && (
            hasBaselinePinned ? (
              <button
                type="button"
                onClick={onClearBaseline}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-500 text-xs font-medium cursor-pointer"
              >
                <PinOff className="w-3.5 h-3.5" />
                {t(locale, 'clearBaseline')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onPinBaseline}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-amber-500/50 text-xs font-medium pb-text-soft cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5 text-amber-500" />
                {t(locale, 'pinBaseline')}
              </button>
            )
          )}

          {hasAnyFailure && !running && (
            <button
              type="button"
              data-tour="auto-opt"
              disabled={optimizing}
              onClick={(e) => {
                e.stopPropagation();
                onAutoOptimize();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {optimizing ? t(locale, 'optimizing') : t(locale, 'autoOptimize')}
            </button>
          )}
        </div>
      </div>

      {/* Evaluation Matrix Table */}
      <div className="rounded-xl border pb-border pb-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className={`w-full text-left border-collapse ${columns.length <= 3 ? 'xl:table-fixed' : ''}`}>
            <thead>
              <tr className="border-b pb-border pb-surface">
                <th className="py-3 px-3.5 text-xs font-semibold uppercase tracking-wider pb-muted w-44">
                  {t(locale, 'testCaseCol')}
                </th>
                {columns.map((col) => (
                  <th
                    key={col.columnKey}
                    className="py-3 px-3.5 text-xs font-semibold pb-text min-w-[220px] border-l pb-border"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{col.variant.name}</span>
                      <span className="px-1.5 py-0.5 rounded pb-code border pb-border text-[10px] font-mono pb-muted shrink-0">
                        {activeProviders.length > 1 ? col.provider.model : col.variant.tag}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y pb-border-subtle">
              {filteredTestCases.map((tc) => (
                <tr key={tc.id} className="hover:bg-indigo-500/[0.02] transition-colors">
                  <td className="py-3.5 px-3.5 align-top">
                    <div className="text-xs font-semibold pb-text">{tc.name}</div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {tc.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded pb-surface text-[10px] pb-muted border pb-border-subtle"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    {!compact && (
                      <div className="mt-2 text-[11px] pb-muted line-clamp-2 font-mono-code">
                        {Object.values(tc.variables)[0]}
                      </div>
                    )}
                  </td>

                  {columns.map((col) => {
                    const cell = results.find(
                      (r) => r.columnKey === col.columnKey && r.testCaseId === tc.id
                    );
                    if (!cell) {
                      return (
                        <td
                          key={col.columnKey}
                          className="py-3.5 px-3.5 align-top border-l pb-border-subtle"
                        >
                          <div className="h-20 rounded-lg border border-dashed pb-border flex items-center justify-center text-xs pb-muted">
                            {running ? t(locale, 'queued') : '—'}
                          </div>
                        </td>
                      );
                    }

                    if (cell.streaming) {
                      return (
                        <td
                          key={col.columnKey}
                          className="py-3.5 px-3.5 align-top border-l pb-border-subtle"
                        >
                          <div className="rounded-lg border pb-streaming-card pb-code p-3 space-y-2">
                            <div className="flex items-center justify-between text-[11px] text-indigo-400 font-mono">
                              <span className="flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-ping" />
                                {t(locale, 'streaming')}
                              </span>
                              <span>{t(locale, 'ttft')} {cell.ttftMs}ms</span>
                            </div>
                            <pre className="font-mono-code text-[11px] leading-relaxed pb-text-soft whitespace-pre-wrap break-all line-clamp-4">
                              {cell.output}
                              <span className="inline-block w-1.5 h-3 bg-indigo-400 ml-0.5 animate-pulse" />
                            </pre>
                          </div>
                        </td>
                      );
                    }

                    const passedCount = cell.assertions.filter((a) => a.passed).length;
                    const reg = regressionMap[cell.id];

                    return (
                      <td
                        key={col.columnKey}
                        className="py-3.5 px-3.5 align-top border-l pb-border-subtle"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCell(cell);
                            setActiveTrialIdx(cell.representativeTrialIndex ?? 1);
                            setShowDiffInDrawer(false);
                            setCompareColumnKey('');
                          }}
                          className={`w-full text-left rounded-lg border p-2.5 transition cursor-pointer group ${
                            cell.status === 'error' || Boolean(cell.error)
                              ? 'border-purple-500/40 bg-purple-500/[0.06] hover:border-purple-500/70'
                              : cell.trialsCount > 1 && cell.passedTrials > 0 && cell.passedTrials < cell.trialsCount
                              ? 'border-amber-500/40 bg-amber-500/[0.06] hover:border-amber-500/70'
                              : cell.passed
                              ? 'border-emerald-500/30 bg-emerald-500/[0.05] hover:border-emerald-500/60'
                              : 'border-rose-500/30 bg-rose-500/[0.05] hover:border-rose-500/70'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  cell.passed
                                    ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                                    : 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                }`}
                              >
                                {cell.passed ? (
                                  <CheckCircle2 className="w-3 h-3" />
                                ) : (
                                  <XCircle className="w-3 h-3" />
                                )}
                                {cell.passed ? t(locale, 'passBadge') : t(locale, 'failBadge')} · {cell.score}
                              </span>

                              {reg && reg.status === 'fixed' && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500 text-white">
                                  {t(locale, 'fixedBadge')}
                                </span>
                              )}
                              {reg && reg.status === 'regressed' && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500 text-white">
                                  {t(locale, 'regressedBadge')}
                                </span>
                              )}
                              {hasBaselinePinned && reg && reg.status === 'new' && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                                  {t(locale, 'newExpBadge')}
                                </span>
                              )}
                              {(cell.status === 'error' || Boolean(cell.error)) && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-500/20 text-purple-400 border border-purple-500/35">
                                  {t(locale, 'errorBadge')}
                                </span>
                              )}
                              {cell.trialsCount > 1 && cell.passedTrials > 0 && cell.passedTrials < cell.trialsCount && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-500 border border-amber-500/35">
                                  {t(locale, 'flakyBadge')}
                                </span>
                              )}
                              {cell.cached && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                                  {t(locale, 'cachedBadge')}
                                </span>
                              )}
                              {(cell.retriesUsed ?? 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                  {cell.retriesUsed} {t(locale, 'retriesBadge')}
                                </span>
                              )}
                              {cell.trialsCount > 1 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono pb-surface pb-muted border pb-border">
                                  {cell.passedTrials}/{cell.trialsCount}
                                </span>
                              )}
                            </div>

                            <span className="text-[10.5px] font-mono pb-muted">
                              {cell.latencyMs}ms · {cell.promptTokens + cell.completionTokens}t
                            </span>
                          </div>

                          {!compact && (
                            <pre className="font-mono-code text-[11px] leading-relaxed pb-text-soft whitespace-pre-wrap break-all line-clamp-3 pb-code rounded-md p-2 border pb-border-subtle overflow-hidden">
                              {cell.error ? `ERROR: ${cell.error}` : cell.output}
                            </pre>
                          )}

                          {/* Inline assertion micro-pills */}
                          <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1 flex-wrap">
                              {cell.assertions.map((a) => (
                                <span
                                  key={a.ruleId}
                                  title={`${a.label}: ${a.message}`}
                                  className={`w-2 h-2 rounded-full ${
                                    a.passed ? 'bg-emerald-500' : 'bg-rose-500'
                                  }`}
                                />
                              ))}
                              <span className="pb-muted ml-1 font-mono text-[10px]">
                                {passedCount}/{cell.assertions.length}
                              </span>
                            </div>
                            <span className="text-indigo-500 opacity-0 group-hover:opacity-100 transition text-[11px]">
                              {t(locale, 'inspect')} →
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
          <div className="p-8 text-center border-t pb-border">
            <p className="text-sm pb-muted mb-3">
              {t(locale, 'emptyMatrixHint')}
            </p>
            <button
              type="button"
              onClick={onRun}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {t(locale, 'runBenchmark')}
            </button>
          </div>
        )}
      </div>

      {/* Cell Inspector Slide-Over Drawer */}
      {selectedCell && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedCell(null)}
        >
          <div
            className="w-full max-w-2xl pb-panel border-l pb-border h-full overflow-y-auto p-5 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b pb-border">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                      selectedCell.passed
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : 'bg-rose-500/20 text-rose-500'
                    }`}
                  >
                    {selectedCell.passed ? t(locale, 'passBadge') : t(locale, 'failBadge')} ({selectedCell.score}/100)
                  </span>
                  <span className="text-sm font-semibold pb-text">
                    {suite.variants.find((v) => v.id === selectedCell.variantId)?.name}
                  </span>
                  <span className="px-1.5 py-0.5 rounded pb-surface border pb-border font-mono text-[10px] pb-muted">
                    {selectedCell.model}
                  </span>
                  {selectedCell.cached && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                      {t(locale, 'cachedBadge')} · $0
                    </span>
                  )}
                  {(selectedCell.retriesUsed ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-400 border border-amber-500/30">
                      {selectedCell.retriesUsed} {t(locale, 'retriesBadge')}
                    </span>
                  )}
                </div>
                <p className="text-xs pb-muted mt-1 font-mono">
                  {suite.testCases.find((tc) => tc.id === selectedCell.testCaseId)?.name} · TTFT{' '}
                  {selectedCell.ttftMs}ms · {selectedCell.latencyMs}ms · {selectedCell.tokensPerSec} tok/s ·{' '}
                  {formatUsd(selectedCell.estimatedCostUsd)}
                </p>
                <p className="text-[10.5px] text-indigo-400/80 mt-0.5">
                  {t(locale, 'drawerKeyNavHint')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="p-1.5 rounded-lg border pb-border pb-muted hover:text-indigo-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Multi-run Consistency Trials Switcher (if repeat > 1) */}
            {selectedCell.trials && selectedCell.trials.length > 1 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center justify-between">
                  <span>{t(locale, 'trialRuns')}</span>
                  <span className="font-mono text-indigo-400">
                    {selectedCell.consistencyRate}% {t(locale, 'passShort')} · σ={selectedCell.scoreStdDev}
                  </span>
                </h4>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {selectedCell.trials.map((tr) => {
                    const isSelectedTrial = tr.trialIndex === activeTrialIdx;
                    return (
                      <button
                        key={tr.trialIndex}
                        type="button"
                        onClick={() => setActiveTrialIdx(tr.trialIndex)}
                        className={`rounded-lg border p-2 text-center text-xs font-mono transition cursor-pointer ${
                          tr.passed
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-500'
                            : 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                        } ${isSelectedTrial ? 'ring-2 ring-indigo-500' : 'opacity-80 hover:opacity-100'}`}
                      >
                        <div className="text-[10px] pb-muted">
                          {locale === 'zh' ? `第 ${tr.trialIndex} 次` : `Run #${tr.trialIndex}`}{' '}
                          {tr.passed ? '✓' : '✗'}
                        </div>
                        <div className="font-bold">{tr.score}</div>
                        <div className="text-[10px]">{tr.latencyMs}ms</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Assertion Breakdown (shows active trial's assertions when switching trials) */}
            {(() => {
              const activeTrial = selectedCell.trials?.find((tr) => tr.trialIndex === activeTrialIdx);
              const displayedAssertions = activeTrial?.assertions ?? selectedCell.assertions;
              const displayedOutput = activeTrial ? activeTrial.output : selectedCell.output;
              const srcLabelMap: Record<string, string> = {
                rule: t(locale, 'judgeSrcRule'),
                'llm-judge': t(locale, 'judgeSrcLlm'),
                'local-heuristic': t(locale, 'judgeSrcHeuristic'),
                'judge-error': t(locale, 'judgeSrcError'),
                skipped: t(locale, 'judgeSrcSkipped'),
              };
              return (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted">
                        {t(locale, 'assertionBreakdown')}
                        {selectedCell.trials && selectedCell.trials.length > 1
                          ? ` (${locale === 'zh' ? `第 ${activeTrialIdx} 次采样` : `Trial #${activeTrialIdx}`})`
                          : ''}
                      </h4>
                      {!selectedCell.passed && (
                        <button
                          type="button"
                          onClick={() => {
                            const vid = selectedCell.variantId;
                            setSelectedCell(null);
                            onAutoOptimize(vid);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:underline cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          {t(locale, 'optimizeThisVariant')}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {displayedAssertions.map((a) => (
                        <div
                          key={a.ruleId}
                          className={`flex items-start justify-between gap-3 rounded-lg border p-2.5 text-xs ${
                            a.status === 'error'
                              ? 'border-purple-500/35 bg-purple-500/[0.08]'
                              : a.status === 'skipped'
                              ? 'pb-border pb-surface opacity-80'
                              : a.passed
                              ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
                              : 'border-rose-500/30 bg-rose-500/[0.08]'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            {a.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <div className="font-medium pb-text flex flex-wrap items-center gap-1.5">
                                <span>{a.label}</span>
                                <span className="px-1 py-0.2 rounded text-[9px] font-mono pb-surface pb-muted border pb-border">
                                  {a.type}
                                </span>
                                {a.source && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[9px] font-medium border ${
                                      a.source === 'judge-error'
                                        ? 'bg-purple-500/20 text-purple-400 border-purple-500/35'
                                        : a.source === 'llm-judge'
                                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                        : a.source === 'local-heuristic'
                                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                        : 'pb-surface pb-muted pb-border'
                                    }`}
                                  >
                                    {srcLabelMap[a.source] ?? a.source}
                                  </span>
                                )}
                              </div>
                              <div className="pb-muted mt-0.5">{a.message}</div>
                            </div>
                          </div>
                          <span className="font-mono text-[11px] pb-text-soft">
                            {a.status === 'skipped' ? '—' : `${a.score}%`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Model Output & Arbitrary Peer Output Diff */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted">
                        {t(locale, 'modelOutput')}
                      </h4>
                      {drawerRowPeers.length > 0 && (
                        <div className="flex items-center gap-2">
                          {showDiffInDrawer && (
                            <select
                              value={compareCellForDrawer?.columnKey ?? ''}
                              onChange={(e) => setCompareColumnKey(e.target.value)}
                              className="px-2 py-1 rounded-md pb-code border pb-border text-[11px] pb-text"
                            >
                              {drawerRowPeers.map((peer) => {
                                const vName =
                                  suite.variants.find((v) => v.id === peer.variantId)?.name ?? peer.variantId;
                                return (
                                  <option key={peer.id} value={peer.columnKey}>
                                    {vName} ({peer.model})
                                  </option>
                                );
                              })}
                            </select>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowDiffInDrawer((d) => !d)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border pb-border pb-surface text-xs text-indigo-400 hover:border-indigo-500/50 cursor-pointer"
                          >
                            <GitCompare className="w-3.5 h-3.5" />
                            {showDiffInDrawer ? t(locale, 'showRawOutput') : t(locale, 'diffVsSelected')}
                          </button>
                        </div>
                      )}
                    </div>

                    {showDiffInDrawer && compareCellForDrawer ? (
                      <DiffView
                        locale={locale}
                        leftTitle={`${suite.variants.find((v) => v.id === compareCellForDrawer.variantId)?.name ?? ''} (${compareCellForDrawer.model})`}
                        rightTitle={`${suite.variants.find((v) => v.id === selectedCell.variantId)?.name ?? ''} (${selectedCell.model})`}
                        leftText={compareCellForDrawer.output}
                        rightText={displayedOutput}
                        mode="word"
                      />
                    ) : (
                      <pre className="rounded-xl border pb-border pb-code p-3.5 font-mono-code text-xs leading-relaxed pb-text-soft whitespace-pre-wrap break-words">
                        {selectedCell.error ? `ERROR: ${selectedCell.error}` : displayedOutput}
                      </pre>
                    )}
                  </div>
                </>
              );
            })()}

            {/* Rendered Prompt */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                {t(locale, 'renderedPrompt')}
              </h4>
              <div className="rounded-xl border pb-border pb-surface p-3 space-y-2.5 text-xs">
                <div>
                  <div className="text-[10px] font-semibold uppercase pb-muted mb-1">
                    {t(locale, 'systemLabel')}
                  </div>
                  <pre className="font-mono-code pb-text-soft whitespace-pre-wrap break-words">
                    {selectedCell.renderedSystem}
                  </pre>
                </div>
                <div className="pt-2 border-t pb-border">
                  <div className="text-[10px] font-semibold uppercase pb-muted mb-1">
                    {t(locale, 'userLabel')}
                  </div>
                  <pre className="font-mono-code pb-text-soft whitespace-pre-wrap break-words">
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
