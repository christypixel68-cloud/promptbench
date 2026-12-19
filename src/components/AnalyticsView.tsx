import React, { useState } from 'react';
import { BarChart3, Check, Copy, Download, FileCode2, FileText } from 'lucide-react';
import type { CellEvalResult, EvalRunRecord, EvalSuite, VariantSummary } from '../types';
import {
  downloadTextFile,
  generateMarkdownReport,
  generateStandaloneHtmlReport,
} from '../engine/export';
import { formatUsd } from '../engine/tokens';

interface AnalyticsViewProps {
  suite: EvalSuite;
  summaries: VariantSummary[];
  results: CellEvalResult[];
  history: EvalRunRecord[];
  providerLabel: string;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  suite,
  summaries,
  results,
  history,
  providerLabel,
}) => {
  const [copiedMd, setCopiedMd] = useState(false);

  const mdReport = generateMarkdownReport(suite, summaries, results, providerLabel);

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(mdReport);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      downloadTextFile(`${suite.id}-report.md`, mdReport, 'text/markdown;charset=utf-8');
    }
  };

  const exportHtml = () => {
    const html = generateStandaloneHtmlReport(suite, summaries, results, providerLabel);
    downloadTextFile(`${suite.id}-report.html`, html, 'text/html;charset=utf-8');
  };

  const maxLatency = Math.max(400, ...summaries.map((s) => s.avgLatencyMs * 1.25));
  const maxTokens = Math.max(100, ...summaries.map((s) => s.avgTokens));

  return (
    <div className="space-y-5">
      {/* Export Actions Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            Benchmark Analytics & Shareable Reports
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Copy a GitHub PR Markdown scorecard or export a standalone HTML report for your team.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-950 hover:border-indigo-500/60 text-xs font-medium text-zinc-100 transition cursor-pointer"
          >
            {copiedMd ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-indigo-400" />
            )}
            {copiedMd ? 'Copied PR Markdown!' : 'Copy Markdown Report'}
          </button>
          <button
            type="button"
            onClick={exportHtml}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export HTML Report
          </button>
        </div>
      </div>

      {summaries.length === 0 || results.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
          Run a benchmark first to populate charts and regression analytics.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Quality vs Pass Rate Chart */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Pass Rate & Weighted Score by Variant
              </h4>
              <div className="space-y-3.5">
                {summaries.map((s) => (
                  <div key={s.variantId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">{s.variantName}</span>
                      <span className="font-mono text-zinc-400">
                        Pass <strong className="text-emerald-400">{s.passRate}%</strong> · Score{' '}
                        <strong className="text-indigo-300">{s.avgScore}</strong>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2.5 rounded-full bg-zinc-950 border border-zinc-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400"
                          style={{ width: `${s.passRate}%` }}
                        />
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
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

            {/* Latency vs Quality SVG Scatter */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Latency vs. Quality Frontier
                </h4>
                <span className="text-[11px] text-zinc-500">Top-left = faster & higher quality</span>
              </div>
              <svg viewBox="0 0 420 200" className="w-full h-auto">
                {/* Grid lines */}
                {[0, 25, 50, 75, 100].map((v) => {
                  const y = 170 - (v / 100) * 145;
                  return (
                    <g key={v}>
                      <line x1="42" y1={y} x2="404" y2={y} stroke="#27272a" strokeDasharray="3 3" />
                      <text x="34" y={y + 4} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="monospace">
                        {v}
                      </text>
                    </g>
                  );
                })}
                <line x1="42" y1="170" x2="404" y2="170" stroke="#3f3f46" />
                <line x1="42" y1="25" x2="42" y2="170" stroke="#3f3f46" />
                <text x="223" y="193" textAnchor="middle" fill="#71717a" fontSize="10">
                  Avg Latency (ms)
                </text>

                {summaries.map((s, idx) => {
                  const x = 52 + (s.avgLatencyMs / maxLatency) * 310;
                  const y = 170 - (s.avgScore / 100) * 145;
                  const colors = ['#f43f5e', '#f59e0b', '#34d399', '#818cf8', '#38bdf8'];
                  const fill = colors[idx % colors.length];
                  const labelOnLeft = x > 280;
                  const yOffset = idx % 2 === 0 ? -10 : 15;
                  return (
                    <g key={s.variantId}>
                      <circle cx={x} cy={y} r="8" fill={fill} fillOpacity="0.22" />
                      <circle cx={x} cy={y} r="4.5" fill={fill} />
                      <text
                        x={labelOnLeft ? x - 10 : x + 10}
                        y={Math.max(16, Math.min(164, y + yOffset))}
                        textAnchor={labelOnLeft ? 'end' : 'start'}
                        fill="#e4e4e7"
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

          {/* Token & Cost Breakdown + Markdown Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Token & Cost Efficiency
              </h4>
              <div className="space-y-3">
                {summaries.map((s) => (
                  <div
                    key={s.variantId}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-200">{s.variantName}</span>
                      <span className="font-mono text-amber-300">{formatUsd(s.totalCostUsd)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-amber-400/80 rounded-full"
                        style={{ width: `${(s.avgTokens / maxTokens) * 100}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] font-mono text-zinc-500">
                      <span>Avg {s.avgTokens} tokens / call</span>
                      <span>P95 Latency {s.p95LatencyMs}ms</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-zinc-400" />
                GitHub PR Markdown Preview
              </h4>
              <pre className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono-code text-[11px] leading-relaxed text-zinc-300 overflow-x-auto max-h-60 overflow-y-auto">
                {mdReport}
              </pre>
            </div>
          </div>

          {/* Run History */}
          {history.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5" />
                Recent Local Runs ({history.length})
              </h4>
              <div className="divide-y divide-zinc-800/80 text-xs">
                {history.slice(0, 6).map((run) => {
                  const top = run.summaries.reduce(
                    (best, cur) => (cur.passRate > best.passRate ? cur : best),
                    run.summaries[0]
                  );
                  return (
                    <div key={run.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-zinc-200">{run.suiteName}</span>
                        <span className="text-zinc-500 ml-2 font-mono">{run.model}</span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <span className="text-emerald-400">
                          Top: {top?.variantName} ({top?.passRate}%)
                        </span>
                        <span className="text-zinc-500">
                          {new Date(run.finishedAt).toLocaleTimeString()}
                        </span>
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
