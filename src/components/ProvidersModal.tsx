import React from 'react';
import { Lock, Server, X } from 'lucide-react';
import type { ProviderConfig } from '../types';

interface ProvidersModalProps {
  providers: ProviderConfig[];
  selectedId: string;
  onSelect: (id: string) => void;
  onUpdate: (providers: ProviderConfig[]) => void;
  onClose: () => void;
}

export const ProvidersModal: React.FC<ProvidersModalProps> = ({
  providers,
  selectedId,
  onSelect,
  onUpdate,
  onClose,
}) => {
  const active = providers.find((p) => p.id === selectedId) ?? providers[0];

  const patchActive = (patch: Partial<ProviderConfig>) => {
    onUpdate(providers.map((p) => (p.id === active.id ? { ...p, ...patch } : p)));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Model Providers</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 min-h-[340px]">
          {/* Provider List */}
          <div className="border-r border-zinc-800 p-3 space-y-1.5 bg-zinc-900/40">
            {providers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition cursor-pointer ${
                  p.id === active.id
                    ? 'bg-indigo-500/15 border border-indigo-500/40 text-indigo-200 font-medium'
                    : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                }`}
              >
                <div>{p.name}</div>
                <div className="text-[10px] font-mono text-zinc-500 mt-0.5 truncate">{p.model}</div>
              </button>
            ))}
          </div>

          {/* Active Provider Form */}
          <div className="md:col-span-2 p-5 space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>
                <strong>Local-First Privacy:</strong> API keys are saved strictly in your browser{' '}
                <code>localStorage</code> and called directly from your machine—never proxied through any
                PromptBench server.
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Model Identifier</label>
                <input
                  type="text"
                  value={active.model}
                  onChange={(e) => patchActive({ model: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              {active.kind !== 'simulator' && (
                <div>
                  <label className="block text-zinc-400 mb-1">Base URL</label>
                  <input
                    type="text"
                    value={active.baseUrl ?? ''}
                    onChange={(e) => patchActive({ baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {active.kind !== 'simulator' && active.kind !== 'ollama' && (
                <div>
                  <label className="block text-zinc-400 mb-1">API Key</label>
                  <input
                    type="password"
                    value={active.apiKey ?? ''}
                    onChange={(e) => patchActive({ apiKey: e.target.value })}
                    placeholder="sk-... / AIza..."
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Default Temperature</label>
                  <input
                    type="number"
                    min="0"
                    max="2"
                    step="0.1"
                    value={active.temperature}
                    onChange={(e) => patchActive({ temperature: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Max Output Tokens</label>
                  <input
                    type="number"
                    min="64"
                    max="8192"
                    step="64"
                    value={active.maxTokens}
                    onChange={(e) => patchActive({ maxTokens: parseInt(e.target.value, 10) || 512 })}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono"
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
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
