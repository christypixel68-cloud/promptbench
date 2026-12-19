# Changelog

All notable changes to **PromptBench** are documented in this file.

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
