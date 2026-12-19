import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Copy,
  GitCompare,
  Info,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { EvalSuite, PromptVariant } from '../types';
import { extractTemplateVariables, lintPromptVariant } from '../engine/template';
import { estimateTokens } from '../engine/tokens';
import { DiffView } from './DiffView';

interface PromptEditorViewProps {
  suite: EvalSuite;
  onUpdateSuite: (suite: EvalSuite) => void;
}

export const PromptEditorView: React.FC<PromptEditorViewProps> = ({ suite, onUpdateSuite }) => {
  const [selectedId, setSelectedId] = useState<string>(suite.variants[0]?.id ?? '');
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeftId, setCompareLeftId] = useState<string>(suite.variants[0]?.id ?? '');
  const [compareRightId, setCompareRightId] = useState<string>(
    suite.variants[suite.variants.length - 1]?.id ?? suite.variants[0]?.id ?? ''
  );

  const selected =
    suite.variants.find((v) => v.id === selectedId) ?? suite.variants[0];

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

  const leftVar = suite.variants.find((v) => v.id === compareLeftId) ?? suite.variants[0];
  const rightVar = suite.variants.find((v) => v.id === compareRightId) ?? suite.variants[suite.variants.length - 1];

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
                }}
                className={`group flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200 shadow-sm shadow-indigo-500/10'
                    : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                <span>{v.name}</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] bg-zinc-800 text-zinc-400 uppercase tracking-wide">
                  {v.tag}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => addVariant()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-dashed border-zinc-700 text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Variant
          </button>
        </div>

        <button
          type="button"
          onClick={() => setCompareMode((m) => !m)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
            compareMode
              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
              : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
          }`}
        >
          <GitCompare className="w-3.5 h-3.5" />
          {compareMode ? 'Back to Editor' : 'Prompt Version Diff'}
        </button>
      </div>

      {compareMode && leftVar && rightVar ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl border border-zinc-800 bg-zinc-900/60 text-xs">
            <label className="flex items-center gap-2 text-zinc-400">
              Baseline
              <select
                value={leftVar.id}
                onChange={(e) => setCompareLeftId(e.target.value)}
                className="px-2.5 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-200"
              >
                {suite.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-zinc-600">vs</span>
            <label className="flex items-center gap-2 text-zinc-400">
              Candidate
              <select
                value={rightVar.id}
                onChange={(e) => setCompareRightId(e.target.value)}
                className="px-2.5 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-200"
              >
                {suite.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              System Prompt Diff
            </h4>
            <DiffView
              leftTitle={leftVar.name}
              rightTitle={rightVar.name}
              leftText={leftVar.systemPrompt}
              rightText={rightVar.systemPrompt}
              mode="word"
            />
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              User Template Diff
            </h4>
            <DiffView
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
          <div className="lg:col-span-2 space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800/80">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) => updateVariant({ name: e.target.value })}
                  className="px-2.5 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-sm font-semibold text-zinc-100 focus:outline-none focus:border-indigo-500 min-w-[180px]"
                  placeholder="Variant Name"
                />
                <input
                  type="text"
                  value={selected.tag}
                  onChange={(e) => updateVariant({ tag: e.target.value })}
                  className="w-28 px-2 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 focus:outline-none focus:border-indigo-500"
                  placeholder="tag"
                />
                <label className="flex items-center gap-1.5 text-xs text-zinc-400 ml-auto">
                  Temp
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={selected.temperature ?? 0.2}
                    onChange={(e) => updateVariant({ temperature: parseFloat(e.target.value) || 0 })}
                    className="w-16 px-2 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 font-mono"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addVariant(selected)}
                  title="Clone variant"
                  className="p-1.5 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={suite.variants.length <= 1}
                  onClick={() => deleteVariant(selected.id)}
                  title="Delete variant"
                  className="p-1.5 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-35 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-zinc-300">System Prompt</label>
                <span className="font-mono text-zinc-500">
                  ~{estimateTokens(selected.systemPrompt)} tokens
                </span>
              </div>
              <textarea
                rows={7}
                value={selected.systemPrompt}
                onChange={(e) => updateVariant({ systemPrompt: e.target.value })}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 p-3 font-mono-code text-xs leading-relaxed text-zinc-100 focus:outline-none focus:border-indigo-500 resize-y"
                placeholder="Define persona, strict JSON output schema, constraints, and few-shot examples..."
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-zinc-300">
                  User Prompt Template <span className="text-zinc-500 font-normal">(use {"{{variable}}"})</span>
                </label>
                <span className="font-mono text-zinc-500">
                  ~{estimateTokens(selected.userTemplate)} tokens
                </span>
              </div>
              <textarea
                rows={4}
                value={selected.userTemplate}
                onChange={(e) => updateVariant({ userTemplate: e.target.value })}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 p-3 font-mono-code text-xs leading-relaxed text-zinc-100 focus:outline-none focus:border-indigo-500 resize-y"
                placeholder="Ticket: {{ticket}}"
              />
            </div>
          </div>

          {/* Right Col: Prompt Linter & Token Inspector */}
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  Template Inspector
                </h3>
                <span className="text-xs font-mono text-indigo-300">~{tokenEst} tok/call</span>
              </div>

              <div>
                <div className="text-[11px] text-zinc-500 mb-1.5">Detected Variables</div>
                {variables.length === 0 ? (
                  <p className="text-xs text-zinc-500 italic">No {"{{variables}}"} detected.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {variables.map((v) => (
                      <span
                        key={v}
                        className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30 font-mono text-[11px] text-indigo-300"
                      >
                        {`{{${v}}}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Prompt Linter ({lintIssues.length})
              </h3>
              {lintIssues.length === 0 ? (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                  No issues found. Variables, structure, and guardrails look clean.
                </div>
              ) : (
                <div className="space-y-2">
                  {lintIssues.map((issue, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        issue.severity === 'error'
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                          : issue.severity === 'warning'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                          : 'bg-sky-500/10 border-sky-500/25 text-sky-200'
                      }`}
                    >
                      {issue.severity === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
                      ) : issue.severity === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                      ) : (
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-400" />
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
