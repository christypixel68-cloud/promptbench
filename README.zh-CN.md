<div align="center">

# PromptBench

**本地优先的 AI Prompt 评测、版本 Diff 与回归测试工坊（Web Studio + CLI）**

[![License: MIT](https://img.shields.io/badge/License-MIT-indigo.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

*零云端绑定、纯本地运行的 Prompt 工程评测工作台，支持 **OpenAI**、**Google Gemini**、**Anthropic Claude**、**DeepSeek** 与 **Ollama**。*

[English](./README.md) · [简体中文](./README.zh-CN.md)

</div>

---

## 核心特性

- **开箱即用（零 API Key 体验）**：内置对 Prompt 质量敏感的**本地模拟器**和 4 套精选评测集，启动即可直观看到基线与优化版 Prompt 的通过率差距、延迟和成本对比。
- **100% 本地优先与隐私安全**：API Key 仅保存在浏览器 `localStorage`（或本地 CLI 环境变量），直连模型服务商，不经过任何第三方中转服务器。
- **多版本 Prompt 对比与实时 Linter**：内置精确 LCS 词级/行级 Diff 引擎，既可对比不同 Prompt 版本，也可一键对比模型输出与基线的差异；实时检查未定义 `{{变量}}` 与缺失的 JSON 格式约束。
- **10 种确定性断言引擎**：支持 `json-valid`、`json-schema`（必填键、类型、枚举、数值区间）、`contains`、`not-contains`、`regex`、`min-length`、`max-length`、`latency-under`、`cost-under` 与中英混合余弦相似度 `similarity`。
- **Web 可视化工作台 + CI/CD CLI**：浏览器内交互式调优，导出 Git 友好的 `.promptbench.json` 测试集，并通过零依赖 Node.js CLI 接入 GitHub Actions 防止 Prompt 回归。
- **一键导出评测报告**：支持复制 **GitHub PR Markdown 成绩单** 或导出**独立 HTML 评测报告**。

---

## 快速开始

### 1. 启动 Web 工作台

```bash
npm install
npm run dev
```

打开终端提示的本地地址即可使用（按 `Ctrl+Enter` 可随时重跑当前评测集）。

### 2. 运行 CLI 回归测试

```bash
# 使用内置模拟器运行示例测试集
npm run eval

# 在 CI 中设定通过率门禁并导出 Markdown 报告
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --min-pass-rate 90 \
  --markdown report.md

# 接入本地 Ollama 模型（完全免费离线）
node cli/promptbench.mjs examples/support-triage.promptbench.json \
  --provider ollama \
  --model qwen2.5:7b
```

---

## 许可证

MIT License
