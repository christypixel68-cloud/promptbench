import type { EvalSuite, ProviderConfig } from '../types.ts';

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-ant-[a-zA-Z0-9_-]{12,}\b/g,
  /\bsk-proj-[a-zA-Z0-9_-]{12,}\b/g,
  /\bsk-[a-zA-Z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bgsk_[a-zA-Z0-9_-]{16,}\b/g,
  /\b(Bearer\s+)[a-zA-Z0-9._-]{16,}\b/gi,
];

/**
 * Masks API keys and bearer tokens before persisting logs, displaying errors, or exporting reports/suites.
 */
export function redactSecrets(input: string): string {
  if (!input) return input;
  let sanitized = input;
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (match, prefix) =>
      typeof prefix === 'string' && prefix.toLowerCase().startsWith('bearer')
        ? `${prefix}[REDACTED]`
        : `${match.slice(0, 5)}...[REDACTED]`
    );
  }
  return sanitized;
}

/**
 * Strips `apiKey` fields from provider configs when storing in localStorage (memory-only default)
 * or saving reproducible experiment snapshots.
 */
export function stripProviderSecrets(providers: ProviderConfig[]): ProviderConfig[] {
  return providers.map((p) => ({
    ...p,
    apiKey: '',
  }));
}

export function sanitizeProviderSnapshots(
  providers: ProviderConfig[]
): Array<Omit<ProviderConfig, 'apiKey'>> {
  return providers.map(({ apiKey: _omitted, ...rest }) => {
    void _omitted;
    return { ...rest };
  });
}

export function sanitizeSuiteSecrets(suite: EvalSuite): EvalSuite {
  return JSON.parse(redactSecrets(JSON.stringify(suite))) as EvalSuite;
}
