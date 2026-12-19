export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
}

export const PRICING_UPDATED_AT = '2026-12';

const PRICING_TABLE: Record<string, ModelPricing> = {
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gpt-4.1': { inputPer1M: 2.0, outputPer1M: 8.0 },
  'gpt-4.1-mini': { inputPer1M: 0.4, outputPer1M: 1.6 },
  'o3-mini': { inputPer1M: 1.1, outputPer1M: 4.4 },
  'gemini-2.5-pro': { inputPer1M: 1.25, outputPer1M: 10.0 },
  'gemini-2.5-flash': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gemini-2.0-flash': { inputPer1M: 0.1, outputPer1M: 0.4 },
  'claude-3-7-sonnet-latest': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'claude-3-5-haiku-latest': { inputPer1M: 0.8, outputPer1M: 4.0 },
  'deepseek-chat': { inputPer1M: 0.27, outputPer1M: 1.1 },
  'deepseek-reasoner': { inputPer1M: 0.55, outputPer1M: 2.19 },
  'sim-frontier-v2': { inputPer1M: 0.5, outputPer1M: 1.5 },
  'sim-fast-mini': { inputPer1M: 0.12, outputPer1M: 0.4 },
};

/**
 * Estimates tokens for mixed Latin/code and CJK text without heavy tokenizer binaries.
 * CJK characters average ~1.45 chars/token; Latin/ASCII averages ~3.8 chars/token.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkChars = 0;
  let otherChars = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjkChars++;
    } else {
      otherChars++;
    }
  }
  return Math.max(1, Math.ceil(cjkChars / 1.45 + otherChars / 3.8));
}

export function getModelPricing(model: string, providerKind?: string): ModelPricing {
  if (providerKind === 'ollama') {
    return { inputPer1M: 0, outputPer1M: 0 };
  }
  const normalized = model.trim().toLowerCase();
  if (PRICING_TABLE[normalized]) {
    return PRICING_TABLE[normalized];
  }
  for (const [key, pricing] of Object.entries(PRICING_TABLE)) {
    if (normalized.includes(key)) {
      return pricing;
    }
  }
  return { inputPer1M: 0.5, outputPer1M: 1.5 };
}

export function estimateCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
  providerKind?: string,
  customPricing?: { inputPer1M?: number; outputPer1M?: number }
): number {
  const base = getModelPricing(model, providerKind);
  const inRate = customPricing?.inputPer1M ?? base.inputPer1M;
  const outRate = customPricing?.outputPer1M ?? base.outputPer1M;
  return (promptTokens * inRate + completionTokens * outRate) / 1_000_000;
}

export function formatUsd(usd: number): string {
  if (usd === 0) return '$0.00';
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}
