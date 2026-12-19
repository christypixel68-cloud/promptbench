import type {
  CellEvalResult,
  ColumnSummary,
  EvalRunRecord,
  EvalSuite,
  PromptVariant,
  ProviderConfig,
  RegressionDelta,
  TestCase,
  TrialSnapshot,
} from '../types';
import { evaluateAllAssertionsAsync } from './assertions';
import { invokeProvider } from './providers';
import { renderTemplate } from './template';
import { estimateCostUsd } from './tokens';

export interface RunSuiteOptions {
  suite: EvalSuite;
  providers: ProviderConfig[];
  repeatCount?: number;
  concurrency?: number;
  signal?: AbortSignal;
  onCellUpdate?: (partialOrFinal: CellEvalResult) => void;
  onCellComplete?: (result: CellEvalResult, completed: number, total: number) => void;
}

export function makeColumnKey(variantId: string, providerId: string): string {
  return `${variantId}__${providerId}`;
}

export function makeCellId(variantId: string, providerId: string, testCaseId: string): string {
  return `${variantId}__${providerId}__${testCaseId}`;
}

export function summarizeColumns(
  variants: PromptVariant[],
  providers: ProviderConfig[],
  results: CellEvalResult[]
): ColumnSummary[] {
  const summaries: ColumnSummary[] = [];

  for (const v of variants) {
    for (const p of providers) {
      const columnKey = makeColumnKey(v.id, p.id);
      const rows = results.filter((r) => r.columnKey === columnKey && !r.streaming);
      if (rows.length === 0 && results.length > 0) {
        // Still include placeholder if providers matched
        const anyForCol = results.some((r) => r.columnKey === columnKey);
        if (!anyForCol) continue;
      }
      const total = rows.length;
      const passed = rows.filter((r) => r.passed).length;
      const failed = total - passed;
      const passRate = total > 0 ? Math.round((passed / total) * 1000) / 10 : 0;
      const avgScore = total > 0 ? Math.round(rows.reduce((s, r) => s + r.score, 0) / total) : 0;
      const avgConsistency =
        total > 0 ? Math.round(rows.reduce((s, r) => s + r.consistencyRate, 0) / total) : 100;
      const flakyCount = rows.filter((r) => r.trialsCount > 1 && r.passedTrials > 0 && r.passedTrials < r.trialsCount).length;

      const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
      const avgLatencyMs = total > 0 ? Math.round(latencies.reduce((s, x) => s + x, 0) / total) : 0;
      const avgTtftMs = total > 0 ? Math.round(rows.reduce((s, r) => s + r.ttftMs, 0) / total) : 0;
      const avgTokensPerSec =
        total > 0 ? Math.round((rows.reduce((s, r) => s + r.tokensPerSec, 0) / total) * 10) / 10 : 0;
      const p95Idx = latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95)) : 0;
      const p95LatencyMs = latencies[p95Idx] ?? 0;
      const avgTokens =
        total > 0 ? Math.round(rows.reduce((s, r) => s + r.promptTokens + r.completionTokens, 0) / total) : 0;
      const totalCostUsd = rows.reduce((s, r) => s + r.estimatedCostUsd, 0);
      const avgCostPerCall = total > 0 ? totalCostUsd / total : 0;
      const costPer100kUsd = avgCostPerCall * 100_000;

      summaries.push({
        columnKey,
        variantId: v.id,
        variantName: v.name,
        providerId: p.id,
        providerName: p.name,
        model: p.model,
        total,
        passed,
        failed,
        passRate,
        avgScore,
        avgConsistency,
        flakyCount,
        avgLatencyMs,
        avgTtftMs,
        avgTokensPerSec,
        p95LatencyMs,
        avgTokens,
        totalCostUsd,
        costPer100kUsd,
        badges: [],
      });
    }
  }

  // Assign Pareto frontier badges (Best Quality, Fastest, Best Value)
  const populated = summaries.filter((s) => s.total > 0);
  if (populated.length > 0) {
    const bestQuality = populated.reduce((best, cur) =>
      cur.passRate > best.passRate || (cur.passRate === best.passRate && cur.avgScore > best.avgScore) ? cur : best
    );
    if (bestQuality.passRate > 0) bestQuality.badges.push('best-quality');

    const fastest = populated.reduce((best, cur) => (cur.avgLatencyMs < best.avgLatencyMs ? cur : best));
    if (populated.length > 1) fastest.badges.push('fastest');

    const qualifying = populated.filter((s) => s.passRate >= 70);
    if (qualifying.length > 0) {
      const bestVal = qualifying.reduce((best, cur) =>
        cur.costPer100kUsd < best.costPer100kUsd ? cur : best
      );
      if (!bestVal.badges.includes('best-quality') || qualifying.length > 1) {
        bestVal.badges.push('best-value');
      }
    }
  }

  return summaries;
}

