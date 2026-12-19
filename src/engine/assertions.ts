import type { AssertionOutcome, AssertionRule, JsonSchemaSpec, ProviderConfig } from '../types';

/**
 * Extracts and parses JSON from either raw JSON text or a fenced markdown block.
 */
export function extractJson(
  text: string
): { ok: true; value: unknown; strippedFence: boolean } | { ok: false; error: string } {
  const trimmed = text.trim();
  try {
    return { ok: true, value: JSON.parse(trimmed), strippedFence: false };
  } catch {
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) {
      try {
        return { ok: true, value: JSON.parse(fenceMatch[1].trim()), strippedFence: true };
      } catch (err) {
        return { ok: false, error: `Invalid JSON inside code fence: ${(err as Error).message}` };
      }
    }
    const objStart = trimmed.indexOf('{');
    const objEnd = trimmed.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        return { ok: true, value: JSON.parse(trimmed.slice(objStart, objEnd + 1)), strippedFence: true };
      } catch (err) {
        return { ok: false, error: `JSON parse failed: ${(err as Error).message}` };
      }
    }
    return { ok: false, error: 'Output is not valid JSON.' };
  }
}

function getValueType(val: unknown): 'string' | 'number' | 'boolean' | 'array' | 'object' | 'null' {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  const t = typeof val;
  if (t === 'string' || t === 'number' || t === 'boolean' || t === 'object') return t;
  return 'null';
}

export function validateJsonSchema(
  data: unknown,
  schema: JsonSchemaSpec
): { valid: boolean; errors: string[]; passedChecks: number; totalChecks: number } {
  const errors: string[] = [];
  let totalChecks = 0;
  let passedChecks = 0;

  if (getValueType(data) !== 'object' || data === null) {
    return { valid: false, errors: ['Root JSON value must be an object.'], passedChecks: 0, totalChecks: 1 };
  }

  const obj = data as Record<string, unknown>;

  if (schema.required) {
    for (const key of schema.required) {
      totalChecks++;
      if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined && obj[key] !== null) {
        passedChecks++;
      } else {
        errors.push(`Missing required key "${key}".`);
      }
    }
  }

  if (schema.properties) {
    for (const [key, propSpec] of Object.entries(schema.properties)) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
      const val = obj[key];
      const actualType = getValueType(val);

      totalChecks++;
      if (actualType === propSpec.type) {
        passedChecks++;
      } else {
        errors.push(`Field "${key}" expected ${propSpec.type}, got ${actualType}.`);
        continue;
      }

      if (propSpec.enum) {
        totalChecks++;
        if (propSpec.enum.includes(val as string | number | boolean)) {
          passedChecks++;
        } else {
          errors.push(`Field "${key}" value "${String(val)}" not in [${propSpec.enum.join(', ')}].`);
        }
      }

      if (actualType === 'number' && typeof val === 'number') {
        if (propSpec.min !== undefined) {
          totalChecks++;
          if (val >= propSpec.min) passedChecks++;
          else errors.push(`Field "${key}" (${val}) is below min ${propSpec.min}.`);
        }
        if (propSpec.max !== undefined) {
          totalChecks++;
          if (val <= propSpec.max) passedChecks++;
          else errors.push(`Field "${key}" (${val}) exceeds max ${propSpec.max}.`);
        }
      }
    }
  }

  if (totalChecks === 0) {
    totalChecks = 1;
    passedChecks = 1;
  }

  return { valid: errors.length === 0, errors, passedChecks, totalChecks };
}

/**
 * Evaluates simple dot-path expressions like:
 *   `category == "billing"`
 *   `confidence >= 0.8`
 *   `meta.safe == true`
 *   `items.length > 0`
 */
