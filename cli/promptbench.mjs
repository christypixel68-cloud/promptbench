#!/usr/bin/env node
/**
 * PromptBench CLI v3.1 — Zero-dependency CI/CD Runner powered 100% by the unified `src/engine` core.
 *
 * Web Studio and CLI share the exact same TypeScript assertion engine, provider adapters,
 * simulator, cost splitter, regression detector, quality gate engine, and report exporters.
 *
 * Usage:
 *   node ./cli/promptbench.mjs ./examples/support-triage.promptbench.json [options]
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseSuiteText } from '../src/engine/codecs.ts';
import {
  generateCsvReport,
  generateJUnitXmlReport,
  generateMarkdownReport,
  generateSarifReport,
} from '../src/engine/export.ts';
import { evaluateQualityGate, runEvalSuite } from '../src/engine/runner.ts';
import { formatUsd } from '../src/engine/tokens.ts';

function printHelp() {
  console.log(`
PromptBench CLI v3.1 — Unified Local-First AI Prompt Evaluation & CI Quality Gate

Usage:
  promptbench [eval] <suite.json|suite.yaml> [options]

Provider & Execution Options:
  --provider <kind>             simulator | openai | gemini | anthropic | ollama (default: simulator)
  --model <name>                Single model ID (e.g. gpt-4o-mini, gemini-2.5-flash, qwen2.5:7b)
  --models <m1,m2,...>          Comma-separated multi-model arena list
  --judge-provider <kind>       Optional separate LLM-as-a-Judge provider kind
  --judge-model <name>          Optional separate LLM-as-a-Judge model name
  --base-url <url>              Custom API base URL (OpenAI/DeepSeek/OpenRouter/Groq/Ollama)
  --mode <mode>                 debug | standard | strict (default: strict in CI, standard otherwise)
  --repeat <n>                  Repeat trials per cell for consistency testing (default: 1)
  --concurrency <n>             Max concurrent requests (default: 4)
  --retries <n>                 Max HTTP 429/5xx retries (default: 2)
  --budget <usd>                Stop evaluation automatically if total spend reaches USD cap

Quality Gate Options:
  --gate-mode <mode>            best | all | selected | baseline | critical (default: best)
  --variant <id|tag|name>       Target variant for --gate-mode selected (e.g. production, v3)
  --min-pass-rate <0-100>       Minimum pass rate percentage required
  --baseline <file.json>        Baseline JSON run file for regression comparison
  --fail-on-regression <file>   Alias for --baseline <file> with --max-regressions 0
  --max-regressions <n>         Maximum allowed regressions against baseline (default: 0 when baseline set)
  --max-p95-latency <ms>        Maximum allowed P95 latency per evaluated column
  --max-cost <usd>              Maximum allowed average single-request cost (USD)

Report Exporters:
  --markdown <file.md>          Write GitHub PR Markdown report
  --junit <file.xml>            Write JUnit XML test report
  --sarif <file.sarif.json>     Write SARIF 2.1.0 report for GitHub Code Scanning
  --csv <file.csv>              Write RFC-4180 CSV spreadsheet report
  --json <file.json>            Write full structured run record JSON (usable as future --baseline)
  -h, --help                    Show this help message
`);
}

export async function runCli(argv = process.argv.slice(2)) {
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  // Support optional `eval` subcommand (`promptbench eval suite.yaml ...` or `promptbench suite.yaml ...`)
  const args = argv[0] === 'eval' ? argv.slice(1) : argv;
  const suiteArg = args.find((a) => !a.startsWith('-'));
  if (!suiteArg) {
    console.error('Error: Missing suite file path (.json or .yaml).');
    return 2;
  }

  const getFlag = (name, fallback = undefined) => {
    const idx = args.indexOf(name);
    return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };

  const providerKind = getFlag('--provider', 'simulator');
  const singleModel = getFlag('--model', undefined);
  const modelsCsv = getFlag('--models', undefined);
  const baseUrl = getFlag('--base-url', undefined);
  const judgeProviderKind = getFlag('--judge-provider', undefined);
  const judgeModelName = getFlag('--judge-model', undefined);
  const runMode = getFlag('--mode', process.env.CI ? 'strict' : 'standard');
  const repeatCount = Math.max(1, Number(getFlag('--repeat', '1')) || 1);
  const concurrency = Math.max(1, Number(getFlag('--concurrency', '4')) || 4);
  const maxRetries = Math.max(0, Number(getFlag('--retries', '2')) || 0);
  const maxBudgetStr = getFlag('--budget', undefined);
  const maxBudgetUsd = maxBudgetStr !== undefined ? Number(maxBudgetStr) : undefined;

  const gateMode = getFlag('--gate-mode', 'best');
  const targetVariant = getFlag('--variant', undefined);
  const minPassStr = getFlag('--min-pass-rate', undefined);
  const minPassRate = minPassStr !== undefined ? Number(minPassStr) : 0;
  const failOnRegPath = getFlag('--fail-on-regression', undefined);
  const baselinePath = getFlag('--baseline', failOnRegPath);
  const maxRegStr = getFlag('--max-regressions', baselinePath ? '0' : undefined);
  const maxRegressions = maxRegStr !== undefined ? Number(maxRegStr) : undefined;
  const maxP95Str = getFlag('--max-p95-latency', undefined);
  const maxP95LatencyMs = maxP95Str !== undefined ? Number(maxP95Str) : undefined;
  const maxCostStr = getFlag('--max-cost', undefined);
  const maxAvgRequestCostUsd = maxCostStr !== undefined ? Number(maxCostStr) : undefined;

  const mdOut = getFlag('--markdown', undefined);
  const junitOut = getFlag('--junit', undefined);
  const sarifOut = getFlag('--sarif', undefined);
  const csvOut = getFlag('--csv', undefined);
  const jsonOut = getFlag('--json', undefined);

  const resolvedSuitePath = path.resolve(process.cwd(), suiteArg);
  if (!fs.existsSync(resolvedSuitePath)) {
    console.error(`Error: Suite file not found: ${resolvedSuitePath}`);
    return 2;
  }

  const rawSuite = fs.readFileSync(resolvedSuitePath, 'utf8');
  const suite = parseSuiteText(rawSuite);

  const defaultModelByKind = {
    simulator: 'sim-frontier-v2',
    openai: 'gpt-4o-mini',
    gemini: 'gemini-2.5-flash',
    anthropic: 'claude-3-5-haiku-latest',
    ollama: 'qwen2.5:7b',
  };

  const apiKeyByKind = {
    simulator: '',
    openai: process.env.OPENAI_API_KEY || '',
    gemini: process.env.GEMINI_API_KEY || '',
    anthropic: process.env.ANTHROPIC_API_KEY || '',
    ollama: '',
  };

  const modelList = modelsCsv
    ? modelsCsv.split(',').map((s) => s.trim()).filter(Boolean)
    : [singleModel || defaultModelByKind[providerKind] || 'sim-frontier-v2'];

  const providers = modelList.map((m, idx) => ({
    id: `${providerKind}-${m.replace(/[^a-zA-Z0-9_-]/g, '_')}-${idx}`,
    name: `${providerKind} (${m})`,
    kind: providerKind,
    model: m,
    apiKey: apiKeyByKind[providerKind] || '',
    baseUrl,
    temperature: 0,
    maxTokens: 1024,
    timeoutMs: 30_000,
    maxRetries,
    useCache: false,
    enabled: true,
  }));

  const judgeProvider =
    judgeProviderKind || judgeModelName
      ? {
          id: 'cli-judge',
          name: `Judge (${judgeModelName || defaultModelByKind[judgeProviderKind || providerKind]})`,
          kind: judgeProviderKind || providerKind,
          model: judgeModelName || defaultModelByKind[judgeProviderKind || providerKind],
          apiKey: apiKeyByKind[judgeProviderKind || providerKind] || '',
          baseUrl,
          temperature: 0,
          maxTokens: 512,
          timeoutMs: 30_000,
          maxRetries,
          useCache: false,
          enabled: true,
        }
      : undefined;

  console.log(`\nPromptBench CLI v3.1 — Suite: ${suite.name}`);
  console.log(
    `Provider: ${providerKind} | Models: ${modelList.join(', ')} | ${suite.variants.length}v × ${modelList.length}m × ${suite.testCases.length}c (mode: ${runMode}, concurrency: ${concurrency}, repeat: ${repeatCount}×)\n`
  );

  const runRecord = await runEvalSuite({
    suite,
    providers,
    repeatCount,
    concurrency,
    runMode,
    judgeProvider,
    maxBudgetUsd,
  });

  // Render clean ASCII leaderboard table
  const pad = (str, len, right = false) => {
    const s = String(str);
    if (s.length >= len) return s.slice(0, len);
    return right ? ' '.repeat(len - s.length) + s : s + ' '.repeat(len - s.length);
  };

  console.log('┌──────────────────────────┬───────────────────┬───────────┬────────────┬──────────┬─────────────┐');
  console.log('│ Variant                  │ Model             │ Pass Rate │ Consistency│ P95 Lat  │ 100k Calls  │');
  console.log('├──────────────────────────┼───────────────────┼───────────┼────────────┼──────────┼─────────────┤');
  for (const s of runRecord.summaries) {
    console.log(
      `│ ${pad(s.variantName, 24)} │ ${pad(s.model, 17)} │ ${pad(`${s.passRate}%`, 9, true)} │ ${pad(`${s.avgConsistency}%`, 10, true)} │ ${pad(`${s.p95LatencyMs}ms`, 8, true)} │ ${pad(formatUsd(s.costPer100kUsd), 11, true)} │`
    );
  }
  console.log('└──────────────────────────┴───────────────────┴───────────┴────────────┴──────────┴─────────────┘');

  const best = runRecord.summaries.reduce(
    (m, s) => (s.passRate > m.passRate ? s : m),
    runRecord.summaries[0]
  );
  if (best) {
    const totalEvalSpend = runRecord.summaries.reduce((acc, s) => acc + s.totalCostUsd, 0);
    console.log(
      `\nBest Column: ${best.variantName} [${best.model}] — ${best.passRate}% pass rate | Eval Spend: ${formatUsd(totalEvalSpend)}${
        providerKind === 'simulator' ? ' (Built-in Simulator)' : ''
      }`
    );
  }
  if (runRecord.budgetStopped) {
    console.warn(`Warning: Evaluation stopped early after reaching budget cap ($${maxBudgetUsd}).`);
  }

  // Write requested output artifacts
  if (mdOut) {
    fs.writeFileSync(mdOut, generateMarkdownReport(suite, runRecord.summaries, runRecord.results), 'utf8');
    console.log(`Markdown report written to ${mdOut}`);
  }
  if (junitOut) {
    fs.writeFileSync(junitOut, generateJUnitXmlReport(suite, runRecord.results), 'utf8');
    console.log(`JUnit XML report written to ${junitOut}`);
  }
  if (sarifOut) {
    fs.writeFileSync(sarifOut, generateSarifReport(suite, runRecord.results), 'utf8');
    console.log(`SARIF 2.1.0 report written to ${sarifOut}`);
  }
  if (csvOut) {
    fs.writeFileSync(csvOut, generateCsvReport(suite, runRecord.results), 'utf8');
    console.log(`CSV report written to ${csvOut}`);
  }
  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify(runRecord, null, 2), 'utf8');
    console.log(`JSON run record written to ${jsonOut}`);
  }

  // Load optional baseline for regression checking
  let baselineResults;
  if (baselinePath) {
    const resolvedBase = path.resolve(process.cwd(), baselinePath);
    if (!fs.existsSync(resolvedBase)) {
      console.error(`Error: Baseline file not found: ${resolvedBase}`);
      return 2;
    }
    const parsedBase = JSON.parse(fs.readFileSync(resolvedBase, 'utf8'));
    baselineResults = Array.isArray(parsedBase) ? parsedBase : parsedBase.results;
  }

  const gate = evaluateQualityGate(suite, runRecord.summaries, runRecord.results, {
    gateMode,
    targetVariant,
    minPassRate,
    maxRegressions,
    maxP95LatencyMs,
    maxAvgRequestCostUsd,
    baselineResults,
  });

  if (!gate.passed) {
    console.error(`\nQUALITY GATE FAILED (mode: ${gate.gateMode}):`);
    for (const reason of gate.reasons) {
      console.error(`  - ${reason}`);
    }
    return 1;
  }

  if (minPassRate > 0 || baselinePath || gateMode !== 'best' || maxP95LatencyMs !== undefined || maxAvgRequestCostUsd !== undefined) {
    console.log(`\nQUALITY GATE PASSED (mode: ${gate.gateMode}).`);
  }
  return 0;
}

// Run when invoked directly from command line
const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, '$1')).toLowerCase();

if (isDirectExecution) {
  runCli()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error('Fatal CLI error:', err?.message || err);
      process.exit(1);
    });
}
