import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Cpu,
  Database,
  Download,
  FileCode,
  FlaskConical,
  FolderPlus,
  LayoutGrid,
  Play,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react';
import { DEFAULT_PROVIDERS, PRESET_SUITES } from './data/presets';
import { downloadTextFile } from './engine/export';
import { runEvalSuite, summarizeVariantResults } from './engine/runner';
import type { CellEvalResult, EvalRunRecord, EvalSuite, ProviderConfig } from './types';
import { AnalyticsView } from './components/AnalyticsView';
import { DatasetView } from './components/DatasetView';
import { MatrixView } from './components/MatrixView';
import { PromptEditorView } from './components/PromptEditorView';
import { ProvidersModal } from './components/ProvidersModal';

type TabKey = 'matrix' | 'prompts' | 'dataset' | 'analytics';

const STORAGE_SUITES = 'promptbench_suites_v1';
const STORAGE_PROVIDERS = 'promptbench_providers_v1';
const STORAGE_HISTORY = 'promptbench_history_v1';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function App() {
  const [suites, setSuites] = useState<EvalSuite[]>(() => loadStored(STORAGE_SUITES, PRESET_SUITES));
  const [activeSuiteId, setActiveSuiteId] = useState<string>(() => suites[0]?.id ?? PRESET_SUITES[0].id);
  const [providers, setProviders] = useState<ProviderConfig[]>(() =>
    loadStored(STORAGE_PROVIDERS, DEFAULT_PROVIDERS)
  );
  const [selectedProviderId, setSelectedProviderId] = useState<string>(DEFAULT_PROVIDERS[0].id);
  const [activeTab, setActiveTab] = useState<TabKey>('matrix');
  const [showProvidersModal, setShowProvidersModal] = useState(false);

  const [resultsBySuite, setResultsBySuite] = useState<Record<string, CellEvalResult[]>>({});
  const [history, setHistory] = useState<EvalRunRecord[]>(() => loadStored(STORAGE_HISTORY, []));
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const abortRef = useRef<AbortController | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const initialAutoRanRef = useRef(false);

  const activeSuite = useMemo(
    () => suites.find((s) => s.id === activeSuiteId) ?? suites[0],
    [suites, activeSuiteId]
  );

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === selectedProviderId) ?? providers[0],
    [providers, selectedProviderId]
  );

  const currentResults = resultsBySuite[activeSuite.id] ?? [];
  const currentSummaries = useMemo(
    () => summarizeVariantResults(activeSuite.variants, currentResults),
    [activeSuite.variants, currentResults]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SUITES, JSON.stringify(suites));
    } catch {
      // ignore storage quota errors
    }
  }, [suites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROVIDERS, JSON.stringify(providers));
    } catch {
      // ignore
    }
  }, [providers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY, JSON.stringify(history.slice(0, 20)));
    } catch {
      // ignore
    }
  }, [history]);

  const handleUpdateSuite = (updated: EvalSuite) => {
    setSuites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleRun = useCallback(async () => {
    if (running) return;
    const suiteToRun = activeSuite;
    const providerToUse = activeProvider;
    const totalCells = suiteToRun.variants.length * suiteToRun.testCases.length;

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress({ completed: 0, total: totalCells });
    setResultsBySuite((prev) => ({ ...prev, [suiteToRun.id]: [] }));

    try {
      const record = await runEvalSuite({
        suite: suiteToRun,
        provider: providerToUse,
        concurrency: 4,
        signal: controller.signal,
        onCellComplete: (cell, completed, total) => {
          setProgress({ completed, total });
          setResultsBySuite((prev) => ({
            ...prev,
            [suiteToRun.id]: [...(prev[suiteToRun.id] ?? []), cell],
          }));
        },
      });
      setHistory((prev) => [record, ...prev].slice(0, 20));
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error(err);
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }, [activeSuite, activeProvider, running]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  // Auto-run the default demo suite once on mount so visitors see live results immediately
  useEffect(() => {
    if (initialAutoRanRef.current) return;
    initialAutoRanRef.current = true;
    void handleRun();
  }, [handleRun]);

  // Ctrl+Enter / Cmd+Enter shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRun]);

  const handleCreateSuite = () => {
    const newSuite: EvalSuite = {
      id: `suite-${Date.now()}`,
      name: `Custom Eval Suite #${suites.length + 1}`,
      category: 'Custom',
      description: 'Custom prompt benchmark suite.',
      variants: [
        {
          id: `v1-${Date.now()}`,
          name: 'v1 · Baseline',
          tag: 'baseline',
          description: 'Initial prompt.',
          systemPrompt: 'You are a helpful assistant. Return valid JSON only.',
          userTemplate: 'Input: {{input}}',
          temperature: 0.2,
          createdAt: new Date().toISOString(),
        },
      ],
      defaultAssertions: [{ id: `a-${Date.now()}`, type: 'json-valid', label: 'Valid JSON', weight: 1 }],
      testCases: [
        {
          id: `tc-${Date.now()}`,
          name: 'Sample Case',
          tags: ['smoke'],
          variables: { input: 'Summarize PromptBench in one sentence.' },
          assertions: [],
        },
      ],
    };
    setSuites((prev) => [...prev, newSuite]);
    setActiveSuiteId(newSuite.id);
    setActiveTab('prompts');
  };

  const handleExportSuite = () => {
    downloadTextFile(
      `${activeSuite.id}.promptbench.json`,
      JSON.stringify(activeSuite, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleImportSuite = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as EvalSuite;
        if (!parsed.id || !Array.isArray(parsed.variants) || !Array.isArray(parsed.testCases)) {
          alert('Invalid PromptBench suite JSON file.');
          return;
        }
        const imported: EvalSuite = {
          ...parsed,
          id: suites.some((s) => s.id === parsed.id) ? `${parsed.id}-${Date.now()}` : parsed.id,
        };
        setSuites((prev) => [...prev, imported]);
        setActiveSuiteId(imported.id);
        setActiveTab('matrix');
      } catch {
        alert('Failed to parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetDemo = () => {
    setSuites(PRESET_SUITES);
    setActiveSuiteId(PRESET_SUITES[0].id);
    setResultsBySuite({});
  };

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'matrix', label: 'Eval Matrix', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { key: 'prompts', label: 'Prompts & Diff', icon: <FileCode className="w-3.5 h-3.5" /> },
    { key: 'dataset', label: 'Dataset & Assertions', icon: <Database className="w-3.5 h-3.5" /> },
    { key: 'analytics', label: 'Analytics & Reports', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="min-h-screen flex bg-zinc-950 text-zinc-100">
      {/* Left Sidebar: Suites Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950/90">
        <div className="px-4 py-4 border-b border-zinc-800/80 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <FlaskConical className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-zinc-100">PromptBench</div>
            <div className="text-[10px] font-mono text-zinc-500">LOCAL-FIRST EVAL STUDIO</div>
          </div>
        </div>

        <div className="p-3 flex-1 overflow-y-auto space-y-4">
          <div>
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Benchmark Suites
              </span>
              <button
                type="button"
                onClick={handleCreateSuite}
                title="Create custom suite"
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {suites.map((s) => {
                const active = s.id === activeSuite.id;
                const suiteRes = resultsBySuite[s.id];
                const passCount = suiteRes ? suiteRes.filter((r) => r.passed).length : null;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveSuiteId(s.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-lg transition cursor-pointer border ${
                      active
                        ? 'bg-indigo-500/12 border-indigo-500/40 text-zinc-100'
                        : 'border-transparent hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <div className="text-xs font-medium truncate">{s.name}</div>
                    <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-1">
                      <span>{s.category}</span>
                      <span className="font-mono">
                        {passCount !== null && suiteRes
                          ? `${passCount}/${suiteRes.length} ok`
                          : `${s.variants.length}v × ${s.testCases.length}c`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-3 border-t border-zinc-800/80 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
            <button
              type="button"
              onClick={handleExportSuite}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          </div>
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Preset Suites
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportSuite}
            className="hidden"
          />
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md px-4 lg:px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {/* Mobile suite selector */}
                <select
                  value={activeSuite.id}
                  onChange={(e) => setActiveSuiteId(e.target.value)}
                  className="lg:hidden px-2 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-100"
                >
                  {suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <h1 className="hidden lg:block text-base font-bold text-zinc-100 truncate">
                  {activeSuite.name}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-900 border border-zinc-800 text-zinc-400">
                  {activeSuite.variants.length} variants × {activeSuite.testCases.length} cases
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 truncate max-w-2xl">
                {activeSuite.description}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowProvidersModal(true)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-700 text-xs text-zinc-200 transition cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                <span className="max-w-[160px] truncate">{activeProvider.name}</span>
                <span className="hidden sm:inline font-mono text-[10px] text-zinc-500">
                  {activeProvider.model}
                </span>
              </button>

              {running ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRun()}
                  title="Run Benchmark (Ctrl+Enter)"
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Run Benchmark
                  <kbd className="hidden sm:inline ml-1 px-1 py-0.5 text-[9px] rounded bg-indigo-700/80 text-indigo-200 font-mono">
                    Ctrl↵
                  </kbd>
                </button>
              )}
            </div>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex items-center gap-1 mt-3 -mb-3 overflow-x-auto">
            {tabs.map((t) => {
              const isActive = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-indigo-500 text-indigo-300'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Tab Body */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'matrix' && (
            <MatrixView
              suite={activeSuite}
              results={currentResults}
              summaries={currentSummaries}
              running={running}
              progress={progress}
              onRun={() => void handleRun()}
            />
          )}
          {activeTab === 'prompts' && (
            <PromptEditorView suite={activeSuite} onUpdateSuite={handleUpdateSuite} />
          )}
          {activeTab === 'dataset' && (
            <DatasetView suite={activeSuite} onUpdateSuite={handleUpdateSuite} />
          )}
          {activeTab === 'analytics' && (
            <AnalyticsView
              suite={activeSuite}
              summaries={currentSummaries}
              results={currentResults}
              history={history}
              providerLabel={`${activeProvider.name} (${activeProvider.model})`}
            />
          )}
        </main>
      </div>

      {showProvidersModal && (
        <ProvidersModal
          providers={providers}
          selectedId={selectedProviderId}
          onSelect={setSelectedProviderId}
          onUpdate={setProviders}
          onClose={() => setShowProvidersModal(false)}
        />
      )}
    </div>
  );
}

export default App;
