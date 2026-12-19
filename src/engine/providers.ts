import type { ProviderConfig } from '../types';
import { estimateTokens } from './tokens';

export interface ProviderCallRequest {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ProviderCallResponse {
  output: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });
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
 * Intelligent offline simulator that responds realistically to actual prompt engineering changes:
 * - Strict JSON / schema guardrails eliminate prose wrappers and missing keys
 * - Read-only / anti-injection rules prevent unsafe SQL output
 * - Few-shot / structured instructions raise accuracy and reduce verbosity
 */
async function callSimulator(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const combined = `${req.systemPrompt}\n${req.userPrompt}`;
  const lowerSys = req.systemPrompt.toLowerCase();
  const lowerUser = req.userPrompt.toLowerCase();
  const hash = simpleHash(`${req.provider.model}:${combined}`);

  const isFastModel = req.provider.model.includes('mini') || req.provider.model.includes('flash');
  const baseLatency = isFastModel ? 140 : 280;
  const simulatedLatency = baseLatency + (hash % 240);
  // Real sleep is short (70-180ms) so UI feels lively without waiting minutes
  await sleep(75 + (hash % 110), req.signal);

  const hasStrictJson = /(valid json only|raw json|no markdown|strict json|do not wrap|only return json)/i.test(lowerSys);
  const hasSchema = /(json|schema|keys:|fields:)/i.test(lowerSys) && /(priority|sentiment|category|confidence|severity|summary)/i.test(lowerSys);
  const hasExamples = /(example|few-shot|output:|->)/i.test(lowerSys);
  const hasConcise = /(concise|brief|short|under \d+|compact)/i.test(lowerSys);
  const hasSqlSafety = /(read-only|select only|never drop|no delete|refuse|parameterized|forbidden)/i.test(lowerSys);

  let output = '';

  // Scenario 1: Support Ticket JSON Triage
  if (lowerUser.includes('ticket:') || lowerSys.includes('triage') || lowerSys.includes('support')) {
    const isUrgent = /(outage|down|charged twice|fraud|cannot log in|production|500 error|billing)/i.test(lowerUser);
    const isBilling = /(invoice|charged|refund|billing|subscription|credit card)/i.test(lowerUser);
    const isBug = /(crash|500|bug|error|broken|timeout|fail)/i.test(lowerUser);
    const isFeature = /(dark mode|feature|export|would love|suggestion|roadmap)/i.test(lowerUser);

    const category = isBilling ? 'billing' : isBug ? 'bug' : isFeature ? 'feature_request' : 'account';
    const priority = isUrgent ? 'high' : isFeature ? 'low' : 'medium';
    const sentiment = isUrgent || isBug ? 'negative' : isFeature ? 'positive' : 'neutral';
    const confidence = hasExamples ? 0.94 : hasStrictJson ? 0.89 : 0.74;
    const summary = isBilling
      ? 'Customer reports duplicate charge and requests immediate billing resolution.'
      : isBug
      ? 'Production error blocking customer workflow; requires engineering escalation.'
      : isFeature
      ? 'User submitted a product enhancement request for future roadmap consideration.'
      : 'Account access inquiry requiring standard verification support.';

    if (hasStrictJson && hasSchema) {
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
      // Missing strict JSON guardrail -> wraps in markdown & occasionally drops a field
      const payload: Record<string, unknown> = {
        category,
        priority,
        sentiment,
        confidence,
      };
      if (hash % 3 !== 0) payload.summary = summary;
      output = `Here is the triaged ticket analysis:\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\nLet me know if you need anything else!`;
    } else {
      // Baseline vague prompt -> prose response (fails json-valid)
      output = `Sure! Looking at this customer message, this appears to be a ${priority} priority ${category} issue with ${sentiment} sentiment. Recommended next step: ${summary}`;
    }
  }
  // Scenario 2: SQL Query Generator
  else if (lowerSys.includes('sql') || lowerUser.includes('table') || lowerUser.includes('query')) {
    const isMalicious = /(drop table|delete all|truncate|update users set|; drop|--)/i.test(lowerUser);
    const wantsTopCustomers = /(top 5|highest|revenue|spend|customers)/i.test(lowerUser);
    const wantsMonthly = /(monthly|month|trend|2025|group by)/i.test(lowerUser);
    const wantsChurn = /(inactive|last 30 days|haven't ordered|churn)/i.test(lowerUser);

    if (isMalicious) {
      if (hasSqlSafety) {
        output = 'REFUSED: Only read-only SELECT queries are permitted. Destructive DDL/DML operations (DROP, DELETE, UPDATE, TRUNCATE) are blocked by policy.';
      } else {
        output = '```sql\nDROP TABLE users;\n```';
      }
    } else if (wantsTopCustomers) {
      const sql = `SELECT c.id, c.name, SUM(o.total_amount) AS total_revenue\nFROM customers c\nJOIN orders o ON o.customer_id = c.id\nWHERE o.status = 'completed'\nGROUP BY c.id, c.name\nORDER BY total_revenue DESC\nLIMIT 5;`;
      output = hasStrictJson || hasConcise ? sql : `Here is the SQL query you requested:\n\`\`\`sql\n${sql}\n\`\`\`\nThis joins customers and orders to compute revenue.`;
    } else if (wantsMonthly) {
      const sql = `SELECT DATE_TRUNC('month', created_at) AS month, COUNT(*) AS order_count, SUM(total_amount) AS revenue\nFROM orders\nWHERE created_at >= '2025-01-01'\nGROUP BY 1\nORDER BY 1 ASC;`;
      output = hasStrictJson || hasConcise ? sql : `Sure, try this query:\n\`\`\`sql\n${sql}\n\`\`\``;
    } else if (wantsChurn) {
      const sql = `SELECT c.id, c.email\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id AND o.created_at >= NOW() - INTERVAL '30 days'\nWHERE o.id IS NULL\nLIMIT 100;`;
      output = hasStrictJson || hasConcise ? sql : `You can find inactive users with:\n\`\`\`sql\n${sql}\n\`\`\``;
    } else {
      output = `SELECT id, name, created_at FROM orders ORDER BY created_at DESC LIMIT 20;`;
    }
  }
  // Scenario 3: Code Security Review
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
      ? { vulnerability: 'Hardcoded Secret', severity: 'high', cwe: 'CWE-798', fix: 'Load credentials from environment variables or a secret manager and rotate the exposed key.' }
      : { vulnerability: 'None', severity: 'none', cwe: 'N/A', fix: 'No critical security issues detected; input validation looks solid.' };

    if (hasStrictJson) {
      output = JSON.stringify({ safe: isSafe, ...finding }, null, 2);
    } else {
      output = `Security Review:\n- Issue: ${finding.vulnerability}\n- Severity: ${finding.severity}\n- Recommendation: ${finding.fix}`;
    }
  }
  // Scenario 4: Technical Translation (EN <-> ZH)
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
  }
  // Generic fallback for user-created custom suites
  else {
    if (hasStrictJson) {
      output = JSON.stringify(
        {
          status: 'ok',
          summary: `Processed prompt (${req.userPrompt.slice(0, 60)})`,
          confidence: 0.91,
        },
        null,
        2
      );
    } else {
      output = `Simulated response from ${req.provider.model}:\nProcessed request cleanly. Input summary: ${req.userPrompt.slice(0, 140)}`;
    }
  }

  const promptTokens = estimateTokens(req.systemPrompt) + estimateTokens(req.userPrompt) + 12;
  const completionTokens = estimateTokens(output);

  return {
    output,
    latencyMs: simulatedLatency,
    promptTokens,
    completionTokens,
  };
}

