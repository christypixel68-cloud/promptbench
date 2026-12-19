import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  Check,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Pin,
  Radar,
  RotateCcw,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { t } from '../i18n';
import type {
  CellEvalResult,
  ColumnSummary,
  EvalRunRecord,
  EvalSuite,
  Locale,
} from '../types';
import { toYaml } from '../engine/codecs';
import {
  downloadTextFile,
  generateCsvReport,
  generateJUnitXmlReport,
  generateMarkdownReport,
  generateSarifReport,
  generateStandaloneHtmlReport,
} from '../engine/export';
import { formatUsd } from '../engine/tokens';

interface AnalyticsViewProps {
  locale: Locale;
  suite: EvalSuite;
  summaries: ColumnSummary[];
  results: CellEvalResult[];
  history: EvalRunRecord[];
  pinnedBaselineId: string | null;
  onRestoreRun: (run: EvalRunRecord) => void;
  onPinHistoryRun: (run: EvalRunRecord) => void;
  onToast: (type: 'success' | 'info' | 'error', text: string) => void;
}

const SERIES_COLORS = ['#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#0ea5e9', '#a855f7'];

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  locale,
  suite,
  summaries,
  results,
  history,
  pinnedBaselineId,
  onRestoreRun,
  onPinHistoryRun,
  onToast,
}) => {
  const [copiedMd, setCopiedMd] = useState(false);
  const [monthlyVolumeK, setMonthlyVolumeK] = useState(250);

  const mdReport = useMemo(
    () => generateMarkdownReport(suite, summaries, results),
    [suite, summaries, results]
  );

  const failureStats = useMemo(() => {
    const map = new Map<string, { label: string; type: string; failed: number; total: number }>();
    for (const r of results) {
      if (r.streaming) continue;
      for (const a of r.assertions) {
        const key = `${a.type}:${a.label}`;
        const cur = map.get(key) ?? { label: a.label, type: a.type, failed: 0, total: 0 };
        cur.total++;
        if (!a.passed) cur.failed++;
        map.set(key, cur);
      }
    }
    return Array.from(map.values())
      .filter((x) => x.failed > 0)
      .sort((a, b) => b.failed - a.failed)
      .slice(0, 6);
  }, [results]);

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(mdReport);
      setCopiedMd(true);
      onToast('success', t(locale, 'toastCopiedMd'));
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      downloadTextFile(`${suite.id}-report.md`, mdReport, 'text/markdown;charset=utf-8');
    }
  };

  const exportHtml = () => {
    const html = generateStandaloneHtmlReport(suite, summaries, results);
    downloadTextFile(`${suite.id}-report.html`, html, 'text/html;charset=utf-8');
    onToast('success', `${t(locale, 'toastExportedHtml')} (${suite.id}-report.html)`);
  };

  const exportYaml = () => {
    const yaml = toYaml(suite);
    downloadTextFile(`${suite.id}.promptbench.yaml`, yaml, 'text/yaml;charset=utf-8');
    onToast('success', `${t(locale, 'toastExportedYaml')} (${suite.id}.promptbench.yaml)`);
  };

  const exportCsv = () => {
    const csv = generateCsvReport(suite, results);
    downloadTextFile(`${suite.id}-results.csv`, csv, 'text/csv;charset=utf-8');
    onToast('success', `${t(locale, 'toastExportedCsv')} (${suite.id}-results.csv)`);
  };

  const exportSarif = () => {
    const sarif = generateSarifReport(suite, results);
    downloadTextFile(`${suite.id}.sarif.json`, sarif, 'application/sarif+json;charset=utf-8');
    onToast('success', `${t(locale, 'toastExportedSarif')} (${suite.id}.sarif.json)`);
  };

  const exportJUnit = () => {
    const xml = generateJUnitXmlReport(suite, results.filter((r) => !r.streaming));
    downloadTextFile(`${suite.id}-junit.xml`, xml, 'application/xml;charset=utf-8');
    onToast('success', `${t(locale, 'toastExportedJUnit')} (${suite.id}-junit.xml)`);
  };

  const maxLatency = Math.max(400, ...summaries.map((s) => s.avgLatencyMs * 1.28));
  const minLatency = Math.min(...summaries.map((s) => s.avgLatencyMs || 100));
  const maxCost100k = Math.max(0.01, ...summaries.map((s) => s.costPer100kUsd));

  const bestPass = summaries.reduce((m, s) => Math.max(m, s.passRate), 0);
  const avgTps =
    summaries.length > 0
      ? Math.round((summaries.reduce((acc, s) => acc + s.avgTokensPerSec, 0) / summaries.length) * 10) / 10
      : 0;
  const avgTtft =
    summaries.length > 0
      ? Math.round(summaries.reduce((acc, s) => acc + s.avgTtftMs, 0) / summaries.length)
      : 0;
  const totalRunCost = summaries.reduce((acc, s) => acc + s.totalCostUsd, 0);
  const totalCacheSaved = summaries.reduce((acc, s) => acc + (s.cacheSavingsUsd ?? 0), 0);

  // Automated Executive Summary computed strictly from live evaluation data
  const executiveSummary = useMemo(() => {
    if (summaries.length === 0) return '';
    const bestCol = summaries.reduce((m, s) =>
      s.passRate > m.passRate || (s.passRate === m.passRate && s.avgScore > m.avgScore) ? s : m
    );
    const qualifying = summaries.filter((s) => s.passRate >= 70 && s.costPerSuccessUsd != null);
    const bestValueCol =
      qualifying.length > 0
        ? qualifying.reduce((m, s) => ((s.costPerSuccessUsd ?? Infinity) < (m.costPerSuccessUsd ?? Infinity) ? s : m))
        : null;
    const topFailure = failureStats[0];

    if (locale === 'zh') {
      const parts = [
        `当前评测中，「${bestCol.variantName} (${bestCol.model})」通过率最高，达到 ${bestCol.passRate}%（均分 ${bestCol.avgScore}，P95 延迟 ${bestCol.p95LatencyMs}ms）。`,
      ];
      if (bestValueCol) {
        parts.push(
          `在通过率 ≥70% 的组合中，「${bestValueCol.variantName} (${bestValueCol.model})」的单次成功任务成本最低（${formatUsd(
            bestValueCol.costPerSuccessUsd ?? 0
          )}/次成功）。`
        );
      }
      if (topFailure) {
        const pct = Math.round((topFailure.failed / Math.max(1, topFailure.total)) * 100);
        parts.push(`主要失败瓶颈为断言「${topFailure.label}」（${topFailure.type}），在受测样本中失败占比 ${pct}%。`);
      }
      return parts.join(' ');
    }

    const parts = [
      `"${bestCol.variantName} (${bestCol.model})" achieved the highest pass rate at ${bestCol.passRate}% (avg score ${bestCol.avgScore}, P95 ${bestCol.p95LatencyMs}ms).`,
    ];
    if (bestValueCol) {
      parts.push(
        `Among qualifying columns (>=70% pass), "${bestValueCol.variantName} (${bestValueCol.model})" delivered the lowest Cost per Successful Task (${formatUsd(
          bestValueCol.costPerSuccessUsd ?? 0
        )}).`
      );
    }
    if (topFailure) {
      const pct = Math.round((topFailure.failed / Math.max(1, topFailure.total)) * 100);
      parts.push(`Primary failure bottleneck: "${topFailure.label}" (${topFailure.type}, ${pct}% failure rate).`);
    }
    return parts.join(' ');
  }, [summaries, failureStats, locale]);

  // 5-Axis Radar Geometry
  const radarAxes = [
    t(locale, 'radarAcc'),
    t(locale, 'radarQual'),
    t(locale, 'radarSpd'),
    t(locale, 'radarStab'),
    t(locale, 'radarEcon'),
  ];
  const radarCx = 150;
  const radarCy = 110;
  const radarR = 62;

  const radarPoint = (axisIdx: number, norm0to100: number, clamp = true) => {
    const angle = -Math.PI / 2 + (axisIdx * Math.PI * 2) / 5;
    const pct = clamp ? Math.max(8, Math.min(100, norm0to100)) : norm0to100;
    const r = (pct / 100) * radarR;
    return {
      x: radarCx + Math.cos(angle) * r,
      y: radarCy + Math.sin(angle) * r,
    };
  };

  return (
    <div className="space-y-5">
      {/* Export Actions Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border pb-border pb-panel p-4">
        <div>
          <h3 className="text-sm font-semibold pb-text flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            {t(locale, 'analyticsTitle')}
          </h3>
          <p className="text-xs pb-muted mt-0.5">{t(locale, 'analyticsSub')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={copyMarkdown}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/60 text-xs font-medium pb-text transition cursor-pointer"
          >
            {copiedMd ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-indigo-400" />
            )}
            {copiedMd ? t(locale, 'copiedMarkdown') : t(locale, 'copyMarkdown')}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/60 text-xs font-medium pb-text transition cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
            {t(locale, 'exportCsvBtn')}
          </button>
          <button
            type="button"
            onClick={exportYaml}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/60 text-xs font-medium pb-text transition cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
            {t(locale, 'exportYaml')}
          </button>
          <button
            type="button"
            onClick={exportSarif}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/60 text-xs font-medium pb-text transition cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            {t(locale, 'exportSarifBtn')}
          </button>
          <button
            type="button"
            onClick={exportJUnit}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/60 text-xs font-medium pb-text transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            {t(locale, 'exportJUnit')}
          </button>
          <button
            type="button"
            onClick={exportHtml}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {t(locale, 'exportHtml')}
          </button>
        </div>
      </div>

      {summaries.length === 0 || results.length === 0 ? (
        <div className="rounded-xl border pb-border pb-panel p-10 text-center text-sm pb-muted">
          {t(locale, 'emptyAnalyticsHint')}
        </div>
      ) : (
        <>
          {/* Automated Executive Conclusion Summary */}
          {executiveSummary && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-4 py-3 text-xs leading-relaxed pb-text">
              <span className="font-semibold text-indigo-400 mr-2">{t(locale, 'execSummaryTitle')}：</span>
              <span className="pb-text-soft">{executiveSummary}</span>
            </div>
          )}

          {/* Hero KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border pb-border pb-panel p-3.5">
              <div className="text-[11px] pb-muted">{t(locale, 'kpiBestPassRate')}</div>
              <div className="text-2xl font-bold font-mono text-emerald-500 mt-1">{bestPass}%</div>
            </div>
            <div className="rounded-xl border pb-border pb-panel p-3.5">
              <div className="text-[11px] pb-muted">{t(locale, 'kpiAvgTtftSpeed')}</div>
              <div className="text-2xl font-bold font-mono text-sky-500 mt-1 flex items-baseline gap-1.5">
                {avgTtft}ms
                <span className="text-xs pb-muted font-normal">{avgTps} tok/s</span>
              </div>
            </div>
            <div className="rounded-xl border pb-border pb-panel p-3.5">
              <div className="text-[11px] pb-muted">{t(locale, 'kpiCellsEvaluated')}</div>
              <div className="text-2xl font-bold font-mono pb-text mt-1">
                {results.filter((r) => !r.streaming).length}
              </div>
            </div>
            <div className="rounded-xl border pb-border pb-panel p-3.5">
              <div className="text-[11px] pb-muted">{t(locale, 'evalSpendLabel')}</div>
              <div className="text-2xl font-bold font-mono text-amber-500 mt-1 flex items-baseline gap-1.5">
                {formatUsd(totalRunCost)}
                {totalCacheSaved > 0 && (
                  <span className="text-[11px] text-emerald-500 font-normal">
                    ({t(locale, 'cacheSavedLabel')} {formatUsd(totalCacheSaved)})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3-Column Visual Charts Row: Pass/Score Bars + 5-Axis Radar + Latency Frontier */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            {/* Quality vs Pass Rate Chart */}
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted">
                {t(locale, 'chartPassScoreTitle')}
              </h4>
              <div className="space-y-3.5">
                {summaries.map((s) => (
                  <div key={s.columnKey} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium pb-text truncate">
                        {s.variantName}{' '}
                        <span className="font-mono text-[10px] pb-muted">({s.model})</span>
                      </span>
                      <span className="font-mono pb-muted shrink-0">
                        {t(locale, 'chartPassWord')} <strong className="text-emerald-500">{s.passRate}%</strong> ·{' '}
                        {t(locale, 'score')} <strong className="text-indigo-400">{s.avgScore}</strong>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2.5 rounded-full pb-code border pb-border overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400"
                          style={{ width: `${s.passRate}%` }}
                        />
                      </div>
                      <div className="h-1.5 rounded-full pb-surface overflow-hidden">
                        <div
                          className="h-full rounded-full bg-indigo-500/80"
                          style={{ width: `${s.avgScore}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 5-Axis SVG Capability Radar Chart */}
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                <Radar className="w-3.5 h-3.5 text-indigo-400" />
                {t(locale, 'radarChartTitle')}
              </h4>
              <svg viewBox="0 0 300 218" className="w-full h-auto">
                {/* Concentric pentagon rings */}
                {[25, 50, 75, 100].map((lvl) => {
                  const pts = [0, 1, 2, 3, 4]
                    .map((idx) => {
                      const p = radarPoint(idx, lvl);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polygon
                      key={lvl}
                      points={pts}
                      fill="none"
                      stroke="var(--pb-grid)"
                      strokeWidth="1"
                    />
                  );
                })}
                {/* Axis spokes & labels */}
                {radarAxes.map((label, idx) => {
                  const outer = radarPoint(idx, 100);
                  const lblPt = radarPoint(idx, 130, false);
                  return (
                    <g key={label}>
                      <line
                        x1={radarCx}
                        y1={radarCy}
                        x2={outer.x}
                        y2={outer.y}
                        stroke="var(--pb-border)"
                        strokeDasharray="2 2"
                      />
                      <text
                        x={lblPt.x}
                        y={lblPt.y + 3}
                        textAnchor="middle"
                        fill="var(--pb-muted)"
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                {/* Variant polygons */}
                {summaries.slice(0, 5).map((s, idx) => {
                  const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                  const speedScore =
                    s.avgLatencyMs > 0 ? Math.round((minLatency / s.avgLatencyMs) * 100) : 80;
                  const econScore =
                    s.costPer100kUsd === 0
                      ? 100
                      : Math.round((1 - (s.costPer100kUsd / maxCost100k) * 0.7) * 100);
                  const vals = [s.passRate, s.avgScore, speedScore, s.avgConsistency, econScore];
                  const pts = vals
                    .map((v, axisIdx) => {
                      const p = radarPoint(axisIdx, v);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <g key={s.columnKey}>
                      <polygon
                        points={pts}
                        fill={color}
                        fillOpacity="0.14"
                        stroke={color}
                        strokeWidth="1.8"
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] pb-muted">
                {summaries.slice(0, 5).map((s, idx) => (
                  <span key={s.columnKey} className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                    />
                    {s.variantName.split('·')[0].trim()}
                  </span>
                ))}
              </div>
            </div>

            {/* Latency vs Quality SVG Scatter */}
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-sky-400" />
                  {t(locale, 'chartFrontierTitle')}
                </h4>
                <span className="text-[10.5px] pb-muted">{t(locale, 'chartFrontierHint')}</span>
              </div>
              <svg viewBox="0 0 430 210" className="w-full h-auto">
                {[0, 25, 50, 75, 100].map((v) => {
                  const y = 175 - (v / 100) * 145;
                  return (
                    <g key={v}>
                      <line
                        x1="42"
                        y1={y}
                        x2="412"
                        y2={y}
                        stroke="var(--pb-grid)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x="34"
                        y={y + 4}
                        textAnchor="end"
                        fill="var(--pb-muted)"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        {v}
                      </text>
                    </g>
                  );
                })}
                <line x1="42" y1="175" x2="412" y2="175" stroke="var(--pb-border)" />
                <line x1="42" y1="25" x2="42" y2="175" stroke="var(--pb-border)" />
                <text x="227" y="200" textAnchor="middle" fill="var(--pb-muted)" fontSize="10">
                  {t(locale, 'chartAvgLatencyAxis')}
                </text>

                {summaries.map((s, idx) => {
                  const x = 56 + (s.avgLatencyMs / maxLatency) * 326;
                  const y = 175 - (s.avgScore / 100) * 145;
                  const fill = SERIES_COLORS[idx % SERIES_COLORS.length];
                  const labelOnLeft = x > 265;
                  const yOffset = idx % 2 === 0 ? -11 : 16;
                  return (
                    <g key={s.columnKey}>
                      <circle cx={x} cy={y} r="8.5" fill={fill} fillOpacity="0.2" />
                      <circle cx={x} cy={y} r="4.5" fill={fill} />
                      <text
                        x={labelOnLeft ? x - 10 : x + 10}
                        y={Math.max(16, Math.min(168, y + yOffset))}
                        textAnchor={labelOnLeft ? 'end' : 'start'}
                        fill="var(--pb-text)"
                        fontSize="10.5"
                        fontWeight="600"
                      >
                        {s.variantName.split('·')[0].trim()} ({s.avgLatencyMs}ms, {s.avgScore})
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Interactive Production Cost Forecaster + Failure Bottleneck Heatmap */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-amber-400" />
                  {t(locale, 'costForecaster')}
                </h4>
                <span className="text-xs font-mono font-semibold text-indigo-400">
                  {monthlyVolumeK >= 1000
                    ? `${(monthlyVolumeK / 1000).toFixed(1)}M`
                    : `${monthlyVolumeK}K`}{' '}
                  {t(locale, 'reqPerMo')}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs pb-muted">
                <span className="whitespace-nowrap">{t(locale, 'monthlyCalls')}</span>
                <input
                  type="range"
                  min="10"
                  max="5000"
                  step="10"
                  value={monthlyVolumeK}
                  onChange={(e) => setMonthlyVolumeK(Number(e.target.value))}
                  className="flex-1 accent-indigo-500 cursor-pointer"
                />
              </div>

              <div className="space-y-2.5">
                {summaries.map((s) => {
                  const projected = (s.costPer100kUsd / 100) * monthlyVolumeK;
                  const maxProj = Math.max(
                    1,
                    ...summaries.map((x) => (x.costPer100kUsd / 100) * monthlyVolumeK)
                  );
                  return (
                    <div
                      key={s.columnKey}
                      className="rounded-lg border pb-border-subtle pb-code p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium pb-text truncate">
                          {s.variantName} <span className="font-mono text-[10px] pb-muted">· {s.model}</span>
                        </span>
                        <span className="font-mono font-bold text-amber-500 shrink-0">
                          ${projected < 1 ? projected.toFixed(2) : projected.toFixed(0)}
                          {t(locale, 'perMo')}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full pb-surface overflow-hidden">
                        <div
                          className="h-full rounded-full bg-amber-500/80"
                          style={{ width: `${Math.max(4, (projected / maxProj) * 100)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap justify-between gap-2 text-[10px] font-mono pb-muted">
                        <span>
                          {t(locale, 'avgTokCall')} {s.avgTokens} · P50 {s.p50LatencyMs ?? s.avgLatencyMs}ms / {t(locale, 'p95Label')} {s.p95LatencyMs}ms
                        </span>
                        <span>
                          {t(locale, 'costPerSuccessLabel')}:{' '}
                          <strong className="pb-text-soft">
                            {s.costPerSuccessUsd != null ? formatUsd(s.costPerSuccessUsd) : '—'}
                          </strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Assertion Failure Bottlenecks */}
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                {t(locale, 'failureHeatmap')}
              </h4>

              {failureStats.length === 0 ? (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4 text-xs text-emerald-500">
                  {t(locale, 'zeroFailures')}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {failureStats.map((fs) => {
                    const failPct = Math.round((fs.failed / fs.total) * 100);
                    return (
                      <div key={`${fs.type}:${fs.label}`} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="pb-text-soft truncate">
                            <span className="px-1.5 py-0.5 rounded pb-surface border pb-border font-mono text-[10px] text-rose-400 mr-1.5">
                              {fs.type}
                            </span>
                            {fs.label}
                          </span>
                          <span className="font-mono text-rose-500 shrink-0">
                            {fs.failed}/{fs.total} ({failPct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full pb-code overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-rose-600 to-rose-400"
                            style={{ width: `${failPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-3 border-t pb-border space-y-2">
                <h5 className="text-[11px] font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                  <FileText className="w-3 h-3" />
                  {t(locale, 'markdownPreviewTitle')}
                </h5>
                <pre className="rounded-lg border pb-border pb-code p-2.5 font-mono-code text-[10.5px] leading-relaxed pb-text-soft overflow-x-auto max-h-40 overflow-y-auto">
                  {mdReport}
                </pre>
              </div>
            </div>
          </div>

          {/* Run History with Restore & Pin Baseline */}
          {history.length > 0 && (
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5" />
                {t(locale, 'runHistory')} ({history.length})
              </h4>
              <div className="divide-y pb-border-subtle text-xs">
                {history.slice(0, 8).map((run) => {
                  const top = run.summaries.reduce(
                    (best, cur) => (cur.passRate > best.passRate ? cur : best),
                    run.summaries[0]
                  );
                  const isPinned = pinnedBaselineId === run.id;
                  return (
                    <div key={run.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium pb-text">{run.suiteName}</span>
                        <span className="pb-muted ml-2 font-mono text-[11px]">
                          {run.models.join(', ')} · {run.repeatCount}×
                        </span>
                        {isPinned && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-semibold">
                            {t(locale, 'baselineTag')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-emerald-500">
                          {t(locale, 'topLabel')}: {top?.variantName} ({top?.passRate}%)
                        </span>
                        <span className="pb-muted">
                          {new Date(run.finishedAt).toLocaleTimeString()}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRestoreRun(run)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border pb-border pb-surface hover:border-indigo-500/50 pb-text-soft cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          {t(locale, 'restoreRun')}
                        </button>
                        <button
                          type="button"
                          onClick={() => onPinHistoryRun(run)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border pb-border pb-surface hover:border-amber-500/50 text-amber-500 cursor-pointer"
                        >
                          <Pin className="w-3 h-3" />
                          {t(locale, 'useAsBaseline')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
