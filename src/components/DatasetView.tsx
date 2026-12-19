import React, { useState } from 'react';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { AssertionRule, AssertionType, EvalSuite, TestCase } from '../types';

interface DatasetViewProps {
  suite: EvalSuite;
  onUpdateSuite: (suite: EvalSuite) => void;
}

const ASSERTION_TYPES: Array<{ value: AssertionType; label: string; needsValue: boolean }> = [
  { value: 'json-valid', label: 'Valid JSON', needsValue: false },
  { value: 'json-schema', label: 'JSON Schema', needsValue: false },
  { value: 'contains', label: 'Contains', needsValue: true },
  { value: 'not-contains', label: 'Not Contains', needsValue: true },
  { value: 'regex', label: 'Regex Match', needsValue: true },
  { value: 'max-length', label: 'Max Length (chars)', needsValue: true },
  { value: 'min-length', label: 'Min Length (chars)', needsValue: true },
  { value: 'latency-under', label: 'Latency Under (ms)', needsValue: true },
  { value: 'cost-under', label: 'Cost Under ($)', needsValue: true },
  { value: 'similarity', label: 'Ref Similarity (0-1)', needsValue: true },
];

export const DatasetView: React.FC<DatasetViewProps> = ({ suite, onUpdateSuite }) => {
  const [newRuleType, setNewRuleType] = useState<AssertionType>('contains');
  const [newRuleValue, setNewRuleValue] = useState('');

  const addSuiteAssertion = () => {
    const meta = ASSERTION_TYPES.find((a) => a.value === newRuleType);
    const numericTypes: AssertionType[] = ['max-length', 'min-length', 'latency-under', 'cost-under', 'similarity'];
    const parsedVal = numericTypes.includes(newRuleType) ? Number(newRuleValue || 500) : newRuleValue;
    const rule: AssertionRule = {
      id: `rule-${Date.now()}`,
      type: newRuleType,
      label: `${meta?.label ?? newRuleType}${meta?.needsValue ? `: ${parsedVal}` : ''}`,
      ...(meta?.needsValue ? { value: parsedVal } : {}),
      ...(newRuleType === 'json-schema'
        ? { schema: { required: ['summary'], properties: { summary: { type: 'string' } } } }
        : {}),
      weight: 1,
    };
    onUpdateSuite({ ...suite, defaultAssertions: [...suite.defaultAssertions, rule] });
    setNewRuleValue('');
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

  return (
    <div className="space-y-6">
      {/* Suite-wide Assertions */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Global Suite Assertions ({suite.defaultAssertions.length})
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Applied automatically to every test case across all prompt variants.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {suite.defaultAssertions.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs"
            >
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono text-[10px]">
                {rule.type}
              </span>
              <span className="text-zinc-200">{rule.label || String(rule.value ?? '')}</span>
              <button
                type="button"
                onClick={() => removeSuiteAssertion(rule.id)}
                className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                title="Remove assertion"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
          <select
            value={newRuleType}
            onChange={(e) => setNewRuleType(e.target.value as AssertionType)}
            className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200"
          >
            {ASSERTION_TYPES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          {ASSERTION_TYPES.find((a) => a.value === newRuleType)?.needsValue && (
            <input
              type="text"
              value={newRuleValue}
              onChange={(e) => setNewRuleValue(e.target.value)}
              placeholder="Expected value / pattern / threshold"
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
          )}
          <button
            type="button"
            onClick={addSuiteAssertion}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Assertion
          </button>
        </div>
      </div>

      {/* Test Cases Dataset */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">
            Test Cases ({suite.testCases.length})
          </h3>
          <button
            type="button"
            onClick={addTestCase}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-100 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Test Case
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3">
          {suite.testCases.map((tc, idx) => (
            <div
              key={tc.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span className="text-xs font-mono text-zinc-500">#{idx + 1}</span>
                  <input
                    type="text"
                    value={tc.name}
                    onChange={(e) => updateTestCase(tc.id, { name: e.target.value })}
                    className="px-2 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-semibold text-zinc-100 focus:outline-none focus:border-indigo-500 min-w-[200px]"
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
                    placeholder="tags (comma separated)"
                    className="px-2 py-1 rounded-md bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={suite.testCases.length <= 1}
                  onClick={() => removeTestCase(tc.id)}
                  className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                  title="Delete test case"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(tc.variables).map(([key, val]) => (
                  <div key={key} className="space-y-1">
                    <label className="text-[11px] font-mono text-indigo-300">{`{{${key}}}`}</label>
                    <textarea
                      rows={2}
                      value={val}
                      onChange={(e) =>
                        updateTestCase(tc.id, {
                          variables: { ...tc.variables, [key]: e.target.value },
                        })
                      }
                      className="w-full rounded-lg bg-zinc-950 border border-zinc-800 p-2 font-mono-code text-xs text-zinc-200 focus:outline-none focus:border-indigo-500 resize-y"
                    />
                  </div>
                ))}
              </div>

              {tc.assertions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/70">
                  <span className="text-[11px] text-zinc-500 mr-1">Case assertions:</span>
                  {tc.assertions.map((a) => (
                    <span
                      key={a.id}
                      className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-300"
                    >
                      {a.label || `${a.type}: ${a.value}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
