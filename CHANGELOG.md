# Changelog

All notable changes to **PromptBench** are documented in this file.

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