export function computeRegressionMap(
  current: CellEvalResult[],
  baseline: CellEvalResult[] | undefined
): Record<string, RegressionDelta> {
  const map: Record<string, RegressionDelta> = {};
  if (!baseline || baseline.length === 0) return map;

  for (const cur of current) {
    const base =
      baseline.find((b) => b.id === cur.id) ??
      baseline.find((b) => b.variantId === cur.variantId && b.testCaseId === cur.testCaseId);
    if (!base) {
      map[cur.id] = { cellId: cur.id, status: 'new', scoreDelta: 0, latencyDeltaMs: 0 };
      continue;
    }
    const status =
      !base.passed && cur.passed
        ? 'fixed'
        : base.passed && !cur.passed
        ? 'regressed'
        : cur.passed
        ? 'unchanged-pass'
        : 'unchanged-fail';
    map[cur.id] = {
      cellId: cur.id,
      status,
      scoreDelta: cur.score - base.score,
      latencyDeltaMs: cur.latencyMs - base.latencyMs,
    };
  }
  return map;
}

async function evaluateCell(
  suite: EvalSuite,
  variant: PromptVariant,
  testCase: TestCase,
  provider: ProviderConfig,
  repeatCount: number,
  signal?: AbortSignal,
  onCellUpdate?: (partial: CellEvalResult) => void
): Promise<CellEvalResult> {
  const renderedSystem = renderTemplate(variant.systemPrompt, testCase.variables);
  const renderedUser = renderTemplate(variant.userTemplate, testCase.variables);
  const combinedRules = [...suite.defaultAssertions, ...testCase.assertions];
  const columnKey = makeColumnKey(variant.id, provider.id);
  const cellId = makeCellId(variant.id, provider.id, testCase.id);

  try {
    const trials: TrialSnapshot[] = [];
    let lastOutput = '';
    let lastAssertions: CellEvalResult['assertions'] = [];
    let totalLatency = 0;
    let totalTtft = 0;
    let totalTps = 0;
    let totalPromptTok = 0;
    let totalCompTok = 0;
    let totalCost = 0;
    let allCached = repeatCount > 0;
    let totalRetries = 0;

    for (let t = 0; t < repeatCount; t++) {
      const res = await invokeProvider({
        provider,
        systemPrompt: renderedSystem,
        userPrompt: renderedUser,
        temperature: variant.temperature,
        trialSeed: t,
        signal,
        onToken:
          t === 0 && onCellUpdate
            ? (partialText, ttftMs) => {
                onCellUpdate({
                  id: cellId,
                  columnKey,
                  suiteId: suite.id,
                  variantId: variant.id,
                  testCaseId: testCase.id,
                  providerId: provider.id,
                  providerName: provider.name,
                  model: provider.model,
                  renderedSystem,
                  renderedUser,
                  output: partialText,
                  streaming: true,
                  latencyMs: ttftMs,
                  ttftMs,
                  tokensPerSec: 0,
                  promptTokens: 0,
                  completionTokens: 0,
                  estimatedCostUsd: 0,
                  assertions: [],
                  passed: false,
                  score: 0,
                  trialsCount: repeatCount,
                  passedTrials: 0,
                  consistencyRate: 0,
                  scoreStdDev: 0,
                  timestamp: new Date().toISOString(),
                });
              }
            : undefined,
      });

      // Cached responses incur $0 API spend
      const estimatedCostUsd = res.cached
        ? 0
        : estimateCostUsd(
            provider.model,
            res.promptTokens,
            res.completionTokens,
            provider.kind
          );
      if (!res.cached) allCached = false;
      totalRetries += res.retriesUsed ?? 0;

      const evalOutcome = await evaluateAllAssertionsAsync(combinedRules, res.output, {
        latencyMs: res.latencyMs,
        estimatedCostUsd,
        referenceOutput: testCase.referenceOutput,
        judgeProvider: provider,
        invokeJudge:
          provider.kind !== 'simulator'
            ? async (sys, usr) => (await invokeProvider({ provider, systemPrompt: sys, userPrompt: usr, temperature: 0, signal })).output
            : undefined,
      });

      trials.push({
        trialIndex: t + 1,
        passed: evalOutcome.passed,
        score: evalOutcome.score,
        latencyMs: res.latencyMs,
        ttftMs: res.ttftMs,
        output: res.output,
      });

      lastOutput = res.output;
      lastAssertions = evalOutcome.outcomes;
      totalLatency += res.latencyMs;
      totalTtft += res.ttftMs;
      totalTps += res.tokensPerSec;
      totalPromptTok += res.promptTokens;
      totalCompTok += res.completionTokens;
      totalCost += estimatedCostUsd;
    }

    const passedTrials = trials.filter((tr) => tr.passed).length;
    const avgScore = Math.round(trials.reduce((s, tr) => s + tr.score, 0) / trials.length);
    const variance =
      trials.reduce((s, tr) => s + (tr.score - avgScore) ** 2, 0) / trials.length;
    const scoreStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
    const consistencyRate = Math.round((passedTrials / trials.length) * 100);

    return {
      id: cellId,
      columnKey,
      suiteId: suite.id,
      variantId: variant.id,
      testCaseId: testCase.id,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.model,
      renderedSystem,
      renderedUser,
      output: lastOutput,
      streaming: false,
      latencyMs: Math.round(totalLatency / trials.length),
      ttftMs: Math.round(totalTtft / trials.length),
      tokensPerSec: Math.round((totalTps / trials.length) * 10) / 10,
      promptTokens: Math.round(totalPromptTok / trials.length),
      completionTokens: Math.round(totalCompTok / trials.length),
      estimatedCostUsd: totalCost,
      cached: allCached,
      retriesUsed: totalRetries,
      assertions: lastAssertions,
      passed: passedTrials === trials.length,
      score: avgScore,
      trialsCount: trials.length,
      passedTrials,
      consistencyRate,
      scoreStdDev,
      trials,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw err;
    }
    return {
      id: cellId,
      columnKey,
      suiteId: suite.id,
      variantId: variant.id,
      testCaseId: testCase.id,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.model,
      renderedSystem,
      renderedUser,
      output: '',
      streaming: false,
      error: (err as Error).message || 'Unknown provider error',
      latencyMs: 0,
      ttftMs: 0,
      tokensPerSec: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
      assertions: [],
      passed: false,
      score: 0,
      trialsCount: repeatCount,
      passedTrials: 0,
      consistencyRate: 0,
      scoreStdDev: 0,
      timestamp: new Date().toISOString(),
    };
  }
}

