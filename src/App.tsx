import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Command,
  Cpu,
  Database,
  Download,
  FileCode,
  FlaskConical,
  FolderPlus,
  Globe,
  HelpCircle,
  LayoutGrid,
  Moon,
  Play,
  Repeat,
  RotateCcw,
  Share2,
  Square,
  Sun,
  Upload,
} from 'lucide-react';
import { DEFAULT_PROVIDERS, PRESET_SUITES } from './data/presets';
import { parseSuiteText } from './engine/codecs';
import { downloadTextFile } from './engine/export';
import { generateAdversarialTestCases } from './engine/fuzzer';
import { generatePromptOptimization, synthesizeHeuristicOptimization } from './engine/optimizer';
import { invokeProvider } from './engine/providers';
import { computeRegressionMap, runEvalSuite, summarizeColumns } from './engine/runner';
import { encodeSuiteToHash, inspectSuiteFromHash } from './engine/share';
import { stripProviderSecrets } from './engine/security';
import { getSuiteDisplay, t } from './i18n';
import type {
  CellEvalResult,
  EvalRunRecord,
  EvalSuite,
  Locale,
  OptimizationSuggestion,
  PromptVariant,
  ProviderConfig,
  RunMode,
  ShareInspectReport,
  ThemeMode,
  ToastMessage,
} from './types';
import { AnalyticsView } from './components/AnalyticsView';
import { CommandPalette, type PaletteAction } from './components/CommandPalette';
import { DatasetView } from './components/DatasetView';
import { MatrixView } from './components/MatrixView';
import { OnboardingTour } from './components/OnboardingTour';
import { OptimizeModal } from './components/OptimizeModal';
import { PromptEditorView } from './components/PromptEditorView';
import { ProvidersModal } from './components/ProvidersModal';
import { SharePreviewModal } from './components/SharePreviewModal';
import { ToastStack } from './components/ToastStack';

type TabKey = 'matrix' | 'prompts' | 'dataset' | 'analytics';

const STORAGE_SUITES = 'promptbench_suites_v2';
const STORAGE_PROVIDERS = 'promptbench_providers_v2';
const STORAGE_PERSIST_KEYS = 'promptbench_persist_keys_v3';
const STORAGE_HISTORY = 'promptbench_history_v2';
const STORAGE_THEME = 'promptbench_theme_v2';
const STORAGE_LOCALE = 'promptbench_locale_v2';
const STORAGE_TOUR_SEEN = 'promptbench_tour_seen_v2';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadSuitesWithPresetMigration(): EvalSuite[] {
  const stored = loadStored<EvalSuite[]>(STORAGE_SUITES, []);
  if (!Array.isArray(stored) || stored.length === 0) return PRESET_SUITES;
  const existingIds = new Set(stored.map((s) => s.id));
  const missingPresets = PRESET_SUITES.filter((p) => !existingIds.has(p.id));
  if (missingPresets.length === 0) return stored;
  // Insert any newly shipped preset suites right after the 2nd suite while keeping user edits intact
  const next = [...stored];
  next.splice(Math.min(2, next.length), 0, ...missingPresets);
  return next;
}

