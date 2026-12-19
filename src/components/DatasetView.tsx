import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { getAssertionLabel, t } from '../i18n';
import { parseCsvToTestCases } from '../engine/codecs';
import type { AssertionRule, AssertionType, EvalSuite, Locale, TestCase } from '../types';

interface DatasetViewProps {
  locale: Locale;
  suite: EvalSuite;
  onUpdateSuite: (suite: EvalSuite) => void;
  onToast: (type: 'success' | 'info' | 'error', text: string) => void;
}

const ASSERTION_TYPES: Array<{
  value: AssertionType;
  label: string;
  needsValue: boolean;
  placeholder?: string;
}> = [
  { value: 'json-valid', label: 'Valid JSON', needsValue: false },
  { value: 'json-schema', label: 'JSON Schema', needsValue: false },
  { value: 'json-path', label: 'JSON Path', needsValue: true, placeholder: 'confidence >= 0.85 or category == "billing"' },
  { value: 'contains', label: 'Contains', needsValue: true, placeholder: 'Expected substring...' },
  { value: 'not-contains', label: 'Not Contains', needsValue: true, placeholder: 'Forbidden substring (e.g. ``` or DROP TABLE)' },
  { value: 'regex', label: 'Regex Match', needsValue: true, placeholder: 'SELECT[\\s\\S]+LIMIT\\s+5' },
  { value: 'max-length', label: 'Max Length (chars)', needsValue: true, placeholder: '420' },
  { value: 'min-length', label: 'Min Length (chars)', needsValue: true, placeholder: '20' },
  { value: 'latency-under', label: 'Latency Under (ms)', needsValue: true, placeholder: '1500' },
  { value: 'cost-under', label: 'Cost Under ($)', needsValue: true, placeholder: '0.005' },
  { value: 'similarity', label: 'Ref Similarity (0-1)', needsValue: true, placeholder: '0.55' },
  { value: 'js-eval', label: 'JS Expression', needsValue: true, placeholder: 'json && json.confidence > 0.8' },
  { value: 'llm-rubric', label: 'LLM-as-a-Judge Rubric', needsValue: true, placeholder: 'Must cite [Doc 1] and refuse unsupported claims.' },
];

