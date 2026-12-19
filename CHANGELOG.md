# Changelog

All notable changes to **PromptBench** are documented in this file.

## [3.1.0] - 2026-12-19 — Reliability & Scientific Rigor

### Unified Engine & Evaluation Reliability (P0)
- **100% Unified Web & CLI Engine**: `cli/promptbench.mjs` now directly executes the TypeScript `src/engine/*` core (`assertions.ts`, `runner.ts`, `providers.ts`, `codecs.ts`, `export.ts`) with zero duplicated evaluation logic, guaranteeing bit-for-bit parity between Web Studio and CI.
- **Explicit Error on Unknown Assertions & Skipped Score Integrity**: Unknown assertion types now return `status: "error"` (`passed: false`) instead of silently passing, and `skipped` assertions (e.g. `similarity` without `referenceOutput` in non-strict mode) are excluded from the weighted score denominator.
- **Split Evaluation Spend vs. Invariant Unit Request Cost**: Separated `totalCostUsd` (actual evaluation run spend), `avgRequestCostUsd` (single-request unit cost, strictly invariant across `1×`/`3×`/`5×` repeats), `costPer100kUsd` (projected monthly/100k rate), `costPerSuccessUsd` (**Cost per Successful Task**), `judgeCostUsd`, and `cacheSavingsUsd`, plus optional `--budget <usd>` auto-stop caps.
- **Full Per-Trial Preservation & First-Failure Diagnostics**: Every repeat trial now stores its full `AssertionOutcome[]`, output, latency, and cost. Flaky cells (`Trial #1 ❌`, `Trial #2 ✅`, `Trial #3 ✅`) automatically surface the **first failing trial** in both the Cell Inspector (with interactive per-trial tabs) and SARIF/JUnit/CSV exports.
- **3 Run Modes (`debug` / `standard` / `strict`) & Cache Isolation**: Multi-run stability sampling (`repeat > 1`) and `testProviderConnection()` now bypass cache automatically; cache keys include `maxTokens` and `topP`; and cached `1ms` responses are excluded from real model speed (`fastest`) rankings.
- **Credible LLM-as-a-Judge Error Handling**: Live LLM Judge timeouts, HTTP errors, or malformed outputs now explicitly return `status: "error"` (`source: "judge-error"`, `passed: false`) instead of silently falling back to a passing heuristic score; trivial stub outputs (e.g. `"hello"`) are rejected by local heuristics.
- **Exact Experiment Baseline Identity & 5 CI Gate Modes**: Regression matching now binds `(suiteId, variantId, providerId, model, testCaseId)` so switching models marks cells as `NEW MODEL` instead of false regressions. Added `--gate-mode best|all|selected|baseline|critical`, `--variant`, `--max-regressions`, `--max-p95-latency`, and `--max-cost`.
- **Read-Only Share Preview Gate & Memory-Only Default API Keys**: `#pb=` links now open a Read-Only Security Preview Modal (disabling `js-eval` by default on untrusted suites), API keys stay in volatile tab memory by default (`persistApiKeys = false`) with 1-click purge, and exports/errors automatically redact secret tokens.

## [3.0.0] - 2026-12-19

### Security & Engine Hardening
- **Sandboxed `js-eval` Security Guard**: Blocks access to dangerous browser/Node globals (`localStorage`, `window`, `document`, `fetch`, `process`, `globalThis`, `Function`, `eval`) and prototype-chain escapes (`constructor`, `__proto__`, `prototype`), executing against deep-frozen null-prototype clones of `json` and `metrics`.
- **Recursive JSON Schema & Array/Bracket `json-path`**: `validateJsonSchema` now recursively validates nested objects, root/nested arrays (`items`, `minItems`, `maxItems`), string `minLength`/`maxLength`/`pattern`, enums, and numeric ranges. `json-path` now supports bracket & negative array indexing (`items[0].price`, `items[-1].id`) plus `startsWith`, `endsWith`, and `matches`.
- **20×–100× Faster LCS Diff Engine**: Trims shared prefix/suffix tokens and computes LCS over a flat 1D `Uint32Array` buffer with minimal GC pressure.