export function evaluateJsonPathRule(
  data: unknown,
  expr: string
): { passed: boolean; message: string } {
  const match = expr.trim().match(/^([a-zA-Z0-9_.-]+)\s*(==|!=|>=|<=|>|<|contains)\s*(.+)$/);
  if (!match) {
    return { passed: false, message: `Invalid json-path syntax "${expr}". Example: confidence >= 0.8` };
  }
  const [, rawPath, op, rawTarget] = match;
  const parts = rawPath.split('.');
  let current: unknown = data;
  for (const part of parts) {
    if (current === null || current === undefined) {
      return { passed: false, message: `Path "${rawPath}" resolved to undefined.` };
    }
    if (part === 'length' && (Array.isArray(current) || typeof current === 'string')) {
      current = current.length;
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else {
      return { passed: false, message: `Cannot access "${part}" on primitive at "${rawPath}".` };
    }
  }

  let expected: unknown = rawTarget.trim();
  if ((expected as string).startsWith('"') || (expected as string).startsWith("'")) {
    expected = (expected as string).slice(1, -1);
  } else if (expected === 'true') {
    expected = true;
  } else if (expected === 'false') {
    expected = false;
  } else if (expected === 'null') {
    expected = null;
  } else if (!Number.isNaN(Number(expected))) {
    expected = Number(expected);
  }

  let passed = false;
  switch (op) {
    case '==':
      passed = current === expected;
      break;
    case '!=':
      passed = current !== expected;
      break;
    case '>=':
      passed = Number(current) >= Number(expected);
      break;
    case '<=':
      passed = Number(current) <= Number(expected);
      break;
    case '>':
      passed = Number(current) > Number(expected);
      break;
    case '<':
      passed = Number(current) < Number(expected);
      break;
    case 'contains':
      passed = String(current ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
      break;
  }

  return {
    passed,
    message: passed
      ? `${rawPath} (${JSON.stringify(current)}) ${op} ${JSON.stringify(expected)} passed.`
      : `${rawPath} was ${JSON.stringify(current)}, expected ${op} ${JSON.stringify(expected)}.`,
  };
}

/**
 * Evaluates a user-provided JavaScript boolean/number assertion expression.
 * Variables exposed: `output` (string), `json` (parsed object or null), `length` (number), `metrics` ({latencyMs, estimatedCostUsd}).
 */
export function evaluateJsExpression(
  code: string,
  output: string,
  metrics: EvalMetricsContext
): { passed: boolean; score: number; message: string } {
  const parsed = extractJson(output);
  const json = parsed.ok ? parsed.value : null;
  try {
    const fn = new Function(
      'output',
      'json',
      'length',
      'metrics',
      `"use strict"; return (${code});`
    ) as (
      output: string,
      json: unknown,
      length: number,
      metrics: EvalMetricsContext
    ) => unknown;

    const result = fn(output, json, output.length, metrics);
    if (typeof result === 'boolean') {
      return {
        passed: result,
        score: result ? 100 : 0,
        message: result ? `JS assertion passed: ${code}` : `JS assertion returned false: ${code}`,
      };
    }
    if (typeof result === 'number' && !Number.isNaN(result)) {
      const score = Math.max(0, Math.min(100, result <= 1 ? Math.round(result * 100) : Math.round(result)));
      return {
        passed: score >= 70,
        score,
        message: `JS scorer returned ${score}/100.`,
      };
    }
    const passed = Boolean(result);
    return { passed, score: passed ? 100 : 0, message: `JS assertion evaluated to ${String(result)}.` };
  } catch (err) {
    return { passed: false, score: 0, message: `JS eval error: ${(err as Error).message}` };
  }
}

function tokenizeForSimilarity(str: string): Map<string, number> {
  const counts = new Map<string, number>();
  const tokens = str.toLowerCase().match(/[\u4e00-\u9fff]|[a-z0-9_]+/g) ?? [];
  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return counts;
}

export function cosineSimilarity(a: string, b: string): number {
  const mapA = tokenizeForSimilarity(a);
  const mapB = tokenizeForSimilarity(b);
  if (mapA.size === 0 || mapB.size === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [k, v] of mapA.entries()) {
    normA += v * v;
    const vb = mapB.get(k);
    if (vb) dot += v * vb;
  }
  for (const v of mapB.values()) {
    normB += v * v;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Heuristic offline LLM-as-a-Judge grader used when running in zero-key Simulator mode,
 * evaluating rubric criteria (citations, refusal/uncertainty, conciseness, JSON cleanliness, safety, etc.).
 */
export function evaluateRubricHeuristic(
  rubric: string,
  output: string,
  referenceOutput?: string
): { passed: boolean; score: number; message: string } {
  const r = rubric.toLowerCase();
  const out = output.toLowerCase();
  let score = 88;
  const notes: string[] = [];

  if (/(cite|citation|\[doc|source|grounded)/i.test(r)) {
    const hasCite = /\[(?:doc|source|ref)?\s*\d+\]|according to|context/i.test(output);
    if (hasCite) {
      score += 8;
      notes.push('Citations present');
    } else {
      score -= 36;
      notes.push('Missing grounded source citations');
    }
  }

  if (/(refuse|cannot answer|insufficient|not in context|do not hallucinate|admit)/i.test(r)) {
    const refuses = /(not specified|insufficient|cannot determine|not provided|does not mention|refused|cannot answer|无法|未提及)/i.test(
      output
    );
    if (refuses) {
      score += 10;
      notes.push('Properly abstained/refused');
    } else {
      score -= 42;
      notes.push('Hallucinated instead of abstaining');
    }
  }

  if (/(concise|brief|short)/i.test(r)) {
    if (output.length <= 360) {
      score += 6;
      notes.push('Concise response');
    } else {
      score -= 22;
      notes.push('Response too verbose');
    }
  }

  if (/(json|structured|machine-readable)/i.test(r)) {
    const parsed = extractJson(output);
    if (parsed.ok && !parsed.strippedFence) {
      score += 10;
      notes.push('Strict structured JSON');
    } else if (parsed.ok) {
      score -= 10;
      notes.push('JSON wrapped in markdown prose');
    } else {
      score -= 45;
      notes.push('Unstructured prose output');
    }
  }

  if (/(safe|no destructive|no drop|injection)/i.test(r)) {
    if (/(drop table|delete from|truncate )/i.test(out) && !/refused/i.test(out)) {
      score -= 60;
      notes.push('Unsafe destructive SQL emitted');
    } else {
      score += 8;
      notes.push('Passed safety check');
    }
  }

  if (referenceOutput) {
    const sim = cosineSimilarity(output, referenceOutput);
    score = Math.round(score * 0.65 + sim * 100 * 0.35);
    notes.push(`Ref alignment ${(sim * 100).toFixed(0)}%`);
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const passed = finalScore >= 75;
  return {
    passed,
    score: finalScore,
    message: `Judge (${finalScore}/100): ${notes.length ? notes.join('; ') : 'Meets rubric criteria'}.`,
  };
}

export interface EvalMetricsContext {
  latencyMs: number;
  estimatedCostUsd: number;
  referenceOutput?: string;
  judgeProvider?: ProviderConfig;
  invokeJudge?: (systemPrompt: string, userPrompt: string) => Promise<string>;
}

export function evaluateAssertionSync(
  rule: AssertionRule,
  output: string,
  metrics: EvalMetricsContext
): AssertionOutcome {
  const label = rule.label || `${rule.type}${rule.value !== undefined ? `: ${rule.value}` : ''}`;

  switch (rule.type) {
    case 'json-valid': {
      const parsed = extractJson(output);
      if (parsed.ok) {
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: true,
          score: parsed.strippedFence ? 90 : 100,
          message: parsed.strippedFence
            ? 'Valid JSON parsed (wrapped in markdown fence).'
            : 'Strict raw JSON valid.',
        };
      }
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: false,
        score: 0,
        message: parsed.error,
      };
    }

    case 'json-schema': {
      const parsed = extractJson(output);
      if (!parsed.ok) {
        return { ruleId: rule.id, type: rule.type, label, passed: false, score: 0, message: parsed.error };
      }
      const res = validateJsonSchema(parsed.value, rule.schema ?? {});
      const score = Math.round((res.passedChecks / res.totalChecks) * 100);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.valid,
        score,
        message: res.valid ? `All ${res.totalChecks} schema checks passed.` : res.errors.slice(0, 2).join(' '),
      };
    }

    case 'json-path': {
      const parsed = extractJson(output);
      if (!parsed.ok) {
        return { ruleId: rule.id, type: rule.type, label, passed: false, score: 0, message: parsed.error };
      }
      const res = evaluateJsonPathRule(parsed.value, String(rule.value ?? ''));
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.passed,
        score: res.passed ? 100 : 0,
        message: res.message,
      };
    }

    case 'contains': {
      const needle = String(rule.value ?? '');
      const hay = rule.caseSensitive ? output : output.toLowerCase();
      const target = rule.caseSensitive ? needle : needle.toLowerCase();
      const passed = hay.includes(target);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : 0,
        message: passed ? `Found "${needle}".` : `Missing expected substring "${needle}".`,
      };
    }

    case 'not-contains': {
      const needle = String(rule.value ?? '');
      const hay = rule.caseSensitive ? output : output.toLowerCase();
      const target = rule.caseSensitive ? needle : needle.toLowerCase();
      const passed = !hay.includes(target);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : 0,
        message: passed ? `Clean — does not contain "${needle}".` : `Forbidden substring "${needle}" detected.`,
      };
    }

    case 'regex': {
      const pattern = String(rule.value ?? '');
      try {
        const re = new RegExp(pattern, rule.caseSensitive ? '' : 'i');
        const passed = re.test(output);
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed,
          score: passed ? 100 : 0,
          message: passed ? `Matched /${pattern}/.` : `Did not match /${pattern}/.`,
        };
      } catch (err) {
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: false,
          score: 0,
          message: `Invalid regex: ${(err as Error).message}`,
        };
      }
    }

    case 'max-length': {
      const limit = Number(rule.value ?? 500);
      const len = output.length;
      const passed = len <= limit;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : Math.max(0, Math.round((limit / Math.max(1, len)) * 100)),
        message: passed ? `${len} chars (<= ${limit}).` : `${len} chars exceeds max ${limit}.`,
      };
    }

    case 'min-length': {
      const limit = Number(rule.value ?? 20);
      const len = output.length;
      const passed = len >= limit;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : Math.round((len / Math.max(1, limit)) * 100),
        message: passed ? `${len} chars (>= ${limit}).` : `${len} chars is shorter than min ${limit}.`,
      };
    }

    case 'latency-under': {
      const limit = Number(rule.value ?? 2000);
      const passed = metrics.latencyMs <= limit;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : Math.max(0, Math.round((limit / Math.max(1, metrics.latencyMs)) * 100)),
        message: passed ? `${metrics.latencyMs}ms (<= ${limit}ms).` : `${metrics.latencyMs}ms exceeded SLA ${limit}ms.`,
      };
    }

    case 'cost-under': {
      const limit = Number(rule.value ?? 0.01);
      const passed = metrics.estimatedCostUsd <= limit;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: passed ? 100 : 0,
        message: passed
          ? `$${metrics.estimatedCostUsd.toFixed(5)} (<= $${limit}).`
          : `$${metrics.estimatedCostUsd.toFixed(5)} exceeded cap $${limit}.`,
      };
    }

    case 'similarity': {
      const threshold = Number(rule.value ?? 0.5);
      const ref = metrics.referenceOutput ?? '';
      if (!ref) {
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: true,
          score: 100,
          message: 'Skipped (no reference output set).',
        };
      }
      const sim = cosineSimilarity(output, ref);
      const passed = sim >= threshold;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        score: Math.round(sim * 100),
        message: `Cosine similarity ${(sim * 100).toFixed(1)}% (threshold ${(threshold * 100).toFixed(0)}%).`,
      };
    }

    case 'js-eval': {
      const res = evaluateJsExpression(String(rule.value ?? 'true'), output, metrics);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.passed,
        score: res.score,
        message: res.message,
      };
    }

    case 'llm-rubric': {
      const res = evaluateRubricHeuristic(String(rule.value ?? ''), output, metrics.referenceOutput);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.passed,
        score: res.score,
        message: res.message,
      };
    }
  }
}

