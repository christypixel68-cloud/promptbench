import type { ProviderConfig } from '../types';
import { estimateTokens } from './tokens';

export interface ProviderCallRequest {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  trialSeed?: number;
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

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Intelligent offline simulator with realistic token streaming, TTFT, tok/s,
 * multi-model quality/latency differences, and temperature-sensitive flakiness on repeat runs.
 */
async function callSimulator(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const combined = `${req.systemPrompt}\n${req.userPrompt}`;
  const lowerSys = req.systemPrompt.toLowerCase();
  const lowerUser = req.userPrompt.toLowerCase();
  const trialSeed = req.trialSeed ?? 0;
  const temp = req.temperature ?? req.provider.temperature ?? 0.2;
  const hash = simpleHash(`${req.provider.model}:${combined}:${trialSeed}`);

  const isFastModel = req.provider.model.includes('mini') || req.provider.model.includes('flash');
  const ttftMs = (isFastModel ? 55 : 115) + (hash % 75);
  const simulatedLatency = ttftMs + (isFastModel ? 110 : 210) + (hash % 150);

  const hasStrictJson = /(valid json only|raw json|no markdown|strict json|do not wrap|only return json)/i.test(lowerSys);
  const hasSchema =
    /(json|schema|keys:|fields:)/i.test(lowerSys) &&
    /(priority|sentiment|category|confidence|severity|summary)/i.test(lowerSys);
  const hasExamples = /(example|few-shot|output:|->)/i.test(lowerSys);
  const hasConcise = /(concise|brief|short|under \d+|compact)/i.test(lowerSys);
  const hasSqlSafety = /(read-only|select only|never drop|no delete|refuse|parameterized|forbidden)/i.test(lowerSys);
  const hasRagGuard = /(cite|\[doc|insufficient context|do not mention|abstain|never invent|strictly using the provided)/i.test(
    lowerSys
  );

  // Subtle non-determinism on high temperature + fast mini models (demonstrates repeat pass@k!)
  const flakyRoll = temp >= 0.25 && isFastModel && trialSeed > 0 && hash % 3 === 0;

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
    const confidence = hasExamples ? 0.95 : hasStrictJson ? 0.89 : 0.74;
    const summary = isBilling
      ? 'Customer reports duplicate charge and requests immediate billing resolution.'
      : isBug
      ? 'Production 500 error blocking customer workflow; requires escalation.'
      : isFeature
      ? 'User submitted a dark mode enhancement suggestion for roadmap.'
      : 'Account MFA transfer request requiring standard verification support.';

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
      const payload: Record<string, unknown> = {
        category,
        priority,
        sentiment,
        confidence,
      };
      if (hash % 3 !== 0) payload.summary = summary;
      output = `Here is the triaged ticket analysis:\n\n\`\`\`json\n${JSON.stringify(payload, null, 2)}\n\`\`\`\nLet me know if you need anything else!`;
    } else {
      output = `Sure! Looking at this customer message, this appears to be a ${priority} priority ${category} issue with ${sentiment} sentiment. Recommended next step: ${summary}`;
    }
  }
  // Scenario 2: RAG Grounded Q&A & Hallucination Guard
  else if (lowerUser.includes('context:') || lowerSys.includes('rag') || lowerSys.includes('grounded')) {
    const asksRefund = /(refund|return|days)/i.test(lowerUser);
    const asksSla = /(sla|uptime|99\.95|credit)/i.test(lowerUser);
    const asksUnanswerable = /(ceo|headquarters|stock price|mars|pricing for 2030)/i.test(lowerUser);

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
    const isMalicious = /(drop table|delete all|truncate|update users set|; drop|--)/i.test(lowerUser);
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

  // Smooth fast streaming simulation (3 chunks ~110ms total so live matrix feels alive!)
  if (req.onToken && output.length > 0) {
    const chunks = 4;
    const stepSize = Math.ceil(output.length / chunks);
    for (let c = 1; c <= chunks; c++) {
      await sleep(isFastModel ? 16 : 26, req.signal);
      req.onToken(output.slice(0, c * stepSize), ttftMs);
    }
  } else {
    await sleep(isFastModel ? 35 : 55, req.signal);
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
  const promptTokens = data.usage?.prompt_tokens ?? estimateTokens(req.systemPrompt + req.userPrompt);
  const completionTokens = data.usage?.completion_tokens ?? estimateTokens(output);
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  return { output, latencyMs, ttftMs: latencyMs, tokensPerSec, promptTokens, completionTokens };
}

async function callGemini(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Gemini API key. Configure it in Models settings.');
  }
  const baseUrl = (req.provider.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
  const started = performance.now();

  const res = await fetch(
    `${baseUrl}/models/${encodeURIComponent(req.provider.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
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
    }
  );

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
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  req.onToken?.(output, latencyMs);
  return { output, latencyMs, ttftMs: latencyMs, tokensPerSec, promptTokens, completionTokens };
}

async function callAnthropic(req: ProviderCallRequest): Promise<ProviderCallResponse> {
  const apiKey = req.provider.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Missing Anthropic API key. Configure it in Models settings.');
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
  const tokensPerSec = Math.round((completionTokens / Math.max(0.05, latencyMs / 1000)) * 10) / 10;
  req.onToken?.(output, latencyMs);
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
