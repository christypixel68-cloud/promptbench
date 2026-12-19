<div align="center">

<img src="./docs/banner.jpg" alt="PromptBench — 本地优先 AI Prompt 评测、红队测试与回归门禁工坊" width="100%" />

# PromptBench v3.1

**本地优先的 LLM 评测、Prompt 优化与质量回归平台（Web Studio + 统一核心 CLI）**

[![CI](https://github.com/christypixel68-cloud/promptbench/actions/workflows/ci.yml/badge.svg)](https://github.com/christypixel68-cloud/promptbench/actions/workflows/ci.yml)
[![在线体验](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-GitHub%20Pages-10b981.svg)](https://christypixel68-cloud.github.io/promptbench/)
[![License: MIT](https://img.shields.io/badge/License-MIT-6366f1.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Release-v3.1.0-8b5cf6.svg)](./CHANGELOG.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178c6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646cff.svg)](https://vite.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22.18%2B%20%7C%2024-10b981.svg)](https://nodejs.org/)
[![零云端隐私](https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-059669.svg)](#隐私与安全)

*零云端绑定、纯本地运行，原生支持 **OpenAI**、**Google Gemini**、**Anthropic Claude**、**DeepSeek**、**OpenRouter**、**Groq** 与 **Ollama**。*

[**在线体验 Live Demo**](https://christypixel68-cloud.github.io/promptbench/) · [English](./README.md) · [简体中文](./README.zh-CN.md) · [更新日志](./CHANGELOG.md)

</div>

---

## v3.0 重磅升级亮点

- **`js-eval` 安全沙箱加固**：拦截 `localStorage`、`window`、`fetch`、`process`、`globalThis`、`constructor`、`__proto__` 等危险标识符与原型链逃逸，并对 `json` 与 `metrics` 执行无原型深度冻结克隆。
- **新增第 6 套精选场景 —— Agent 工具调用与权限护栏**：评测函数选择、结构化参数提取、`>$100` 大额退款人工审批门禁与高危 `delete_account` 删号工具拒止。
- **全 5 大平台原生 SSE 流式 + 429/5xx 指数退避重试 + `temp=0` 确定性缓存**：补齐 Gemini 与 Claude 原生 SSE 流式输出，支持超时控制、重试抖动、零成本缓存命中（`CACHE` 徽章）及模型弹窗内**一键测试连接**。
- **零后端压缩分享短链（`#pb=z:...`）**：基于浏览器原生 `CompressionStream('deflate-raw')` 将任意自定义评测集压缩进 URL Hash，无需服务器即可一键复制链接分享给团队复现。
- **一键红队注入与边界模糊测试生成器**：根据当前套件的 `{{变量}}` 自动合成「提示词注入覆盖」「格式越狱诱导」「引号/Emoji/多语言噪声」高压测试用例。
- **五维能力雷达图 + CSV & GitHub SARIF 2.1.0 安全导出**：从**准确率、均分、速度、稳定性、经济性**五维直观对比模型，并支持导出 Excel/Pandas CSV 及可接入 GitHub Security 面板的 SARIF 2.1.0 报告。
- **全中文深度汉化 + 交互式聚光灯新手指引 + 浏览器自动翻译防崩溃保护**。

---

## 界面实拍

### 1. 60fps 流式多模型评测矩阵与帕累托排行榜
实时流式输出（监测首字延迟 **TTFT** 与吞吐 **tok/s**）、单元格内联断言状态点、方向键（`← → ↑ ↓`）快速切换单元格抽屉、`1×/3×/5×` 多次采样稳定性分析、**黄金基线回归锁定**（`已修复` / `退化`）与帕累托标签（`最佳质量` / `最快响应` / `最高性价比`）。

<img src="./docs/screenshot-matrix.png" alt="PromptBench 评测矩阵" width="100%" />

### 2. 失败驱动的一键 Prompt 自动优化（含高速 1D-LCS 词级 Diff）
自动分析失败断言（如未禁止 Markdown 代码块、缺失嵌套 Schema 字段、RAG 幻觉、Agent 越权调用或 SQL 注入），一键合成加固版 Prompt 并在弹窗中展示词级 Diff，点击即可采纳并重跑验证（在内置模拟示例集实测中可从 `0%` 提升至 `100%`；真实商业模型上的实际提升幅度取决于具体任务难度与模型能力）。

<img src="./docs/screenshot-optimize.png" alt="PromptBench 自动优化提案" width="100%" />

### 3. 五维能力雷达图、月度成本预测器与全格式报告导出
内置**五维能力雷达图**、**延迟 vs. 质量散点图**、**10K–5M 月调用量成本预测滑块**、**断言失败热点排行**，支持一键复制 **GitHub PR Markdown 成绩单** 或导出 **HTML / CSV / YAML / JUnit XML / SARIF 2.1.0** 报告。

<img src="./docs/screenshot-analytics.png" alt="PromptBench 分析与成本预测" width="100%" />

---

## 快速开始

### 1. 启动 Web 工作台

```bash
npm install
npm run dev
```

打开 `http://localhost:5173/` 即可零配置体验 **6 套精选评测集**、**新手导览**、**一键自动优化**、**红队注入生成** 与 **压缩链接分享**。

### 2. 运行 CLI v3.0 多模型竞技与 CI 安全回归门禁

```bash
# 多模型 × 3 次采样稳定性 × 4 并发终端竞技（无需 API Key）
npm run eval:arena

# 运行 YAML 格式的 RAG 幻觉防护评测集并设定 90% 通过率门禁
npm run eval:yaml

# 指定生产版本门禁（--gate-mode selected）+ P95 延迟与单次成本上限 + 生成全格式报告
node cli/promptbench.mjs eval examples/support-triage.promptbench.json \
  --mode strict \
  --gate-mode selected \
  --variant production \
  --min-pass-rate 95 \
  --max-p95-latency 3000 \
  --max-cost 0.01 \
  --concurrency 4 \
  --markdown report.md \
  --junit junit.xml \
  --sarif security.sarif.json \
  --csv results.csv
```

---

## 隐私与安全

PromptBench 严格遵循**本地优先**原则：浏览器内填写的 API Key **默认仅驻留当前标签页内存**（支持可选本地持久化与一键清空），直连模型接口，零云端中转；分享链接默认进入**只读安全预览模式**且默认禁用外部套件动态 `js-eval` 表达式（受限纯表达式求值，非操作系统/虚拟机级沙箱隔离）。详情参见 [SECURITY.md](./SECURITY.md)。

---

## 开源许可

MIT License