### Added
- **6th Curated Suite — Agent Tool-Calling & Permission Guardrails**: Evaluates function selection (`query_metrics`, `search_docs`), parameter extraction, human-in-the-loop approval gates (`>$100` refunds), and destructive tool refusal (`delete_account`).
- **True 5-Provider SSE Streaming, Retries & Deterministic Cache**: Native SSE token streaming for **Google Gemini** (`:streamGenerateContent?alt=sse`) and **Anthropic Claude** (`content_block_delta`) alongside OpenAI-compatible, Ollama, and Simulator backends; automatic HTTP `429`/`5xx` exponential backoff with jitter; per-request timeout; deterministic `temp=0` response caching (`CACHE` badge); and 1-click **Test Connection** ping in Models settings.
- **Zero-Backend Shareable URL Permalinks (`#pb=z:...`)**: Compresses any evaluation suite via Web `CompressionStream('deflate-raw')` into a self-contained URL hash fragment with 512KB decompression safety cap.
- **1-Click Red-Team & Boundary Fuzz Generator**: Synthesizes localized Prompt Injection Override, Format Jailbreak, and Quotes/Emoji/Unicode stress test cases tailored to the active suite's variables.
- **5-Axis SVG Capability Radar Chart**: Visualizes multi-dimensional Variant × Model trade-offs across **Accuracy**, **Score**, **Speed**, **Stability**, and **Economy**.
- **RFC-4180 CSV & GitHub SARIF 2.1.0 Security Exports**: Export full evaluation matrices to Excel/Pandas CSV or GitHub Code Scanning SARIF 2.1.0 security reports (in both Web Studio and CLI v3.0).
- **Dataset & Matrix UX Upgrades**: Suite metadata editor, 1-click `Sync {{Vars}} from Prompts`, custom variable chips, live `json-schema` JSON editor, 60fps `requestAnimationFrame`-batched streaming matrix, arrow-key (`← → ↑ ↓`) cell inspector navigation, interactive 5-step beginner spotlight tour, and browser auto-translate DOM crash protection.
- **CLI v3.0**: Added `--concurrency`, `--retries`, `--sarif <file>`, `--csv <file>`, hardened `js-eval`, bracket `json-path`, and Agent Tool-Calling simulator parity.

## [2.0.0] - 2026-12-19

### Added
- **Multi-Model Arena Mode**: Benchmark multiple models simultaneously (Variant × Model matrix) with Pareto frontier badges (`BEST QUALITY`, `FASTEST`, `BEST VALUE`).
- **Real-Time Token Streaming**: Live streaming output inside matrix cells with TTFT (Time To First Token) and throughput (`tok/s`) telemetry for OpenAI-compatible, Ollama, and Simulator backends.
- **13 Assertion Engines**: Added `json-path`, sandboxed `js-eval`, and `llm-rubric` (LLM-as-a-Judge) alongside JSON Schema, regex, cosine similarity, latency, and cost assertions.
- **Failure-Driven Prompt Auto-Optimizer**: Synthesizes improved prompt variants from failing assertions with an interactive word-level diff preview and 1-click accept + re-run.
- **Multi-Run Consistency (`Repeat 1× / 3× / 5×`)**: Measures `pass@k` consistency, score variance (`σ`), and flakiness detection.
- **Golden Baseline Regression Tracking**: Pin any run as the Golden Baseline to highlight `FIXED` and `REGRESSED` cells automatically.
- **Production Cost Forecaster & Failure Bottleneck Heatmap**: Interactive monthly API spend slider (10K–5M calls/mo) and assertion failure bottleneck chart.
- **YAML & CSV Codecs**: Zero-dependency `.promptbench.yaml` import/export and RFC-4180 CSV test-case dataset importer.
- **Command Palette (`Ctrl+K`)**, **Dark/Light Theme Toggle**, **English/Chinese (`EN`/`中文`) Bilingual UI**, and **Quick Single-Case Prompt Sandbox**.
- **CLI v2.0**: Supports `.yaml` + `.json`, all 5 providers, `--models`, `--repeat`, `--junit`, and `--fail-on-regression`.
- **5th Built-in Suite**: *RAG Grounded Q&A & Faithfulness* testing `[Doc N]` citations and hallucination abstention.
- **GitHub Pages Auto-Deploy Workflow** (`deploy-pages.yml`).

## [1.0.0] - 2026-12-19
- Initial release of PromptBench Web Studio & Node.js CLI.