export const DatasetView: React.FC<DatasetViewProps> = ({
  locale,
  suite,
  onUpdateSuite,
  onToast,
}) => {
  const [newRuleType, setNewRuleType] = useState<AssertionType>('json-path');
  const [newRuleValue, setNewRuleValue] = useState('');
  const [caseRuleDraft, setCaseRuleDraft] = useState<Record<string, { type: AssertionType; value: string }>>({});
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const buildRule = (type: AssertionType, rawValue: string): AssertionRule => {
    const meta = ASSERTION_TYPES.find((a) => a.value === type);
    const numericTypes: AssertionType[] = ['max-length', 'min-length', 'latency-under', 'cost-under', 'similarity'];
    const parsedVal = numericTypes.includes(type) ? Number(rawValue || 500) : rawValue;
    const labelText = getAssertionLabel(locale, type);
    return {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      label: `${labelText}${meta?.needsValue && rawValue ? `: ${String(parsedVal).slice(0, 32)}` : ''}`,
      ...(meta?.needsValue ? { value: parsedVal } : {}),
      ...(type === 'json-schema'
        ? { schema: { required: ['summary'], properties: { summary: { type: 'string' } } } }
        : {}),
      weight: type === 'llm-rubric' || type === 'json-schema' ? 2 : 1,
    };
  };

  const addSuiteAssertion = () => {
    const rule = buildRule(newRuleType, newRuleValue);
    onUpdateSuite({ ...suite, defaultAssertions: [...suite.defaultAssertions, rule] });
    setNewRuleValue('');
    onToast('success', `${t(locale, 'toastAddedAssertion')} ${rule.label}`);
  };

  const removeSuiteAssertion = (id: string) => {
    onUpdateSuite({
      ...suite,
      defaultAssertions: suite.defaultAssertions.filter((a) => a.id !== id),
    });
  };

  const addTestCase = () => {
    const sampleKeys = Object.keys(suite.testCases[0]?.variables ?? { input: '' });
    const vars: Record<string, string> = {};
    sampleKeys.forEach((k) => {
      vars[k] = '';
    });
    const tc: TestCase = {
      id: `tc-${Date.now()}`,
      name: `Test Case #${suite.testCases.length + 1}`,
      tags: ['custom'],
      variables: vars,
      assertions: [],
    };
    onUpdateSuite({ ...suite, testCases: [...suite.testCases, tc] });
  };

  const updateTestCase = (id: string, patch: Partial<TestCase>) => {
    onUpdateSuite({
      ...suite,
      testCases: suite.testCases.map((tc) => (tc.id === id ? { ...tc, ...patch } : tc)),
    });
  };

  const removeTestCase = (id: string) => {
    if (suite.testCases.length <= 1) return;
    onUpdateSuite({
      ...suite,
      testCases: suite.testCases.filter((tc) => tc.id !== id),
    });
  };

  const addCaseAssertion = (tc: TestCase) => {
    const draft = caseRuleDraft[tc.id] ?? { type: 'contains', value: '' };
    const rule = buildRule(draft.type, draft.value);
    updateTestCase(tc.id, { assertions: [...tc.assertions, rule] });
    setCaseRuleDraft((prev) => ({ ...prev, [tc.id]: { type: draft.type, value: '' } }));
  };

  const removeCaseAssertion = (tc: TestCase, ruleId: string) => {
    updateTestCase(tc.id, { assertions: tc.assertions.filter((a) => a.id !== ruleId) });
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const imported = parseCsvToTestCases(String(reader.result));
      if (imported.length === 0) {
        onToast('error', t(locale, 'toastCsvEmpty'));
        return;
      }
      onUpdateSuite({ ...suite, testCases: [...suite.testCases, ...imported] });
      onToast('success', `${t(locale, 'toastCsvImported')} (${imported.length})`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const selectedMeta = ASSERTION_TYPES.find((a) => a.value === newRuleType);

  return (
    <div className="space-y-6">
      {/* Suite-wide Assertions */}
      <div className="rounded-xl border pb-border pb-panel p-4 space-y-3">
        <div>
          <h3 className="text-sm font-semibold pb-text flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            {t(locale, 'globalAssertions')} ({suite.defaultAssertions.length})
          </h3>
          <p className="text-xs pb-muted mt-0.5">{t(locale, 'globalAssertionsDesc')}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {suite.defaultAssertions.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg pb-code border pb-border text-xs"
            >
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 font-mono text-[10px]">
                {rule.type}
              </span>
              <span className="pb-text-soft">{rule.label || String(rule.value ?? '')}</span>
              <button
                type="button"
                onClick={() => removeSuiteAssertion(rule.id)}
                className="pb-muted hover:text-rose-500 cursor-pointer"
                title={t(locale, 'removeAssertion')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t pb-border">
          <select
            value={newRuleType}
            onChange={(e) => setNewRuleType(e.target.value as AssertionType)}
            className="px-2.5 py-1.5 rounded-lg pb-code border pb-border text-xs pb-text"
          >
            {ASSERTION_TYPES.map((a) => (
              <option key={a.value} value={a.value}>
                {getAssertionLabel(locale, a.value)}
              </option>
            ))}
          </select>
          {selectedMeta?.needsValue && (
            <input
              type="text"
              value={newRuleValue}
              onChange={(e) => setNewRuleValue(e.target.value)}
              placeholder={selectedMeta.placeholder ?? t(locale, 'expectedValuePlaceholder')}
              className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg pb-code border pb-border text-xs pb-text focus:outline-none focus:border-indigo-500"
            />
          )}
          <button
            type="button"
            onClick={addSuiteAssertion}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t(locale, 'addAssertion')}
          </button>
        </div>
      </div>

      {/* Test Cases Dataset */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold pb-text">
            {t(locale, 'testCases')} ({suite.testCases.length})
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border pb-border pb-panel hover:border-indigo-500/50 text-xs font-medium pb-text-soft transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
              {t(locale, 'importCsv')}
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={addTestCase}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t(locale, 'addTestCase')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3">
          {suite.testCases.map((tc, idx) => {
            const draft = caseRuleDraft[tc.id] ?? { type: 'contains' as AssertionType, value: '' };
            const draftMeta = ASSERTION_TYPES.find((a) => a.value === draft.type);
            return (
              <div key={tc.id} className="rounded-xl border pb-border pb-panel p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                    <span className="text-xs font-mono pb-muted">#{idx + 1}</span>
                    <input
                      type="text"
                      value={tc.name}
                      onChange={(e) => updateTestCase(tc.id, { name: e.target.value })}
                      className="px-2 py-1 rounded-md pb-code border pb-border text-xs font-semibold pb-text focus:outline-none focus:border-indigo-500 min-w-[200px]"
                    />
                    <input
                      type="text"
                      value={tc.tags.join(', ')}
                      onChange={(e) =>
                        updateTestCase(tc.id, {
                          tags: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder={t(locale, 'tagsPlaceholder')}
                      className="px-2 py-1 rounded-md pb-code border pb-border text-[11px] pb-muted focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={suite.testCases.length <= 1}
                    onClick={() => removeTestCase(tc.id)}
                    className="p-1.5 rounded-md pb-muted hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                    title={t(locale, 'deleteTestCase')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {Object.entries(tc.variables).map(([key, val]) => (
                    <div key={key} className="space-y-1">
                      <label className="text-[11px] font-mono text-indigo-400">{`{{${key}}}`}</label>
                      <textarea
                        rows={2}
                        value={val}
                        onChange={(e) =>
                          updateTestCase(tc.id, {
                            variables: { ...tc.variables, [key]: e.target.value },
                          })
                        }
                        className="w-full rounded-lg pb-code border pb-border p-2 font-mono-code text-xs pb-text focus:outline-none focus:border-indigo-500 resize-y"
                      />
                    </div>
                  ))}
                </div>

                {/* Optional reference output */}
                <div className="space-y-1">
                  <label className="text-[11px] pb-muted">{t(locale, 'referenceOutput')}</label>
                  <input
                    type="text"
                    value={tc.referenceOutput ?? ''}
                    onChange={(e) => updateTestCase(tc.id, { referenceOutput: e.target.value || undefined })}
                    placeholder={t(locale, 'referencePlaceholder')}
                    className="w-full px-2.5 py-1.5 rounded-lg pb-code border pb-border text-xs pb-text-soft focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Case-level assertions */}
                <div className="pt-2 border-t pb-border space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] pb-muted mr-1">{t(locale, 'caseAssertions')}:</span>
                    {tc.assertions.length === 0 && (
                      <span className="text-[11px] pb-muted italic">{t(locale, 'noCaseAssertions')}</span>
                    )}
                    {tc.assertions.map((a) => (
                      <span
                        key={a.id}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded pb-code border pb-border text-[11px] pb-text-soft"
                      >
                        <span className="text-[10px] font-mono text-indigo-400">{a.type}</span>
                        <span>{a.label || String(a.value ?? '')}</span>
                        <button
                          type="button"
                          onClick={() => removeCaseAssertion(tc, a.id)}
                          className="pb-muted hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={draft.type}
                      onChange={(e) =>
                        setCaseRuleDraft((prev) => ({
                          ...prev,
                          [tc.id]: { ...draft, type: e.target.value as AssertionType },
                        }))
                      }
                      className="px-2 py-1 rounded-md pb-code border pb-border text-[11px] pb-text"
                    >
                      {ASSERTION_TYPES.map((a) => (
                        <option key={a.value} value={a.value}>
                          {getAssertionLabel(locale, a.value)}
                        </option>
                      ))}
                    </select>
                    {draftMeta?.needsValue && (
                      <input
                        type="text"
                        value={draft.value}
                        onChange={(e) =>
                          setCaseRuleDraft((prev) => ({
                            ...prev,
                            [tc.id]: { ...draft, value: e.target.value },
                          }))
                        }
                        placeholder={draftMeta.placeholder ?? t(locale, 'expectedValuePlaceholder')}
                        className="flex-1 min-w-[160px] px-2 py-1 rounded-md pb-code border pb-border text-[11px] pb-text"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => addCaseAssertion(tc)}
                      className="px-2.5 py-1 rounded-md border pb-border pb-surface hover:border-indigo-500/50 text-[11px] font-medium pb-text-soft cursor-pointer"
                    >
                      {t(locale, 'addRuleBtn')}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
