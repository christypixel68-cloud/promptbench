import type { LintIssue, PromptVariant, TestCase } from '../types.ts';

const VAR_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

export function extractTemplateVariables(text: string): string[] {
  const vars = new Set<string>();
  let match: RegExpExecArray | null;
  const re = new RegExp(VAR_REGEX.source, 'g');
  while ((match = re.exec(text)) !== null) {
    vars.add(match[1]);
  }
  return Array.from(vars);
}

export function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(VAR_REGEX, (full, key: string) => {
    if (Object.prototype.hasOwnProperty.call(variables, key)) {
      return variables[key];
    }
    return full;
  });
}

export function lintPromptVariant(variant: PromptVariant, testCases: TestCase[]): LintIssue[] {
  const issues: LintIssue[] = [];
  const usedVars = new Set([
    ...extractTemplateVariables(variant.systemPrompt),
    ...extractTemplateVariables(variant.userTemplate),
  ]);

  const availableVars = new Set<string>();
  testCases.forEach((tc) => {
    Object.keys(tc.variables).forEach((k) => availableVars.add(k));
  });

  if (!variant.systemPrompt.trim()) {
    issues.push({
      severity: 'warning',
      field: 'system',
      message: 'System prompt is empty. Defining a clear role & output contract reduces variance.',
    });
  }

  if (!variant.userTemplate.trim()) {
    issues.push({
      severity: 'error',
      field: 'user',
      message: 'User prompt template is empty.',
    });
  }

  for (const v of usedVars) {
    if (availableVars.size > 0 && !availableVars.has(v)) {
      issues.push({
        severity: 'error',
        field: 'user',
        message: `Undefined variable "{{${v}}}" is not present in any test case.`,
      });
    }
  }

  for (const v of availableVars) {
    if (!usedVars.has(v)) {
      issues.push({
        severity: 'info',
        field: 'user',
        message: `Dataset variable "{{${v}}}" is not referenced by this prompt variant.`,
      });
    }
  }

  const combined = `${variant.systemPrompt}\n${variant.userTemplate}`;
  if (/json/i.test(combined) && !/(strict|only|no markdown|valid json|schema|exact)/i.test(combined)) {
    issues.push({
      severity: 'warning',
      field: 'system',
      message: 'Mentions JSON without strict formatting guardrails (e.g., "Return valid JSON only, no markdown fences").',
    });
  }

  if (variant.systemPrompt.length > 2400) {
    issues.push({
      severity: 'info',
      field: 'system',
      message: 'Long system prompt (>2,400 chars). Consider trimming to save per-call token cost.',
    });
  }

  return issues;
}