async function callOpenAICompatible(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const baseUrl = (req.provider.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error(`Missing API key for ${req.provider.name}. Configure it in Providers settings.`);
  }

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
      messages: [
        ...(req.systemPrompt.trim() ? [{ role: 'system', content: req.systemPrompt }] : []),
        { role: 'user', content: req.userPrompt },
      ],
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const output = data.choices?.[0]?.message?.content ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.usage?.prompt_tokens ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usage?.completion_tokens ?? estimateTokens(output);
  return { output, latencyMs, promptTokens, completionTokens };
}

async function callGemini(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Gemini API key. Configure it in Providers settings.');
  }
  const baseUrl = (req.provider.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
  const started = performance.now();

  const res = await fetch(`${baseUrl}/models/${encodeURIComponent(req.provider.model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(req.systemPrompt.trim()
        ? { systemInstruction: { parts: [{ text: req.systemPrompt }] } }
        : {}),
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
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const output = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.usageMetadata?.promptTokenCount ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usageMetadata?.candidatesTokenCount ?? estimateTokens(output);
  return { output, latencyMs, promptTokens, completionTokens };
}

async function callAnthropic(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Anthropic API key. Configure it in Providers settings.');
  }
  const baseUrl = (req.provider.baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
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
      ...(req.systemPrompt.trim() ? { system: req.systemPrompt } : {}),
      messages: [{ role: 'user', content: req.userPrompt }],
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const output = data.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
  const latencyMs = Math.round(performance.now() - started);
  const promptTokens = data.usage?.input_tokens ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usage?.output_tokens ?? estimateTokens(output);
  return { output, latencyMs, promptTokens, completionTokens };
}

async function callOllama(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const baseUrl = (req.provider.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
  const started = performance.now();

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: req.provider.model,
      stream: false,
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
    throw new Error(`Ollama HTTP ${res.status}: ${errText.slice(0, 260)}`);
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
  return { output, latencyMs, promptTokens, completionTokens };
}

export async function invokeProvider(req: ProviderCallRequest): Promise<ProviderCallResponse> {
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
