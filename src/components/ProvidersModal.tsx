import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Layers, Lock, Server, Trash2, Wifi, X, XCircle } from 'lucide-react';
import { clearProviderCache, getProviderCacheSize, testProviderConnection } from '../engine/providers';
import { t } from '../i18n';
import type { Locale, ProviderConfig } from '../types';

interface ProvidersModalProps {
  locale: Locale;
  providers: ProviderConfig[];
  activeIds: string[];
  persistApiKeys: boolean;
  onTogglePersistKeys: (persist: boolean) => void;
  onPurgeAllKeys: () => void;
  onToggleActive: (id: string) => void;
  onUpdate: (providers: ProviderConfig[]) => void;
  onClose: () => void;
}

const OPENAI_PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
];

export const ProvidersModal: React.FC<ProvidersModalProps> = ({
  locale,
  providers,
  activeIds,
  persistApiKeys,
  onTogglePersistKeys,
  onPurgeAllKeys,
  onToggleActive,
  onUpdate,
  onClose,
}) => {
  const [inspectId, setInspectId] = useState<string>(activeIds[0] ?? providers[0].id);
  const [pinging, setPinging] = useState(false);
  const [pingStatus, setPingStatus] = useState<{
    ok: boolean;
    latencyMs: number;
    detail: string;
  } | null>(null);
  const [cacheCount, setCacheCount] = useState(() => getProviderCacheSize());

  const inspected = providers.find((p) => p.id === inspectId) ?? providers[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patchInspected = (patch: Partial<ProviderConfig>) => {
    setPingStatus(null);
    onUpdate(providers.map((p) => (p.id === inspected.id ? { ...p, ...patch } : p)));
  };

  const handleTestConnection = async () => {
    setPinging(true);
    setPingStatus(null);
    const res = await testProviderConnection(inspected);
    setPinging(false);
    setCacheCount(getProviderCacheSize());
    setPingStatus({
      ok: res.ok,
      latencyMs: res.latencyMs,
      detail: res.ok ? `${res.latencyMs}ms · "${res.preview}"` : res.error || 'Error',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-2xl border pb-border pb-panel shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b pb-border">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-indigo-400" />
            <div>
              <h2 className="text-sm font-semibold pb-text">{t(locale, 'providersModalTitle')}</h2>
              <p className="text-[11px] pb-muted">
                {t(locale, 'providersModalSub')}（{activeIds.length} {t(locale, 'selectedCountSuffix')}）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg pb-muted hover:text-indigo-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 overflow-y-auto">
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r pb-border p-3 space-y-1.5 pb-surface">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
              <Layers className="w-3 h-3" />
              {t(locale, 'activeArenaModels')}
            </div>
            {providers.map((p) => {
              const isSelected = activeIds.includes(p.id);
              const isInspected = p.id === inspected.id;
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    setInspectId(p.id);
                    setPingStatus(null);
                  }}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition cursor-pointer border ${
                    isInspected
                      ? 'bg-indigo-500/12 border-indigo-500/40 pb-text font-medium'
                      : 'border-transparent hover:bg-indigo-500/5 pb-text-soft'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleActive(p.id);
                    }}
                    title={isSelected ? t(locale, 'removeFromArena') : t(locale, 'includeInArena')}
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition cursor-pointer ${
                      isSelected ? 'bg-indigo-600 border-indigo-500 text-white' : 'pb-border pb-panel'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{p.name}</div>
                    <div className="text-[10px] font-mono pb-muted truncate">{p.model}</div>
                  </div>
                  {p.kind === 'simulator' && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/15 text-emerald-500">
                      {t(locale, 'freeBadge')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="md:col-span-7 p-5 space-y-3.5">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-200">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              <span>
                <strong>{t(locale, 'privacyNoticeTitle')}</strong> {t(locale, 'privacyNoticeBody')}
              </span>
            </div>

            {inspected.kind === 'openai' && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="pb-muted mr-1">{t(locale, 'quickPreset')}</span>
                {OPENAI_PRESETS.map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    onClick={() => patchInspected({ baseUrl: pr.baseUrl, model: pr.model })}
                    className="px-2 py-0.5 rounded-md border pb-border pb-surface hover:border-indigo-500/50 pb-text-soft cursor-pointer"
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block pb-muted mb-1">{t(locale, 'displayNameLabel')}</label>
                  <input
                    type="text"
                    value={inspected.name}
                    onChange={(e) => patchInspected({ name: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg pb-code border pb-border pb-text focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block pb-muted mb-1">{t(locale, 'modelIdLabel')}</label>
                  <input
                    type="text"
                    value={inspected.model}
                    onChange={(e) => patchInspected({ model: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {inspected.kind !== 'simulator' && (
                <div>
                  <label className="block pb-muted mb-1">{t(locale, 'baseUrlLabel')}</label>
                  <input
                    type="text"
                    value={inspected.baseUrl ?? ''}
                    onChange={(e) => patchInspected({ baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    className="w-full px-3 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {inspected.kind !== 'simulator' && inspected.kind !== 'ollama' && (
                <div>
                  <label className="block pb-muted mb-1">{t(locale, 'apiKeyLabel')}</label>
                  <input
                    type="password"
                    value={inspected.apiKey ?? ''}
                    onChange={(e) => patchInspected({ apiKey: e.target.value })}
                    placeholder="sk-... / AIza..."
                    className="w-full px-3 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block pb-muted mb-1 truncate">{t(locale, 'defaultTempLabel')}</label>
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={inspected.temperature}
                    onChange={(e) => patchInspected({ temperature: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
                <div>
                  <label className="block pb-muted mb-1 truncate">{t(locale, 'maxOutputTokensLabel')}</label>
                  <input
                    type="number"
                    min="64"
                    max="8192"
                    step="64"
                    value={inspected.maxTokens}
                    onChange={(e) => patchInspected({ maxTokens: parseInt(e.target.value, 10) || 512 })}
                    className="w-full px-2.5 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
                <div>
                  <label className="block pb-muted mb-1 truncate">{t(locale, 'timeoutMsLabel')}</label>
                  <input
                    type="number"
                    min="2000"
                    max="120000"
                    step="1000"
                    value={inspected.timeoutMs ?? 30000}
                    onChange={(e) => patchInspected({ timeoutMs: parseInt(e.target.value, 10) || 30000 })}
                    className="w-full px-2.5 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
                <div>
                  <label className="block pb-muted mb-1 truncate">{t(locale, 'maxRetriesLabel')}</label>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="1"
                    value={inspected.maxRetries ?? 2}
                    onChange={(e) => patchInspected({ maxRetries: parseInt(e.target.value, 10) || 0 })}
                    className="w-full px-2.5 py-1.5 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
              </div>

              {/* Deterministic Cache toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer pb-text-soft">
                  <input
                    type="checkbox"
                    checked={Boolean(inspected.useCache)}
                    onChange={(e) => patchInspected({ useCache: e.target.checked })}
                    className="accent-indigo-500 rounded cursor-pointer"
                  />
                  <span>{t(locale, 'enableCacheLabel')}</span>
                </label>
                {cacheCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearProviderCache();
                      setCacheCount(0);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] pb-muted hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    {t(locale, 'clearCacheBtn')} ({cacheCount})
                  </button>
                )}
              </div>
            </div>

            {pingStatus && (
              <div
                className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs ${
                  pingStatus.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-500'
                }`}
              >
                {pingStatus.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate font-mono">
                  {pingStatus.ok ? t(locale, 'connOkPrefix') : t(locale, 'connFailPrefix')}: {pingStatus.detail}
                </span>
              </div>
            )}

            <div className="pt-2 border-t pb-border space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <label className="inline-flex items-center gap-2 cursor-pointer pb-text-soft">
                  <input
                    type="checkbox"
                    checked={persistApiKeys}
                    onChange={(e) => onTogglePersistKeys(e.target.checked)}
                    className="accent-indigo-500 rounded cursor-pointer"
                  />
                  <span>{t(locale, 'persistKeysToggle')}</span>
                </label>
                <button
                  type="button"
                  onClick={onPurgeAllKeys}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-[11px] font-medium cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  {t(locale, 'purgeKeysBtn')}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={pinging}
                  onClick={() => void handleTestConnection()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border pb-border pb-surface hover:border-indigo-500/50 text-xs font-medium pb-text-soft cursor-pointer disabled:opacity-50"
                >
                  <Wifi className="w-3.5 h-3.5 text-indigo-400" />
                  {pinging ? t(locale, 'testingConn') : t(locale, 'testConnBtn')}
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {t(locale, 'saveAndClose')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
