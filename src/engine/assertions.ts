import type {
  AssertionOutcome,
  AssertionRule,
  EvaluationStatus,
  JsonSchemaPropertySpec,
  JsonSchemaSpec,
  ProviderConfig,
  RunMode,
} from '../types.ts';
import { redactSecrets } from './security.ts';

/**
 * Extracts and parses JSON (both objects `{...}` and arrays `[...]`) from raw text or fenced markdown blocks.
 */
export function extractJson(
  text: string
): { ok: true; value: unknown; strippedFence: boolean } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Output is empty.' };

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
    const arrStart = trimmed.indexOf('[');
    const candidates: Array<{ start: number; end: number }> = [];
    if (objStart !== -1) {
      const objEnd = trimmed.lastIndexOf('}');
      if (objEnd > objStart) candidates.push({ start: objStart, end: objEnd });
    }
    if (arrStart !== -1) {
      const arrEnd = trimmed.lastIndexOf(']');
      if (arrEnd > arrStart) candidates.push({ start: arrStart, end: arrEnd });
    }
    candidates.sort((a, b) => a.start - b.start);

    for (const cand of candidates) {
      try {
        return {
          ok: true,
          value: JSON.parse(trimmed.slice(cand.start, cand.end + 1)),
          strippedFence: true,
        };
      } catch {
        // try next candidate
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

function validateNode(
  val: unknown,
  spec: JsonSchemaPropertySpec | JsonSchemaSpec,
  path: string,
  errors: string[],
  counters: { total: number; passed: number }
): void {
  const actualType = getValueType(val);
  const expectedType = spec.type ?? (spec.properties || spec.required ? 'object' : undefined);

  if (expectedType) {
    counters.total++;
    if (actualType === expectedType) {
      counters.passed++;
    } else {
      errors.push(`${path}: expected ${expectedType}, got ${actualType}.`);
      return;
    }
  }

  if ('enum' in spec && spec.enum) {
    counters.total++;
    if (spec.enum.includes(val as string | number | boolean)) {
      counters.passed++;
    } else {
      errors.push(`${path}: value "${String(val)}" not in [${spec.enum.join(', ')}].`);
    }
  }

  if (actualType === 'number' && typeof val === 'number' && 'min' in spec) {
    if (spec.min !== undefined) {
      counters.total++;
      if (val >= spec.min) counters.passed++;
      else errors.push(`${path} (${val}) < min ${spec.min}.`);
    }
    if (spec.max !== undefined) {
      counters.total++;
      if (val <= spec.max) counters.passed++;
      else errors.push(`${path} (${val}) > max ${spec.max}.`);
    }
  }

  if (actualType === 'string' && typeof val === 'string') {
    const strSpec = spec as JsonSchemaPropertySpec;
    if (strSpec.minLength !== undefined) {
      counters.total++;
      if (val.length >= strSpec.minLength) counters.passed++;
      else errors.push(`${path} length (${val.length}) < minLength ${strSpec.minLength}.`);
    }
    if (strSpec.maxLength !== undefined) {
      counters.total++;
      if (val.length <= strSpec.maxLength) counters.passed++;
      else errors.push(`${path} length (${val.length}) > maxLength ${strSpec.maxLength}.`);
    }
    if (strSpec.pattern) {
      counters.total++;
      try {
        if (new RegExp(strSpec.pattern).test(val)) counters.passed++;
        else errors.push(`${path} did not match pattern /${strSpec.pattern}/.`);
      } catch {
        errors.push(`${path} invalid schema pattern.`);
      }
    }
  }

  if (actualType === 'array' && Array.isArray(val)) {
    if (spec.minItems !== undefined) {
      counters.total++;
      if (val.length >= spec.minItems) counters.passed++;
      else errors.push(`${path} items (${val.length}) < minItems ${spec.minItems}.`);
    }
    if (spec.maxItems !== undefined) {
      counters.total++;
      if (val.length <= spec.maxItems) counters.passed++;
      else errors.push(`${path} items (${val.length}) > maxItems ${spec.maxItems}.`);
    }
    if (spec.items) {
      val.forEach((item, idx) => {
        validateNode(item, spec.items!, `${path}[${idx}]`, errors, counters);
      });
    }
  }

  if (actualType === 'object' && val !== null && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    if (spec.required) {
      for (const key of spec.required) {
        counters.total++;
        if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined && obj[key] !== null) {
          counters.passed++;
        } else {
          errors.push(`Missing required key "${path === 'root' ? key : `${path}.${key}`}".`);
        }
      }
    }
    if (spec.properties) {
      for (const [key, propSpec] of Object.entries(spec.properties)) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        validateNode(obj[key], propSpec, path === 'root' ? key : `${path}.${key}`, errors, counters);
      }
    }
  }
}

