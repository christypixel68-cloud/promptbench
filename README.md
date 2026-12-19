<div align="center">

<img src="./docs/banner.jpg" alt="PromptBench — Local-First AI Prompt Evaluation, Diff, Red-Team & Regression Workbench" width="100%" />

# PromptBench v3.1

**Local-First LLM Evaluation, Prompt Optimization & Quality Regression Platform (Web Studio + Unified CLI)**

[![CI](https://github.com/christypixel68-cloud/promptbench/actions/workflows/ci.yml/badge.svg)](https://github.com/christypixel68-cloud/promptbench/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-10b981.svg)](https://christypixel68-cloud.github.io/promptbench/)
[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Release-v3.1.0-8b5cf6.svg)](./CHANGELOG.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178c6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646cff.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22.18%2B%20%7C%2024-10b981.svg)](https://nodejs.org/)
[![Zero Cloud Lock-in](https://img.shields.io/badge/Privacy-100%25%20Local--First-059669.svg)](#security--privacy)

*Test, stream, fuzz, diff, auto-optimize, and benchmark prompts across **OpenAI**, **Google Gemini**, **Anthropic Claude**, **DeepSeek**, **OpenRouter**, **Groq**, and **Ollama** — 100% locally with zero SaaS telemetry.*

[**Live Studio Demo**](https://christypixel68-cloud.github.io/promptbench/) · [English](./README.md) · [简体中文](./README.zh-CN.md) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md)

</div>

---

## What's New in v3.0

- **Hardened `js-eval` Security Sandbox**: Blocks `localStorage`, `window`, `fetch`, `process`, `globalThis`, `constructor`, and `__proto__` escapes while evaluating against deep-frozen null-prototype clones.
- **6th Curated Suite — Agent Tool-Calling & Permission Guardrails**: Benchmark tool selection, structured argument extraction, `>$100` human-in-the-loop approval gates, and destructive `delete_account` refusal.
- **True 5-Provider SSE Streaming + 429/5xx Backoff + `temp=0` Cache**: Native SSE streaming across OpenAI, Gemini, Anthropic, Ollama, and Simulator with exponential retry jitter, configurable timeouts, deterministic caching, and 1-click **Test Connection** ping.
- **Zero-Backend Shareable URL Links (`#pb=z:...`)**: Deflate-compresses any custom evaluation suite directly into a shareable URL hash permalink — zero database or server required.
- **1-Click Red-Team & Boundary Fuzz Generator**: Automatically injects Prompt Injection Override, Format Jailbreak, and Unicode/Quotes/Emoji torture cases tailored to your prompt's `{{variables}}`.
- **5-Axis Capability Radar Chart + CSV & GitHub SARIF 2.1.0 Exports**: Compare variants across **Accuracy**, **Score**, **Speed**, **Stability**, and **Economy**, and export directly to Excel/Pandas CSV or GitHub Code Scanning SARIF.

---

## Visual Tour

### 1. 60fps Live Streaming Evaluation Matrix & Pareto Leaderboard
Compare prompt variants × models side-by-side with **real-time token streaming**, **TTFT & `tok/s` telemetry**, inline assertion micro-dots, `Repeat 1×/3×/5×` flakiness stats, arrow-key (`← → ↑ ↓`) cell inspector navigation, Golden Baseline regression pinning (`FIXED` / `REGRESSED`), and Pareto badges (`BEST QUALITY`, `FASTEST`, `BEST VALUE`).

<img src="./docs/screenshot-matrix.png" alt="PromptBench Evaluation Matrix" width="100%" />

### 2. Failure-Driven Prompt Auto-Optimizer & Fast 1D-LCS Word Diff
Turn failing assertions into hardened prompts in one click: PromptBench analyzes failing JSON schemas, injection leaks, tool-policy violations, or rubric misses, proposes an upgraded variant with a **word-level LCS diff**, and re-runs the benchmark to measure the pass-rate lift (achieving `0% → 100%` on the built-in deterministic simulator suites; actual gains on live LLMs depend on task complexity and model capability).

<img src="./docs/screenshot-optimize.png" alt="PromptBench Auto-Optimizer Proposal Modal" width="100%" />

### 3. 5-Axis Capability Radar, Latency Frontier & Production Cost Forecaster
Compare models on a **5-Axis SVG Capability Radar**, inspect the **Latency vs. Quality** frontier, forecast monthly API bills from **10K to 5M requests/month**, and export **GitHub PR Markdown**, **Standalone HTML**, **CSV**, **YAML**, **JUnit XML**, or **GitHub SARIF 2.1.0** reports.

<img src="./docs/screenshot-analytics.png" alt="PromptBench Analytics and Cost Forecaster" width="100%" />

---

## Why Engineers Star PromptBench

| Capability | Manual Prompt Tweaking | Hosted Eval SaaS | **PromptBench v3.0** |
| :--- | :---: | :---: | :---: |
| **100% Local-First (Zero Key Sharing)** | Yes | No (cloud proxy) | **Yes (`localStorage` / local env)** |
| **Zero-Key Instant Demo & Interactive Tour** | No | No | **Yes (6 curated suites + spotlight guide)** |
| **5-Provider Native SSE Streaming + Retries + Cache** | No | Paid tiers | **Built-in & Free** |
| **13 Recursive Assertions (+ Sandboxed JS & Judge)** | No | Varies | **Built-in** |
| **1-Click Red-Team Fuzzer & Auto-Optimizer** | No | Rare / Paid | **Built-in** |
| **Zero-Backend Compressed URL Sharing (`#pb=z:...`)** | No | Cloud-only | **Built-in (`CompressionStream`)** |
| **YAML / JSON / CSV / JUnit / SARIF 2.1.0** | No | Enterprise tiers | **`node cli/promptbench.mjs`** |

---

## 13 Built-In Assertion Engines

| Type | What It Validates | Example |
| :--- | :--- | :--- |
| `json-valid` | Parses raw JSON objects `{...}` & arrays `[...]` (penalizes fences) | Strict machine output |
| `json-schema` | Recursive nested objects, arrays (`items`/`minItems`), `pattern`, `enum`, min/max | Tool & API contracts |
| `json-path` | Dot & bracket paths (`items[0].price`, `items[-1]`, `startsWith`, `matches`) | `arguments.amount_usd <= 100` |
| `js-eval` | Hardened sandboxed JS expression (`output`, frozen `json`, `metrics`) | `json && json.priority === "high"` |
| `llm-rubric` | **LLM-as-a-Judge** natural-language grading rubric | `"Must cite [Doc 1] and refuse unsupported facts"` |
| `contains` / `not-contains` | Substring presence or guardrail ban | Ban ```` ``` ```` or `DROP TABLE` |
| `regex` | Regular expression match | `SELECT[\s\S]+LIMIT\s+5` |
| `min-length` / `max-length` | Output character budgets | `< 420` chars |
| `latency-under` | SLA latency check (ms) | `<= 1500ms` |
| `cost-under` | Per-call USD budget guard | `<= $0.005` |
| `similarity` | Hybrid CJK + Latin cosine similarity vs. reference | `>= 0.55` |

---

## Quick Start

### 1. Launch the Web Studio

```bash
git clone https://github.com/christypixel68-cloud/promptbench.git
cd promptbench
npm install
npm run dev
```

Open `http://localhost:5173/`. PromptBench auto-runs the default suite using the built-in zero-key simulator so you can inspect the matrix, click **Auto-Optimize Failures**, generate **Red-Team Fuzz Cases**, copy a **Share Link**, or launch the interactive **Beginner Tour** immediately.

### 2. Run Prompt & Security Gates in CLI v3.0 / CI

```bash
# Multi-model arena + 3x consistency repeat + concurrent workers (zero API key needed)
npm run eval:arena

# Evaluate a Git-friendly YAML RAG suite with CI pass-rate threshold
npm run eval:yaml

# Enforce strict production variant gate + P95 latency & unit cost SLAs in CI
OPENAI_API_KEY=sk-... node cli/promptbench.mjs eval examples/support-triage.promptbench.json \
  --provider openai \
  --models gpt-4o-mini,gpt-4.1-mini \
  --mode strict \
  --gate-mode selected \
  --variant production \
  --min-pass-rate 95 \
  --max-p95-latency 3000 \
  --max-cost 0.01 \
  --concurrency 4 \
  --repeat 3 \
  --markdown pr-report.md \
  --junit junit.xml \
  --sarif security.sarif.json \
  --csv results.csv

# Fail CI automatically if any variant regresses vs a committed golden baseline
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --fail-on-regression baseline.json
```

---

## 6 Curated Benchmark Suites Included

1. **Support Ticket JSON Triage** — Strict JSON schema, `json-path`, and sandboxed `js-eval` extraction guardrails.
2. **RAG Grounded Q&A & Faithfulness** — Inline `[Doc N]` citations and unanswerable hallucination traps graded with `llm-rubric`.
3. **Agent Tool-Calling & Permission Guardrails** *(New in v3)* — Tool selection, argument extraction, `>$100` approval gates, and destructive `delete_account` refusal.
4. **Safe Text-to-SQL Generator** — Analytical SQL joins paired with `DROP TABLE` prompt-injection red-team cases.
5. **Code Security Audit (CWE)** — Machine-readable `CWE-89` / `CWE-79` / `CWE-798` CI vulnerability reports.
6. **EN → ZH Technical Docs Translator** — Code backtick preservation and hybrid CJK/Latin cosine similarity scoring.

---

## Architecture

```text
promptbench/
├── cli/
│   └── promptbench.mjs                     # Zero-dependency Node.js CLI v3 (JSON/YAML, 5 providers, JUnit, SARIF, CSV)
├── docs/                                   # Hero banner & live UI screenshots
├── examples/                               # JSON & YAML CI example suites
├── src/
│   ├── engine/
│   │   ├── assertions.ts                   # 13 recursive assertion engines + hardened js-eval sandbox
│   │   ├── codecs.ts                       # Zero-dependency YAML codec & RFC-4180 CSV dataset importer
│   │   ├── diff.ts                         # Prefix/suffix-trimmed 1D Uint32Array LCS diff engine
│   │   ├── fuzzer.ts                       # Localized Red-Team & Unicode boundary test synthesizer
│   │   ├── optimizer.ts                    # Failure-driven Prompt Auto-Optimizer (LLM + offline synthesizer)
│   │   ├── providers.ts                    # 5-provider SSE streaming, 429/5xx retry backoff, temp=0 cache & ping
│   │   ├── runner.ts                       # Multi-model concurrent executor, pass@k repeat trials & regression deltas
│   │   ├── share.ts                        # Deflate-compressed #pb=z:... URL permalink encoder/decoder
│   │   ├── template.ts                     # {{variable}} renderer & static Prompt Linter
│   │   ├── tokens.ts                       # Hybrid CJK/Latin token & USD cost estimator
│   │   └── export.ts                       # PR Markdown, Standalone HTML, CSV, JUnit XML & SARIF 2.1.0 exporters
│   ├── components/                         # MatrixView, PromptEditorView, DatasetView, AnalyticsView, OnboardingTour, Modals
│   ├── data/presets.ts                     # 6 curated benchmark suites
│   └── i18n.ts                             # 100% English & Simplified Chinese localization
└── .github/workflows/                      # CI (typecheck + Vitest + build + CLI SARIF/JUnit gates) & GitHub Pages deploy
```

---

## Security & Privacy

PromptBench is strictly **local-first**: browser API keys default to **volatile tab memory (`persistApiKeys = false`)** unless you explicitly opt in to local persistence, `#pb=` share links open in a **Read-Only Security Preview Modal** before running, and `js-eval` restricts expressions to pure side-effect-free checks (disabled by default on external suites). See [SECURITY.md](./SECURITY.md) for full details.

---

## License

MIT © 2026 PromptBench Contributors
