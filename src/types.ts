export type ProviderKind = 'simulator' | 'openai' | 'gemini' | 'anthropic' | 'ollama';

export type Locale = 'en' | 'zh';
export type ThemeMode = 'dark' | 'light';

/**
 * Execution mode controlling cache policy, independent repeat sampling, and strict judge enforcement:
 * - `debug`: Fast iteration; allows response cache on single-run calls and local rubric fallback on simulator.
 * - `standard`: Default evaluation; bypasses cache on multi-run (`repeat > 1`) trials for true variance testing.
 * - `strict`: Formal benchmark & CI gate; forbids cache completely and forbids silent fallback when LLM judge fails.
 */
export type RunMode = 'debug' | 'standard' | 'strict';

export type EvaluationStatus = 'passed' | 'failed' | 'skipped' | 'error' | 'inconclusive';

export type JudgeScoringSource =
  | 'rule'
  | 'llm-judge'
  | 'local-heuristic'
  | 'judge-error'
  | 'skipped';

export type GateMode = 'best' | 'all' | 'selected' | 'baseline' | 'critical';

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature: number;
  topP?: number;
  maxTokens: number;
  timeoutMs?: number;
  maxRetries?: number;
  useCache?: boolean;
  customInputCostPer1M?: number;
  customOutputCostPer1M?: number;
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
  severity?: 'critical' | 'major' | 'minor';
  required?: boolean;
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
  /** True when imported from external URL / file until user explicitly trusts dynamic JS expressions */
  untrusted?: boolean;
  allowDynamicJsEval?: boolean;
}

export interface AssertionOutcome {
  ruleId: string;
  type: AssertionType;
  label: string;
  passed: boolean;
  status?: EvaluationStatus;
  source?: JudgeScoringSource;
  score: number; // 0 to 100
  message: string;
}

export interface TrialSnapshot {
  trialIndex: number;
  passed: boolean;
  status?: EvaluationStatus;
  score: number;
  assertions?: AssertionOutcome[];
  latencyMs: number;
  ttftMs: number;
  tokensPerSec?: number;
  promptTokens?: number;
  completionTokens?: number;
  tokenCountSource?: 'official' | 'estimated';
  estimatedCostUsd?: number;
  unitRequestCostUsd?: number;
  judgeCostUsd?: number;
  cached?: boolean;
  retriesUsed?: number;
  error?: string;
  output: string;
}

export interface CellEvalResult {
  id: string; // `${suiteId}__${variantId}__${providerId}__${model}__${testCaseId}` or legacy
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
  status?: EvaluationStatus;
  representativeTrialIndex?: number;
  latencyMs: number;
  ttftMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  tokenCountSource?: 'official' | 'estimated';
  /** Actual evaluation spend for this cell across all executed trials ($0 on cache hits) */
  estimatedCostUsd: number;
  /** Single-request unit cost (invariant across 1x/3x/5x repeat counts!) */
  avgRequestCostUsd?: number;
  /** Spend incurred by LLM-as-a-Judge calls for this cell */
  judgeCostUsd?: number;
  /** USD saved by response cache hits */
  cacheSavingsUsd?: number;
  assertions: AssertionOutcome[];
  passed: boolean;
  score: number; // 0 to 100 weighted average
  trialsCount: number;
  passedTrials: number;
  consistencyRate: number; // 0 to 100
  scoreStdDev: number;
  trials?: TrialSnapshot[];
  timestamp: string;
}

export interface ColumnSummary {
  columnKey: string;
  variantId: string;
  variantName: string;
  variantTag?: string;
  providerId: string;
  providerName: string;
  providerKind?: ProviderKind;
  model: string;
  total: number;
  passed: number;
  failed: number;
  errorCount?: number;
  passRate: number; // 0-100
  avgScore: number; // 0-100
  avgConsistency: number; // 0-100
  flakyCount: number;
  avgLatencyMs: number;
  p50LatencyMs?: number;
  avgTtftMs: number;
  avgTokensPerSec: number;
  p95LatencyMs: number;
  avgTokens: number;
  /** Actual total evaluation spend across all test cases & repeats in this run */
  totalCostUsd: number;
  /** Average cost of a single uncached request (invariant across 1x/3x/5x repeat counts) */
  avgRequestCostUsd?: number;
  /** Projected cost per 100,000 production calls (based on avgRequestCostUsd, invariant across repeats!) */
  costPer100kUsd: number;
  /** Effective cost per passed task: avgRequestCostUsd / (passRate / 100), or null if passRate === 0 */
  costPerSuccessUsd?: number | null;
  judgeCostUsd?: number;
  cacheSavingsUsd?: number;
  liveCalls?: number;
  cacheHits?: number;
  badges: Array<'best-quality' | 'fastest' | 'best-value'>;
}

export interface EvalRunRecord {
  id: string;
  suiteId: string;
  suiteName: string;
  startedAt: string;
  finishedAt: string;
  runMode?: RunMode;
  providerNames: string[];
  models: string[];
  repeatCount: number;
  budgetStopped?: boolean;
  note?: string;
  starred?: boolean;
  suiteSnapshot?: EvalSuite;
  providerConfigsSnapshot?: Array<Omit<ProviderConfig, 'apiKey'>>;
  results: CellEvalResult[];
  summaries: ColumnSummary[];
}

export interface RegressionDelta {
  cellId: string;
  status: 'fixed' | 'regressed' | 'unchanged-pass' | 'unchanged-fail' | 'new';
  scoreDelta: number;
  latencyDeltaMs: number;
}

export interface GateCheckOptions {
  gateMode?: GateMode;
  targetVariant?: string;
  minPassRate?: number;
  maxRegressions?: number;
  maxP95LatencyMs?: number;
  maxAvgRequestCostUsd?: number;
  baselineResults?: CellEvalResult[];
}

export interface GateCheckResult {
  passed: boolean;
  gateMode: GateMode;
  reasons: string[];
  regressionCount: number;
  evaluatedColumns: number;
}

export interface ShareInspectReport {
  suite: EvalSuite;
  variantCount: number;
  testCaseCount: number;
  assertionTypes: string[];
  hasDynamicJsEval: boolean;
  jsExpressions: string[];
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