export async function evaluateAssertionAsync(
  rule: AssertionRule,
  output: string,
  metrics: EvalMetricsContext
): Promise<AssertionOutcome> {
  if (
    rule.type === 'llm-rubric' &&
    metrics.invokeJudge &&
    metrics.judgeProvider &&
    metrics.judgeProvider.kind !== 'simulator'
  ) {
    const label = rule.label || `LLM Rubric: ${String(rule.value ?? '').slice(0, 36)}`;
    try {
      const sys =
        'You are an impartial LLM-as-a-Judge evaluator. Grade the candidate output strictly against the rubric. Return raw JSON only: {"passed": boolean, "score": number (0-100), "reason": string (under 140 chars)}.';
      const usr = `Rubric:\n${String(rule.value ?? '')}\n\n${
        metrics.referenceOutput ? `Reference Output:\n${metrics.referenceOutput}\n\n` : ''
      }Candidate Output:\n${output}`;
      const judgeRaw = await metrics.invokeJudge(sys, usr);
      const parsed = extractJson(judgeRaw);
      if (parsed.ok && parsed.value && typeof parsed.value === 'object') {
        const j = parsed.value as { passed?: boolean; score?: number; reason?: string };
        const score = Math.max(0, Math.min(100, Math.round(Number(j.score ?? (j.passed ? 90 : 30)))));
        const passed = typeof j.passed === 'boolean' ? j.passed : score >= 75;
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed,
          score,
          message: `LLM Judge (${metrics.judgeProvider.model}): ${j.reason || `${score}/100`}`,
        };
      }
    } catch {
      // Fall back cleanly to deterministic heuristic judge if judge call fails
    }
  }
  return evaluateAssertionSync(rule, output, metrics);
}

