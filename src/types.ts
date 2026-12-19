export type ProviderKind = 'simulator' | 'openai' | 'gemini' | 'anthropic' | 'ollama';

export type Locale = 'en' | 'zh';
export type ThemeMode = 'dark' | 'light';

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature: number;
  maxTokens: number;
  timeoutMs?: number;
  maxRetries?: number;
  useCache?: boolean;
  enabled: boolean;
}

export interface PromptVariant {
  id: string;
  name: string;
  tag: string;
  description: string;
  systemPrompt: string;
  userTemplate: string;
  temperature?: number;
  createdAt: string;
}

export type AssertionType =
  | 'json-valid'
  | 'json-schema'
  | 'json-path'
  | 'contains'
  | 'not-contains'
  | 'regex'
  | 'max-length'
  | 'min-length'
  | 'latency-under'
  | 'cost-under'
  | 'similarity'
  | 'js-eval'
  | 'llm-rubric';

export interface JsonSchemaPropertySpec {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  enum?: Array<string | number | boolean>;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaPropertySpec;
  required?: string[];
  properties?: Record<string, JsonSchemaPropertySpec>;
}

export interface JsonSchemaSpec {
  type?: 'object' | 'array';
  required?: string[];
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaPropertySpec;
  properties?: Record<string, JsonSchemaPropertySpec>;
}

export interface AssertionRule {
  id: string;
  type: AssertionType;
  label?: string;
  value?: string | number;
  caseSensitive?: boolean;
  schema?: JsonSchemaSpec;
  weight?: number;
}

export interface TestCase {
  id: string;
  name: string;
  tags: string[];
  variables: Record<string, string>;
  referenceOutput?: string;
  assertions: AssertionRule[];
}

export interface EvalSuite {
  id: string;
  name: string;
  description: string;
  category: string;
  variants: PromptVariant[];
  testCases: TestCase[];
  defaultAssertions: AssertionRule[];
}

export interface AssertionOutcome {
  ruleId: string;
  type: AssertionType;
  label: string;
  passed: boolean;
  score: number; // 0 to 100
  message: string;
}

export interface TrialSnapshot {
  trialIndex: number;
  passed: boolean;
  score: number;
  latencyMs: number;
  ttftMs: number;
  output: string;
}

export interface CellEvalResult {
  id: string; // `${variantId}__${providerId}__${testCaseId}`
  columnKey: string; // `${variantId}__${providerId}`
  suiteId: string;
  variantId: string;
  testCaseId: string;
  providerId: string;
  providerName: string;
  model: string;
  renderedSystem: string;
  renderedUser: string;
  output: string;
  streaming?: boolean;
  cached?: boolean;
  retriesUsed?: number;
  error?: string;
  latencyMs: number;
  ttftMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  assertions: AssertionOutcome[];
  passed: boolean;
  score: number; // 0 to 100 weighted average
  trialsCount: number;
  passedTrials: number;
  consistencyRate: number; // 0 to 100 (pass^k or passedTrials/trialsCount)
  scoreStdDev: number;
  trials?: TrialSnapshot[];
  timestamp: string;
}

export interface ColumnSummary {
  columnKey: string;
  variantId: string;
  variantName: string;
  providerId: string;
  providerName: string;
  model: string;
  total: number;
  passed: number;
  failed: number;
  passRate: number; // 0-100
  avgScore: number; // 0-100
  avgConsistency: number; // 0-100
  flakyCount: number;
  avgLatencyMs: number;
  avgTtftMs: number;
  avgTokensPerSec: number;
  p95LatencyMs: number;
  avgTokens: number;
  totalCostUsd: number;
  costPer100kUsd: number;
  badges: Array<'best-quality' | 'fastest' | 'best-value'>;
}

export interface EvalRunRecord {
  id: string;
  suiteId: string;
  suiteName: string;
  startedAt: string;
  finishedAt: string;
  providerNames: string[];
  models: string[];
  repeatCount: number;
  results: CellEvalResult[];
  summaries: ColumnSummary[];
}

export interface RegressionDelta {
  cellId: string;
  status: 'fixed' | 'regressed' | 'unchanged-pass' | 'unchanged-fail' | 'new';
  scoreDelta: number;
  latencyDeltaMs: number;
}

export interface LintIssue {
  severity: 'error' | 'warning' | 'info';
  message: string;
  field: 'system' | 'user' | 'general';
}

export interface DiffSegment {
  type: 'equal' | 'add' | 'remove';
  text: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'error';
  text: string;
}

export interface OptimizationSuggestion {
  variantName: string;
  rationale: string[];
  systemPrompt: string;
  userTemplate: string;
  source: 'llm' | 'heuristic';
}
