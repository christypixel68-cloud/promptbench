import type {
  CellEvalResult,
  EvalRunRecord,
  EvalSuite,
  PromptVariant,
  ProviderConfig,
  TestCase,
  VariantSummary,
} from '../types';
import { evaluateAllAssertions } from './assertions';
import { invokeProvider } from './providers';
import { renderTemplate } from './template';
import { estimateCostUsd } from './tokens';

export interface RunSuiteOptions {
  suite: EvalSuite;
  provider: ProviderConfig;
  concurrency?: number;
  signal?: AbortSignal;
  onCellComplete?: (result: CellEvalResult, completed: number, total: number) => void;
}

export function summarizeVariantResults(
  variants: PromptVariant[],
  results: CellEvalResult[]
): VariantSummary[] {
  return variants.map((v) => {
    const rows = results.filter((r) => r.variantId === v.id);
    const total = rows.length;
    const passed = rows.filter((r) => r.passed).length;
    const failed = total - passed;
    const passRate = total > 0 ? Math.round((passed / total) * 1000) / 10 : 0;
    const avgScore = total > 0 ? Math.round(rows.reduce((s, r) => s + r.score, 0) / total) : 0;
    const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
    const avgLatencyMs = total > 0 ? Math.round(latencies.reduce((s, x) => s + x, 0) / total) : 0;
    const p95Idx = latencies.length > 0 ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95)) : 0;
    const p95LatencyMs = latencies[p95Idx] ?? 0;
    const avgTokens =
      total > 0 ? Math.round(rows.reduce((s, r) => s + r.promptTokens + r.completionTokens, 0) / total) : 0;
    const totalCostUsd = rows.reduce((s, r) => s + r.estimatedCostUsd, 0);

    return {
      variantId: v.id,
      variantName: v.name,
      total,
      passed,
      failed,
      passRate,
      avgScore,
      avgLatencyMs,
      p95LatencyMs,
      avgTokens,
      totalCostUsd,
    };
  });
}

async function evaluateCell(
  suite: EvalSuite,
  variant: PromptVariant,
  testCase: TestCase,
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<CellEvalResult> {
  const renderedSystem = renderTemplate(variant.systemPrompt, testCase.variables);
  const renderedUser = renderTemplate(variant.userTemplate, testCase.variables);
  const combinedRules = [...suite.defaultAssertions, ...testCase.assertions];

  try {
    const res = await invokeProvider({
      provider,
      systemPrompt: renderedSystem,
      userPrompt: renderedUser,
      temperature: variant.temperature,
      signal,
    });

    const estimatedCostUsd = estimateCostUsd(
      provider.model,
      res.promptTokens,
      res.completionTokens,
      provider.kind
    );

    const evalOutcome = evaluateAllAssertions(combinedRules, res.output, {
      latencyMs: res.latencyMs,
      estimatedCostUsd,
      referenceOutput: testCase.referenceOutput,
    });

    return {
      id: `${variant.id}__${testCase.id}`,
      suiteId: suite.id,
      variantId: variant.id,
      testCaseId: testCase.id,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.model,
      renderedSystem,
      renderedUser,
      output: res.output,
      latencyMs: res.latencyMs,
      promptTokens: res.promptTokens,
      completionTokens: res.completionTokens,
      estimatedCostUsd,
      assertions: evalOutcome.outcomes,
      passed: evalOutcome.passed,
      score: evalOutcome.score,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw err;
    }
    return {
      id: `${variant.id}__${testCase.id}`,
      suiteId: suite.id,
      variantId: variant.id,
      testCaseId: testCase.id,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.model,
      renderedSystem,
      renderedUser,
      output: '',
      error: (err as Error).message || 'Unknown provider error',
      latencyMs: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
      assertions: [],
      passed: false,
      score: 0,
      timestamp: new Date().toISOString(),
    };
  }
}

export async function runEvalSuite(options: RunSuiteOptions): Promise<EvalRunRecord> {
  const { suite, provider, concurrency = 4, signal, onCellComplete } = options;
  const startedAt = new Date().toISOString();

  const jobs: Array<{ variant: PromptVariant; testCase: TestCase }> = [];
  for (const tc of suite.testCases) {
    for (const v of suite.variants) {
      jobs.push({ variant: v, testCase: tc });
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
      const cell = await evaluateCell(suite, job.variant, job.testCase, provider, signal);
      results.push(cell);
      completed++;
      onCellComplete?.(cell, completed, total);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, () => worker());
  await Promise.all(workers);

  const summaries = summarizeVariantResults(suite.variants, results);
  return {
    id: `run-${Date.now()}`,
    suiteId: suite.id,
    suiteName: suite.name,
    startedAt,
    finishedAt: new Date().toISOString(),
    providerName: provider.name,
    model: provider.model,
    results,
    summaries,
  };
}
