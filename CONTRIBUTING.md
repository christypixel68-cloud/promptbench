# Contributing to PromptBench

Thank you for considering contributing to **PromptBench**! We welcome bug reports, new assertion rules, provider adapters, benchmark suites, and UI polish.

## Local Development

```bash
npm install
npm run dev
```

## Before Opening a Pull Request

Please make sure all local checks pass cleanly:

```bash
npm run typecheck
npm test
npm run build
npm run eval
npm run eval:yaml
```

## Ideas for Great Contributions

- New curated benchmark suites in `src/data/presets.ts` or `examples/*.promptbench.yaml`
- Additional provider adapters or streaming parsers in `src/engine/providers.ts`
- Custom assertion plugins in `src/engine/assertions.ts`
- Additional UI translations in `src/i18n.ts`
