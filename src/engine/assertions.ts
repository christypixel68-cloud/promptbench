import type { AssertionOutcome, AssertionRule, JsonSchemaSpec } from '../types';

/**
 * Extracts and parses JSON from either raw JSON text or a fenced markdown block.
 */
export function extractJson(text: string): { ok: true; value: unknown; strippedFence: boolean } | { ok: false; error: string } {
  const trimmed = text.trim();
  try {
    return { ok: true, value: JSON.parse(trimmed), strippedFence: false };
  } catch {
    // Try extracting ```json ... ``` or first {...} / [...] block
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

export function validateJsonSchema(data: unknown, schema: JsonSchemaSpec): { valid: boolean; errors: string[]; passedChecks: number; totalChecks: number } {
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

export interface EvalMetricsContext {
  latencyMs: number;
  estimatedCostUsd: number;
  referenceOutput?: string;
}

export function evaluateAssertion(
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
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: false,
          score: 0,
          message: parsed.error,
        };
      }
      const res = validateJsonSchema(parsed.value, rule.schema ?? {});
      const score = Math.round((res.passedChecks / res.totalChecks) * 100);
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.valid,
        score,
        message: res.valid
          ? `All ${res.totalChecks} schema checks passed.`
          : res.errors.slice(0, 2).join(' '),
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
  }
}

export function evaluateAllAssertions(
  rules: AssertionRule[],
  output: string,
  metrics: EvalMetricsContext
): { outcomes: AssertionOutcome[]; passed: boolean; score: number } {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, score: 100 };
  }
  const outcomes = rules.map((r) => evaluateAssertion(r, output, metrics));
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
