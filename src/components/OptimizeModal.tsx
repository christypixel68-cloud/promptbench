import React, { useEffect } from 'react';
import { Check, Sparkles, Wand2, X } from 'lucide-react';
import { t } from '../i18n';
import type { Locale, OptimizationSuggestion, PromptVariant } from '../types';
import { DiffView } from './DiffView';

interface OptimizeModalProps {
  locale: Locale;
  sourceVariant: PromptVariant;
  suggestion: OptimizationSuggestion;
  onAcceptAndRun: () => void;
  onClose: () => void;
}

export const OptimizeModal: React.FC<OptimizeModalProps> = ({
  locale,
  sourceVariant,
  suggestion,
  onAcceptAndRun,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, 'optModalTitle')}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-2xl border pb-border pb-panel shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b pb-border">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center">
              <Wand2 className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-semibold pb-text">
                {t(locale, 'optModalTitle')} ({suggestion.variantName})
              </h2>
              <p className="text-[11px] pb-muted">
                {t(locale, 'optModalSubPrefix')}（
                {suggestion.source === 'llm' ? t(locale, 'optSourceLlm') : t(locale, 'optSourceHeuristic')}）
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

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 space-y-1.5">
            <div className="text-xs font-semibold text-indigo-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              {t(locale, 'whatWasFixed')}
            </div>
            <ul className="list-disc pl-4 space-y-1 text-xs pb-text-soft">
              {suggestion.rationale.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          <DiffView
            locale={locale}
            leftTitle={sourceVariant.name}
            rightTitle={suggestion.variantName}
            leftText={sourceVariant.systemPrompt}
            rightText={suggestion.systemPrompt}
            mode="word"
          />
        </div>

        <div className="px-5 py-3.5 border-t pb-border pb-surface flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border pb-border pb-panel text-xs font-medium pb-text-soft hover:border-indigo-500/40 cursor-pointer"
          >
            {t(locale, 'cancelBtn')}
          </button>
          <button
            type="button"
            onClick={onAcceptAndRun}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white text-xs font-semibold shadow-sm cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {t(locale, 'acceptAndRunBtn')}
          </button>
        </div>
      </div>
    </div>
  );
};