export function App() {
  const [suites, setSuites] = useState<EvalSuite[]>(() => loadSuitesWithPresetMigration());
  const [activeSuiteId, setActiveSuiteId] = useState<string>(() => suites[0]?.id ?? PRESET_SUITES[0].id);
  const [persistApiKeys, setPersistApiKeys] = useState<boolean>(() =>
    loadStored<boolean>(STORAGE_PERSIST_KEYS, false)
  );
  const [providers, setProviders] = useState<ProviderConfig[]>(() => {
    const loaded = loadStored(STORAGE_PROVIDERS, DEFAULT_PROVIDERS);
    return loadStored<boolean>(STORAGE_PERSIST_KEYS, false) ? loaded : stripProviderSecrets(loaded);
  });
  const [activeProviderIds, setActiveProviderIds] = useState<string[]>([DEFAULT_PROVIDERS[0].id]);
  const [repeatCount, setRepeatCount] = useState<number>(1);
  const [runMode, setRunMode] = useState<RunMode>('standard');
  const [sharePreview, setSharePreview] = useState<ShareInspectReport | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('matrix');
  const [theme, setTheme] = useState<ThemeMode>(() => loadStored<ThemeMode>(STORAGE_THEME, 'dark'));
  const [locale, setLocale] = useState<Locale>(() =>
    loadStored<Locale>(
      STORAGE_LOCALE,
      typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    )
  );

  const [showProvidersModal, setShowProvidersModal] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [resultsBySuite, setResultsBySuite] = useState<Record<string, CellEvalResult[]>>({});
  const [baselineBySuite, setBaselineBySuite] = useState<
    Record<string, { runId: string; results: CellEvalResult[] }>
  >({});
  const [history, setHistory] = useState<EvalRunRecord[]>(() => loadStored(STORAGE_HISTORY, []));
  const [running, setRunning] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optModal, setOptModal] = useState<{
    sourceVariant: PromptVariant;
    suggestion: OptimizationSuggestion;
  } | null>(null);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });

  const abortRef = useRef<AbortController | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const initialAutoRanRef = useRef(false);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  // Apply light/dark theme to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    try {
      localStorage.setItem(STORAGE_THEME, JSON.stringify(theme));
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    try {
      localStorage.setItem(STORAGE_LOCALE, JSON.stringify(locale));
    } catch {
      // ignore
    }
  }, [locale]);

  const activeSuite = useMemo(
    () => suites.find((s) => s.id === activeSuiteId) ?? suites[0],
    [suites, activeSuiteId]
  );

  const activeProviders = useMemo(() => {
    const list = providers.filter((p) => activeProviderIds.includes(p.id));
    return list.length > 0 ? list : [providers[0]];
  }, [providers, activeProviderIds]);

  const currentResults = resultsBySuite[activeSuite.id] ?? [];
  const currentSummaries = useMemo(
    () => summarizeColumns(activeSuite.variants, activeProviders, currentResults),
    [activeSuite.variants, activeProviders, currentResults]
  );
  const currentBaseline = baselineBySuite[activeSuite.id];
  const regressionMap = useMemo(
    () => computeRegressionMap(currentResults, currentBaseline?.results),
    [currentResults, currentBaseline]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SUITES, JSON.stringify(suites));
    } catch {
      // ignore
    }
  }, [suites]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PERSIST_KEYS, JSON.stringify(persistApiKeys));
      const toStore = persistApiKeys ? providers : stripProviderSecrets(providers);
      localStorage.setItem(STORAGE_PROVIDERS, JSON.stringify(toStore));
    } catch {
      // ignore
    }
  }, [providers, persistApiKeys]);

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

  const toggleActiveProvider = (id: string) => {
    setActiveProviderIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Keep at least 1 active
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const runSuiteNow = useCallback(
    async (suiteOverride?: EvalSuite) => {
      if (running) return;
      const suiteToRun = suiteOverride ?? activeSuite;
      const providersToUse = activeProviders;
      const totalCells = suiteToRun.variants.length * providersToUse.length * suiteToRun.testCases.length;

      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setProgress({ completed: 0, total: totalCells });
      setResultsBySuite((prev) => ({ ...prev, [suiteToRun.id]: [] }));

      // 60fps requestAnimationFrame batched cell updates to prevent React re-render thrashing on heavy streams
      const pendingBuffer = new Map<string, CellEvalResult>();
      let rafId: number | null = null;

      const flushPending = () => {
        rafId = null;
        if (pendingBuffer.size === 0) return;
        const batch = Array.from(pendingBuffer.values());
        pendingBuffer.clear();
        setResultsBySuite((prev) => {
          const list = [...(prev[suiteToRun.id] ?? [])];
          for (const cell of batch) {
            const idx = list.findIndex((x) => x.id === cell.id);
            if (idx === -1) list.push(cell);
            else list[idx] = cell;
          }
          return { ...prev, [suiteToRun.id]: list };
        });
      };

      const upsertCell = (cell: CellEvalResult, immediate = false) => {
        pendingBuffer.set(cell.id, cell);
        if (immediate || typeof requestAnimationFrame !== 'function') {
          if (rafId !== null) cancelAnimationFrame(rafId);
          flushPending();
        } else if (rafId === null) {
          rafId = requestAnimationFrame(flushPending);
        }
      };

      try {
        const record = await runEvalSuite({
          suite: suiteToRun,
          providers: providersToUse,
          repeatCount,
          runMode,
          concurrency: 4,
          signal: controller.signal,
          onCellUpdate: (c) => upsertCell(c, false),
          onCellComplete: (cell, completed, total) => {
            setProgress({ completed, total });
            upsertCell(cell, true);
          },
        });
        setHistory((prev) => [record, ...prev].slice(0, 20));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          pushToast('error', `Evaluation error: ${(err as Error).message}`);
        }
      } finally {
        if (rafId !== null) cancelAnimationFrame(rafId);
        flushPending();
        setRunning(false);
        abortRef.current = null;
      }
    },
    [activeSuite, activeProviders, repeatCount, running, pushToast]
  );

  const handleStop = () => {
    abortRef.current?.abort();
    pushToast('info', t(locale, 'toastStopped'));
  };

  // Inspect `#pb=...` URL hash in READ-ONLY security preview mode (never auto-execute external links!)
  useEffect(() => {
    if (initialAutoRanRef.current) return;
    initialAutoRanRef.current = true;

    const boot = async () => {
      if (window.location.hash.startsWith('#pb=')) {
        try {
          const inspected = await inspectSuiteFromHash(window.location.hash);
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          if (inspected) {
            setSharePreview(inspected);
            return;
          }
        } catch {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }

      await runSuiteNow();
      try {
        if (!localStorage.getItem(STORAGE_TOUR_SEEN)) {
          setShowTour(true);
        }
      } catch {
        // ignore
      }
    };

    void boot();
  }, [runSuiteNow]);

  const handleCloseTour = useCallback(() => {
    setShowTour(false);
    try {
      localStorage.setItem(STORAGE_TOUR_SEEN, '1');
    } catch {
      // ignore
    }
  }, []);

  // Global keyboard shortcuts: Ctrl+Enter (run) and Ctrl+K (command palette)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void runSuiteNow();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [runSuiteNow]);

  const handleAutoOptimize = useCallback(
    async (explicitVariantId?: string) => {
      const targetVariant =
        (explicitVariantId
          ? activeSuite.variants.find((v) => v.id === explicitVariantId)
          : undefined) ??
        activeSuite.variants.find((v) =>
          currentResults.some((r) => r.variantId === v.id && !r.streaming && !r.passed)
        );

      if (!targetVariant) {
        pushToast('info', t(locale, 'noFailuresToOptimize'));
        return;
      }

      const primary = activeProviders[0];
      if (primary.kind === 'simulator') {
        const suggestion = synthesizeHeuristicOptimization({
          suite: activeSuite,
          variant: targetVariant,
          results: currentResults,
        });
        setOptModal({ sourceVariant: targetVariant, suggestion });
        return;
      }

      setOptimizing(true);
      try {
        const suggestion = await generatePromptOptimization({
          suite: activeSuite,
          variant: targetVariant,
          results: currentResults,
          provider: primary,
          invokeModel: async (sys, usr) =>
            (await invokeProvider({ provider: primary, systemPrompt: sys, userPrompt: usr, temperature: 0.2 })).output,
        });
        setOptModal({ sourceVariant: targetVariant, suggestion });
      } catch (err) {
        pushToast('error', `Optimization failed: ${(err as Error).message}`);
      } finally {
        setOptimizing(false);
      }
    },
    [activeSuite, activeProviders, currentResults, locale, pushToast]
  );

  const handleAcceptOptimization = () => {
    if (!optModal) return;
    const newVar: PromptVariant = {
      id: `v-opt-${Date.now()}`,
      name: optModal.suggestion.variantName,
      tag: 'auto-opt',
      description: optModal.suggestion.rationale.join(' '),
      systemPrompt: optModal.suggestion.systemPrompt,
      userTemplate: optModal.suggestion.userTemplate,
      temperature: 0.0,
      createdAt: new Date().toISOString(),
    };
    const updatedSuite: EvalSuite = {
      ...activeSuite,
      variants: [...activeSuite.variants, newVar],
    };
    handleUpdateSuite(updatedSuite);
    setOptModal(null);
    setActiveTab('matrix');
    pushToast('success', `${t(locale, 'toastAddedAndRan')} (${newVar.name})`);
    void runSuiteNow(updatedSuite);
  };

  const handlePinCurrentBaseline = () => {
    if (currentResults.length === 0) return;
    setBaselineBySuite((prev) => ({
      ...prev,
      [activeSuite.id]: { runId: history[0]?.id ?? `pin-${Date.now()}`, results: currentResults },
    }));
    pushToast('success', t(locale, 'toastPinnedBaseline'));
  };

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
    pushToast('success', `${t(locale, 'toastCreatedSuite')} (${newSuite.name})`);
  };

  const handleShareSuiteLink = useCallback(async () => {
    try {
      const hash = await encodeSuiteToHash(activeSuite);
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
      await navigator.clipboard.writeText(url);
      pushToast('success', t(locale, 'toastCopiedShareLink'));
    } catch (err) {
      pushToast('error', `Share failed: ${(err as Error).message}`);
    }
  }, [activeSuite, locale, pushToast]);

  const handleDeleteActiveSuite = () => {
    if (suites.length <= 1) return;
    const remaining = suites.filter((s) => s.id !== activeSuite.id);
    setSuites(remaining);
    setActiveSuiteId(remaining[0].id);
    setActiveTab('matrix');
  };

  const handleExportSuite = () => {
    downloadTextFile(
      `${activeSuite.id}.promptbench.json`,
      JSON.stringify(activeSuite, null, 2),
      'application/json;charset=utf-8'
    );
    pushToast('success', `${t(locale, 'toastExportedJson')} (${activeSuite.id}.promptbench.json)`);
  };

  const handleImportSuite = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseSuiteText(String(reader.result));
        if (!parsed?.id || !Array.isArray(parsed.variants) || !Array.isArray(parsed.testCases)) {
          pushToast('error', t(locale, 'toastInvalidSuite'));
          return;
        }
        const imported: EvalSuite = {
          ...parsed,
          id: suites.some((s) => s.id === parsed.id) ? `${parsed.id}-${Date.now()}` : parsed.id,
          untrusted: true,
          allowDynamicJsEval: false,
        };
        setSuites((prev) => [...prev, imported]);
        setActiveSuiteId(imported.id);
        setActiveTab('matrix');
        pushToast('success', `${t(locale, 'toastImportedSuite')} (${imported.name})`);
      } catch (err) {
        pushToast('error', `Parse failed: ${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetDemo = () => {
    setSuites(PRESET_SUITES);
    setActiveSuiteId(PRESET_SUITES[0].id);
    setResultsBySuite({});
    setBaselineBySuite({});
    pushToast('info', t(locale, 'toastResetPresets'));
  };

  const paletteActions: PaletteAction[] = useMemo(
    () => [
      { id: 'run', group: t(locale, 'cmdGroupEval'), label: t(locale, 'cmdRunSuite'), shortcut: 'Ctrl↵', onSelect: () => void runSuiteNow() },
      { id: 'share', group: t(locale, 'cmdGroupEval'), label: t(locale, 'cmdShareSuite'), onSelect: () => void handleShareSuiteLink() },
      { id: 'tour', group: t(locale, 'cmdGroupView'), label: t(locale, 'cmdStartTour'), onSelect: () => setShowTour(true) },
      { id: 'opt', group: t(locale, 'cmdGroupAi'), label: t(locale, 'cmdAutoOpt'), onSelect: () => void handleAutoOptimize() },
      {
        id: 'fuzz',
        group: t(locale, 'cmdGroupAi'),
        label: t(locale, 'cmdGenRedTeam'),
        onSelect: () => {
          const generated = generateAdversarialTestCases(activeSuite, locale);
          handleUpdateSuite({ ...activeSuite, testCases: [...activeSuite.testCases, ...generated] });
          pushToast('success', t(locale, 'toastRedTeamAdded'));
          setActiveTab('dataset');
        },
      },
      { id: 'models', group: t(locale, 'cmdGroupConfig'), label: t(locale, 'cmdOpenModels'), onSelect: () => setShowProvidersModal(true) },
      { id: 'theme', group: t(locale, 'cmdGroupView'), label: theme === 'dark' ? t(locale, 'cmdSwitchLight') : t(locale, 'cmdSwitchDark'), onSelect: () => setTheme((x) => (x === 'dark' ? 'light' : 'dark')) },
      { id: 'locale', group: t(locale, 'cmdGroupView'), label: t(locale, 'cmdSwitchLang'), onSelect: () => setLocale((l) => (l === 'en' ? 'zh' : 'en')) },
      { id: 'tab-m', group: t(locale, 'cmdGroupNav'), label: t(locale, 'cmdGoMatrix'), onSelect: () => setActiveTab('matrix') },
      { id: 'tab-p', group: t(locale, 'cmdGroupNav'), label: t(locale, 'cmdGoPrompts'), onSelect: () => setActiveTab('prompts') },
      { id: 'tab-d', group: t(locale, 'cmdGroupNav'), label: t(locale, 'cmdGoDataset'), onSelect: () => setActiveTab('dataset') },
      { id: 'tab-a', group: t(locale, 'cmdGroupNav'), label: t(locale, 'cmdGoAnalytics'), onSelect: () => setActiveTab('analytics') },
      ...suites.map((s) => ({
        id: `suite-${s.id}`,
        group: t(locale, 'cmdGroupSuite'),
        label: `${t(locale, 'cmdOpenSuitePrefix')} ${getSuiteDisplay(s, locale).name}`,
        onSelect: () => setActiveSuiteId(s.id),
      })),
    ],
    [runSuiteNow, handleAutoOptimize, theme, locale, suites]
  );

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'matrix', label: t(locale, 'tabMatrix'), icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { key: 'prompts', label: t(locale, 'tabPrompts'), icon: <FileCode className="w-3.5 h-3.5" /> },
    { key: 'dataset', label: t(locale, 'tabDataset'), icon: <Database className="w-3.5 h-3.5" /> },
    { key: 'analytics', label: t(locale, 'tabAnalytics'), icon: <BarChart3 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="min-h-screen flex pb-bg pb-text">
      {/* Left Sidebar: Suites Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r pb-border pb-sidebar">
        <div className="px-4 py-4 border-b pb-border flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <FlaskConical className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight pb-text">PromptBench</div>
            <div className="text-[10px] font-mono pb-muted">{t(locale, 'appSubtitle')}</div>
          </div>
        </div>

        <div data-tour="suites" className="p-3 flex-1 overflow-y-auto space-y-4">
          <div>
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider pb-muted">
                {t(locale, 'benchmarkSuites')}
              </span>
              <button
                type="button"
                onClick={handleCreateSuite}
                title={t(locale, 'newSuite')}
                className="p-1 rounded hover:bg-indigo-500/10 pb-muted hover:text-indigo-400 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1">
              {suites.map((s) => {
                const active = s.id === activeSuite.id;
                const suiteRes = resultsBySuite[s.id]?.filter((r) => !r.streaming);
                const passCount = suiteRes ? suiteRes.filter((r) => r.passed).length : null;
                const disp = getSuiteDisplay(s, locale);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveSuiteId(s.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-lg transition cursor-pointer border ${
                      active
                        ? 'bg-indigo-500/12 border-indigo-500/40 pb-text'
                        : 'border-transparent hover:bg-indigo-500/5 pb-text-soft'
                    }`}
                  >
                    <div className="text-xs font-medium truncate">{disp.name}</div>
                    <div className="flex items-center justify-between text-[10px] pb-muted mt-1">
                      <span className="truncate">{disp.category}</span>
                      <span className="font-mono shrink-0">
                        {passCount !== null && suiteRes
                          ? `${passCount}/${suiteRes.length} ${locale === 'zh' ? '通过' : 'ok'}`
                          : `${s.variants.length}v × ${s.testCases.length}c`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-3 border-t pb-border space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 pb-text-soft cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {t(locale, 'importSuite')}
            </button>
            <button
              type="button"
              onClick={handleExportSuite}
              className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 pb-text-soft cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t(locale, 'exportSuite')}
            </button>
          </div>
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] pb-muted hover:text-indigo-400 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            {t(locale, 'resetPresets')}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json,.yaml,.yml"
            onChange={handleImportSuite}
            className="hidden"
          />
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 border-b pb-border pb-header backdrop-blur-md px-4 lg:px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <select
                  value={activeSuite.id}
                  onChange={(e) => setActiveSuiteId(e.target.value)}
                  className="lg:hidden px-2 py-1 rounded-md pb-surface border pb-border text-xs font-semibold pb-text"
                >
                  {suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {getSuiteDisplay(s, locale).name}
                    </option>
                  ))}
                </select>
                <h1 className="hidden lg:block text-base font-bold pb-text truncate">
                  {getSuiteDisplay(activeSuite, locale).name}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono pb-surface border pb-border pb-text-soft">
                  {activeSuite.variants.length}v × {activeProviders.length}m × {activeSuite.testCases.length}c
                </span>
                {activeProviders.some((p) => p.kind === 'simulator') && (
                  <span
                    title={t(locale, 'simModeTooltip')}
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-500 border border-amber-500/30"
                  >
                    {t(locale, 'simModeBanner')}
                  </span>
                )}
              </div>
              <p className="text-xs pb-muted mt-0.5 truncate max-w-2xl">
                {getSuiteDisplay(activeSuite, locale).description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Share Link button */}
              <button
                type="button"
                onClick={() => void handleShareSuiteLink()}
                title={t(locale, 'shareLinkTooltip')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 text-[11px] font-medium pb-text-soft cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden md:inline">{t(locale, 'shareLinkBtn')}</span>
              </button>

              {/* Guided Tour trigger */}
              <button
                type="button"
                onClick={() => setShowTour(true)}
                title={t(locale, 'tourTooltip')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 text-[11px] font-medium pb-text-soft cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-indigo-400" />
                <span className="hidden sm:inline">{t(locale, 'tourBtnLabel')}</span>
              </button>

              {/* Command Palette trigger */}
              <button
                type="button"
                onClick={() => setShowPalette(true)}
                title={t(locale, 'paletteTooltip')}
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 text-[11px] pb-muted cursor-pointer"
              >
                <Command className="w-3 h-3" />
                <span>{t(locale, 'commandPaletteHint')}</span>
              </button>

              {/* Theme toggle */}
              <button
                type="button"
                onClick={() => setTheme((x) => (x === 'dark' ? 'light' : 'dark'))}
                title={t(locale, 'themeTooltip')}
                className="p-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 pb-text-soft cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-500" />}
              </button>

              {/* Locale toggle */}
              <button
                type="button"
                onClick={() => setLocale((l) => (l === 'en' ? 'zh' : 'en'))}
                title={t(locale, 'langTooltip')}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/40 text-[11px] font-medium pb-text-soft cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-400" />
                {locale === 'en' ? '中文' : 'EN'}
              </button>

              {/* Run Mode, Repeat & Multi-Model controls */}
              <div data-tour="models" className="inline-flex items-center gap-1.5">
                <div className="inline-flex items-center px-2 py-1 rounded-lg border pb-border pb-surface text-xs pb-text-soft">
                  <select
                    value={runMode}
                    onChange={(e) => setRunMode(e.target.value as RunMode)}
                    title={t(locale, 'runModeTooltip')}
                    className="bg-transparent text-[11px] font-medium pb-text focus:outline-none cursor-pointer"
                  >
                    <option value="debug">{t(locale, 'runModeDebug')}</option>
                    <option value="standard">{t(locale, 'runModeStandard')}</option>
                    <option value="strict">{t(locale, 'runModeStrict')}</option>
                  </select>
                </div>

                <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border pb-border pb-surface text-xs pb-text-soft">
                  <Repeat className="w-3 h-3 pb-muted" />
                  <select
                    value={repeatCount}
                    onChange={(e) => setRepeatCount(Number(e.target.value))}
                    title={t(locale, 'repeatTooltip')}
                    className="bg-transparent text-xs font-mono pb-text focus:outline-none cursor-pointer"
                  >
                    <option value={1}>1×</option>
                    <option value={3}>3×</option>
                    <option value={5}>5×</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowProvidersModal(true)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border pb-border pb-surface hover:border-indigo-500/50 text-xs pb-text transition cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="max-w-[140px] truncate">
                    {activeProviders.length > 1
                      ? `${activeProviders.length} ${t(locale, 'arenaSuffix')}`
                      : activeProviders[0].model}
                  </span>
                </button>
              </div>

              {running ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  {t(locale, 'stopRun')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void runSuiteNow()}
                  title="Run Benchmark (Ctrl+Enter)"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {t(locale, 'runBenchmark')}
                  <kbd className="hidden sm:inline ml-1 px-1 py-0.5 text-[9px] rounded bg-indigo-700/80 text-indigo-100 font-mono">
                    Ctrl↵
                  </kbd>
                </button>
              )}
            </div>
          </div>

          {/* Sub-navigation Tabs */}
          <div className="flex items-center gap-1 mt-3 -mb-3 overflow-x-auto">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  data-tour={`tab-${tab.key}`}
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-indigo-500 text-indigo-500 dark:text-indigo-300'
                      : 'border-transparent pb-muted hover:text-indigo-400'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Tab Body */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'matrix' && (
            <MatrixView
              locale={locale}
              suite={activeSuite}
              activeProviders={activeProviders}
              results={currentResults}
              summaries={currentSummaries}
              regressionMap={regressionMap}
              hasBaselinePinned={Boolean(currentBaseline)}
              running={running}
              optimizing={optimizing}
              progress={progress}
              onRun={() => void runSuiteNow()}
              onPinBaseline={handlePinCurrentBaseline}
              onClearBaseline={() => {
                setBaselineBySuite((prev) => {
                  const next = { ...prev };
                  delete next[activeSuite.id];
                  return next;
                });
                pushToast('info', t(locale, 'toastClearedBaseline'));
              }}
              onAutoOptimize={(vid) => void handleAutoOptimize(vid)}
            />
          )}
          {activeTab === 'prompts' && (
            <PromptEditorView
              locale={locale}
              suite={activeSuite}
              primaryProvider={activeProviders[0]}
              onUpdateSuite={handleUpdateSuite}
            />
          )}
          {activeTab === 'dataset' && (
            <DatasetView
              locale={locale}
              suite={activeSuite}
              canDeleteSuite={suites.length > 1}
              onUpdateSuite={handleUpdateSuite}
              onDeleteSuite={handleDeleteActiveSuite}
              onToast={pushToast}
            />
          )}
          {activeTab === 'analytics' && (
            <AnalyticsView
              locale={locale}
              suite={activeSuite}
              summaries={currentSummaries}
              results={currentResults}
              history={history}
              pinnedBaselineId={currentBaseline?.runId ?? null}
              onRestoreRun={(run) => {
                if (run.suiteSnapshot && !suites.some((s) => s.id === run.suiteId)) {
                  setSuites((prev) => [run.suiteSnapshot!, ...prev]);
                }
                setActiveSuiteId(run.suiteId);
                setResultsBySuite((prev) => ({ ...prev, [run.suiteId]: run.results }));
                setActiveTab('matrix');
                pushToast('info', t(locale, 'toastLoadedRun'));
              }}
              onPinHistoryRun={(run) => {
                setBaselineBySuite((prev) => ({
                  ...prev,
                  [run.suiteId]: { runId: run.id, results: run.results },
                }));
                pushToast('success', t(locale, 'toastPinnedHistory'));
              }}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      {showProvidersModal && (
        <ProvidersModal
          locale={locale}
          providers={providers}
          activeIds={activeProviderIds}
          persistApiKeys={persistApiKeys}
          onTogglePersistKeys={setPersistApiKeys}
          onPurgeAllKeys={() => {
            setProviders((prev) => stripProviderSecrets(prev));
            try {
              localStorage.setItem(STORAGE_PROVIDERS, JSON.stringify(stripProviderSecrets(providers)));
            } catch {
              // ignore
            }
            pushToast('info', t(locale, 'toastPurgedKeys'));
          }}
          onToggleActive={toggleActiveProvider}
          onUpdate={setProviders}
          onClose={() => setShowProvidersModal(false)}
        />
      )}

      {sharePreview && (
        <SharePreviewModal
          locale={locale}
          report={sharePreview}
          onDiscard={() => {
            setSharePreview(null);
            void runSuiteNow();
          }}
          onImportOnly={(ready) => {
            const uniqueId = suites.some((s) => s.id === ready.id)
              ? `${ready.id}-shared-${Date.now().toString(36)}`
              : ready.id;
            const imported = { ...ready, id: uniqueId };
            setSuites((prev) => [imported, ...prev]);
            setActiveSuiteId(uniqueId);
            setSharePreview(null);
            pushToast('success', `${t(locale, 'toastLoadedSharedSuite')} (${imported.name})`);
          }}
          onImportAndRun={(ready) => {
            const uniqueId = suites.some((s) => s.id === ready.id)
              ? `${ready.id}-shared-${Date.now().toString(36)}`
              : ready.id;
            const imported = { ...ready, id: uniqueId };
            setSuites((prev) => [imported, ...prev]);
            setActiveSuiteId(uniqueId);
            setSharePreview(null);
            pushToast('success', `${t(locale, 'toastLoadedSharedSuite')} (${imported.name})`);
            void runSuiteNow(imported);
          }}
        />
      )}

      {optModal && (
        <OptimizeModal
          locale={locale}
          sourceVariant={optModal.sourceVariant}
          suggestion={optModal.suggestion}
          onAcceptAndRun={handleAcceptOptimization}
          onClose={() => setOptModal(null)}
        />
      )}

      <CommandPalette
        locale={locale}
        open={showPalette}
        actions={paletteActions}
        onClose={() => setShowPalette(false)}
      />

      <OnboardingTour
        locale={locale}
        open={showTour}
        onSwitchTab={setActiveTab}
        onClose={handleCloseTour}
      />

      <ToastStack toasts={toasts} />
    </div>
  );
}

export default App;
