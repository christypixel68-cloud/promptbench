import { describe, expect, it } from 'vitest';
import { cosineSimilarity, evaluateAllAssertions, extractJson, validateJsonSchema } from './assertions';
import { computeDiff, diffStats } from './diff';
import { extractTemplateVariables, lintPromptVariant, renderTemplate } from './template';
import { estimateCostUsd, estimateTokens, formatUsd } from './tokens';
import { PRESET_SUITES, DEFAULT_PROVIDERS } from '../data/presets';
import { runEvalSuite } from './runner';

describe('Template engine & linter', () => {
  it('extracts and interpolates variables cleanly', () => {
    const vars = extractTemplateVariables('Hello {{ name }}, tier={{tier}} and {{name}}');
    expect(vars).toEqual(['name', 'tier']);
    expect(renderTemplate('Hello {{ name }} ({{tier}})', { name: 'Ada', tier: 'Pro' })).toBe(
      'Hello Ada (Pro)'
    );
  });

  it('flags undefined variables and missing JSON guardrails', () => {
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
  });
});

describe('Assertions & JSON Schema validator', () => {
  it('parses raw JSON and fenced JSON blocks', () => {
    expect(extractJson('{"a": 1}').ok).toBe(true);
    const fenced = extractJson('Sure:\n```json\n{"a": 2}\n```');
    expect(fenced.ok).toBe(true);
    if (fenced.ok) {
      expect(fenced.strippedFence).toBe(true);
      expect(fenced.value).toEqual({ a: 2 });
    }
  });

  it('validates required keys, types, enums, and numeric ranges', () => {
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

  it('computes CJK + Latin cosine similarity', () => {
    const sim = cosineSimilarity('确保 POST /v1/payments 幂等性', '确保 POST /v1/payments 接口具备幂等性');
    expect(sim).toBeGreaterThan(0.75);
  });

  it('evaluates weighted assertion sets accurately', () => {
    const res = evaluateAllAssertions(
      [
        { id: '1', type: 'json-valid', weight: 2 },
        { id: '2', type: 'contains', value: 'billing', weight: 1 },
        { id: '3', type: 'latency-under', value: 500, weight: 1 },
      ],
      '{"category":"billing"}',
      { latencyMs: 210, estimatedCostUsd: 0.0002 }
    );
    expect(res.passed).toBe(true);
    expect(res.score).toBe(100);
  });
});

describe('LCS diff & token estimator', () => {
  it('detects word-level additions and removals', () => {
    const segs = computeDiff('Return JSON output', 'Return strict raw JSON output only', 'word');
    const stats = diffStats(segs);
    expect(stats.added).toBeGreaterThan(0);
    expect(stats.unchanged).toBeGreaterThan(0);
  });

  it('estimates tokens and USD cost across models', () => {
    expect(estimateTokens('Hello world')).toBeGreaterThan(0);
    expect(estimateTokens('秦始皇骑自行车')).toBeGreaterThan(3);
    expect(estimateCostUsd('ollama-model', 1000, 500, 'ollama')).toBe(0);
    expect(formatUsd(estimateCostUsd('gpt-4o', 1000, 500, 'openai'))).toBe('$0.0075');
  });
});

describe('End-to-end eval runner', () => {
  it('executes preset suite and shows v3 outperforming v1 baseline', async () => {
    const suite = PRESET_SUITES[0];
    const simProvider = DEFAULT_PROVIDERS[0];
    const run = await runEvalSuite({ suite, provider: simProvider, concurrency: 4 });
    expect(run.results.length).toBe(suite.variants.length * suite.testCases.length);
    const v1 = run.summaries.find((s) => s.variantId === 'v1-baseline')!;
    const v3 = run.summaries.find((s) => s.variantId === 'v3-strict-concise')!;
    expect(v3.passRate).toBe(100);
    expect(v3.passRate).toBeGreaterThan(v1.passRate);
  });
});