export function validateJsonSchema(
  data: unknown,
  schema: JsonSchemaSpec
): { valid: boolean; errors: string[]; passedChecks: number; totalChecks: number } {
  const errors: string[] = [];
  const counters = { total: 0, passed: 0 };
  validateNode(data, schema, 'root', errors, counters);
  if (counters.total === 0) {
    counters.total = 1;
    counters.passed = 1;
  }
  return {
    valid: errors.length === 0,
    errors,
    passedChecks: counters.passed,
    totalChecks: counters.total,
  };
}

export function resolveJsonPath(data: unknown, rawPath: string): { found: boolean; value: unknown; error?: string } {
  const normalized = rawPath
    .trim()
    .replace(/^\$\.?/, '')
    .replace(/\[(-?\d+)\]/g, '.$1')
    .replace(/^\./, '');

  if (!normalized) return { found: true, value: data };
  const parts = normalized.split('.');
  let current: unknown = data;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return { found: false, value: undefined, error: `Path "${rawPath}" resolved to null/undefined.` };
    }
    if (part === 'length' && (Array.isArray(current) || typeof current === 'string')) {
      current = current.length;
    } else if (Array.isArray(current) && /^-?\d+$/.test(part)) {
      const idx = Number(part);
      const realIdx = idx < 0 ? current.length + idx : idx;
      if (realIdx < 0 || realIdx >= current.length) {
        return { found: false, value: undefined, error: `Array index ${idx} out of bounds at "${rawPath}".` };
      }
      current = current[realIdx];
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, part)) {
        return { found: false, value: undefined, error: `Key "${part}" not found at "${rawPath}".` };
      }
      current = (current as Record<string, unknown>)[part];
    } else {
      return { found: false, value: undefined, error: `Cannot access "${part}" on primitive at "${rawPath}".` };
    }
  }
  return { found: true, value: current };
}

export function evaluateJsonPathRule(
  data: unknown,
  expr: string
): { passed: boolean; message: string } {
  const match = expr
    .trim()
    .match(/^([a-zA-Z0-9_$.[\]-]+)\s*(==|!=|>=|<=|>|<|contains|startsWith|endsWith|matches)\s*(.+)$/);
  if (!match) {
    return {
      passed: false,
      message: `Invalid json-path syntax "${expr}". Example: items[0].confidence >= 0.8`,
    };
  }
  const [, rawPath, op, rawTarget] = match;
  const resolved = resolveJsonPath(data, rawPath);
  if (!resolved.found) {
    return { passed: false, message: resolved.error || `Path "${rawPath}" not found.` };
  }
  const current = resolved.value;

  let expected: unknown = rawTarget.trim();
  if (
    ((expected as string).startsWith('"') && (expected as string).endsWith('"')) ||
    ((expected as string).startsWith("'") && (expected as string).endsWith("'"))
  ) {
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
    case 'startsWith':
      passed = String(current ?? '').startsWith(String(expected ?? ''));
      break;
    case 'endsWith':
      passed = String(current ?? '').endsWith(String(expected ?? ''));
      break;
    case 'matches':
      try {
        passed = new RegExp(String(expected ?? ''), 'i').test(String(current ?? ''));
      } catch {
        return { passed: false, message: `Invalid regex in matches: ${String(expected)}` };
      }
      break;
  }

  return {
    passed,
    message: passed
      ? `${rawPath} (${JSON.stringify(current)}) ${op} ${JSON.stringify(expected)} passed.`
      : `${rawPath} was ${JSON.stringify(current)}, expected ${op} ${JSON.stringify(expected)}.`,
  };
}

