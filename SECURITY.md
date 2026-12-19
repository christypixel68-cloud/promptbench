# Security Policy

## 1. Local-First Privacy & Memory-Only Default Credentials

PromptBench is strictly **local-first** with zero SaaS telemetry or proxy servers:

- **Memory-Only API Keys by Default**: Following [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) guidance, browser API keys are held **exclusively in volatile tab memory (`persistApiKeys = false`) by default** and stripped before writing provider configurations to `localStorage`.
- **Explicit Opt-In Persistence & 1-Click Purge**: Users may optionally opt in to `localStorage` key persistence inside **Models Settings**, and can click **Purge All API Keys** at any time to wipe credentials from both memory and `localStorage`.
- **Automatic Secret Redaction**: Exported Markdown/HTML/CSV/SARIF/JUnit reports, shareable `#pb=` links, experiment snapshots, and error messages pass through `redactSecrets()` to mask `sk-...`, `AIza...`, `gsk_...`, and `Bearer` tokens.
- **CLI Environment Variables**: `cli/promptbench.mjs` reads credentials solely from standard environment variables (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`).

## 2. Shareable Links (`#pb=...`) & Read-Only Preview Gate

- **No Auto-Execution on Link Open**: Opening a `#pb=...` URL never auto-runs an evaluation. PromptBench first validates schema types and enforces strict resource caps (`512 KB` max decompressed payload, `12` variants, `100` test cases, `16,000` chars per field) before presenting a **Read-Only Security Preview Modal**.
- **Explicit Dynamic Assertion Disclosure**: If a shared or imported suite contains `js-eval` assertions, the preview modal highlights every expression and keeps dynamic JS evaluation **disabled by default** unless the user explicitly opts in.

## 3. Custom `js-eval` Expressions (Defense-in-Depth Notice)

- Prefer declarative assertions (`json-schema`, `json-path`, `regex`, `contains`, `not-contains`) whenever possible.
- `js-eval` restricts inputs to pure single expressions (blocking loops, statements, closures, dynamic string-bracket property lookups, prototype-chain properties, and browser/Node globals) evaluated against deep-frozen null-prototype clones.
- Per [MDN `Function()` documentation](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/Function), token/syntax filtering over `new Function()` provides defense-in-depth convenience for local developer assertions, **not** a formal OS/VM security sandbox. Untrusted external suites therefore keep `allowDynamicJsEval = false` by default.

## 4. Reporting a Vulnerability

If you discover a security issue (for example, in HTML/XML report escaping, share-link parsing, or secret redaction), please open a private GitHub Security Advisory rather than a public issue.
