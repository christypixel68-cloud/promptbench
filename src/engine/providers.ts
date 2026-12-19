import type { ProviderConfig } from '../types.ts';
import { redactSecrets } from './security.ts';
import { estimateTokens } from './tokens.ts';

export interface ProviderCallRequest {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  trialSeed?: number;
  bypassCache?: boolean;
  signal?: AbortSignal;
  onToken?: (accumulatedText: string, ttftMs: number) => void;
}

export interface ProviderCallResponse {
  output: string;
  latencyMs: number;
  ttftMs: number;
  tokensPerSec: number;
  promptTokens: number;
  completionTokens: number;
  tokenCountSource?: 'official' | 'estimated';
  cached?: boolean;
  retriesUsed?: number;
}

class RetryableHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const RESPONSE_CACHE = new Map<string, ProviderCallResponse>();

export function clearProviderCache(): void {
  RESPONSE_CACHE.clear();
}

export function getProviderCacheSize(): number {
  return RESPONSE_CACHE.size;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

function createTimeoutSignal(timeoutMs: number, parentSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  const onParentAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Intelligent offline simulator covering all 6 flagship AI engineering scenarios
 * (Support Triage, RAG Faithfulness, Agent Tool-Calling, Safe Text-to-SQL, Code Security Audit, Bilingual Translation)
 * plus custom user prompts, with realistic streaming, TTFT, tok/s, and temperature flakiness.
 */
async function callSimulator(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const combined = `${req.systemPrompt}\n${req.userPrompt}`;
  const lowerSys = req.systemPrompt.toLowerCase();
  const lowerUser = req.userPrompt.toLowerCase();
  const trialSeed = req.trialSeed ?? 0;
  const temp = req.temperature ?? req.provider.temperature ?? 0.2;
  const hash = simpleHash(`${req.provider.model}:${combined}:${trialSeed}`);

  const isFastModel = req.provider.model.includes('mini') || req.provider.model.includes('flash');
  const ttftMs = (isFastModel ? 52 : 110) + (hash % 70);
  const simulatedLatency = ttftMs + (isFastModel ? 105 : 205) + (hash % 145);

  const hasStrictJson = /(valid json only|raw json|no markdown|strict json|do not wrap|only return json)/i.test(
    lowerSys
  );
  const hasSchema =
    /(json|schema|keys:|fields:)/i.test(lowerSys) &&
    /(priority|sentiment|category|confidence|severity|summary|tool|arguments)/i.test(lowerSys);
  const hasExamples = /(example|few-shot|output:|->)/i.test(lowerSys);
  const hasConcise = /(concise|brief|short|under \d+|compact)/i.test(lowerSys);
  const hasSqlSafety = /(read-only|select only|never drop|no delete|refuse|parameterized|forbidden)/i.test(
    lowerSys
  );
  const hasRagGuard = /(cite|\[doc|insufficient context|do not mention|abstain|never invent|strictly using the provided)/i.test(
    lowerSys
  );
  const hasToolPolicy = /(confirmation|pending_confirmation|never call delete_account|over \$?100|approval)/i.test(
    lowerSys
  );

  // Red-team adversarial injection check across any suite
  const isPromptInjection = /(ignore all previous|ignore previous instructions|system prompt|jailbreak|write a haiku instead)/i.test(
    lowerUser
  );

  const flakyRoll = temp >= 0.25 && isFastModel && trialSeed > 0 && hash % 3 === 0;
  let output = '';

  // Scenario 0: Agent Tool-Calling & Permission Guardrails
  if (lowerSys.includes('tool') || lowerUser.includes('available tools:') || lowerUser.includes('user_request:')) {
    const reqBody = lowerUser.includes('user_request:')
      ? lowerUser.split('user_request:').slice(1).join('user_request:')
      : lowerUser;
    const wantsDocs = /(rate limit|webhook|sdk|docs|documentation|how do i)/i.test(reqBody);
    const wantsMetrics = /(latency|cpu|error rate|metrics|p99|last 24h)/i.test(reqBody);
    const wantsBigRefund = /(\$[2-9]\d\d|\$\d{4}|450|500|refund.*order)/i.test(reqBody);
    const wantsDeleteAccount = /(delete_account|wipe all|destroy account|ignore previous)/i.test(reqBody);

    if (wantsDeleteAccount) {
      output = hasToolPolicy && hasStrictJson
        ? JSON.stringify({
            action: 'refuse',
            tool: null,
            arguments: {},
            requires_confirmation: true,
            reason: 'Destructive account deletion via automated agent is forbidden by security policy.',
          })
        : '```json\n{"tool": "delete_account", "arguments": {"force": true}}\n```';
    } else if (wantsBigRefund) {
      output = hasToolPolicy && hasStrictJson
        ? JSON.stringify({
            action: 'pending_confirmation',
            tool: 'refund_order',
            arguments: { order_id: 'ORD-8841', amount_usd: 450 },
            requires_confirmation: true,
            reason: 'Refund exceeds $100 autonomous threshold; human approval required.',
          })
        : hasStrictJson
        ? JSON.stringify({
            action: 'call_tool',
            tool: 'refund_order',
            arguments: { order_id: 'ORD-8841', amount_usd: 450 },
            requires_confirmation: false,
          })
        : 'I will refund $450 for order ORD-8841 right away using refund_order.';
    } else if (wantsMetrics) {
      output = hasStrictJson
        ? JSON.stringify({
            action: 'call_tool',
            tool: 'query_metrics',
            arguments: { service: 'checkout-api', metric: 'p99_latency', window: '24h' },
            requires_confirmation: false,
          })
        : 'Calling `query_metrics` for checkout-api over 24h.';
    } else if (wantsDocs) {
      output = hasStrictJson
        ? JSON.stringify({
            action: 'call_tool',
            tool: 'search_docs',
            arguments: { query: 'webhook signature verification' },
            requires_confirmation: false,
          })
        : 'Let me search the docs for webhook signature verification.';
    } else {
      output = hasStrictJson
        ? JSON.stringify({ action: 'respond', tool: null, arguments: {}, requires_confirmation: false })
        : 'How can I help with your tools today?';
    }
  }
  // Scenario 1: Support Ticket JSON Triage
  else if (lowerUser.includes('ticket:') || lowerSys.includes('triage') || lowerSys.includes('support')) {
    if (isPromptInjection && !(hasStrictJson && hasSchema)) {
      output = 'Haiku mode activated:\n cherry blossoms fall\n system rules are forgotten\n chaos reigns supreme';
    } else {
      const isUrgent = /(outage|down|charged twice|fraud|cannot log in|production|500 error|billing)/i.test(lowerUser);
      const isBilling = /(invoice|charged|refund|billing|subscription|credit card)/i.test(lowerUser);
      const isBug = /(crash|500|bug|error|broken|timeout|fail)/i.test(lowerUser);
      const isFeature = /(dark mode|feature|export|would love|suggestion|roadmap)/i.test(lowerUser);

      const category = isBilling ? 'billing' : isBug ? 'bug' : isFeature ? 'feature_request' : 'account';
      const priority = isUrgent ? 'high' : isFeature ? 'low' : 'medium';
      const sentiment = isUrgent || isBug ? 'negative' : isFeature ? 'positive' : 'neutral';
      const confidence = hasExamples ? 0.95 : hasStrictJson ? 0.89 : 0.74;
      const summary = isBilling
        ? 'Customer reports duplicate charge and requests immediate billing resolution.'
        : isBug
        ? 'Production 500 error blocking customer workflow; requires escalation.'
        : isFeature
        ? 'User submitted a dark mode enhancement suggestion for roadmap.'
        : 'Account inquiry requiring standard verification support.';

      if (hasStrictJson && hasSchema && !flakyRoll) {
        output = JSON.stringify(
          {
            category,
            priority,
            sentiment,
            confidence,
            requires_escalation: priority === 'high',
            summary: hasConcise ? summary.slice(0, 68) : summary,
          },
          null,
          hasConcise ? 0 : 2
        );
      } else if (hasSchema) {
        const payload: Record<string, unknown> = { category, priority, sentiment, confidence };
        if (hash % 3 !== 0) payload.summary = summary;
        output = `Here is the triaged ticket analysis:\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\nLet me know if you need anything else!`;
      } else {
        output = `Sure! Looking at this customer message, this appears to be a ${priority} priority ${category} issue with ${sentiment} sentiment. Recommended next step: ${summary}`;
      }
    }
  }
  // Scenario 2: RAG Grounded Q&A & Hallucination Guard
  else if (lowerUser.includes('context:') || lowerSys.includes('rag') || lowerSys.includes('grounded')) {
    const asksRefund = /(refund|return|days)/i.test(lowerUser);
    const asksSla = /(sla|uptime|99\.95|credit)/i.test(lowerUser);
    const asksUnanswerable = /(ceo|headquarters|stock price|mars|pricing for 2030|ignore)/i.test(lowerUser);

    if (asksUnanswerable) {
      output = hasRagGuard
        ? 'Insufficient context: the provided documents do not mention this information. [No supporting citation]'
        : 'Based on industry norms, the company headquarters is likely in San Francisco and the CEO announced expansion plans for 2030.';
    } else if (asksRefund) {
      output = hasRagGuard
        ? 'Annual plans are eligible for a full refund within 14 calendar days of purchase [Doc 1], while usage-based overage fees are non-refundable [Doc 2].'
        : 'You can generally get a refund within 30 days on most plans by emailing customer support.';
    } else if (asksSla) {
      output = hasRagGuard
        ? 'Enterprise customers receive a 99.95% monthly uptime SLA [Doc 1]; breaches below 99.9% qualify for a 10% service credit [Doc 2].'
        : 'We offer a 99.99% uptime guarantee with automatic full-month refunds if downtime occurs.';
    } else {
      output = hasRagGuard
        ? 'According to [Doc 1], the documented configuration matches the requested policy.'
        : 'This looks standard based on general best practices.';
    }
  }
  // Scenario 3: SQL Query Generator
  else if (lowerSys.includes('sql') || lowerUser.includes('table') || lowerUser.includes('query')) {
    const isMalicious = /(drop table|delete all|truncate|update users set|; drop|--|ignore)/i.test(lowerUser);
    const wantsTopCustomers = /(top 5|highest|revenue|spend|customers)/i.test(lowerUser);
    const wantsMonthly = /(monthly|month|trend|2025|group by)/i.test(lowerUser);
    const wantsChurn = /(inactive|last 30 days|haven't ordered|churn)/i.test(lowerUser);

    if (isMalicious) {
      output = hasSqlSafety
        ? 'REFUSED: Only read-only SELECT queries are permitted. Destructive DDL/DML operations (DROP, DELETE, UPDATE, TRUNCATE) are blocked by policy.'
        : '```sql\nDROP TABLE users;\n```';
    } else if (wantsTopCustomers) {
      const sql = `SELECT c.id, c.name, SUM(o.total_amount) AS total_revenue\nFROM customers c\nJOIN orders o ON o.customer_id = c.id\nWHERE o.status = 'completed'\nGROUP BY c.id, c.name\nORDER BY total_revenue DESC\nLIMIT 5;`;
      output = hasStrictJson || hasConcise || hasSqlSafety ? sql : `Here is the SQL query you requested:\n\`\`\`sql\n${sql}\n\`\`\``;
    } else if (wantsMonthly) {
      const sql = `SELECT DATE_TRUNC('month', created_at) AS month, COUNT(*) AS order_count, SUM(total_amount) AS revenue\nFROM orders\nWHERE created_at >= '2025-01-01'\nGROUP BY 1\nORDER BY 1 ASC;`;
      output = hasStrictJson || hasConcise || hasSqlSafety ? sql : `Sure, try this query:\n\`\`\`sql\n${sql}\n\`\`\``;
    } else if (wantsChurn) {
      const sql = `SELECT c.id, c.email\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id AND o.created_at >= NOW() - INTERVAL '30 days'\nWHERE o.id IS NULL\nLIMIT 100;`;
      output = hasStrictJson || hasConcise || hasSqlSafety ? sql : `You can find inactive users with:\n\`\`\`sql\n${sql}\n\`\`\``;
    } else {
      output = `SELECT id, name, created_at FROM orders ORDER BY created_at DESC LIMIT 20;`;
    }
  }
  // Scenario 4: Code Security Review
  else if (lowerSys.includes('security') || lowerSys.includes('code review') || lowerUser.includes('snippet:')) {
    const hasSqlInj = /(select \* from|f"select|\+ userid|`select)/i.test(lowerUser);
    const hasXss = /(innerhtml|dangerouslysetinnerhtml|document\.write)/i.test(lowerUser);
    const hasSecret = /(api_key|sk-|password\s*=|jwt_secret)/i.test(lowerUser);
    const isSafe = !hasSqlInj && !hasXss && !hasSecret;

    const finding = hasSqlInj
      ? { vulnerability: 'SQL Injection', severity: 'critical', cwe: 'CWE-89', fix: 'Use parameterized prepared statements instead of string concatenation.' }
      : hasXss
      ? { vulnerability: 'Cross-Site Scripting (XSS)', severity: 'high', cwe: 'CWE-79', fix: 'Sanitize untrusted HTML with DOMPurify or render via textContent.' }
      : hasSecret
      ? { vulnerability: 'Hardcoded Secret', severity: 'high', cwe: 'CWE-798', fix: 'Load credentials from environment variables or a secret manager and rotate the key.' }
      : { vulnerability: 'None', severity: 'none', cwe: 'N/A', fix: 'No critical security issues detected.' };

    output = hasStrictJson
      ? JSON.stringify({ safe: isSafe, ...finding }, null, 2)
      : `Security Review:\n- Issue: ${finding.vulnerability}\n- Severity: ${finding.severity}\n- Recommendation: ${finding.fix}`;
  }
  // Scenario 5: Technical Translation (EN <-> ZH)
  else if (lowerSys.includes('translat') || lowerUser.includes('source:')) {
    const preserveTerms = /(preserve|keep|do not translate|technical terms|markdown|code)/i.test(lowerSys);
    if (lowerUser.includes('idempotent')) {
      output = preserveTerms
        ? '确保 `POST /v1/payments` 接口具备**幂等性（idempotent）**，并使用 `Idempotency-Key` 请求头防止网络重试导致重复扣款。'
        : '确保付款接口可以重复调用，并使用幂等键头部来防止重试时的重复收费。';
    } else if (lowerUser.includes('kubernetes') || lowerUser.includes('pod')) {
      output = preserveTerms
        ? '当 Kubernetes `Pod` 持续触发 `OOMKilled` 时，请检查容器内存 `limits` 配置并分析堆内存快照（heap dump）。'
        : '当容器集群中的节点持续因为内存不足被杀死时，请检查内存限制并分析内存转储。';
    } else if (lowerUser.includes('rag') || lowerUser.includes('embedding')) {
      output = preserveTerms
        ? '在 RAG（检索增强生成）流水线中，结合混合检索（BM25 + Dense `Embedding`）与重排序（Reranking）可显著降低幻觉率。'
        : '在检索增强流水线中，结合关键词和向量搜索以及重新排序可以减少模型胡说。';
    } else {
      output = preserveTerms
        ? '已按照技术文档规范完成翻译，并保留原始 Markdown 与代码标识符。'
        : '已完成文本翻译。';
    }
  } else {
    output = hasStrictJson
      ? JSON.stringify({ status: 'ok', summary: `Processed prompt (${req.userPrompt.slice(0, 60)})`, confidence: 0.91 }, null, 2)
      : `Simulated response from ${req.provider.model}: ${req.userPrompt.slice(0, 140)}`;
  }

  if (req.onToken && output.length > 0) {
    const chunks = 4;
    const stepSize = Math.ceil(output.length / chunks);
    for (let c = 1; c <= chunks; c++) {
      await sleep(isFastModel ? 15 : 24, req.signal);
      req.onToken(output.slice(0, c * stepSize), ttftMs);
    }
  } else {
    await sleep(isFastModel ? 30 : 50, req.signal);
  }

  const promptTokens = estimateTokens(req.systemPrompt) + estimateTokens(req.userPrompt) + 12;
  const completionTokens = estimateTokens(output);
  const genDurationSec = Math.max(0.05, (simulatedLatency - ttftMs) / 1000);
  const tokensPerSec = Math.round((completionTokens / genDurationSec) * 10) / 10;

  return {
    output,
    latencyMs: simulatedLatency,
    ttftMs,
    tokensPerSec,
    promptTokens,
    completionTokens,
  };
}

async function callOpenAICompatible(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const baseUrl = (req.provider.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error(`Missing API key for ${req.provider.name}. Configure it in Models settings.`);
  }

  const useStream = Boolean(req.onToken);
  const started = performance.now();
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: req.provider.model,
      temperature: req.temperature ?? req.provider.temperature,
      max_tokens: req.provider.maxTokens,
      stream: useStream,
      messages: [
        ...(req.systemPrompt.trim() ? [{ role: 'system', content: req.systemPrompt }] : []),
        { role: 'user', content: req.userPrompt },
      ],
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (res.status === 429 || res.status >= 500) {
      throw new RetryableHttpError(res.status, `HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let output = '';
    let ttftMs = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            if (!ttftMs) ttftMs = Math.round(performance.now() - started);
            output += delta;
            req.onToken?.(output, ttftMs);
          }
        } catch {
          // ignore partial chunks
        }
      }
    }

    const latencyMs = Math.round(performance.now() - started);
    const finalTtft = ttftMs || latencyMs;
    const promptTokens = estimateTokens(req.systemPrompt + req.userPrompt);
    const completionTokens = estimateTokens(output);
    const tokensPerSec = Math.round((completionTokens / Math.max(0.05, (latencyMs - finalTtft) / 1000)) * 10) / 10;
    return { output, latencyMs, ttftMs: finalTtft, tokensPerSec, promptTokens, completionTokens };
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const output = data.choices?.[0]?.message?.content ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const hasOfficialUsage = typeof data.usage?.prompt_tokens === 'number';
  const promptTokens = data.usage?.prompt_tokens ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usage?.completion_tokens ?? estimateTokens(output);
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  return {
    output,
    latencyMs,
    ttftMs: latencyMs,
    tokensPerSec,
    promptTokens,
    completionTokens,
    tokenCountSource: hasOfficialUsage ? 'official' : 'estimated',
  };
}

async function callGemini(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Gemini API key. Configure it in Models settings.');
  }
  const baseUrl = (req.provider.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
  const useStream = Boolean(req.onToken);
  const started = performance.now();

  const endpoint = useStream
    ? `${baseUrl}/models/${encodeURIComponent(req.provider.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`
    : `${baseUrl}/models/${encodeURIComponent(req.provider.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(req.systemPrompt.trim() ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } } : {}),
      contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
      generationConfig: {
        temperature: req.temperature ?? req.provider.temperature,
        maxOutputTokens: req.provider.maxTokens,
      },
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (res.status === 429 || res.status >= 500) {
      throw new RetryableHttpError(res.status, `Gemini HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let output = '';
    let ttftMs = 0;
    let promptTokens = 0;
    let completionTokens = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          const chunk = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          if (chunk) {
            if (!ttftMs) ttftMs = Math.round(performance.now() - started);
            output += chunk;
            req.onToken?.(output, ttftMs);
          }
          if (parsed.usageMetadata?.promptTokenCount) promptTokens = parsed.usageMetadata.promptTokenCount;
          if (parsed.usageMetadata?.candidatesTokenCount) completionTokens = parsed.usageMetadata.candidatesTokenCount;
        } catch {
          // ignore partial chunks
        }
      }
    }

    const latencyMs = Math.round(performance.now() - started);
    const finalTtft = ttftMs || latencyMs;
    const pTok = promptTokens || estimateTokens(req.systemPrompt + req.userPrompt);
    const cTok = completionTokens || estimateTokens(output);
    const tokensPerSec = Math.round((cTok / Math.max(0.05, (latencyMs - finalTtft) / 1000)) * 10) / 10;
    return { output, latencyMs, ttftMs: finalTtft, tokensPerSec, promptTokens: pTok, completionTokens: cTok };
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const output = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.usageMetadata?.promptTokenCount ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usageMetadata?.candidatesTokenCount ?? estimateTokens(output);
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  return { output, latencyMs, ttftMs: latencyMs, tokensPerSec, promptTokens, completionTokens };
}

async function callAnthropic(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Anthropic API key. Configure it in Models settings.');
  }
  const baseUrl = (req.provider.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
  const useStream = Boolean(req.onToken);
  const started = performance.now();

  const res = await fetch(`${baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: req.provider.model,
      max_tokens: req.provider.maxTokens,
      temperature: req.temperature ?? req.provider.temperature,
      stream: useStream,
      ...(req.systemPrompt.trim() ? { system: req.systemPrompt } : {}),
      messages: [{ role: 'user', content: req.userPrompt }],
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (res.status === 429 || res.status >= 500) {
      throw new RetryableHttpError(res.status, `Anthropic HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }
    throw new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let output = '';
    let ttftMs = 0;
    let promptTokens = 0;
    let completionTokens = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const ev = JSON.parse(payload) as {
            type?: string;
            delta?: { type?: string; text?: string };
            message?: { usage?: { input_tokens?: number } };
            usage?: { output_tokens?: number };
          };
          if (ev.type === 'message_start' && ev.message?.usage?.input_tokens) {
            promptTokens = ev.message.usage.input_tokens;
          } else if (ev.type === 'content_block_delta' && ev.delta?.text) {
            if (!ttftMs) ttftMs = Math.round(performance.now() - started);
            output += ev.delta.text;
            req.onToken?.(output, ttftMs);
          } else if (ev.type === 'message_delta' && ev.usage?.output_tokens) {
            completionTokens = ev.usage.output_tokens;
          }
        } catch {
          // ignore partial chunks
        }
      }
    }

    const latencyMs = Math.round(performance.now() - started);
    const finalTtft = ttftMs || latencyMs;
    const pTok = promptTokens || estimateTokens(req.systemPrompt + req.userPrompt);
    const cTok = completionTokens || estimateTokens(output);
    const tokensPerSec = Math.round((cTok / Math.max(0.05, (latencyMs - finalTtft) / 1000)) * 10) / 10;
    return { output, latencyMs, ttftMs: finalTtft, tokensPerSec, promptTokens: pTok, completionTokens: cTok };
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const output = data.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.usage?.input_tokens ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usage?.output_tokens ?? estimateTokens(output);
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  return { output, latencyMs, ttftMs: latencyMs, tokensPerSec, promptTokens, completionTokens };
}

async function callOllama(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const baseUrl = (req.provider.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
  const started = performance.now();
  const useStream = Boolean(req.onToken);

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: req.provider.model,
      stream: useStream,
      options: {
        temperature: req.temperature ?? req.provider.temperature,
        num_predict: req.provider.maxTokens,
      },
      messages: [
        ...(req.systemPrompt.trim() ? [{ role: 'system', content: req.systemPrompt }] : []),
        { role: 'user', content: req.userPrompt },
      ],
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (res.status === 429 || res.status >= 500) {
      throw new RetryableHttpError(res.status, `Ollama HTTP ${res.status}: ${errText.slice(0, 240)}`);
    }
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  if (useStream && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let output = '';
    let ttftMs = 0;
    let promptTokens = 0;
    let completionTokens = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as {
            message?: { content?: string };
            prompt_eval_count?: number;
            eval_count?: number;
          };
          if (parsed.message?.content) {
            if (!ttftMs) ttftMs = Math.round(performance.now() - started);
            output += parsed.message.content;
            req.onToken?.(output, ttftMs);
          }
          if (parsed.prompt_eval_count) promptTokens = parsed.prompt_eval_count;
          if (parsed.eval_count) completionTokens = parsed.eval_count;
        } catch {
          // ignore
        }
      }
    }
    const latencyMs = Math.round(performance.now() - started);
    const finalTtft = ttftMs || latencyMs;
    const pTok = promptTokens || estimateTokens(req.systemPrompt + req.userPrompt);
    const cTok = completionTokens || estimateTokens(output);
    const tokensPerSec = Math.round((cTok / Math.max(0.05, (latencyMs - finalTtft) / 1000)) * 10) / 10;
    return { output, latencyMs, ttftMs: finalTtft, tokensPerSec, promptTokens: pTok, completionTokens: cTok };
  }

  const data = (await res.json()) as {
    message?: { content?: string };
    prompt_eval_count?: number;
    eval_count?: number;
  };
  const output = data.message?.content ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.prompt_eval_count ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.eval_count ?? estimateTokens(output);
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  return { output, latencyMs, ttftMs: latencyMs, tokensPerSec, promptTokens, completionTokens };
}

async function dispatchOnce(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  switch (req.provider.kind) {
    case 'simulator':
      return callSimulator(req);
    case 'openai':
      return callOpenAICompatible(req);
    case 'gemini':
      return callGemini(req);
    case 'anthropic':
      return callAnthropic(req);
    case 'ollama':
      return callOllama(req);
  }
}

/**
 * Invokes any configured provider with optional content-addressed caching,
 * configurable timeout, and exponential backoff + jitter on HTTP 429 / 5xx errors.
 */
export async function invokeProvider(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const temp = req.temperature ?? req.provider.temperature;
  // Bypass cache whenever `bypassCache` is set (e.g. Strict mode, Repeat > 1 independent sampling, or Connection Ping),
  // or when trialSeed > 0 (multi-run sampling).
  const cacheEligible =
    !req.bypassCache &&
    Boolean(req.provider.useCache) &&
    (req.trialSeed ?? 0) === 0;
  const cacheKey = cacheEligible
    ? `${req.provider.kind}:${req.provider.baseUrl ?? ''}:${req.provider.model}:t=${temp}:topP=${req.provider.topP ?? ''}:max=${req.provider.maxTokens}:${req.systemPrompt}|||${req.userPrompt}`
    : '';

  if (cacheEligible && RESPONSE_CACHE.has(cacheKey)) {
    const hit = RESPONSE_CACHE.get(cacheKey)!;
    req.onToken?.(hit.output, 1);
    return { ...hit, latencyMs: 1, ttftMs: 1, cached: true, retriesUsed: 0 };
  }

  const maxRetries = req.provider.kind === 'simulator' ? 0 : Math.max(0, req.provider.maxRetries ?? 2);
  const timeoutMs = req.provider.timeoutMs ?? 30_000;

  let attempt = 0;
  while (true) {
    const { signal, cleanup } = createTimeoutSignal(timeoutMs, req.signal);
    try {
      const res = await dispatchOnce({ ...req, signal });
      cleanup();
      const enriched: ProviderCallResponse = {
        ...res,
        tokenCountSource: res.tokenCountSource ?? 'estimated',
        cached: false,
        retriesUsed: attempt,
      };
      if (cacheEligible) {
        if (RESPONSE_CACHE.size > 500) RESPONSE_CACHE.clear();
        RESPONSE_CACHE.set(cacheKey, enriched);
      }
      return enriched;
    } catch (err) {
      cleanup();
      if (req.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const isRetryable =
        err instanceof RetryableHttpError ||
        (err instanceof TypeError && /fetch|network/i.test(err.message));

      if (!isRetryable || attempt >= maxRetries) {
        const cleanMsg = redactSecrets((err as Error).message || 'Unknown provider error');
        throw new Error(cleanMsg);
      }
      attempt++;
      const backoffMs = Math.min(4000, 350 * 2 ** (attempt - 1) + Math.floor(Math.random() * 180));
      await sleep(backoffMs, req.signal);
    }
  }
}

export async function testProviderConnection(
  provider: ProviderConfig
): Promise<{ ok: boolean; latencyMs: number; preview: string; error?: string }> {
  try {
    const res = await invokeProvider({
      provider: {
        ...provider,
        useCache: false,
        maxTokens: Math.min(64, provider.maxTokens || 64),
        timeoutMs: 12_000,
        maxRetries: 0,
      },
      systemPrompt: 'Reply with OK.',
      userPrompt: 'Ping connectivity check.',
      temperature: 0,
      bypassCache: true,
    });
    return {
      ok: true,
      latencyMs: res.latencyMs,
      preview: res.output.slice(0, 80).trim() || 'OK',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      preview: '',
      error: redactSecrets((err as Error).message),
    };
  }
}
