<div align="center">

<img src="./docs/banner.jpg" alt="PromptBench — 本地优先 AI Prompt 评测与对比工坊" width="100%" />

# PromptBench v2.0

**本地优先的 AI Prompt 评测、多模型竞技、版本 Diff 与回归测试工坊（Web Studio + CLI）**

[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-10b981.svg)](https://nodejs.org/)
[![零云端隐私](https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-059669.svg)](#隐私与安全)

*零云端绑定、纯本地运行，支持 **OpenAI**、**Google Gemini**、**Anthropic Claude**、**DeepSeek**、**OpenRouter**、**Groq** 与 **Ollama**。*

[English](./README.md) · [简体中文](./README.zh-CN.md) · [更新日志](./CHANGELOG.md)

</div>

---

## 界面实拍

### 1. 流式多模型评测矩阵与帕累托排行榜
实时流式输出（监测首字延迟 **TTFT** 与吞吐 **tok/s**）、单元格内联断言状态点、`1×/3×/5×` 多次采样稳定性分析、**黄金基线回归锁定**（自动标注 `FIXED` / `REGRESSED`）与帕累托标签（`BEST QUALITY` / `FASTEST` / `BEST VALUE`）。

<img src="./docs/screenshot-matrix.png" alt="PromptBench 评测矩阵" width="100%" />

### 2. 失败驱动的一键 Prompt 自动优化（含词级 Diff）
自动分析失败断言（如未禁止 Markdown 代码块、缺失 Schema 字段、RAG 幻觉或 SQL 注入），一键合成加固版 Prompt 并在弹窗中展示精确词级 Diff，点击即可加入新版本并重跑验证（直接拉升至 `100%`）。

<img src="./docs/screenshot-optimize.png" alt="PromptBench 自动优化提案" width="100%" />

### 3. 可视化分析、生产月度成本预测器与报告导出
包含**延迟 vs. 质量散点图**、**10K–5M 月调用量成本预测滑块**、**断言失败热点排行**，支持一键复制 **GitHub PR Markdown 成绩单** 或导出 **HTML / YAML / JUnit XML** 报告。

<img src="./docs/screenshot-analytics.png" alt="PromptBench 分析与成本预测" width="100%" />

---

## 核心特性一览

- **开箱即用（零 API Key 体验）**：内置对 Prompt 质量敏感的本地流式模拟器与 **5 套精选评测集**（工单 JSON 抽取、RAG 幻觉防护、安全 Text-to-SQL、CWE 安全审计、中英技术文档翻译）。
- **13 种断言引擎**：`json-valid`、`json-schema`、`json-path`、`js-eval`、`llm-rubric`（LLM-as-a-Judge 裁判评分）、`contains`、`not-contains`、`regex`、`min-length`、`max-length`、`latency-under`、`cost-under` 与中英混合余弦相似度 `similarity`。
- **多模型横向竞技 + 单条快速试跑沙盒**：可同时勾选多个模型并排对比；在 Prompt 编辑器内即可对单条用例快速试跑与静态 Linter 质检。
- **YAML / JSON / CSV 无缝互通**：零依赖导入导出 Git 友好的 `.promptbench.yaml` 与 `.json`，并支持从电子表格 CSV 一键导入测试用例集。
- **开发者极致交互体验**：支持 **深色/浅色主题切换**、**中英文双语界面**、`Ctrl+K` 全局命令面板与 `Ctrl+Enter` 快捷运行。
- **零依赖 Node.js CLI（CI/CD 回归门禁）**：支持 JSON/YAML、全 5 种模型协议、`--models` 多模型、`--repeat` 稳定性、`--junit` XML 与 `--fail-on-regression` 基线门禁。

---

## 快速开始

### 1. 启动 Web 工作台

```bash
npm install
npm run dev
```

打开 `http://localhost:5173/` 即可体验。

### 2. 运行 CLI 多模型竞技与 YAML 回归门禁

```bash
# 多模型 × 3 次采样稳定性终端竞技
npm run eval:arena

# 运行 YAML 格式的 RAG 幻觉防护评测集并设定 90% 通过率门禁
npm run eval:yaml

# 接入本地 Ollama 离线模型（完全免费）
node cli/promptbench.mjs examples/rag-faithfulness.promptbench.yaml \
  --provider ollama \
  --model qwen2.5:7b

# 生成 GitHub PR Markdown + JUnit XML 报告并对比基线防止回归
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --markdown report.md \
  --junit junit.xml \
  --fail-on-regression baseline.json
```

---

## 隐私与安全

PromptBench 严格遵循**本地优先**原则：浏览器内填写的 API Key 仅存储在本地 `localStorage`，直连官方/自定义模型接口，零云端中转与埋点。详情参见 [SECURITY.md](./SECURITY.md)。

---

## 开源许可

MIT License