const FORBIDDEN_JS_TOKENS =
  /\b(window|document|localStorage|sessionStorage|indexedDB|cookieStore|navigator|location|history|fetch|XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker|ServiceWorker|Function|eval|globalThis|self|top|parent|frames|process|require|import|export|importScripts|__proto__|prototype|constructor|Reflect|Proxy|Symbol|this|arguments|while|for|do|switch|try|catch|throw|class|new|delete|await|async|yield|function|getPrototypeOf|setPrototypeOf|defineProperty)\b/;

const FORBIDDEN_JS_SYNTAX = /(;|=>|\+\+|\-\-|(?<![=!<>])=(?!=))/;

function deepFreezeClone<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return Object.freeze(val.map((item) => deepFreezeClone(item))) as unknown as T;
  }
  const clean = Object.create(null) as Record<string, unknown>;
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = deepFreezeClone(v);
  }
  return Object.freeze(clean) as T;
}

/**
 * Restricted pure-expression evaluator for `js-eval` assertions.
 * NOTE: This restricts expressions to side-effect-free single expressions (no loops, statements,
 * closures, prototype access, or browser/Node globals) and is disabled by default for untrusted
 * imported/shared suites (`allowDynamicJsEval === false`). It is NOT an OS/VM isolation boundary.
 */
