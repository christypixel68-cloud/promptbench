import type { CellEvalResult, ColumnSummary, EvalSuite } from '../types';
import { formatUsd } from './tokens';

export function generateMarkdownReport(
  suite: EvalSuite,
  summaries: ColumnSummary[],
  results: CellEvalResult[]
): string {
  const baseline = summaries[0];
  const lines: string[] = [];

  lines.push(`# PromptBench Report — ${suite.name}`);
  lines.push('');
  lines.push(
    `- **Columns Evaluated**: ${summaries.length} (Variant × Model) | **Test Cases**: ${suite.testCases.length}`
  );
  lines.push(`- **Generated**: ${new Date().toISOString()}`);
  lines.push('');
  lines.push('## Variant × Model Leaderboard');
  lines.push('');
  lines.push('| Variant | Model | Pass Rate | Delta | Score | Consistency | TTFT / Latency | Est. 100k Calls |');
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |');

  for (const s of summaries) {
    const delta = baseline ? Math.round((s.passRate - baseline.passRate) * 10) / 10 : 0;
    const deltaStr =
      s.columnKey === baseline?.columnKey ? 'baseline' : delta > 0 ? `+${delta}%` : `${delta}%`;
    const badge = s.badges.includes('best-quality') ? ' 🏆' : s.badges.includes('fastest') ? ' ⚡' : '';
    lines.push(
      `| **${s.variantName}**${badge} | \`${s.model}\` | ${s.passed}/${s.total} (${s.passRate}%) | ${deltaStr} | ${s.avgScore}/100 | ${s.avgConsistency}% | ${s.avgTtftMs}ms / ${s.avgLatencyMs}ms | ${formatUsd(s.costPer100kUsd)} |`
    );
  }

  lines.push('');
  lines.push('## Test Case Matrix');
  lines.push('');
  const header = `| Test Case | ${summaries.map((s) => `${s.variantName} (${s.model})`).join(' | ')} |`;
  const sep = `| :--- | ${summaries.map(() => ':---:').join(' | ')} |`;
  lines.push(header);
  lines.push(sep);

  for (const tc of suite.testCases) {
    const cols = summaries.map((s) => {
      const cell = results.find((r) => r.columnKey === s.columnKey && r.testCaseId === tc.id);
      if (!cell) return '—';
      return `${cell.passed ? 'PASS' : 'FAIL'} (${cell.score})`;
    });
    lines.push(`| ${tc.name} | ${cols.join(' | ')} |`);
  }

  lines.push('');
  lines.push('> Generated locally with **PromptBench v3** (zero cloud lock-in).');
  return lines.join('\n');
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an RFC-4180 CSV spreadsheet export of all evaluated cells for Excel / Pandas / Sheets.
 */
export function generateCsvReport(suite: EvalSuite, results: CellEvalResult[]): string {
  const headers = [
    'suite_id',
    'suite_name',
    'test_case_id',
    'test_case_name',
    'variant_id',
    'variant_name',
    'model',
    'passed',
    'score',
    'consistency_rate',
    'ttft_ms',
    'latency_ms',
    'tokens_per_sec',
    'prompt_tokens',
    'completion_tokens',
    'estimated_cost_usd',
    'cached',
    'failed_assertions',
    'output',
  ];

  const rows = results
    .filter((r) => !r.streaming)
    .map((r) => {
      const tc = suite.testCases.find((t) => t.id === r.testCaseId);
      const v = suite.variants.find((x) => x.id === r.variantId);
      const failedAssertions = r.assertions
        .filter((a) => !a.passed)
        .map((a) => `${a.label}: ${a.message}`)
        .join(' | ');
      return [
        suite.id,
        suite.name,
        r.testCaseId,
        tc?.name ?? r.testCaseId,
        r.variantId,
        v?.name ?? r.variantId,
        r.model,
        r.passed,
        r.score,
        r.consistencyRate,
        r.ttftMs,
        r.latencyMs,
        r.tokensPerSec,
        r.promptTokens,
        r.completionTokens,
        r.estimatedCostUsd.toFixed(6),
        Boolean(r.cached),
        failedAssertions,
        r.error ? `ERROR: ${r.error}` : r.output,
      ]
        .map(escapeCsvCell)
        .join(',');
    });

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Generates a SARIF 2.1.0 report compatible with GitHub Code Scanning / Security tab
 * so prompt-injection leaks and broken output contracts surface directly in Pull Requests.
 */
export function generateSarifReport(suite: EvalSuite, results: CellEvalResult[]): string {
  const rulesMap = new Map<string, { id: string; name: string; shortDescription: { text: string } }>();
  for (const r of [...suite.defaultAssertions, ...suite.testCases.flatMap((tc) => tc.assertions)]) {
    if (!rulesMap.has(r.id)) {
      rulesMap.set(r.id, {
        id: r.id,
        name: r.type,
        shortDescription: { text: r.label || `${r.type} assertion` },
      });
    }
  }

  const sarifResults = results
    .filter((r) => !r.streaming && !r.passed)
    .flatMap((r) => {
      const vName = suite.variants.find((v) => v.id === r.variantId)?.name ?? r.variantId;
      const tcName = suite.testCases.find((t) => t.id === r.testCaseId)?.name ?? r.testCaseId;
      return r.assertions
        .filter((a) => !a.passed)
        .map((a) => ({
          ruleId: a.ruleId,
          level: a.type === 'not-contains' || a.type === 'llm-rubric' ? 'error' : 'warning',
          message: {
            text: `[${vName} · ${r.model}] Case "${tcName}" failed ${a.label}: ${a.message}`,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: `${suite.id}.promptbench.yaml` },
                region: { startLine: 1 },
              },
            },
          ],
        }));
    });

  const doc = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'PromptBench',
            version: '3.0.0',
            informationUri: 'https://github.com/promptbench/promptbench',
            rules: Array.from(rulesMap.values()),
          },
        },
        results: sarifResults,
      },
    ],
  };

  return JSON.stringify(doc, null, 2);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateJUnitXmlReport(suite: EvalSuite, results: CellEvalResult[]): string {
  const failures = results.filter((r) => !r.passed).length;
  const totalSec = (results.reduce((s, r) => s + r.latencyMs, 0) / 1000).toFixed(3);
  const casesXml = results
    .map((r) => {
      const variant = suite.variants.find((v) => v.id === r.variantId)?.name ?? r.variantId;
      const tc = suite.testCases.find((t) => t.id === r.testCaseId)?.name ?? r.testCaseId;
      const failMsgs = r.assertions
        .filter((a) => !a.passed)
        .map((a) => `${a.label}: ${a.message}`)
        .join('\n');
      const body = r.passed
        ? ''
        : `\n      <failure message="${escapeXml(r.error || failMsgs || 'Assertion failed')}">${escapeXml(r.output.slice(0, 600))}</failure>\n    `;
      return `    <testcase classname="${escapeXml(`${variant} [${r.model}]`)}" name="${escapeXml(tc)}" time="${(r.latencyMs / 1000).toFixed(3)}">${body}</testcase>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="PromptBench" tests="${results.length}" failures="${failures}" time="${totalSec}">
  <testsuite name="${escapeXml(suite.name)}" tests="${results.length}" failures="${failures}" time="${totalSec}">
${casesXml}
  </testsuite>
</testsuites>
`;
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
  summaries: ColumnSummary[],
  results: CellEvalResult[]
): string {
  const rowsHtml = summaries
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.variantName)}</strong><div class="meta">${escapeHtml(s.model)}</div></td>
        <td><span class="pill ${s.passRate >= 80 ? 'ok' : s.passRate >= 50 ? 'warn' : 'bad'}">${s.passRate}% (${s.passed}/${s.total})</span></td>
        <td>${s.avgScore}/100</td>
        <td>${s.avgConsistency}%</td>
        <td>${s.avgTtftMs}ms / ${s.avgLatencyMs}ms</td>
        <td>${s.avgTokensPerSec} tok/s</td>
        <td>${formatUsd(s.costPer100kUsd)}</td>
      </tr>`
    )
    .join('');

  const matrixHtml = suite.testCases
    .map((tc) => {
      const cells = summaries
        .map((s) => {
          const r = results.find((x) => x.columnKey === s.columnKey && x.testCaseId === tc.id);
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
    .wrap { max-width: 1240px; margin: 0 auto; }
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
    pre { margin: 0; white-space: pre-wrap; word-break: break-all; font-family: ui-monospace, monospace; font-size: 11.5px; color: #d4d4d8; background: #09090b; padding: 8px; border-radius: 6px; border: 1px solid #27272a; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>PromptBench v3 Evaluation Report — ${escapeHtml(suite.name)}</h1>
    <div class="sub">Generated locally: ${escapeHtml(new Date().toLocaleString())} · Columns: ${summaries.length}</div>
    <table>
      <thead><tr><th>Variant / Model</th><th>Pass Rate</th><th>Avg Score</th><th>Consistency</th><th>TTFT / Latency</th><th>Throughput</th><th>100k Calls Est.</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <table>
      <thead><tr><th>Test Case</th>${summaries.map((s) => `<th>${escapeHtml(s.variantName)}<div class="meta">${escapeHtml(s.model)}</div></th>`).join('')}</tr></thead>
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
