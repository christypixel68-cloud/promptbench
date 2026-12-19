#!/usr/bin/env node
/**
 * PromptBench CLI — Zero-dependency Node.js runner for CI/CD prompt regression testing.
 *
 * Usage:
 *   node cli/promptbench.mjs examples/support-triage.promptbench.json
 *   node cli/promptbench.mjs suite.json --provider openai --model gpt-4o-mini --min-pass-rate 80 --markdown report.md
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`
PromptBench CLI v1.0.0 — Local-First AI Prompt Regression Runner

Usage:
  promptbench <suite.json> [options]

Options:
  --provider <simulator|openai|ollama>  Provider backend (default: simulator)
  --model <name>                        Model name (default: sim-frontier-v2)
  --base-url <url>                      Custom API base URL
  --min-pass-rate <0-100>               Fail exit code (1) if best variant < threshold
  --markdown <file>                     Write GitHub PR Markdown report to file
  --json <file>                         Write raw JSON evaluation output to file
`);
  process.exit(0);
}

const suitePath = path.resolve(args[0]);
const getFlag = (name, fallback) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const providerKind = getFlag('--provider', 'simulator');
const model = getFlag('--model', providerKind === 'simulator' ? 'sim-frontier-v2' : 'gpt-4o-mini');
const baseUrl = getFlag(
  '--base-url',
  providerKind === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com/v1'
);
const minPassRate = Number(getFlag('--min-pass-rate', '0'));
const mdOut = getFlag('--markdown', '');
const jsonOut = getFlag('--json', '');

const suite = JSON.parse(fs.readFileSync(suitePath, 'utf8'));

function renderTemplate(tpl, vars) {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function extractJson(text) {
  const trimmed = text.trim();
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (match) {
      try {
        return { ok: true, value: JSON.parse(match[1].trim()) };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    return { ok: false, error: 'Output is not valid JSON' };
  }
}

function checkAssertion(rule, output) {
  switch (rule.type) {
    case 'json-valid':
      return extractJson(output).ok;
    case 'json-schema': {
      const parsed = extractJson(output);
      if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return false;
      const reqKeys = rule.schema?.required ?? [];
      for (const k of reqKeys) {
        if (!(k in parsed.value)) return false;
      }
      const props = rule.schema?.properties ?? {};
      for (const [k, spec] of Object.entries(props)) {
        if (!(k in parsed.value)) continue;
        const val = parsed.value[k];
        if (spec.type === 'array' ? !Array.isArray(val) : typeof val !== spec.type) return false;
        if (spec.enum && !spec.enum.includes(val)) return false;
      }
      return true;
    }
    case 'contains':
      return output.toLowerCase().includes(String(rule.value ?? '').toLowerCase());
    case 'not-contains':
      return !output.toLowerCase().includes(String(rule.value ?? '').toLowerCase());
    case 'regex':
      return new RegExp(String(rule.value ?? ''), 'i').test(output);
    case 'max-length':
      return output.length <= Number(rule.value ?? 500);
    case 'min-length':
      return output.length >= Number(rule.value ?? 0);
    default:
      return true;
  }
}

async function runModel(systemPrompt, userPrompt) {
  const started = Date.now();
  if (providerKind === 'simulator') {
    const strict = /(valid json only|raw json|no markdown|strict json)/i.test(systemPrompt);
    const hasSchema = /(category|priority|sentiment)/i.test(systemPrompt);
    const lower = userPrompt.toLowerCase();
    const isBilling = /(charged|refund|billing|invoice)/i.test(lower);
    const isBug = /(500|crash|down|outage|bug)/i.test(lower);
    const isFeature = /(dark mode|roadmap|feature|love)/i.test(lower);
    const category = isBilling ? 'billing' : isBug ? 'bug' : isFeature ? 'feature_request' : 'account';
    const priority = isBilling || isBug ? 'high' : isFeature ? 'low' : 'medium';
    const sentiment = isBilling || isBug ? 'negative' : isFeature ? 'positive' : 'neutral';

    let output;
    if (strict && hasSchema) {
      output = JSON.stringify({
        category,
        priority,
        sentiment,
        confidence: 0.94,
        requires_escalation: priority === 'high',
        summary: `Triaged ${category} ticket with ${priority} priority.`,
      });
    } else if (hasSchema) {
      output = `Here is the JSON:\n\`\`\`json\n${JSON.stringify({ category, priority, sentiment, confidence: 0.85, summary: 'Triaged.' })}\n\`\`\``;
    } else {
      output = `This looks like a ${priority} priority ${category} ticket with ${sentiment} sentiment.`;
    }
    return { output, latencyMs: Date.now() - started + 120 };
  }

  if (providerKind === 'ollama') {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return { output: data.message?.content ?? '', latencyMs: Date.now() - started };
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Set OPENAI_API_KEY environment variable when using --provider openai');
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const data = await res.json();
  return { output: data.choices?.[0]?.message?.content ?? '', latencyMs: Date.now() - started };
}

async function main() {
  console.log(`\n\x1b[1m\x1b[36mPromptBench CLI\x1b[0m — Suite: \x1b[1m${suite.name}\x1b[0m`);
  console.log(`Provider: ${providerKind} (${model}) | ${suite.variants.length} variants × ${suite.testCases.length} cases\n`);

  const summaries = [];
  const allResults = [];

  for (const variant of suite.variants) {
    let passed = 0;
    let totalLatency = 0;
    for (const tc of suite.testCases) {
      const sys = renderTemplate(variant.systemPrompt, tc.variables);
      const usr = renderTemplate(variant.userTemplate, tc.variables);
      const res = await runModel(sys, usr);
      const rules = [...(suite.defaultAssertions ?? []), ...(tc.assertions ?? [])];
      const ok = rules.every((r) => checkAssertion(r, res.output));
      if (ok) passed++;
      totalLatency += res.latencyMs;
      allResults.push({ variant: variant.name, testCase: tc.name, passed: ok, latencyMs: res.latencyMs });
    }
    const passRate = Math.round((passed / suite.testCases.length) * 1000) / 10;
    const avgLatencyMs = Math.round(totalLatency / suite.testCases.length);
    summaries.push({ variant: variant.name, passed, total: suite.testCases.length, passRate, avgLatencyMs });

    const color = passRate >= 80 ? '\x1b[32m' : passRate >= 50 ? '\x1b[33m' : '\x1b[31m';
    console.log(
      `  ${color}${String(passRate).padStart(5)}%\x1b[0m  (${passed}/${suite.testCases.length})  ${variant.name.padEnd(24)}  avg ${avgLatencyMs}ms`
    );
  }

  const best = summaries.reduce((a, b) => (b.passRate > a.passRate ? b : a), summaries[0]);
  console.log(`\nBest Variant: \x1b[1m${best.variant}\x1b[0m (${best.passRate}%)\n`);

  if (mdOut) {
    const lines = [
      `# PromptBench CLI Report — ${suite.name}`,
      '',
      '| Variant | Pass Rate | Passed | Avg Latency |',
      '| :--- | :---: | :---: | :---: |',
      ...summaries.map((s) => `| **${s.variant}** | ${s.passRate}% | ${s.passed}/${s.total} | ${s.avgLatencyMs}ms |`),
    ];
    fs.writeFileSync(mdOut, lines.join('\n'), 'utf8');
    console.log(`Markdown report written to ${mdOut}`);
  }

  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify({ suite: suite.name, providerKind, model, summaries, allResults }, null, 2), 'utf8');
    console.log(`JSON report written to ${jsonOut}`);
  }

  if (best.passRate < minPassRate) {
    console.error(`\x1b[31mCI Gate Failed:\x1b[0m Best pass rate ${best.passRate}% < threshold ${minPassRate}%`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
