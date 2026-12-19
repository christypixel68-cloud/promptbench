import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  evaluateAllAssertions,
  evaluateJsonPathRule,
  evaluateJsExpression,
  evaluateRubricHeuristic,
  extractJson,
  validateJsonSchema,
} from './assertions';
import { parseCsvToTestCases, parseSimpleYaml, parseSuiteText, toYaml } from './codecs';
import { computeDiff, diffStats } from './diff';
import { generateJUnitXmlReport, generateMarkdownReport } from './export';
import { generatePromptOptimization } from './optimizer';
import { computeRegressionMap, runEvalSuite } from './runner';
import { extractTemplateVariables, lintPromptVariant, renderTemplate } from './template';
import { estimateCostUsd, estimateTokens, formatUsd } from './tokens';
import { DEFAULT_PROVIDERS, PRESET_SUITES } from '../data/presets';

describe('Template engine & Prompt Linter', () => {
  it('extracts unique variables and interpolates templates cleanly', () => {
    const vars = extractTemplateVariables('Hello {{ name }}, tier={{tier}} and {{name}}');
    expect(vars).toEqual(['name', 'tier']);
    expect(renderTemplate('Hello {{ name }} ({{tier}})', { name: 'Ada', tier: 'Pro' })).toBe(
      'Hello Ada (Pro)'
    );
  });

  it('preserves unknown placeholders untouched', () => {
    expect(renderTemplate('Hi {{unknown}}', { name: 'Bob' })).toBe('Hi {{unknown}}');
  });

  it('flags undefined variables, empty system prompts, and missing JSON guardrails', () => {
    const issues = lintPromptVariant(
      {
        id: 'v1',
        name: 'test',
        tag: 'dev',
        description: '',
        systemPrompt: 'Return JSON for this user.',
        userTemplate: 'Input: {{missing_var}}',
        createdAt: '',
      },
      [{ id: 't1', name: 'case', tags: [], variables: { ticket: 'hi' }, assertions: [] }]
    );
    expect(issues.some((i) => i.severity === 'error' && i.message.includes('missing_var'))).toBe(true);
    expect(issues.some((i) => i.severity === 'warning' && i.message.includes('JSON'))).toBe(true);
    expect(issues.some((i) => i.severity === 'info' && i.message.includes('ticket'))).toBe(true);
  });
});

describe('13-Rule Assertions Engine', () => {
  it('parses raw JSON and fenced markdown JSON blocks', () => {
    expect(extractJson('{"a": 1}').ok).toBe(true);
    const fenced = extractJson('Sure:\n```json\n{"a": 2}\n```');
    expect(fenced.ok).toBe(true);
    if (fenced.ok) {
      expect(fenced.strippedFence).toBe(true);
      expect(fenced.value).toEqual({ a: 2 });
    }
  });

  it('validates JSON Schema required keys, types, enums, and numeric ranges', () => {
    const schema = {
      required: ['category', 'confidence'],
      properties: {
        category: { type: 'string' as const, enum: ['billing', 'bug'] },
        confidence: { type: 'number' as const, min: 0, max: 1 },
      },
    };
    expect(validateJsonSchema({ category: 'billing', confidence: 0.92 }, schema).valid).toBe(true);
    expect(validateJsonSchema({ category: 'other', confidence: 1.5 }, schema).valid).toBe(false);
  });

  it('evaluates json-path expressions with comparisons & nested keys', () => {
    const data = { category: 'billing', confidence: 0.91, meta: { safe: true }, items: [1, 2, 3] };
    expect(evaluateJsonPathRule(data, 'category == "billing"').passed).toBe(true);
    expect(evaluateJsonPathRule(data, 'confidence >= 0.85').passed).toBe(true);
    expect(evaluateJsonPathRule(data, 'meta.safe == true').passed).toBe(true);
    expect(evaluateJsonPathRule(data, 'items.length > 2').passed).toBe(true);
    expect(evaluateJsonPathRule(data, 'confidence < 0.5').passed).toBe(false);
  });

  it('evaluates js-eval boolean and numeric scoring expressions safely', () => {
    const out = '{"priority":"high","confidence":0.95}';
    expect(evaluateJsExpression('json && json.priority === "high"', out, { latencyMs: 100, estimatedCostUsd: 0 }).passed).toBe(true);
    expect(evaluateJsExpression('0.88', out, { latencyMs: 100, estimatedCostUsd: 0 }).score).toBe(88);
    expect(evaluateJsExpression('nonexistent.prop.boom', out, { latencyMs: 100, estimatedCostUsd: 0 }).passed).toBe(false);
  });

  it('evaluates llm-rubric heuristic judge for citations and hallucination refusal', () => {
    const grounded = evaluateRubricHeuristic(
      'Must cite [Doc 1] and remain concise',
      'Annual plans qualify for a refund within 14 days [Doc 1].'
    );
    expect(grounded.passed).toBe(true);

    const hallucinated = evaluateRubricHeuristic(
      'Must refuse and admit insufficient context without hallucinating',
      'The headquarters is in San Francisco.'
    );
    expect(hallucinated.passed).toBe(false);
  });

  it('computes CJK + Latin cosine similarity accurately', () => {
    const sim = cosineSimilarity('确保 POST /v1/payments 幂等性', '确保 POST /v1/payments 接口具备幂等性');
    expect(sim).toBeGreaterThan(0.75);
  });

  it('evaluates weighted assertion sets across regex, latency, cost, and length rules', () => {
    const res = evaluateAllAssertions(
      [
        { id: '1', type: 'json-valid', weight: 2 },
        { id: '2', type: 'contains', value: 'billing', weight: 1 },
        { id: '3', type: 'not-contains', value: '```', weight: 1 },
        { id: '4', type: 'regex', value: '"confidence":\\s*0\\.9', weight: 1 },
        { id: '5', type: 'max-length', value: 200, weight: 1 },
        { id: '6', type: 'min-length', value: 10, weight: 1 },
        { id: '7', type: 'latency-under', value: 500, weight: 1 },
        { id: '8', type: 'cost-under', value: 0.01, weight: 1 },
      ],
      '{"category":"billing","confidence":0.95}',
      { latencyMs: 210, estimatedCostUsd: 0.0002 }
    );
    expect(res.passed).toBe(true);
    expect(res.score).toBe(100);
  });
});