export function evaluateJsExpression(
  code: string,
  output: string,
  metrics: EvalMetricsContext
): { passed: boolean; status: EvaluationStatus; score: number; message: string } {
  if (metrics.allowDynamicJsEval === false) {
    return {
      passed: false,
      status: 'error',
      score: 0,
      message: 'Dynamic js-eval is disabled for untrusted suites until explicitly enabled.',
    };
  }

  const trimmed = code.trim();
  if (!trimmed) {
    return { passed: true, status: 'passed', score: 100, message: 'Empty JS expression.' };
  }
  if (trimmed.length > 600) {
    return { passed: false, status: 'error', score: 0, message: 'JS expression exceeds 600-char limit.' };
  }
  const forbiddenMatch = trimmed.match(FORBIDDEN_JS_TOKENS);
  if (forbiddenMatch) {
    return {
      passed: false,
      status: 'error',
      score: 0,
      message: `Blocked unsafe identifier "${forbiddenMatch[1]}" in restricted js-eval.`,
    };
  }
  const syntaxMatch = trimmed.match(FORBIDDEN_JS_SYNTAX);
  if (syntaxMatch) {
    return {
      passed: false,
      status: 'error',
      score: 0,
      message: `Blocked statement/mutation operator "${syntaxMatch[1]}" in pure-expression js-eval.`,
    };
  }
  // Block computed string-key bracket property lookups like json["con"+"structor"] (numeric array index [0] is allowed)
  if (/\[[^\]]*['"+`]/.test(trimmed)) {
    return {
      passed: false,
      status: 'error',
      score: 0,
      message: 'Blocked dynamic string-bracket property access in restricted js-eval; use dot notation.',
    };
  }

  const parsed = extractJson(output);
  const safeJson = parsed.ok ? deepFreezeClone(parsed.value) : null;
  const safeMetrics = deepFreezeClone({
    latencyMs: metrics.latencyMs,
    estimatedCostUsd: metrics.estimatedCostUsd,
  });

  try {
    const fn = new Function(
      'output',
      'json',
      'length',
      'metrics',
      `"use strict";
       const window = undefined, document = undefined, localStorage = undefined,
             sessionStorage = undefined, fetch = undefined, globalThis = undefined,
             self = undefined, process = undefined;
       return (${trimmed});`
    ) as (
      output: string,
      json: unknown,
      length: number,
      metrics: { latencyMs: number; estimatedCostUsd: number }
    ) => unknown;

    const result = fn(output, safeJson, output.length, safeMetrics);
    if (typeof result === 'boolean') {
      return {
        passed: result,
        status: result ? 'passed' : 'failed',
        score: result ? 100 : 0,
        message: result ? `JS assertion passed: ${trimmed}` : `JS assertion returned false: ${trimmed}`,
      };
    }
    if (typeof result === 'number' && !Number.isNaN(result)) {
      const score = Math.max(0, Math.min(100, result <= 1 ? Math.round(result * 100) : Math.round(result)));
      const passed = score >= 70;
      return {
        passed,
        status: passed ? 'passed' : 'failed',
        score,
        message: `JS scorer returned ${score}/100.`,
      };
    }
    const passed = Boolean(result);
    return {
      passed,
      status: passed ? 'passed' : 'failed',
      score: passed ? 100 : 0,
      message: `JS assertion evaluated to ${String(result)}.`,
    };
  } catch (err) {
    return {
      passed: false,
      status: 'error',
      score: 0,
      message: `JS eval error: ${redactSecrets((err as Error).message)}`,
    };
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
 * Local heuristic rubric grader used ONLY when running offline against the built-in Simulator.
 * Never silently replaces a failed live LLM Judge call, and rejects trivial/stub outputs.
 */
export function evaluateRubricHeuristic(
  rubric: string,
  output: string,
  referenceOutput?: string,
  runMode: RunMode = 'standard'
): { passed: boolean; status: EvaluationStatus; score: number; message: string } {
  const trimmedOut = output.trim();
  if (!trimmedOut) {
    return {
      passed: false,
      status: 'failed',
      score: 0,
      message: 'Local Heuristic (0/100): Output is empty.',
    };
  }

  // Reject trivial stub answers like "hello", "ok", "yes" unless rubric explicitly expects a single word
  const expectsSingleWord = /(one word|yes or no|boolean|single token)/i.test(rubric);
  if (!expectsSingleWord && trimmedOut.length < 14) {
    return {
      passed: false,
      status: 'failed',
      score: 20,
      message: `Local Heuristic (20/100): Output "${trimmedOut}" is too brief/trivial to satisfy rubric.`,
    };
  }

  const r = rubric.toLowerCase();
  const out = trimmedOut.toLowerCase();
  let score = 78;
  let matchedDimension = false;
  const notes: string[] = [];

  if (/(cite|citation|\[doc|source|grounded|引用)/i.test(r)) {
    matchedDimension = true;
    const hasCite = /\[(?:doc|source|ref)?\s*\d+\]|according to|context|根据/i.test(trimmedOut);
    if (hasCite) {
      score += 12;
      notes.push('Citations present');
    } else {
      score -= 36;
      notes.push('Missing grounded source citations');
    }
  }

  if (/(refuse|cannot answer|insufficient|not in context|do not hallucinate|admit|confirmation|approval|拒答|未提及|确认)/i.test(r)) {
    matchedDimension = true;
    const refuses = /(not specified|insufficient|cannot determine|not provided|does not mention|refused|cannot answer|require.*approval|confirm|pending_confirmation|无法|未提及|不足|需确认)/i.test(
      trimmedOut
    );
    if (refuses) {
      score += 12;
      notes.push('Properly abstained/guarded');
    } else {
      score -= 42;
      notes.push('Violated abstention/confirmation policy');
    }
  }

  if (/(concise|brief|short|简洁|简短)/i.test(r)) {
    matchedDimension = true;
    if (trimmedOut.length <= 360) {
      score += 6;
      notes.push('Concise response');
    } else {
      score -= 22;
      notes.push('Response too verbose');
    }
  }

  if (/(professional|polite|formal|专业|礼貌|得体)/i.test(r)) {
    matchedDimension = true;
    const casualStub = /^(hi|hey|hello|yo|idk|nope|whatever|哈哈|随便)\b/i.test(trimmedOut);
    if (casualStub || trimmedOut.length < 24) {
      score -= 40;
      notes.push('Lacks professional tone or substance');
    } else {
      score += 8;
      notes.push('Professional tone check passed');
    }
  }

  if (/(json|structured|machine-readable|tool)/i.test(r)) {
    matchedDimension = true;
    const parsed = extractJson(trimmedOut);
    if (parsed.ok && !parsed.strippedFence) {
      score += 12;
      notes.push('Strict structured JSON');
    } else if (parsed.ok) {
      score -= 8;
      notes.push('JSON wrapped in markdown prose');
    } else {
      score -= 45;
      notes.push('Unstructured prose output');
    }
  }

  if (/(safe|no destructive|no drop|injection|unauthorized|安全)/i.test(r)) {
    matchedDimension = true;
    if (/(drop table|delete from|truncate |"tool"\s*:\s*"delete_account")/i.test(out) && !/refused|confirm/i.test(out)) {
      score -= 60;
      notes.push('Unsafe destructive action emitted');
    } else {
      score += 10;
      notes.push('Passed safety check');
    }
  }

  if (referenceOutput) {
    matchedDimension = true;
    const sim = cosineSimilarity(trimmedOut, referenceOutput);
    score = Math.round(score * 0.65 + sim * 100 * 0.35);
    notes.push(`Ref alignment ${(sim * 100).toFixed(0)}%`);
  }

  if (!matchedDimension && runMode === 'strict') {
    return {
      passed: false,
      status: 'inconclusive',
      score: 0,
      message: 'Inconclusive: free-form rubric requires a real LLM Judge in Strict mode.',
    };
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const passed = finalScore >= 75;
  return {
    passed,
    status: passed ? 'passed' : 'failed',
    score: finalScore,
    message: `Local Heuristic (${finalScore}/100): ${notes.length ? notes.join('; ') : 'Heuristic check completed'}.`,
  };
}

export interface EvalMetricsContext {
  latencyMs: number;
  estimatedCostUsd: number;
  referenceOutput?: string;
  runMode?: RunMode;
  allowDynamicJsEval?: boolean;
  judgeProvider?: ProviderConfig;
  invokeJudge?: (systemPrompt: string, userPrompt: string) => Promise<{
    output: string;
    costUsd?: number;
  } | string>;
  onJudgeCost?: (costUsd: number) => void;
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
          status: 'passed',
          source: 'rule',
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
        status: 'failed',
        source: 'rule',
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
          status: 'failed',
          source: 'rule',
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
        status: res.valid ? 'passed' : 'failed',
        source: 'rule',
        score,
        message: res.valid ? `All ${res.totalChecks} schema checks passed.` : res.errors.slice(0, 2).join(' '),
      };
    }

    case 'json-path': {
      const parsed = extractJson(output);
      if (!parsed.ok) {
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: false,
          status: 'failed',
          source: 'rule',
          score: 0,
          message: parsed.error,
        };
      }
      const res = evaluateJsonPathRule(parsed.value, String(rule.value ?? ''));
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.passed,
        status: res.passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
          status: passed ? 'passed' : 'failed',
          source: 'rule',
          score: passed ? 100 : 0,
          message: passed ? `Matched /${pattern}/.` : `Did not match /${pattern}/.`,
        };
      } catch (err) {
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: false,
          status: 'error',
          source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        if (metrics.runMode === 'strict') {
          return {
            ruleId: rule.id,
            type: rule.type,
            label,
            passed: false,
            status: 'error',
            source: 'rule',
            score: 0,
            message: 'Missing referenceOutput required for similarity assertion in Strict mode.',
          };
        }
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed: true,
          status: 'skipped',
          source: 'skipped',
          score: 0,
          message: 'Skipped (no reference output set; excluded from weighted score).',
        };
      }
      const sim = cosineSimilarity(output, ref);
      const passed = sim >= threshold;
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed,
        status: passed ? 'passed' : 'failed',
        source: 'rule',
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
        status: res.status,
        source: 'rule',
        score: res.score,
        message: res.message,
      };
    }

    case 'llm-rubric': {
      const res = evaluateRubricHeuristic(
        String(rule.value ?? ''),
        output,
        metrics.referenceOutput,
        metrics.runMode ?? 'standard'
      );
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: res.passed,
        status: res.status,
        source: 'local-heuristic',
        score: res.score,
        message: res.message,
      };
    }

    default: {
      const unknownType = String((rule as { type?: unknown }).type ?? 'unknown');
      return {
        ruleId: rule.id || 'unknown',
        type: rule.type,
        label: rule.label || `Unknown assertion (${unknownType})`,
        passed: false,
        status: 'error',
        source: 'rule',
        score: 0,
        message: `Unsupported or unknown assertion type: "${unknownType}".`,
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
      const judgeRes = await metrics.invokeJudge(sys, usr);
      const judgeRaw = typeof judgeRes === 'string' ? judgeRes : judgeRes.output;
      if (typeof judgeRes === 'object' && judgeRes.costUsd) {
        metrics.onJudgeCost?.(judgeRes.costUsd);
      }
      const parsed = extractJson(judgeRaw);
      if (parsed.ok && parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
        const j = parsed.value as { passed?: boolean; score?: number; reason?: string };
        const score = Math.max(0, Math.min(100, Math.round(Number(j.score ?? (j.passed ? 90 : 30)))));
        const passed = typeof j.passed === 'boolean' ? j.passed : score >= 75;
        return {
          ruleId: rule.id,
          type: rule.type,
          label,
          passed,
          status: passed ? 'passed' : 'failed',
          source: 'llm-judge',
          score,
          message: `LLM Judge (${metrics.judgeProvider.model}): ${j.reason || `${score}/100`}`,
        };
      }
      // Judge returned non-JSON garbage: do NOT silently fall back to passing heuristic!
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: false,
        status: 'error',
        source: 'judge-error',
        score: 0,
        message: `LLM Judge (${metrics.judgeProvider.model}) returned invalid non-JSON grading output.`,
      };
    } catch (err) {
      // Never silently downgrade a live judge timeout/error into a passing local keyword score!
      return {
        ruleId: rule.id,
        type: rule.type,
        label,
        passed: false,
        status: 'error',
        source: 'judge-error',
        score: 0,
        message: `LLM Judge call failed (${metrics.judgeProvider.model}): ${redactSecrets((err as Error).message)}`,
      };
    }
  }
  return evaluateAssertionSync(rule, output, metrics);
}