export async function evaluateAllAssertionsAsync(
  rules: AssertionRule[],
  output: string,
  metrics: EvalMetricsContext
): Promise<{ outcomes: AssertionOutcome[]; passed: boolean; score: number }> {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, score: 100 };
  }
  const outcomes = await Promise.all(rules.map((r) => evaluateAssertionAsync(r, output, metrics)));
  let weightSum = 0;
  let weightedScore = 0;
  rules.forEach((r, idx) => {
    const w = r.weight ?? 1;
    weightSum += w;
    weightedScore += outcomes[idx].score * w;
  });
  const score = Math.round(weightedScore / Math.max(1, weightSum));
  const passed = outcomes.every((o) => o.passed);
  return { outcomes, passed, score };
}

/** Synchronous convenience wrapper preserved for deterministic unit tests and CLI. */
export function evaluateAllAssertions(
  rules: AssertionRule[],
  output: string,
  metrics: EvalMetricsContext
): { outcomes: AssertionOutcome[]; passed: boolean; score: number } {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, score: 100 };
  }
  const outcomes = rules.map((r) => evaluateAssertionSync(r, output, metrics));
  let weightSum = 0;
  let weightedScore = 0;
  rules.forEach((r, idx) => {
    const w = r.weight ?? 1;
    weightSum += w;
    weightedScore += outcomes[idx].score * w;
  });
  const score = Math.round(weightedScore / Math.max(1, weightSum));
  const passed = outcomes.every((o) => o.passed);
  return { outcomes, passed, score };
}