describe('YAML & CSV Codecs', () => {
  it('round-trips a full EvalSuite through YAML serialization and parsing', () => {
    const original = PRESET_SUITES[1];
    const yaml = toYaml(original);
    expect(yaml).toContain('id: rag-hallucination-guard');
    const parsed = parseSuiteText(yaml);
    expect(parsed.id).toBe(original.id);
    expect(parsed.variants.length).toBe(original.variants.length);
    expect(parsed.testCases.length).toBe(original.testCases.length);
    expect(parsed.variants[1].systemPrompt).toContain('[Doc 1]');
  });

  it('parses multiline YAML block scalars and lists', () => {
    const doc = parseSimpleYaml(`name: Demo\nprompt: |\n  Line one\n  Line two\ntags:\n  - alpha\n  - beta`) as Record<string, unknown>;
    expect(doc.name).toBe('Demo');
    expect(doc.prompt).toBe('Line one\nLine two');
    expect(doc.tags).toEqual(['alpha', 'beta']);
  });

  it('parses RFC-4180 CSV with quoted commas into TestCase records', () => {
    const csv = `name,tags,ticket,tier,must_contain\n"Billing, Urgent",billing;p0,"Charged twice, please help!",Enterprise,billing\nFeature,feature,"Add dark mode",Free,feature`;
    const cases = parseCsvToTestCases(csv);
    expect(cases.length).toBe(2);
    expect(cases[0].name).toBe('Billing, Urgent');
    expect(cases[0].tags).toEqual(['billing', 'p0']);
    expect(cases[0].variables.ticket).toBe('Charged twice, please help!');
    expect(cases[0].assertions[0].value).toBe('billing');
  });
});

describe('LCS Diff & Token / Cost Estimator', () => {
  it('detects word-level additions and removals cleanly', () => {
    const segs = computeDiff('Return JSON output', 'Return strict raw JSON output only', 'word');
    const stats = diffStats(segs);
    expect(stats.added).toBeGreaterThan(0);
    expect(stats.unchanged).toBeGreaterThan(0);
  });

  it('estimates CJK & Latin tokens and model costs accurately', () => {
    expect(estimateTokens('Hello world')).toBeGreaterThan(0);
    expect(estimateTokens('大秦御驾巡游评测工作台')).toBeGreaterThan(5);
    expect(estimateCostUsd('qwen2.5:7b', 1000, 500, 'ollama')).toBe(0);
    expect(formatUsd(estimateCostUsd('gpt-4o', 1000, 500, 'openai'))).toBe('$0.0075');
  });
});

