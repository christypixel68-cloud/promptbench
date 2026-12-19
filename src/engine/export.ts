import type { CellEvalResult, EvalSuite, VariantSummary } from '../types';
import { formatUsd } from './tokens';

export function generateMarkdownReport(
  suite: EvalSuite,
  summaries: VariantSummary[],
  results: CellEvalResult[],
  providerLabel: string
): string {
  const baseline = summaries[0];
  const lines: string[] = [];

  lines.push(`# PromptBench Report — ${suite.name}`);
  lines.push('');
  lines.push(`- **Provider / Model**: \`${providerLabel}\``);
  lines.push(`- **Test Cases**: ${suite.testCases.length} | **Prompt Variants**: ${suite.variants.length}`);
  lines.push(`- **Generated**: ${new Date().toISOString()}`);
  lines.push('');
  lines.push('## Variant Leaderboard');
  lines.push('');
  lines.push('| Variant | Pass Rate | Delta vs Baseline | Avg Score | Avg Latency | Avg Tokens | Total Cost |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: |');

  for (const s of summaries) {
    const delta = baseline ? Math.round((s.passRate - baseline.passRate) * 10) / 10 : 0;
    const deltaStr =
      s.variantId === baseline?.variantId
        ? 'baseline'
        : delta > 0
        ? `+${delta}%`
        : `${delta}%`;
    lines.push(
      `| **${s.variantName}** | ${s.passed}/${s.total} (${s.passRate}%) | ${deltaStr} | ${s.avgScore}/100 | ${s.avgLatencyMs}ms | ${s.avgTokens} | ${formatUsd(s.totalCostUsd)} |`
    );
  }

  lines.push('');
  lines.push('## Test Case Matrix');
  lines.push('');
  const header = `| Test Case | ${suite.variants.map((v) => v.name).join(' | ')} |`;
  const sep = `| :--- | ${suite.variants.map(() => ':---:').join(' | ')} |`;
  lines.push(header);
  lines.push(sep);

  for (const tc of suite.testCases) {
    const cols = suite.variants.map((v) => {
      const cell = results.find((r) => r.variantId === v.id && r.testCaseId === tc.id);
      if (!cell) return '—';
      const icon = cell.passed ? 'PASS' : 'FAIL';
      return `${icon} (${cell.score})`;
    });
    lines.push(`| ${tc.name} | ${cols.join(' | ')} |`);
  }

  lines.push('');
  lines.push('> Generated locally with **PromptBench** (zero cloud telemetry).');
  return lines.join('\n');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateStandaloneHtmlReport(
  suite: EvalSuite,
  summaries: VariantSummary[],
  results: CellEvalResult[],
  providerLabel: string
): string {
  const rowsHtml = summaries
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.variantName)}</strong></td>
        <td><span class="pill ${s.passRate >= 80 ? 'ok' : s.passRate >= 50 ? 'warn' : 'bad'}">${s.passRate}% (${s.passed}/${s.total})</span></td>
        <td>${s.avgScore}/100</td>
        <td>${s.avgLatencyMs} ms</td>
        <td>${s.avgTokens}</td>
        <td>${formatUsd(s.totalCostUsd)}</td>
      </tr>`
    )
    .join('');

  const matrixHtml = suite.testCases
    .map((tc) => {
      const cells = suite.variants
        .map((v) => {
          const r = results.find((x) => x.variantId === v.id && x.testCaseId === tc.id);
          if (!r) return '<td>—</td>';
          return `<td>
            <div class="cell-head">
              <span class="pill ${r.passed ? 'ok' : 'bad'}">${r.passed ? 'PASS' : 'FAIL'} ${r.score}</span>
              <span class="meta">${r.latencyMs}ms · ${r.promptTokens + r.completionTokens} tok</span>
            </div>
            <pre>${escapeHtml(r.error ? `ERROR: ${r.error}` : r.output.slice(0, 320))}</pre>
          </td>`;
        })
        .join('');
      return `<tr><td class="case-col"><strong>${escapeHtml(tc.name)}</strong><div class="meta">${escapeHtml(tc.tags.join(', '))}</div></td>${cells}</tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PromptBench Report — ${escapeHtml(suite.name)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #09090b; color: #f4f4f5; margin: 0; padding: 32px; }
    .wrap { max-width: 1180px; margin: 0 auto; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .sub { color: #a1a1aa; font-size: 13px; margin-bottom: 24px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 28px; background: #18181b; border-radius: 12px; overflow: hidden; }
    th, td { padding: 12px 14px; border-bottom: 1px solid #27272a; text-align: left; vertical-align: top; font-size: 13px; }
    th { background: #1f1f23; color: #a1a1aa; font-weight: 600; text-transform: uppercase; font-size: 11px; letter-spacing: 0.04em; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-weight: 600; font-size: 11px; }
    .ok { background: rgba(16,185,129,.18); color: #34d399; }
    .warn { background: rgba(245,158,11,.18); color: #fbbf24; }
    .bad { background: rgba(239,68,68,.18); color: #f87171; }
    .meta { color: #71717a; font-size: 11px; }
    .cell-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }
    .case-col { width: 190px; }
    pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, monospace; font-size: 11.5px; color: #d4d4d8; background: #09090b; padding: 8px; border-radius: 6px; border: 1px solid #27272a; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>PromptBench Evaluation Report — ${escapeHtml(suite.name)}</h1>
    <div class="sub">Provider: ${escapeHtml(providerLabel)} · Generated: ${escapeHtml(new Date().toLocaleString())}</div>
    <table>
      <thead><tr><th>Variant</th><th>Pass Rate</th><th>Avg Score</th><th>Avg Latency</th><th>Avg Tokens</th><th>Total Cost</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <table>
      <thead><tr><th>Test Case</th>${suite.variants.map((v) => `<th>${escapeHtml(v.name)}</th>`).join('')}</tr></thead>
      <tbody>${matrixHtml}</tbody>
    </table>
  </div>
</body>
</html>`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