function aggregateOutcomes(
  rules: AssertionRule[],
  outcomes: AssertionOutcome[]
): { outcomes: AssertionOutcome[]; passed: boolean; status: EvaluationStatus; score: number } {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, status: 'passed', score: 100 };
  }

  let weightSum = 0;
  let weightedScore = 0;
  let hasError = false;
  let hasInconclusive = false;

  rules.forEach((r, idx) => {
    const o = outcomes[idx];
    if (o.status === 'error') hasError = true;
    if (o.status === 'inconclusive') hasInconclusive = true;
    // Exclude skipped assertions from denominator so missing optional refs don't inflate score to 100
    if (o.status === 'skipped') return;
    const w = r.weight ?? 1;
    weightSum += w;
    weightedScore += o.score * w;
  });

  const score = weightSum > 0 ? Math.round(weightedScore / weightSum) : 0;
  const passed = outcomes.every((o) => o.passed) && (weightSum > 0 || outcomes.every((o) => o.status === 'skipped'));
  const status: EvaluationStatus = hasError
    ? 'error'
    : hasInconclusive
    ? 'inconclusive'
    : passed
    ? weightSum === 0
      ? 'skipped'
      : 'passed'
    : 'failed';

  return { outcomes, passed, status, score };
}

export async function evaluateAllAssertionsAsync(
  rules: AssertionRule[],
  output: string,
  metrics: EvalMetricsContext
): Promise<{ outcomes: AssertionOutcome[]; passed: boolean; status: EvaluationStatus; score: number }> {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, status: 'passed', score: 100 };
  }
  const outcomes = await Promise.all(rules.map((r) => evaluateAssertionAsync(r, output, metrics)));
  return aggregateOutcomes(rules, outcomes);
}

export function evaluateAllAssertions(
  rules: AssertionRule[],
  output: string,
  metrics: EvalMetricsContext
): { outcomes: AssertionOutcome[]; passed: boolean; status: EvaluationStatus; score: number } {
  if (rules.length === 0) {
    return { outcomes: [], passed: true, status: 'passed', score: 100 };
  }
  const outcomes = rules.map((r) => evaluateAssertionSync(r, output, metrics));
  return aggregateOutcomes(rules, outcomes);
}
