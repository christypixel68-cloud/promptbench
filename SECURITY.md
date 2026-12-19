# Security Policy

## Privacy & Key Handling

PromptBench is strictly **local-first**:
- Browser API keys are stored exclusively in `localStorage` on your local device and transmitted only to the model provider endpoint you explicitly configure.
- The Node.js CLI reads API keys solely from standard environment variables (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`).
- Zero telemetry, zero analytics beacons, zero backend proxies.

## Reporting a Vulnerability

If you discover a security issue (for example, in the `js-eval` expression runner or HTML report escaping), please open a private security advisory on GitHub rather than a public issue.
