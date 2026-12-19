import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  GitCompare,
  Info,
  Play,
  Plus,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { t } from '../i18n';
import type { EvalSuite, Locale, PromptVariant, ProviderConfig } from '../types';
import { evaluateAllAssertionsAsync } from '../engine/assertions';
import { invokeProvider } from '../engine/providers';
import { extractTemplateVariables, lintPromptVariant, renderTemplate } from '../engine/template';
import { estimateCostUsd, estimateTokens } from '../engine/tokens';
import { DiffView } from './DiffView';

interface PromptEditorViewProps {
  locale: Locale;
  suite: EvalSuite;
  primaryProvider: ProviderConfig;
  onUpdateSuite: (suite: EvalSuite) => void;
}

export const PromptEditorView: React.FC<PromptEditorViewProps> = ({
  locale,
  suite,
  primaryProvider,
  onUpdateSuite,
}) => {
  const [selectedId, setSelectedId] = useState<string>(suite.variants[0]?.id ?? '');
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeftId, setCompareLeftId] = useState<string>(suite.variants[0]?.id ?? '');
  const [compareRightId, setCompareRightId] = useState<string>(
    suite.variants[suite.variants.length - 1]?.id ?? suite.variants[0]?.id ?? ''
  );

  // Quick single-case sandbox state
  const [sandboxCaseId, setSandboxCaseId] = useState<string>(suite.testCases[0]?.id ?? '');
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<{
    output: string;
    passed: boolean;
    score: number;
    latencyMs: number;
    cached?: boolean;
    error?: string;
  } | null>(null);

  const selected = suite.variants.find((v) => v.id === selectedId) ?? suite.variants[0];
  const sandboxCase = suite.testCases.find((tc) => tc.id === sandboxCaseId) ?? suite.testCases[0];

  const lintIssues = useMemo(
    () => (selected ? lintPromptVariant(selected, suite.testCases) : []),
    [selected, suite.testCases]
  );

  const variables = useMemo(() => {
    if (!selected) return [];
    return extractTemplateVariables(`${selected.systemPrompt}\n${selected.userTemplate}`);
  }, [selected]);

  const tokenEst = useMemo(() => {
    if (!selected) return 0;
    return estimateTokens(selected.systemPrompt) + estimateTokens(selected.userTemplate);
  }, [selected]);

  const updateVariant = (patch: Partial<PromptVariant>) => {
    if (!selected) return;
    onUpdateSuite({
      ...suite,
      variants: suite.variants.map((v) => (v.id === selected.id ? { ...v, ...patch } : v)),
    });
  };

  const addVariant = (cloneFrom?: PromptVariant) => {
    const nextIdx = suite.variants.length + 1;
    const newVar: PromptVariant = cloneFrom
      ? {
          ...cloneFrom,
          id: `v-${Date.now()}`,
          name: `v${nextIdx} · ${cloneFrom.name.replace(/^v\d+\s*·\s*/i, '')} Copy`,
          tag: 'experiment',
          createdAt: new Date().toISOString(),
        }
      : {
          id: `v-${Date.now()}`,
          name: `v${nextIdx} · New Variant`,
          tag: 'experiment',
          description: 'Experimental prompt variant.',
          systemPrompt: 'You are a precise assistant. Return concise, accurate responses.',
          userTemplate: suite.variants[0]?.userTemplate ?? '{{input}}',
          temperature: 0.1,
          createdAt: new Date().toISOString(),
        };
    onUpdateSuite({ ...suite, variants: [...suite.variants, newVar] });
    setSelectedId(newVar.id);
    setCompareRightId(newVar.id);
  };

  const deleteVariant = (id: string) => {
    if (suite.variants.length <= 1) return;
    const remaining = suite.variants.filter((v) => v.id !== id);
    onUpdateSuite({ ...suite, variants: remaining });
    if (selectedId === id) setSelectedId(remaining[0].id);
  };

  const runSandboxTest = async () => {
    if (!selected || !sandboxCase || sandboxRunning) return;
    setSandboxRunning(true);
    setSandboxResult(null);
    try {
      const renderedSystem = renderTemplate(selected.systemPrompt, sandboxCase.variables);
      const renderedUser = renderTemplate(selected.userTemplate, sandboxCase.variables);
      const res = await invokeProvider({
        provider: primaryProvider,
        systemPrompt: renderedSystem,
        userPrompt: renderedUser,
        temperature: selected.temperature,
      });
      const cost = res.cached
        ? 0
        : estimateCostUsd(
            primaryProvider.model,
            res.promptTokens,
            res.completionTokens,
            primaryProvider.kind
          );
      const rules = [...suite.defaultAssertions, ...sandboxCase.assertions];
      const evalRes = await evaluateAllAssertionsAsync(rules, res.output, {
        latencyMs: res.latencyMs,
        estimatedCostUsd: cost,
        referenceOutput: sandboxCase.referenceOutput,
      });
      setSandboxResult({
        output: res.output,
        passed: evalRes.passed,
        score: evalRes.score,
        latencyMs: res.latencyMs,
        cached: Boolean(res.cached),
      });
    } catch (err) {
      setSandboxResult({
        output: '',
        passed: false,
        score: 0,
        latencyMs: 0,
        error: (err as Error).message,
      });
    } finally {
      setSandboxRunning(false);
    }
  };

  const leftVar = suite.variants.find((v) => v.id === compareLeftId) ?? suite.variants[0];
  const rightVar =
    suite.variants.find((v) => v.id === compareRightId) ?? suite.variants[suite.variants.length - 1];

  return (
    <div className="space-y-4">
      {/* Top Variant Pills + Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {suite.variants.map((v) => {
            const active = !compareMode && selected?.id === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setCompareMode(false);
                  setSelectedId(v.id);
                  setSandboxResult(null);
                }}
                className={`group flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-400 shadow-sm'
                    : 'pb-panel pb-border pb-text-soft hover:border-indigo-500/40'
                }`}
              >
                <span>{v.name}</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] pb-surface pb-muted uppercase tracking-wide">
                  {v.tag}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => addVariant()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-dashed pb-border pb-muted hover:text-indigo-400 hover:border-indigo-500/50 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t(locale, 'newVariant')}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setCompareMode((m) => !m)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
            compareMode
              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-500'
              : 'pb-panel pb-border pb-text-soft hover:border-indigo-500/40'
          }`}
        >
          <GitCompare className="w-3.5 h-3.5" />
          {compareMode ? t(locale, 'promptEditor') : t(locale, 'promptDiff')}
        </button>
      </div>

      {compareMode && leftVar && rightVar ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border pb-border pb-panel text-xs">
            <label className="flex items-center gap-2 pb-muted">
              {t(locale, 'baselineLabel')}
              <select
                value={leftVar.id}
                onChange={(e) => setCompareLeftId(e.target.value)}
                className="px-2.5 py-1 rounded-md pb-code border pb-border pb-text"
              >
                {suite.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="pb-muted">vs</span>
            <label className="flex items-center gap-2 pb-muted">
              {t(locale, 'candidateLabel')}
              <select
                value={rightVar.id}
                onChange={(e) => setCompareRightId(e.target.value)}
                className="px-2.5 py-1 rounded-md pb-code border pb-border pb-text"
              >
                {suite.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted">
              {t(locale, 'systemPromptDiff')}
            </h4>
            <DiffView
              locale={locale}
              leftTitle={leftVar.name}
              rightTitle={rightVar.name}
              leftText={leftVar.systemPrompt}
              rightText={rightVar.systemPrompt}
              mode="word"
            />
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider pb-muted">
              {t(locale, 'userTemplateDiff')}
            </h4>
            <DiffView
              locale={locale}
              leftTitle={leftVar.name}
              rightTitle={rightVar.name}
              leftText={leftVar.userTemplate}
              rightText={rightVar.userTemplate}
              mode="word"
            />
          </div>
        </div>
      ) : selected ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Left 2 cols: Prompt Form */}
          <div className="lg:col-span-2 space-y-4 rounded-xl border pb-border pb-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b pb-border">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) => updateVariant({ name: e.target.value })}
                  className="px-2.5 py-1 rounded-md pb-code border pb-border text-sm font-semibold pb-text focus:outline-none focus:border-indigo-500 min-w-[180px]"
                  placeholder={t(locale, 'variantNamePlaceholder')}
                />
                <input
                  type="text"
                  value={selected.tag}
                  onChange={(e) => updateVariant({ tag: e.target.value })}
                  className="w-28 px-2 py-1 rounded-md pb-code border pb-border text-xs pb-text-soft focus:outline-none focus:border-indigo-500"
                  placeholder={t(locale, 'tagPlaceholder')}
                />
                <label className="flex items-center gap-1.5 text-xs pb-muted ml-auto">
                  {t(locale, 'tempLabel')}
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={selected.temperature ?? 0.2}
                    onChange={(e) => updateVariant({ temperature: parseFloat(e.target.value) || 0 })}
                    className="w-16 px-2 py-1 rounded-md pb-code border pb-border text-xs pb-text font-mono"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addVariant(selected)}
                  title={t(locale, 'cloneVariant')}
                  className="p-1.5 rounded-md border pb-border pb-code pb-muted hover:text-indigo-400 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={suite.variants.length <= 1}
                  onClick={() => deleteVariant(selected.id)}
                  title={t(locale, 'deleteVariant')}
                  className="p-1.5 rounded-md border pb-border pb-code pb-muted hover:text-rose-500 disabled:opacity-35 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium pb-text-soft">{t(locale, 'systemPromptLabel')}</label>
                <span className="font-mono pb-muted">
                  ~{estimateTokens(selected.systemPrompt)} {t(locale, 'tokensUnit')}
                </span>
              </div>
              <textarea
                rows={8}
                value={selected.systemPrompt}
                onChange={(e) => updateVariant({ systemPrompt: e.target.value })}
                className="w-full rounded-lg pb-code border pb-border p-3 font-mono-code text-xs leading-relaxed pb-text focus:outline-none focus:border-indigo-500 resize-y"
                placeholder={t(locale, 'systemPromptPlaceholder')}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium pb-text-soft">
                  {t(locale, 'userTemplateLabel')}{' '}
                  <span className="pb-muted font-normal">({t(locale, 'userTemplateHint')})</span>
                </label>
                <span className="font-mono pb-muted">
                  ~{estimateTokens(selected.userTemplate)} {t(locale, 'tokensUnit')}
                </span>
              </div>
              <textarea
                rows={4}
                value={selected.userTemplate}
                onChange={(e) => updateVariant({ userTemplate: e.target.value })}
                className="w-full rounded-lg pb-code border pb-border p-3 font-mono-code text-xs leading-relaxed pb-text focus:outline-none focus:border-indigo-500 resize-y"
                placeholder="Ticket: {{ticket}}"
              />
            </div>
          </div>

          {/* Right Col: Inspector, Linter & Quick Sandbox */}
          <div className="space-y-4">
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  {t(locale, 'templateInspector')}
                </h3>
                <span className="text-xs font-mono text-indigo-400">
                  ~{tokenEst} {t(locale, 'tokPerCall')}
                </span>
              </div>

              {variables.length === 0 ? (
                <p className="text-xs pb-muted italic">{t(locale, 'noVarsDetected')}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {variables.map((v) => (
                    <span
                      key={v}
                      className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 font-mono text-[11px] text-indigo-400"
                    >
                      {`{{${v}}}`}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Single-Case Sandbox */}
            <div className="rounded-xl border pb-border pb-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider pb-muted">
                  {t(locale, 'quickSandbox')}
                </h3>
                <span className="text-[10px] font-mono pb-muted">{primaryProvider.model}</span>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sandboxCase?.id ?? ''}
                  onChange={(e) => setSandboxCaseId(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-lg pb-code border pb-border text-xs pb-text"
                >
                  {suite.testCases.map((tc) => (
                    <option key={tc.id} value={tc.id}>
                      {tc.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={sandboxRunning}
                  onClick={() => void runSandboxTest()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Play className="w-3 h-3 fill-current" />
                  {sandboxRunning ? '...' : t(locale, 'runQuickTest')}
                </button>
              </div>

              {sandboxResult && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        sandboxResult.passed ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {sandboxResult.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      {sandboxResult.passed ? t(locale, 'passBadge') : t(locale, 'failBadge')} · {sandboxResult.score}/100
                    </span>
                    <span className="font-mono pb-muted flex items-center gap-1.5">
                      {sandboxResult.cached && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                          {t(locale, 'cachedBadge')}
                        </span>
                      )}
                      {sandboxResult.latencyMs}ms
                    </span>
                  </div>
                  <pre className="rounded-lg border pb-border pb-code p-2.5 font-mono-code text-[11px] pb-text-soft whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                    {sandboxResult.error ? `ERROR: ${sandboxResult.error}` : sandboxResult.output}
                  </pre>
                </div>
              )}
            </div>

            <div className="rounded-xl border pb-border pb-panel p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider pb-muted">
                {t(locale, 'promptLinter')} ({lintIssues.length})
              </h3>
              {lintIssues.length === 0 ? (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-500">
                  {t(locale, 'noLintIssues')}
                </div>
              ) : (
                <div className="space-y-2">
                  {lintIssues.map((issue, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        issue.severity === 'error'
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                          : issue.severity === 'warning'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                          : 'bg-sky-500/10 border-sky-500/25 text-sky-500'
                      }`}
                    >
                      {issue.severity === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : issue.severity === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>{issue.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