export async function runEvalSuite(options: RunSuiteOptions): Promise<EvalRunRecord> {
  const {
    suite,
    providers,
    repeatCount = 1,
    concurrency = 4,
    signal,
    onCellUpdate,
    onCellComplete,
  } = options;
  const startedAt = new Date().toISOString();
  const activeProviders = providers.length > 0 ? providers : [];

  const jobs: Array<{ variant: PromptVariant; provider: ProviderConfig; testCase: TestCase }> = [];
  for (const tc of suite.testCases) {
    for (const v of suite.variants) {
      for (const p of activeProviders) {
        jobs.push({ variant: v, provider: p, testCase: tc });
      }
    }
  }

  const total = jobs.length;
  const results: CellEvalResult[] = [];
  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (cursor < jobs.length) {
      if (signal?.aborted) break;
      const idx = cursor++;
      const job = jobs[idx];
      const cell = await evaluateCell(
        suite,
        job.variant,
        job.testCase,
        job.provider,
        repeatCount,
        signal,
        onCellUpdate
      );
      results.push(cell);
      completed++;
      onCellComplete?.(cell, completed, total);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => worker());
  await Promise.all(workers);

  const summaries = summarizeColumns(suite.variants, activeProviders, results);
  return {
    id: `run-${Date.now()}`,
    suiteId: suite.id,
    suiteName: suite.name,
    startedAt,
    finishedAt: new Date().toISOString(),
    providerNames: activeProviders.map((p) => p.name),
    models: activeProviders.map((p) => p.model),
    repeatCount,
    results,
    summaries,
  };
}
