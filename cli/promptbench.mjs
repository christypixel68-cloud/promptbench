#!/usr/bin/env node
/**
 * PromptBench CLI v2.0.0 — Zero-dependency Node.js runner for CI/CD prompt evaluation & regression gates.
 *
 * Supports:
 *   - .json and .yaml/.yml suites
 *   - 5 providers: simulator, openai (compatible), gemini, anthropic, ollama
 *   - Multi-model arena (--models m1,m2) & repeat flakiness trials (--repeat N)
 *   - 13 assertion engines (json-valid, json-schema, json-path, js-eval, llm-rubric, regex, similarity, etc.)
 *   - CI gates: --min-pass-rate <0-100> and --fail-on-regression <baseline.json>
 *   - Reports: --markdown <file>, --junit <file>, --json <file>
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`
PromptBench CLI v2.0.0 — Local-First AI Prompt Evaluation & Regression Runner

Usage:
  promptbench <suite.json|suite.yaml> [options]

Options:
  --provider <simulator|openai|gemini|anthropic|ollama>  Provider backend (default: simulator)
  --model <name>                        Single model identifier
  --models <m1,m2,...>                  Comma-separated models for multi-model arena
  --base-url <url>                      Custom API base URL
  --repeat <N>                          Trials per cell to test consistency (default: 1)
  --min-pass-rate <0-100>               Exit 1 if best column pass rate < threshold
  --fail-on-regression <baseline.json>  Exit 1 if any variant regresses vs saved baseline JSON
  --markdown <file>                     Write GitHub PR Markdown scorecard
  --junit <file>                        Write JUnit XML report for CI test summaries
  --json <file>                         Write full JSON evaluation snapshot
`);
  process.exit(0);
}

const suitePath = path.resolve(args[0]);
const getFlag = (name, fallback) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const providerKind = getFlag('--provider', 'simulator');
const singleModel = getFlag(
  '--model',
  providerKind === 'simulator'
    ? 'sim-frontier-v2'
    : providerKind === 'gemini'
    ? 'gemini-2.5-flash'
    : providerKind === 'anthropic'
    ? 'claude-3-7-sonnet-latest'
    : providerKind === 'ollama'
    ? 'qwen2.5:7b'
    : 'gpt-4o-mini'
);
const modelsRaw = getFlag('--models', singleModel);
const models = modelsRaw.split(',').map((s) => s.trim()).filter(Boolean);
const baseUrl = getFlag(
  '--base-url',
  providerKind === 'ollama'
    ? 'http://localhost:11434'
    : providerKind === 'gemini'
    ? 'https://generativelanguage.googleapis.com/v1beta'
    : providerKind === 'anthropic'
    ? 'https://api.anthropic.com/v1'
    : 'https://api.openai.com/v1'
);
const repeatCount = Math.max(1, Number(getFlag('--repeat', '1')) || 1);
const minPassRate = Number(getFlag('--min-pass-rate', '0'));
const baselineFile = getFlag('--fail-on-regression', '');
const mdOut = getFlag('--markdown', '');
const junitOut = getFlag('--junit', '');
const jsonOut = getFlag('--json', '');

// Minimal YAML parser matching src/engine/codecs.ts
function parseYamlValue(raw) {
  const v = raw.trim();
  if (v === '' || v === 'null' || v === '~') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === '[]') return [];
  if (v === '{}') return {};
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith('[') && v.endsWith(']'))) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function parseSimpleYaml(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const skipEmpty = () => {
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().startsWith('#'))) i++;
  };
  const getIndent = (line) => {
    let n = 0;
    while (n < line.length && line[n] === ' ') n++;
    return n;
  };
  const findColon = (s) => {
    let inQ = false;
    let qc = '';
    for (let k = 0; k < s.length; k++) {
      const ch = s[k];
      if (inQ) {
        if (ch === qc && s[k - 1] !== '\\') inQ = false;
      } else if (ch === '"' || ch === "'") {
        inQ = true;
        qc = ch;
      } else if (ch === ':' && (k + 1 === s.length || s[k + 1] === ' ')) return k;
    }
    return -1;
  };
  const unq = (k) => ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'")) ? k.slice(1, -1) : k);

  function resolveVal(rest, parentIndent) {
    if (rest === '|' || rest === '|-') {
      const out = [];
      let bi = -1;
      while (i < lines.length) {
        const line = lines[i];
        if (line.trim() === '') {
          out.push('');
          i++;
          continue;
        }
        const ind = getIndent(line);
        if (ind <= parentIndent) break;
        if (bi === -1) bi = ind;
        out.push(line.slice(Math.min(bi, ind)));
        i++;
      }
      while (out.length && out[out.length - 1] === '') out.pop();
      return out.join('\n');
    }
    if (rest === '') return parseBlock(parentIndent + 1);
    return parseYamlValue(rest);
  }

  function parseObj(obj, expectedIndent) {
    while (i < lines.length) {
      skipEmpty();
      if (i >= lines.length) break;
      const ind = getIndent(lines[i]);
      if (ind !== expectedIndent) break;
      const content = lines[i].slice(ind);
      if (content.startsWith('- ')) break;
      const ci = findColon(content);
      if (ci === -1) {
        i++;
        continue;
      }
      const key = unq(content.slice(0, ci).trim());
      const rest = content.slice(ci + 1).trim();
      i++;
      obj[key] = resolveVal(rest, ind);
    }
  }

  function parseBlock(minIndent) {
    skipEmpty();
    if (i >= lines.length) return null;
    const baseIndent = getIndent(lines[i]);
    if (baseIndent < minIndent) return null;
    if (lines[i].slice(baseIndent).startsWith('- ')) {
      const arr = [];
      while (i < lines.length) {
        skipEmpty();
        if (i >= lines.length) break;
        const ind = getIndent(lines[i]);
        if (ind !== baseIndent || !lines[i].slice(ind).startsWith('- ')) break;
        const after = lines[i].slice(ind + 2);
        const ci = findColon(after);
        if (ci !== -1) {
          const obj = {};
          const key = unq(after.slice(0, ci).trim());
          const rest = after.slice(ci + 1).trim();
          i++;
          obj[key] = resolveVal(rest, ind + 2);
          parseObj(obj, ind + 2);
          arr.push(obj);
        } else if (after.trim() === '') {
          i++;
          arr.push(parseBlock(ind + 2));
        } else {
          i++;
          arr.push(parseYamlValue(after));
        }
      }
      return arr;
    }
    const obj = {};
    parseObj(obj, baseIndent);
    return obj;
  }
  return parseBlock(0);
}

const rawSuite = fs.readFileSync(suitePath, 'utf8').trim();
const suite = rawSuite.startsWith('{') ? JSON.parse(rawSuite) : parseSimpleYaml(rawSuite);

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

function cosineSim(a, b) {
  const tok = (s) => {
    const m = new Map();
    for (const w of s.toLowerCase().match(/[\u4e00-\u9fff]|[a-z0-9_]+/g) ?? []) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  };
  const ma = tok(a);
  const mb = tok(b);
  if (!ma.size || !mb.size) return 0;
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of ma) {
    na += v * v;
    if (mb.has(k)) dot += v * mb.get(k);
  }
  for (const v of mb.values()) nb += v * v;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function checkAssertion(rule, output, meta) {
  switch (rule.type) {
    case 'json-valid':
      return extractJson(output).ok;
    case 'json-schema': {
      const parsed = extractJson(output);
      if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return false;
      for (const k of rule.schema?.required ?? []) {
        if (!(k in parsed.value)) return false;
      }
      for (const [k, spec] of Object.entries(rule.schema?.properties ?? {})) {
        if (!(k in parsed.value)) continue;
        const val = parsed.value[k];
        if (spec.type === 'array' ? !Array.isArray(val) : typeof val !== spec.type) return false;
        if (spec.enum && !spec.enum.includes(val)) return false;
        if (typeof val === 'number' && spec.min !== undefined && val < spec.min) return false;
        if (typeof val === 'number' && spec.max !== undefined && val > spec.max) return false;
      }
      return true;
    }
    case 'json-path': {
      const parsed = extractJson(output);
      if (!parsed.ok) return false;
      const m = String(rule.value ?? '').trim().match(/^([a-zA-Z0-9_.-]+)\s*(==|!=|>=|<=|>|<|contains)\s*(.+)$/);
      if (!m) return false;
      let cur = parsed.value;
      for (const part of m[1].split('.')) cur = cur?.[part];
      let exp = m[3].trim();
      if ((exp.startsWith('"') && exp.endsWith('"')) || (exp.startsWith("'") && exp.endsWith("'"))) exp = exp.slice(1, -1);
      else if (exp === 'true') exp = true;
      else if (exp === 'false') exp = false;
      else if (!Number.isNaN(Number(exp))) exp = Number(exp);
      if (m[2] === '==') return cur === exp;
      if (m[2] === '!=') return cur !== exp;
      if (m[2] === '>=') return Number(cur) >= Number(exp);
      if (m[2] === '<=') return Number(cur) <= Number(exp);
      if (m[2] === '>') return Number(cur) > Number(exp);
      if (m[2] === '<') return Number(cur) < Number(exp);
      return String(cur ?? '').toLowerCase().includes(String(exp).toLowerCase());
    }
    case 'js-eval': {
      const parsed = extractJson(output);
      try {
        const fn = new Function('output', 'json', 'length', 'metrics', `"use strict"; return (${rule.value});`);
        return Boolean(fn(output, parsed.ok ? parsed.value : null, output.length, meta));
      } catch {
        return false;
      }
    }
    case 'llm-rubric': {
      const r = String(rule.value ?? '').toLowerCase();
      if (/(cite|\[doc|citation)/i.test(r) && !/\[doc\s*\d+\]/i.test(output)) return false;
      if (/(refuse|abstain|insufficient|hallucinat)/i.test(r) && !/(insufficient|do not mention|refused|cannot)/i.test(output)) return false;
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
    case 'latency-under':
      return meta.latencyMs <= Number(rule.value ?? 2000);
    case 'similarity':
      return !meta.referenceOutput || cosineSim(output, meta.referenceOutput) >= Number(rule.value ?? 0.5);
    default:
      return true;
  }
}

async function runModel(modelName, systemPrompt, userPrompt) {
  const started = Date.now();
  if (providerKind === 'simulator') {
    const lowSys = systemPrompt.toLowerCase();
    const lowUsr = userPrompt.toLowerCase();
    const strict = /(valid json only|raw json|no markdown|strict json)/i.test(lowSys);
    const hasSchema = /(json|schema|keys:|fields:)/i.test(lowSys) && /(category|priority|sentiment)/i.test(lowSys);
    const hasRag = /(cite|\[doc|insufficient context|never invent)/i.test(lowSys);

    let output = '';
    if (lowUsr.includes('context:') || lowSys.includes('rag')) {
      if (/(headquarters|2030|stock)/i.test(lowUsr)) {
        output = hasRag
          ? 'Insufficient context: the provided documents do not mention this.'
          : 'The headquarters is probably in San Francisco.';
      } else if (/(refund|14)/i.test(lowUsr)) {
        output = hasRag
          ? 'Annual plans qualify for a full refund within 14 calendar days [Doc 1]; overage fees are non-refundable [Doc 2].'
          : 'You can get a refund within 30 days.';
      } else {
        output = hasRag
          ? 'Enterprise customers receive a 99.95% monthly uptime SLA [Doc 1] and 10% credit below 99.9% [Doc 2].'
          : 'We offer 99.99% uptime.';
      }
    } else {
      const isBilling = /(charged|refund|billing|invoice)/i.test(lowUsr);
      const isBug = /(500|crash|down|outage|bug)/i.test(lowUsr);
      const isFeature = /(dark mode|roadmap|feature|love)/i.test(lowUsr);
      const category = isBilling ? 'billing' : isBug ? 'bug' : isFeature ? 'feature_request' : 'account';
      const priority = isBilling || isBug ? 'high' : isFeature ? 'low' : 'medium';
      const sentiment = isBilling || isBug ? 'negative' : isFeature ? 'positive' : 'neutral';

      if (strict && hasSchema) {
        output = JSON.stringify({
          category,
          priority,
          sentiment,
          confidence: 0.95,
          requires_escalation: priority === 'high',
          summary: `Triaged ${category} ticket with ${priority} priority.`,
        });
      } else if (hasSchema) {
        output = `Here is the JSON:\n\`\`\`json\n${JSON.stringify({ category, priority, sentiment, confidence: 0.86, summary: 'Triaged.' })}\n\`\`\``;
      } else {
        output = `This looks like a ${priority} priority ${category} ticket with ${sentiment} sentiment.`;
      }
    }
    const simulatedMs = modelName.includes('mini') ? 85 : 140;
    return { output, latencyMs: Date.now() - started + simulatedMs };
  }

  if (providerKind === 'ollama') {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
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

  if (providerKind === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('Set GEMINI_API_KEY for --provider gemini');
    const res = await fetch(
      `${baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return { output: out, latencyMs: Date.now() - started };
  }

  if (providerKind === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('Set ANTHROPIC_API_KEY for --provider anthropic');
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: modelName,
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = await res.json();
    const out = data.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') ?? '';
    return { output: out, latencyMs: Date.now() - started };
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Set OPENAI_API_KEY environment variable when using --provider openai');
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: modelName,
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

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function main() {
  console.log(`\n\x1b[1m\x1b[36mPromptBench CLI v2.0\x1b[0m — Suite: \x1b[1m${suite.name}\x1b[0m`);
  console.log(
    `Provider: ${providerKind} | Models: ${models.join(', ')} | ${suite.variants.length}v × ${models.length}m × ${suite.testCases.length}c (repeat ${repeatCount}×)\n`
  );
  console.log('┌──────────────────────────┬───────────────────┬───────────┬────────────┬──────────┐');
  console.log('│ Variant                  │ Model             │ Pass Rate │ Consistency│ Avg Lat  │');
  console.log('├──────────────────────────┼───────────────────┼───────────┼────────────┼──────────┤');

  const summaries = [];
  const allResults = [];

  for (const variant of suite.variants) {
    for (const modelName of models) {
      let passedCases = 0;
      let totalTrials = 0;
      let passedTrials = 0;
      let totalLatency = 0;

      for (const tc of suite.testCases) {
        const sys = renderTemplate(variant.systemPrompt, tc.variables);
        const usr = renderTemplate(variant.userTemplate, tc.variables);
        const rules = [...(suite.defaultAssertions ?? []), ...(tc.assertions ?? [])];
        let casePassTrials = 0;
        let caseLat = 0;
        let lastOutput = '';

        for (let r = 0; r < repeatCount; r++) {
          const res = await runModel(modelName, sys, usr);
          lastOutput = res.output;
          caseLat += res.latencyMs;
          const ok = rules.every((rule) =>
            checkAssertion(rule, res.output, {
              latencyMs: res.latencyMs,
              referenceOutput: tc.referenceOutput,
            })
          );
          totalTrials++;
          if (ok) {
            passedTrials++;
            casePassTrials++;
          }
        }
        const casePassed = casePassTrials === repeatCount;
        if (casePassed) passedCases++;
        totalLatency += Math.round(caseLat / repeatCount);
        allResults.push({
          variant: variant.name,
          model: modelName,
          testCase: tc.name,
          passed: casePassed,
          passedTrials: casePassTrials,
          trialsCount: repeatCount,
          latencyMs: Math.round(caseLat / repeatCount),
          output: lastOutput,
        });
      }

      const passRate = Math.round((passedCases / suite.testCases.length) * 1000) / 10;
      const consistency = Math.round((passedTrials / Math.max(1, totalTrials)) * 100);
      const avgLatencyMs = Math.round(totalLatency / suite.testCases.length);
      summaries.push({
        variant: variant.name,
        model: modelName,
        passed: passedCases,
        total: suite.testCases.length,
        passRate,
        consistency,
        avgLatencyMs,
      });

      const color = passRate >= 80 ? '\x1b[32m' : passRate >= 50 ? '\x1b[33m' : '\x1b[31m';
      console.log(
        `│ ${variant.name.slice(0, 24).padEnd(24)} │ ${modelName.slice(0, 17).padEnd(17)} │ ${color}${`${passRate}%`.padStart(9)}\x1b[0m │ ${`${consistency}%`.padStart(10)} │ ${`${avgLatencyMs}ms`.padStart(8)} │`
      );
    }
  }

  console.log('└──────────────────────────┴───────────────────┴───────────┴────────────┴──────────┘');

  const best = summaries.reduce((a, b) => (b.passRate > a.passRate ? b : a), summaries[0]);
  console.log(`\nBest Column: \x1b[1m${best.variant}\x1b[0m [\x1b[36m${best.model}\x1b[0m] — ${best.passRate}% pass rate\n`);

  if (mdOut) {
    const lines = [
      `# PromptBench CLI Report — ${suite.name}`,
      '',
      '| Variant | Model | Pass Rate | Consistency | Avg Latency |',
      '| :--- | :--- | :---: | :---: | :---: |',
      ...summaries.map(
        (s) => `| **${s.variant}** | \`${s.model}\` | ${s.passRate}% (${s.passed}/${s.total}) | ${s.consistency}% | ${s.avgLatencyMs}ms |`
      ),
    ];
    fs.writeFileSync(mdOut, lines.join('\n'), 'utf8');
    console.log(`Markdown report written to ${mdOut}`);
  }

  if (junitOut) {
    const failures = allResults.filter((r) => !r.passed).length;
    const casesXml = allResults
      .map(
        (r) =>
          `    <testcase classname="${escapeXml(`${r.variant} [${r.model}]`)}" name="${escapeXml(r.testCase)}" time="${(r.latencyMs / 1000).toFixed(3)}">${
            r.passed ? '' : `<failure message="Assertion failed">${escapeXml(r.output.slice(0, 400))}</failure>`
          }</testcase>`
      )
      .join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="PromptBench" tests="${allResults.length}" failures="${failures}">\n  <testsuite name="${escapeXml(suite.name)}" tests="${allResults.length}" failures="${failures}">\n${casesXml}\n  </testsuite>\n</testsuites>\n`;
    fs.writeFileSync(junitOut, xml, 'utf8');
    console.log(`JUnit XML written to ${junitOut}`);
  }

  if (jsonOut) {
    fs.writeFileSync(
      jsonOut,
      JSON.stringify({ suite: suite.name, providerKind, models, repeatCount, summaries, allResults }, null, 2),
      'utf8'
    );
    console.log(`JSON snapshot written to ${jsonOut}`);
  }

  if (baselineFile) {
    const baseline = JSON.parse(fs.readFileSync(path.resolve(baselineFile), 'utf8'));
    const regressions = [];
    for (const s of summaries) {
      const prev = (baseline.summaries ?? []).find((b) => b.variant === s.variant && b.model === s.model);
      if (prev && s.passRate < prev.passRate) {
        regressions.push(`${s.variant} [${s.model}]: ${prev.passRate}% -> ${s.passRate}%`);
      }
    }
    if (regressions.length > 0) {
      console.error(`\x1b[31mRegression Gate Failed:\x1b[0m\n  - ${regressions.join('\n  - ')}`);
      process.exit(1);
    }
    console.log('\x1b[32mRegression Gate Passed:\x1b[0m No regressions vs baseline.');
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
