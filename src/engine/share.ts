import type { AssertionRule, EvalSuite, PromptVariant, ShareInspectReport, TestCase } from '../types.ts';
import { sanitizeSuiteSecrets } from './security.ts';

const MAX_VARIANTS = 12;
const MAX_TEST_CASES = 100;
const MAX_TEXT_LEN = 16_000;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressBytes(input: Uint8Array): Promise<{ compressed: boolean; data: Uint8Array }> {
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(input as unknown as BufferSource);
      await writer.close();
      const chunks: Uint8Array[] = [];
      const reader = cs.readable.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      const total = chunks.reduce((s, c) => s + c.length, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return { compressed: true, data: merged };
    } catch {
      // fall through
    }
  }
  return { compressed: false, data: input };
}

async function decompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream not available in this environment.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(input as unknown as BufferSource);
  await writer.close();
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > 512_000) throw new Error('Shared suite payload exceeds 512KB safety cap.');
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function sanitizeString(val: unknown, maxLen = MAX_TEXT_LEN, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function validateRuleList(raw: unknown): AssertionRule[] {
  if (!Array.isArray(raw)) return [];
  const out: AssertionRule[] = [];
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<AssertionRule>;
    if (typeof obj.type !== 'string') continue;
    out.push({
      id: sanitizeString(obj.id, 80, `rule-${out.length + 1}`),
      type: obj.type,
      label: obj.label ? sanitizeString(obj.label, 140) : undefined,
      value:
        typeof obj.value === 'number'
          ? obj.value
          : typeof obj.value === 'string'
          ? sanitizeString(obj.value, 2000)
          : undefined,
      caseSensitive: Boolean(obj.caseSensitive),
      schema: obj.schema && typeof obj.schema === 'object' ? obj.schema : undefined,
      weight: typeof obj.weight === 'number' ? Math.max(0, Math.min(20, obj.weight)) : 1,
      severity: obj.severity,
      required: obj.required,
    });
  }
  return out;
}

function validateVariants(raw: unknown): PromptVariant[] {
  if (!Array.isArray(raw)) return [];
  const out: PromptVariant[] = [];
  for (const item of raw.slice(0, MAX_VARIANTS)) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Partial<PromptVariant>;
    if (typeof v.name !== 'string' || typeof v.systemPrompt !== 'string') continue;
    out.push({
      id: sanitizeString(v.id, 80, `v-${out.length + 1}`),
      name: sanitizeString(v.name, 100, `Variant ${out.length + 1}`),
      tag: sanitizeString(v.tag, 40, 'shared'),
      description: sanitizeString(v.description, 300),
      systemPrompt: sanitizeString(v.systemPrompt, MAX_TEXT_LEN),
      userTemplate: sanitizeString(v.userTemplate, MAX_TEXT_LEN, '{{input}}'),
      temperature: typeof v.temperature === 'number' ? Math.max(0, Math.min(2, v.temperature)) : 0.1,
      createdAt: sanitizeString(v.createdAt, 40, new Date().toISOString()),
    });
  }
  return out;
}

function validateTestCases(raw: unknown): TestCase[] {
  if (!Array.isArray(raw)) return [];
  const out: TestCase[] = [];
  for (const item of raw.slice(0, MAX_TEST_CASES)) {
    if (!item || typeof item !== 'object') continue;
    const tc = item as Partial<TestCase>;
    if (typeof tc.name !== 'string') continue;
    const vars: Record<string, string> = {};
    if (tc.variables && typeof tc.variables === 'object') {
      for (const [k, val] of Object.entries(tc.variables).slice(0, 20)) {
        vars[sanitizeString(k, 60)] = sanitizeString(String(val ?? ''), MAX_TEXT_LEN);
      }
    }
    out.push({
      id: sanitizeString(tc.id, 80, `tc-${out.length + 1}`),
      name: sanitizeString(tc.name, 120, `Case ${out.length + 1}`),
      tags: Array.isArray(tc.tags)
        ? tc.tags.slice(0, 10).map((t) => sanitizeString(String(t), 40)).filter(Boolean)
        : [],
      variables: vars,
      referenceOutput: tc.referenceOutput ? sanitizeString(tc.referenceOutput, MAX_TEXT_LEN) : undefined,
      assertions: validateRuleList(tc.assertions),
    });
  }
  return out;
}

/**
 * Encodes an EvalSuite into a compact URL hash fragment (`#pb=z:...` or `#pb=r:...`)
 * after scrubbing any accidental secret tokens.
 */
export async function encodeSuiteToHash(suite: EvalSuite): Promise<string> {
  const scrubbed = sanitizeSuiteSecrets(suite);
  const json = JSON.stringify(scrubbed);
  const rawBytes = new TextEncoder().encode(json);
  const { compressed, data } = await compressBytes(rawBytes);
  const prefix = compressed ? 'z:' : 'r:';
  return `#pb=${prefix}${bytesToBase64Url(data)}`;
}

/**
 * Inspects and validates a `#pb=...` URL hash fragment without executing anything,
 * returning structured metadata & dynamic `js-eval` warnings for the Read-Only Preview Modal.
 */
export async function inspectSuiteFromHash(hash: string): Promise<ShareInspectReport | null> {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed.startsWith('pb=')) return null;
  const payload = trimmed.slice(3);
  if (payload.length < 4 || payload.length > 180_000) return null;

  let jsonBytes: Uint8Array;
  if (payload.startsWith('z:')) {
    jsonBytes = await decompressBytes(base64UrlToBytes(payload.slice(2)));
  } else if (payload.startsWith('r:')) {
    jsonBytes = base64UrlToBytes(payload.slice(2));
  } else {
    return null;
  }

  if (jsonBytes.length > 512_000) {
    throw new Error('Shared suite payload exceeds 512KB safety cap.');
  }

  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as Partial<EvalSuite>;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.name !== 'string') {
    return null;
  }

  const variants = validateVariants(parsed.variants);
  const testCases = validateTestCases(parsed.testCases);
  const defaultAssertions = validateRuleList(parsed.defaultAssertions);

  if (variants.length === 0 || testCases.length === 0) {
    return null;
  }

  const allRules = [...defaultAssertions, ...testCases.flatMap((tc) => tc.assertions)];
  const assertionTypes = Array.from(new Set(allRules.map((r) => r.type)));
  const jsExpressions = allRules
    .filter((r) => r.type === 'js-eval' && r.value !== undefined)
    .map((r) => String(r.value));

  const suite: EvalSuite = {
    id: sanitizeString(parsed.id, 80, `shared-${Date.now()}`),
    name: sanitizeString(parsed.name, 120, 'Shared Suite'),
    category: sanitizeString(parsed.category, 60, 'Shared'),
    description: sanitizeString(parsed.description, 400, 'Imported via shareable PromptBench link.'),
    variants,
    defaultAssertions,
    testCases,
    // Mark untrusted & disable dynamic js-eval by default until user explicitly opts in
    untrusted: true,
    allowDynamicJsEval: false,
  };

  return {
    suite,
    variantCount: variants.length,
    testCaseCount: testCases.length,
    assertionTypes,
    hasDynamicJsEval: jsExpressions.length > 0,
    jsExpressions,
  };
}

/**
 * Decodes and validates an EvalSuite from a `#pb=...` URL hash fragment.
 */
export async function decodeSuiteFromHash(hash: string): Promise<EvalSuite | null> {
  const report = await inspectSuiteFromHash(hash);
  return report ? report.suite : null;
}