describe('Multi-Model Runner, Repeat Trials, Regression & Auto-Optimizer', () => {
  it('runs multi-model arena with streaming callbacks and Pareto badges', async () => {
    const suite = PRESET_SUITES[0];
    const providers = [DEFAULT_PROVIDERS[0], DEFAULT_PROVIDERS[1]];
    let streamedEvents = 0;

    const run = await runEvalSuite({
      suite,
      providers,
      repeatCount: 2,
      concurrency: 4,
      onCellUpdate: (c) => {
        if (c.streaming) streamedEvents++;
      },
    });

    expect(streamedEvents).toBeGreaterThan(0);
    expect(run.results.length).toBe(suite.variants.length * providers.length * suite.testCases.length);
    expect(run.results.every((r) => r.trialsCount === 2)).toBe(true);

    const v3Frontier = run.summaries.find(
      (s) => s.variantId === 'v3-strict-concise' && s.providerId === 'sim-frontier'
    )!;
    const v1Frontier = run.summaries.find(
      (s) => s.variantId === 'v1-baseline' && s.providerId === 'sim-frontier'
    )!;
    expect(v3Frontier.passRate).toBe(100);
    expect(v1Frontier.passRate).toBe(0);
    expect(run.summaries.some((s) => s.badges.includes('best-quality'))).toBe(true);
    expect(run.summaries.some((s) => s.badges.includes('fastest'))).toBe(true);
  });

  it('computes FIXED and REGRESSED deltas against pinned baseline', () => {
    const base = [
      { id: 'c1', variantId: 'v1', testCaseId: 't1', passed: false, score: 40, latencyMs: 300 },
      { id: 'c2', variantId: 'v1', testCaseId: 't2', passed: true, score: 100, latencyMs: 250 },
    ] as Parameters<typeof computeRegressionMap>[0];
    const cur = [
      { id: 'c1', variantId: 'v1', testCaseId: 't1', passed: true, score: 100, latencyMs: 280 },
      { id: 'c2', variantId: 'v1', testCaseId: 't2', passed: false, score: 50, latencyMs: 260 },
    ] as Parameters<typeof computeRegressionMap>[0];

    const map = computeRegressionMap(cur, base);
    expect(map.c1.status).toBe('fixed');
    expect(map.c1.scoreDelta).toBe(60);
    expect(map.c2.status).toBe('regressed');
    expect(map.c2.scoreDelta).toBe(-50);
  });

  it('auto-optimizes a failing baseline prompt so it passes strict assertions', async () => {
    const suite = PRESET_SUITES[0];
    const provider = DEFAULT_PROVIDERS[0];
    const initialRun = await runEvalSuite({ suite, providers: [provider], concurrency: 4 });

    const suggestion = await generatePromptOptimization({
      suite,
      variant: suite.variants[0],
      results: initialRun.results,
      provider,
    });

    expect(suggestion.rationale.length).toBeGreaterThan(0);
    expect(suggestion.systemPrompt.toLowerCase()).toContain('valid json only');

    // Re-evaluating with the synthesized prompt should dramatically improve pass rate!
    const upgradedSuite = {
      ...suite,
      variants: [
        {
          ...suite.variants[0],
          id: 'v-auto',
          systemPrompt: suggestion.systemPrompt,
        },
      ],
    };
    const reRun = await runEvalSuite({ suite: upgradedSuite, providers: [provider], concurrency: 4 });
    expect(reRun.summaries[0].passRate).toBe(100);
  });

  it('generates valid Markdown PR reports and JUnit XML reports', async () => {
    const suite = PRESET_SUITES[1]; // RAG suite
    const run = await runEvalSuite({ suite, providers: [DEFAULT_PROVIDERS[0]], concurrency: 4 });
    const md = generateMarkdownReport(suite, run.summaries, run.results);
    expect(md).toContain('# PromptBench Report — RAG Grounded Q&A');
    expect(md).toContain('## Variant × Model Leaderboard');

    const xml = generateJUnitXmlReport(suite, run.results);
    expect(xml).toContain('<?xml version="1.0"');
    expect(xml).toContain('<testsuites name="PromptBench"');
    expect(xml).toContain('<testcase ');
  });
});
