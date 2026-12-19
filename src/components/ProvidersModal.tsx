import React, { useState } from 'react';
import { Check, Layers, Lock, Server, X } from 'lucide-react';
import type { ProviderConfig } from '../types';

interface ProvidersModalProps {
  providers: ProviderConfig[];
  activeIds: string[];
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
  providers,
  activeIds,
  onToggleActive,
  onUpdate,
  onClose,
}) => {
  const [inspectId, setInspectId] = useState<string>(activeIds[0] ?? providers[0].id);
  const inspected = providers.find((p) => p.id === inspectId) ?? providers[0];

  const patchInspected = (patch: Partial<ProviderConfig>) => {
    onUpdate(providers.map((p) => (p.id === inspected.id ? { ...p, ...patch } : p)));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border pb-border pb-panel shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b pb-border">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-indigo-400" />
            <div>
              <h2 className="text-sm font-semibold pb-text">Multi-Model Arena & Providers</h2>
              <p className="text-[11px] pb-muted">
                Check multiple models to benchmark them side-by-side in the same evaluation matrix ({activeIds.length}{' '}
                selected)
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

        <div className="grid grid-cols-1 md:grid-cols-12 min-h-[380px]">
          {/* Provider Checklist */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r pb-border p-3 space-y-1.5 pb-surface">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider pb-muted flex items-center gap-1.5">
              <Layers className="w-3 h-3" />
              Active Arena Models
            </div>
            {providers.map((p) => {
              const isSelected = activeIds.includes(p.id);
              const isInspected = p.id === inspected.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setInspectId(p.id)}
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
                    title={isSelected ? 'Remove from arena' : 'Include in arena'}
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'pb-border pb-panel'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{p.name}</div>
                    <div className="text-[10px] font-mono pb-muted truncate">{p.model}</div>
                  </div>
                  {p.kind === 'simulator' && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/15 text-emerald-400">
                      FREE
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Active Provider Form */}
          <div className="md:col-span-7 p-5 space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-200">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              <span>
                <strong>Local-First Privacy:</strong> Keys are saved exclusively in browser{' '}
                <code>localStorage</code> and sent directly to the model provider endpoint.
              </span>
            </div>

            {inspected.kind === 'openai' && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="pb-muted mr-1">Quick preset:</span>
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
              <div>
                <label className="block pb-muted mb-1">Display Name</label>
                <input
                  type="text"
                  value={inspected.name}
                  onChange={(e) => patchInspected({ name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block pb-muted mb-1">Model Identifier</label>
                <input
                  type="text"
                  value={inspected.model}
                  onChange={(e) => patchInspected({ model: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              {inspected.kind !== 'simulator' && (
                <div>
                  <label className="block pb-muted mb-1">Base URL</label>
                  <input
                    type="text"
                    value={inspected.baseUrl ?? ''}
                    onChange={(e) => patchInspected({ baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {inspected.kind !== 'simulator' && inspected.kind !== 'ollama' && (
                <div>
                  <label className="block pb-muted mb-1">API Key</label>
                  <input
                    type="password"
                    value={inspected.apiKey ?? ''}
                    onChange={(e) => patchInspected({ apiKey: e.target.value })}
                    placeholder="sk-... / AIza..."
                    className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block pb-muted mb-1">Default Temperature</label>
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={inspected.temperature}
                    onChange={(e) => patchInspected({ temperature: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
                <div>
                  <label className="block pb-muted mb-1">Max Output Tokens</label>
                  <input
                    type="number"
                    min="64"
                    max="8192"
                    step="64"
                    value={inspected.maxTokens}
                    onChange={(e) => patchInspected({ maxTokens: parseInt(e.target.value, 10) || 512 })}
                    className="w-full px-3 py-2 rounded-lg pb-code border pb-border pb-text font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
              >
                Save & Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
