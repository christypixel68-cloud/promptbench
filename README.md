<div align="center">

# PromptBench

**Local-First AI Prompt Evaluation, Diff & Regression Workbench (Web Studio + CLI)**

[![License: MIT](https://img.shields.io/badge/License-MIT-indigo.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

*Test, diff, assert, and benchmark prompts across **OpenAI**, **Google Gemini**, **Anthropic Claude**, **DeepSeek**, and **Ollama** — 100% locally with zero cloud lock-in.*

[English](./README.md) · [简体中文](./README.zh-CN.md)

</div>

---

## Why PromptBench?

Prompt engineering breaks silently. A one-sentence edit to a system prompt can accidentally wrap JSON in markdown fences, double your token spend, or open a prompt-injection hole.

**PromptBench** brings software engineering rigor to prompts without forcing you onto a paid SaaS dashboard:

- **Zero-Setup Instant Demo**: Ships with a prompt-aware **Local Simulator** and 4 curated benchmark suites so you can explore the matrix, diffs, and reports before even entering an API key.
- **100% Local-First Privacy**: API keys live exclusively in your browser's `localStorage` (or local env vars in CLI) and call providers directly from your machine.
- **Multi-Variant Prompt Studio & LCS Diff**: Compare prompt versions word-by-word, catch undefined `{{variables}}` with the built-in **Prompt Linter**, and diff model outputs against your baseline in one click.
- **10 Deterministic Assertions**: `json-valid`, `json-schema` (required keys, types, enums, min/max), `contains`, `not-contains`, `regex`, `min-length`, `max-length`, `latency-under`, `cost-under`, and `similarity` (CJK + Latin cosine similarity).
- **Web Studio + CI/CD CLI**: Design and inspect interactively in the browser, export Git-friendly `.promptbench.json` suites, and gate Pull Requests with the zero-dependency Node.js CLI.
- **Shareable Benchmark Reports**: Copy a **GitHub PR Markdown Scorecard** or export a **Standalone HTML Report** in one click.

---

## Quick Start

### 1. Launch the Web Studio

```bash
git clone https://github.com/your-org/promptbench.git
cd promptbench
npm install
npm run dev
```

Open the local URL printed by Vite. PromptBench automatically runs the default **Support Ticket JSON Triage** suite using the zero-key Local Simulator so you can inspect the matrix immediately.

### 2. Run Prompt Regression Tests in CLI / CI

```bash
# Run against the built-in zero-key simulator
npm run eval

# Run with CI pass-rate gate and Markdown PR report
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --min-pass-rate 90 \
  --markdown report.md

# Run against OpenAI / OpenAI-compatible APIs (DeepSeek, OpenRouter, Groq)
OPENAI_API_KEY=sk-... node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --provider openai \
  --model gpt-4o-mini

# Run against local Ollama models (100% free & offline)
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --provider ollama \
  --model qwen2.5:7b
```

---

## Supported Providers

| Provider | Endpoint | Cost |
| :--- | :--- | :--- |
| **Local Simulator** | Built-in offline engine | Free (zero-key demo) |
| **OpenAI / Compatible** | `api.openai.com/v1` (or DeepSeek / OpenRouter / Groq) | Direct API billing |
| **Google Gemini** | `generativelanguage.googleapis.com/v1beta` | Direct API billing |
| **Anthropic Claude** | `api.anthropic.com/v1` | Direct API billing |
| **Ollama** | `http://localhost:11434/api/chat` | Free (local GPU/CPU) |

---

## Built-In Benchmark Suites

1. **Support Ticket JSON Triage** — Strict JSON extraction, enum schema validation, markdown-fence guardrails, and output length budgets.
2. **Safe Text-to-SQL Generator** — Analytical SQL synthesis paired with adversarial `DROP TABLE` prompt-injection red-team tests.
3. **Code Security Audit (CWE)** — SQLi (`CWE-89`), XSS (`CWE-79`), and hardcoded secret (`CWE-798`) detection in CI-friendly JSON format.
4. **EN → ZH Technical Docs Translator** — Terminology fidelity, inline Markdown code preservation, and cosine similarity scoring.

---

## Architecture

```text
promptbench/
├── cli/
│   └── promptbench.mjs        # Zero-dependency Node.js CLI runner for CI gates
├── examples/
│   └── support-triage.promptbench.json
├── src/
│   ├── engine/
│   │   ├── assertions.ts      # 10 assertion evaluators + JSON Schema + CJK similarity
│   │   ├── diff.ts            # Exact LCS word/line diff engine
│   │   ├── providers.ts       # OpenAI, Gemini, Anthropic, Ollama & Simulator adapters
│   │   ├── runner.ts          # Concurrent matrix executor & leaderboard aggregator
│   │   ├── template.ts        # {{variable}} renderer + Prompt Linter
│   │   ├── tokens.ts          # Hybrid CJK/Latin token & USD cost estimator
│   │   └── export.ts          # GitHub PR Markdown & Standalone HTML report generators
│   ├── components/            # MatrixView, PromptEditorView, DatasetView, AnalyticsView
│   └── data/presets.ts        # 4 curated benchmark suites
└── .github/workflows/ci.yml   # Typecheck + Vitest + Build + CLI regression gate
```

---

## Development & Testing

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Vitest unit & end-to-end eval engine tests
npm run build       # Production Vite bundle
```

---

## License

MIT © 2026 PromptBench Contributors
