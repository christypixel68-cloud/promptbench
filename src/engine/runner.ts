import type {
  CellEvalResult,
  ColumnSummary,
  EvalRunRecord,
  EvaluationStatus,
  EvalSuite,
  GateCheckOptions,
  GateCheckResult,
  PromptVariant,
  ProviderConfig,
  RegressionDelta,
  RunMode,
  TestCase,
  TrialSnapshot,
} from '../types.ts';
import { evaluateAllAssertionsAsync } from './assertions.ts';
import { invokeProvider } from './providers.ts';
import { redactSecrets, sanitizeProviderSnapshots, sanitizeSuiteSecrets } from './security.ts';
import { renderTemplate } from './template.ts';
import { estimateCostUsd } from './tokens.ts';

export interface RunSuiteOptions {
  suite: EvalSuite;
  providers: ProviderConfig[];
  repeatCount?: number;
  concurrency?: number;
  runMode?: RunMode;
  judgeProvider?: ProviderConfig;
  maxBudgetUsd?: number;
  signal?: AbortSignal;
  onCellUpdate?: (partialOrFinal: CellEvalResult) => void;
  onCellComplete?: (result: CellEvalResult, completed: number, total: number) => void;
}

export function makeColumnKey(variantId: string, providerId: string): string {
  return `${variantId}__${providerId}`;
}

