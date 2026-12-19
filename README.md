<div align="center">

<img src="./docs/banner.jpg" alt="PromptBench — Local-First AI Prompt Evaluation, Diff & Regression Workbench" width="100%" />

# PromptBench v2.0

**Local-First AI Prompt Evaluation, Multi-Model Arena, Diff & Regression Workbench (Web Studio + CLI)**

[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-10b981.svg)](https://nodejs.org/)
[![Zero Cloud Lock-in](https://img.shields.io/badge/Privacy-100%25%20Local--First-059669.svg)](#security--privacy)

*Test, stream, diff, auto-optimize, and benchmark prompts across **OpenAI**, **Google Gemini**, **Anthropic Claude**, **DeepSeek**, **OpenRouter**, **Groq**, and **Ollama** — 100% locally with zero SaaS telemetry.*

[English](./README.md) · [简体中文](./README.zh-CN.md) · [Changelog](./CHANGELOG.md) · [Contributing](./CONTRIBUTING.md)

</div>

---

## Visual Tour

### 1. Live Streaming Evaluation Matrix & Pareto Leaderboard
Compare prompt variants × models side-by-side with **real-time token streaming**, **TTFT & `tok/s` telemetry**, inline assertion micro-dots, `Repeat 1×/3×/5×` flakiness stats, Golden Baseline regression pinning (`FIXED` / `REGRESSED`), and Pareto badges (`BEST QUALITY`, `FASTEST`, `BEST VALUE`).

<img src="./docs/screenshot-matrix.png" alt="PromptBench Evaluation Matrix" width="100%" />

### 2. Failure-Driven Prompt Auto-Optimizer & Word-Level Diff
Turn failing assertions into hardened prompts in one click: PromptBench analyzes failing JSON schemas, injection leaks, or rubric misses, proposes an upgraded variant with a **word-level LCS diff**, and re-runs the benchmark to prove the lift (`0% → 100%`).

<img src="./docs/screenshot-optimize.png" alt="PromptBench Auto-Optimizer Proposal Modal" width="100%" />

### 3. Analytics, Latency vs. Quality Frontier & Production Cost Forecaster
Spot assertion bottlenecks instantly, inspect the **Latency vs. Quality** frontier, forecast monthly API bills from **10K to 5M requests/month**, and export **GitHub PR Markdown**, **Standalone HTML**, **YAML**, or **JUnit XML** reports.

<img src="./docs/screenshot-analytics.png" alt="PromptBench Analytics and Cost Forecaster" width="100%" />

---

## Why Engineers Star PromptBench

| Capability | Manual Prompt Tweaking | Hosted Eval SaaS | **PromptBench v2.0** |
| :--- | :---: | :---: | :---: |
| **100% Local-First (Zero Key Sharing)** | Yes | No (cloud proxy) | **Yes (localStorage / local env)** |
| **Zero-Key Instant Demo & Simulator** | No | No | **Yes (5 curated suites)** |
| **Multi-Model Arena + Streaming TTFT** | No | Paid tiers | **Built-in & Free** |
| **13 Assertion Engines (+ LLM-as-a-Judge & JS)** | No | Varies | **Built-in** |
| **Failure-Driven Prompt Auto-Optimizer** | No | Rare / Paid | **Built-in (1-click diff + re-run)** |
| **YAML / JSON / CSV Import & Export** | No | Limited | **Zero-dependency built-in** |
| **Zero-Dependency CI CLI + JUnit + Regression Gate** | No | Heavy SDKs | **`node cli/promptbench.mjs`** |
| **Dark/Light Theme + EN/中文 + `Ctrl+K` Palette** | — | Rarely | **Built-in** |

---

## 13 Built-In Assertion Engines

| Type | What It Validates | Example |
| :--- | :--- | :--- |
| `json-valid` | Parses raw JSON (penalizes markdown wrappers) | Strict machine output |
| `json-schema` | Required keys, types, enums, numeric min/max | API payload contracts |
| `json-path` | Dot-path field comparisons (`==`, `>=`, `contains`) | `confidence >= 0.85` |
| `js-eval` | Programmatic JavaScript expression (`output`, `json`, `metrics`) | `json && json.priority === "high"` |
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
git clone https://github.com/your-org/promptbench.git
cd promptbench
npm install
npm run dev
```

Open `http://localhost:5173/`. PromptBench auto-runs the default **Support Ticket JSON Triage** suite using the built-in zero-key simulator so you can inspect the matrix, diff outputs, click **Auto-Optimize Failures**, press `Ctrl+K` for the Command Palette, or toggle **Dark/Light** and **EN/中文** immediately.

### 2. Run Prompt Regression Gates in CLI / CI

```bash
# Multi-model arena + 3x consistency repeat in the terminal (zero API key needed)
npm run eval:arena

# Evaluate a Git-friendly YAML RAG suite with CI pass-rate threshold
npm run eval:yaml

# Run against OpenAI / DeepSeek / OpenRouter / Groq with Markdown & JUnit XML reports
OPENAI_API_KEY=sk-... node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --provider openai \
  --models gpt-4o-mini,gpt-4.1-mini \
  --repeat 3 \
  --min-pass-rate 90 \
  --markdown pr-report.md \
  --junit junit.xml \
  --json latest.json

# Fail CI automatically if any variant regresses vs a committed golden baseline
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --fail-on-regression baseline.json

# Run 100% offline against local Ollama models
node cli/promptbench.mjs examples/rag-faithfulness.promptbench.yaml \
  --provider ollama \
  --model qwen2.5:7b
```

---

## 5 Curated Benchmark Suites Included

1. **Support Ticket JSON Triage** — Strict JSON schema, `json-path`, and `js-eval` extraction guardrails.
2. **RAG Grounded Q&A & Faithfulness** — Inline `[Doc N]` citations and unanswerable hallucination traps graded with `llm-rubric`.
3. **Safe Text-to-SQL Generator** — Analytical SQL joins paired with `DROP TABLE` prompt-injection red-team cases.
4. **Code Security Audit (CWE)** — Machine-readable `CWE-89` / `CWE-79` / `CWE-798` CI vulnerability reports.
5. **EN → ZH Technical Docs Translator** — Code backtick preservation and hybrid CJK/Latin cosine similarity scoring.

---

## Deploy Your Own Live Demo (GitHub Pages)

This repository ships with [.github/workflows/deploy-pages.yml](./.github/workflows/deploy-pages.yml). Push to `main` and enable **Settings → Pages → Source: GitHub Actions** to publish your own hosted PromptBench studio automatically.

---

## Architecture

```text
promptbench/
├── cli/
│   └── promptbench.mjs                     # Zero-dependency Node.js CLI (JSON/YAML, 5 providers, JUnit, regression gate)
├── docs/                                   # Hero banner & live UI screenshots
├── examples/
│   ├── support-triage.promptbench.json     # JSON CI example suite
│   └── rag-faithfulness.promptbench.yaml   # YAML RAG + LLM-as-a-Judge example suite
├── src/
│   ├── engine/
│   │   ├── assertions.ts                   # 13 assertion engines (JSON Schema, json-path, js-eval, llm-rubric, similarity)
│   │   ├── codecs.ts                       # Zero-dependency YAML serializer/parser & RFC-4180 CSV dataset importer
│   │   ├── diff.ts                         # Exact LCS word/line diff engine
│   │   ├── optimizer.ts                    # Failure-driven Prompt Auto-Optimizer (LLM + offline synthesizer)
│   │   ├── providers.ts                    # Streaming OpenAI, Gemini, Anthropic, Ollama & Simulator adapters
│   │   ├── runner.ts                       # Multi-model concurrent executor, pass@k repeat trials & regression deltas
│   │   ├── template.ts                     # {{variable}} renderer & static Prompt Linter
│   │   ├── tokens.ts                       # Hybrid CJK/Latin token & USD cost estimator
│   │   └── export.ts                       # GitHub PR Markdown, JUnit XML & Standalone HTML report generators
│   ├── components/                         # MatrixView, PromptEditorView, DatasetView, AnalyticsView, CommandPalette, Modals
│   ├── data/presets.ts                     # 5 curated benchmark suites
│   └── i18n.ts                             # Full English & Simplified Chinese localization
└── .github/workflows/                      # CI (typecheck + 19 Vitest tests + build + CLI gates) & GitHub Pages deploy
```

---

## Security & Privacy

PromptBench is strictly **local-first**: browser API keys stay exclusively inside `localStorage` on your machine and connect directly to your chosen provider. See [SECURITY.md](./SECURITY.md) for details.

---

## License

MIT © 2026 PromptBench Contributors