export function makeCellId(
  variantId: string,
  providerId: string,
  testCaseId: string,
  model?: string
): string {
  return model
    ? `${variantId}__${providerId}__${model}__${testCaseId}`
    : `${variantId}__${providerId}__${testCaseId}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx] ?? 0;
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
        const anyForCol = results.some((r) => r.columnKey === columnKey);
        if (!anyForCol) continue;
      }

      const total = rows.length;
      const passed = rows.filter((r) => r.passed).length;
      const failed = total - passed;
      const errorCount = rows.filter((r) => Boolean(r.error) || r.status === 'error').length;
      const passRate = total > 0 ? Math.round((passed / total) * 1000) / 10 : 0;
      const avgScore = total > 0 ? Math.round(rows.reduce((s, r) => s + r.score, 0) / total) : 0;
      const avgConsistency =
        total > 0 ? Math.round(rows.reduce((s, r) => s + r.consistencyRate, 0) / total) : 100;
      const flakyCount = rows.filter(
        (r) => r.trialsCount > 1 && r.passedTrials > 0 && r.passedTrials < r.trialsCount
      ).length;

      // Count live vs cached trials & compute latency percentiles from live calls when available
      let liveCalls = 0;
      let cacheHits = 0;
      const liveTrialLatencies: number[] = [];
      for (const r of rows) {
        if (r.trials && r.trials.length > 0) {
          for (const tr of r.trials) {
            if (tr.cached) {
              cacheHits++;
            } else {
              liveCalls++;
              liveTrialLatencies.push(tr.latencyMs);
            }
          }
        } else if (r.cached) {
          cacheHits++;
        } else {
          liveCalls++;
          liveTrialLatencies.push(r.latencyMs);
        }
      }

      const latencyPool = (
        liveTrialLatencies.length > 0 ? liveTrialLatencies : rows.map((r) => r.latencyMs)
      ).sort((a, b) => a - b);

      const avgLatencyMs =
        latencyPool.length > 0
          ? Math.round(latencyPool.reduce((s, x) => s + x, 0) / latencyPool.length)
          : 0;
      const p50LatencyMs = percentile(latencyPool, 0.5);
      const p95LatencyMs = percentile(latencyPool, 0.95);

      const avgTtftMs = total > 0 ? Math.round(rows.reduce((s, r) => s + r.ttftMs, 0) / total) : 0;
      const avgTokensPerSec =
        total > 0 ? Math.round((rows.reduce((s, r) => s + r.tokensPerSec, 0) / total) * 10) / 10 : 0;
      const avgTokens =
        total > 0
          ? Math.round(rows.reduce((s, r) => s + r.promptTokens + r.completionTokens, 0) / total)
          : 0;

      // Split total evaluation spend vs single-request unit cost (invariant across 1x/3x/5x repeats!)
      const totalCostUsd = rows.reduce((s, r) => s + r.estimatedCostUsd, 0);
      const avgRequestCostUsd =
        total > 0
          ? rows.reduce((s, r) => s + (r.avgRequestCostUsd ?? r.estimatedCostUsd / Math.max(1, r.trialsCount)), 0) /
            total
          : 0;
      const costPer100kUsd = avgRequestCostUsd * 100_000;
      const costPerSuccessUsd =
        passRate > 0 ? avgRequestCostUsd / (passRate / 100) : null;
      const judgeCostUsd = rows.reduce((s, r) => s + (r.judgeCostUsd ?? 0), 0);
      const cacheSavingsUsd = rows.reduce((s, r) => s + (r.cacheSavingsUsd ?? 0), 0);

      summaries.push({
        columnKey,
        variantId: v.id,
        variantName: v.name,
        variantTag: v.tag,
        providerId: p.id,
        providerName: p.name,
        providerKind: p.kind,
        model: p.model,
        total,
        passed,
        failed,
        errorCount,
        passRate,
        avgScore,
        avgConsistency,
        flakyCount,
        avgLatencyMs,
        p50LatencyMs,
        avgTtftMs,
        avgTokensPerSec,
        p95LatencyMs,
        avgTokens,
        totalCostUsd,
        avgRequestCostUsd,
        costPer100kUsd,
        costPerSuccessUsd,
        judgeCostUsd,
        cacheSavingsUsd,
        liveCalls,
        cacheHits,
        badges: [],
      });
    }
  }

  // Assign Pareto frontier badges (Best Quality, Fastest on real live calls, Best Value by Cost per Success)
  const populated = summaries.filter((s) => s.total > 0);
  if (populated.length > 0) {
    const bestQuality = populated.reduce((best, cur) =>
      cur.passRate > best.passRate ||
      (cur.passRate === best.passRate && cur.avgScore > best.avgScore)
        ? cur
        : best
    );
    if (bestQuality.passRate > 0) bestQuality.badges.push('best-quality');

    // Exclude 100%-cached columns from stealing the real model speed ranking
    const speedCandidates = populated.filter((s) => (s.liveCalls ?? 1) > 0);
    if (speedCandidates.length > 1) {
      const fastest = speedCandidates.reduce((best, cur) =>
        cur.avgLatencyMs < best.avgLatencyMs ? cur : best
      );
      fastest.badges.push('fastest');
    } else if (populated.length > 1 && speedCandidates.length === 0) {
      const fastest = populated.reduce((best, cur) =>
        cur.avgLatencyMs < best.avgLatencyMs ? cur : best
      );
      fastest.badges.push('fastest');
    }

    const qualifying = populated.filter((s) => s.passRate >= 70);
    if (qualifying.length > 0) {
      const bestVal = qualifying.reduce((best, cur) => {
        const bestCps = best.costPerSuccessUsd ?? best.costPer100kUsd;
        const curCps = cur.costPerSuccessUsd ?? cur.costPer100kUsd;
        return curCps < bestCps ? cur : best;
      });
      if (!bestVal.badges.includes('best-quality') || qualifying.length > 1) {
        bestVal.badges.push('best-value');
      }
    }
  }

  return summaries;
}

/**
 * Computes cell-level regression deltas against a pinned baseline.
 * By default (`allowCrossModel = false`), matches strictly on `(suiteId, variantId, providerId, model, testCaseId)`
 * so switching to a new model marks cells as `'new'` rather than falsely flagging cross-model regressions.
 */
export function computeRegressionMap(
  current: CellEvalResult[],
  baseline: CellEvalResult[] | undefined,
  options?: { allowCrossModel?: boolean }
): Record<string, RegressionDelta> {
  const map: Record<string, RegressionDelta> = {};
  if (!baseline || baseline.length === 0) return map;

  const allowCrossModel = Boolean(options?.allowCrossModel);

  for (const cur of current) {
    const exactMatch = baseline.find((b) => {
      if (b.id === cur.id && (!b.model || !cur.model || b.model === cur.model)) {
        return true;
      }
      const sameSuite = !b.suiteId || !cur.suiteId || b.suiteId === cur.suiteId;
      const sameProvider = !b.providerId || !cur.providerId || b.providerId === cur.providerId;
      const sameModel = !b.model || !cur.model || b.model === cur.model;
      return (
        sameSuite &&
        sameProvider &&
        sameModel &&
        b.variantId === cur.variantId &&
        b.testCaseId === cur.testCaseId
      );
    });

    const base =
      exactMatch ??
      (allowCrossModel
        ? baseline.find((b) => b.variantId === cur.variantId && b.testCaseId === cur.testCaseId)
        : undefined);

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

/**
 * Evaluates multi-policy CI quality gates (`best`, `all`, `selected`, `baseline`, `critical`)
 * plus optional latency, regression, and unit-cost SLA bounds.
 */
export function evaluateQualityGate(
  suite: EvalSuite,
  summaries: ColumnSummary[],
  results: CellEvalResult[],
  options: GateCheckOptions = {}
): GateCheckResult {
  const gateMode = options.gateMode ?? 'best';
  const minPassRate = options.minPassRate ?? 0;
  const reasons: string[] = [];

  if (summaries.length === 0) {
    return {
      passed: false,
      gateMode,
      reasons: ['No variant × model columns were evaluated.'],
      regressionCount: 0,
      evaluatedColumns: 0,
    };
  }

  let targetSummaries = summaries;
  if (gateMode === 'selected' && options.targetVariant) {
    const q = options.targetVariant.trim().toLowerCase();
    targetSummaries = summaries.filter(
      (s) =>
        s.variantId.toLowerCase() === q ||
        (s.variantTag ?? '').toLowerCase() === q ||
        s.variantName.toLowerCase().includes(q)
    );
    if (targetSummaries.length === 0) {
      return {
        passed: false,
        gateMode,
        reasons: [`Selected variant "${options.targetVariant}" matched 0 columns.`],
        regressionCount: 0,
        evaluatedColumns: 0,
      };
    }
  }

  if (gateMode === 'best') {
    const best = summaries.reduce((m, s) => (s.passRate > m.passRate ? s : m), summaries[0]);
    if (minPassRate > 0 && best.passRate < minPassRate) {
      reasons.push(
        `Best column "${best.variantName} [${best.model}]" pass rate ${best.passRate}% < required ${minPassRate}%.`
      );
    }
    targetSummaries = [best];
  } else if (gateMode === 'all' || gateMode === 'selected') {
    if (minPassRate > 0) {
      for (const s of targetSummaries) {
        if (s.passRate < minPassRate) {
          reasons.push(
            `Column "${s.variantName} [${s.model}]" pass rate ${s.passRate}% < required ${minPassRate}%.`
          );
        }
      }
    }
  } else if (gateMode === 'critical') {
    const criticalCaseIds = new Set(
      suite.testCases
        .filter(
          (tc) =>
            tc.tags.some((tag) => /^(critical|p0|security|red-team|blocker)$/i.test(tag)) ||
            tc.assertions.some((a) => a.severity === 'critical' || a.required)
        )
        .map((tc) => tc.id)
    );
    const colsToCheck = options.targetVariant ? targetSummaries : summaries;
    for (const s of colsToCheck) {
      const colCells = results.filter((r) => r.columnKey === s.columnKey && !r.streaming);
      for (const cell of colCells) {
        const isCriticalCase = criticalCaseIds.has(cell.testCaseId);
        const failedCriticalRule = cell.assertions.some((a) => !a.passed && a.status === 'error');
        if ((isCriticalCase && !cell.passed) || failedCriticalRule) {
          reasons.push(
            `Critical case/rule failed on "${s.variantName} [${s.model}]" (case: ${cell.testCaseId}).`
          );
        }
      }
      if (minPassRate > 0 && s.passRate < minPassRate) {
        reasons.push(
          `Column "${s.variantName} [${s.model}]" pass rate ${s.passRate}% < required ${minPassRate}%.`
        );
      }
    }
  }

  let regressionCount = 0;
  if (options.baselineResults && options.baselineResults.length > 0) {
    const regMap = computeRegressionMap(results, options.baselineResults);
    regressionCount = Object.values(regMap).filter((d) => d.status === 'regressed').length;
    const maxReg = options.maxRegressions ?? (gateMode === 'baseline' ? 0 : undefined);
    if (maxReg !== undefined && regressionCount > maxReg) {
      reasons.push(
        `Detected ${regressionCount} regression(s) against baseline (max allowed: ${maxReg}).`
      );
    }
  } else if (gateMode === 'baseline') {
    reasons.push('Gate mode "baseline" requires a baseline file (--baseline / --fail-on-regression).');
  }

  if (options.maxP95LatencyMs !== undefined) {
    for (const s of targetSummaries) {
      if (s.p95LatencyMs > options.maxP95LatencyMs) {
        reasons.push(
          `Column "${s.variantName} [${s.model}]" P95 latency ${s.p95LatencyMs}ms > SLA ${options.maxP95LatencyMs}ms.`
        );
      }
    }
  }

  if (options.maxAvgRequestCostUsd !== undefined) {
    for (const s of targetSummaries) {
      const unitCost = s.avgRequestCostUsd ?? 0;
      if (unitCost > options.maxAvgRequestCostUsd) {
        reasons.push(
          `Column "${s.variantName} [${s.model}]" avg request cost $${unitCost.toFixed(6)} > cap $${options.maxAvgRequestCostUsd}.`
        );
      }
    }
  }

  return {
    passed: reasons.length === 0,
    gateMode,
    reasons,
    regressionCount,
    evaluatedColumns: targetSummaries.length,
  };
}

async function evaluateCell(
  suite: EvalSuite,
  variant: PromptVariant,
  testCase: TestCase,
  provider: ProviderConfig,
  repeatCount: number,
  runMode: RunMode,
  judgeProvider?: ProviderConfig,
  signal?: AbortSignal,
  onCellUpdate?: (partial: CellEvalResult) => void
): Promise<CellEvalResult> {
  const renderedSystem = renderTemplate(variant.systemPrompt, testCase.variables);
  const renderedUser = renderTemplate(variant.userTemplate, testCase.variables);
  const combinedRules = [...suite.defaultAssertions, ...testCase.assertions];
  const columnKey = makeColumnKey(variant.id, provider.id);
  const cellId = makeCellId(variant.id, provider.id, testCase.id, provider.model);
  const allowDynamicJsEval = suite.untrusted ? Boolean(suite.allowDynamicJsEval) : suite.allowDynamicJsEval ?? true;
  const activeJudge = judgeProvider ?? provider;

  // Cache policy per RunMode:
  // - `strict`: always bypass cache
  // - `standard`: bypass cache whenever repeatCount > 1 so stability trials are genuinely independent
  // - `debug`: allow cache on trial 0
  const shouldBypassCache = runMode === 'strict' || repeatCount > 1;

  try {
    const trials: TrialSnapshot[] = [];
    let totalLatency = 0;
    let totalTtft = 0;
    let totalTps = 0;
    let totalPromptTok = 0;
    let totalCompTok = 0;
    let totalEvalCost = 0;
    let totalUnitRequestCost = 0;
    let totalJudgeCost = 0;
    let totalCacheSavings = 0;
    let allCached = repeatCount > 0;
    let totalRetries = 0;
    let anyOfficialTokens = false;

    for (let t = 0; t < repeatCount; t++) {
      const res = await invokeProvider({
        provider,
        systemPrompt: renderedSystem,
        userPrompt: renderedUser,
        temperature: variant.temperature,
        trialSeed: t,
        bypassCache: shouldBypassCache || t > 0,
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

      const customPricing = {
        inputPer1M: provider.customInputCostPer1M,
        outputPer1M: provider.customOutputCostPer1M,
      };
      const unitRequestCostUsd = estimateCostUsd(
        provider.model,
        res.promptTokens,
        res.completionTokens,
        provider.kind,
        customPricing
      );
      const trialEvalCostUsd = res.cached ? 0 : unitRequestCostUsd;
      const trialCacheSavingsUsd = res.cached ? unitRequestCostUsd : 0;

      if (!res.cached) allCached = false;
      if (res.tokenCountSource === 'official') anyOfficialTokens = true;
      totalRetries += res.retriesUsed ?? 0;

      let trialJudgeCostUsd = 0;
      const evalOutcome = await evaluateAllAssertionsAsync(combinedRules, res.output, {
        latencyMs: res.latencyMs,
        // Always evaluate cost-under SLA against true single-request cost even if served from cache
        estimatedCostUsd: unitRequestCostUsd,
        referenceOutput: testCase.referenceOutput,
        runMode,
        allowDynamicJsEval,
        judgeProvider: activeJudge,
        onJudgeCost: (c) => {
          trialJudgeCostUsd += c;
        },
        invokeJudge:
          activeJudge.kind !== 'simulator'
            ? async (sys, usr) => {
                const jRes = await invokeProvider({
                  provider: activeJudge,
                  systemPrompt: sys,
                  userPrompt: usr,
                  temperature: 0,
                  bypassCache: runMode === 'strict',
                  signal,
                });
                const jCost = jRes.cached
                  ? 0
                  : estimateCostUsd(
                      activeJudge.model,
                      jRes.promptTokens,
                      jRes.completionTokens,
                      activeJudge.kind,
                      {
                        inputPer1M: activeJudge.customInputCostPer1M,
                        outputPer1M: activeJudge.customOutputCostPer1M,
                      }
                    );
                return { output: jRes.output, costUsd: jCost };
              }
            : undefined,
      });

      trials.push({
        trialIndex: t + 1,
        passed: evalOutcome.passed,
        status: evalOutcome.status,
        score: evalOutcome.score,
        assertions: evalOutcome.outcomes,
        latencyMs: res.latencyMs,
        ttftMs: res.ttftMs,
        tokensPerSec: res.tokensPerSec,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        tokenCountSource: res.tokenCountSource ?? 'estimated',
        estimatedCostUsd: trialEvalCostUsd + trialJudgeCostUsd,
        unitRequestCostUsd,
        judgeCostUsd: trialJudgeCostUsd,
        cached: Boolean(res.cached),
        retriesUsed: res.retriesUsed ?? 0,
        output: res.output,
      });

      totalLatency += res.latencyMs;
      totalTtft += res.ttftMs;
      totalTps += res.tokensPerSec;
      totalPromptTok += res.promptTokens;
      totalCompTok += res.completionTokens;
      totalEvalCost += trialEvalCostUsd;
      totalUnitRequestCost += unitRequestCostUsd;
      totalJudgeCost += trialJudgeCostUsd;
      totalCacheSavings += trialCacheSavingsUsd;
    }

    const passedTrials = trials.filter((tr) => tr.passed).length;
    const avgScore = Math.round(trials.reduce((s, tr) => s + tr.score, 0) / trials.length);
    const variance =
      trials.reduce((s, tr) => s + (tr.score - avgScore) ** 2, 0) / trials.length;
    const scoreStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
    const consistencyRate = Math.round((passedTrials / trials.length) * 100);

    // Preserve the FIRST FAILED trial as the cell's primary diagnostic view so flaky/first-run
    // failures are never overwritten by a later passing trial!
    const representative = trials.find((tr) => !tr.passed) ?? trials[trials.length - 1];
    const hasErrorTrial = trials.some((tr) => tr.status === 'error' || Boolean(tr.error));
    const hasInconclusiveTrial = trials.some((tr) => tr.status === 'inconclusive');
    const overallPassed = passedTrials === trials.length;
    const cellStatus: EvaluationStatus = hasErrorTrial
      ? 'error'
      : hasInconclusiveTrial && !overallPassed
      ? 'inconclusive'
      : overallPassed
      ? representative.status ?? 'passed'
      : 'failed';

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
      output: representative.output,
      streaming: false,
      cached: allCached,
      retriesUsed: totalRetries,
      status: cellStatus,
      representativeTrialIndex: representative.trialIndex,
      latencyMs: Math.round(totalLatency / trials.length),
      ttftMs: Math.round(totalTtft / trials.length),
      tokensPerSec: Math.round((totalTps / trials.length) * 10) / 10,
      promptTokens: Math.round(totalPromptTok / trials.length),
      completionTokens: Math.round(totalCompTok / trials.length),
      tokenCountSource: anyOfficialTokens ? 'official' : 'estimated',
      estimatedCostUsd: totalEvalCost + totalJudgeCost,
      avgRequestCostUsd: totalUnitRequestCost / trials.length,
      judgeCostUsd: totalJudgeCost,
      cacheSavingsUsd: totalCacheSavings,
      assertions: representative.assertions ?? [],
      passed: overallPassed,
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
    const safeError = redactSecrets((err as Error).message || 'Unknown provider error');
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
      error: safeError,
      status: 'error',
      latencyMs: 0,
      ttftMs: 0,
      tokensPerSec: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
      avgRequestCostUsd: 0,
      judgeCostUsd: 0,
      cacheSavingsUsd: 0,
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
    runMode = 'standard',
    judgeProvider,
    maxBudgetUsd,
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
  let cumulativeCost = 0;
  let budgetStopped = false;

  async function worker() {
    while (cursor < jobs.length) {
      if (signal?.aborted || budgetStopped) break;
      const idx = cursor++;
      const job = jobs[idx];
      const cell = await evaluateCell(
        suite,
        job.variant,
        job.testCase,
        job.provider,
        repeatCount,
        runMode,
        judgeProvider,
        signal,
        onCellUpdate
      );
      results.push(cell);
      cumulativeCost += cell.estimatedCostUsd;
      completed++;
      onCellComplete?.(cell, completed, total);

      if (maxBudgetUsd !== undefined && maxBudgetUsd > 0 && cumulativeCost >= maxBudgetUsd) {
        budgetStopped = true;
        break;
      }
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
    runMode,
    providerNames: activeProviders.map((p) => p.name),
    models: activeProviders.map((p) => p.model),
    repeatCount,
    budgetStopped,
    suiteSnapshot: sanitizeSuiteSecrets(suite),
    providerConfigsSnapshot: sanitizeProviderSnapshots(activeProviders),
    results,
    summaries,
  };
}
