import React, { useState } from 'react';
import { AlertTriangle, Eye, Play, ShieldCheck, X } from 'lucide-react';
import { t } from '../i18n';
import type { EvalSuite, Locale, ShareInspectReport } from '../types';

interface SharePreviewModalProps {
  locale: Locale;
  report: ShareInspectReport;
  onImportOnly: (suite: EvalSuite) => void;
  onImportAndRun: (suite: EvalSuite) => void;
  onDiscard: () => void;
}

export const SharePreviewModal: React.FC<SharePreviewModalProps> = ({
  locale,
  report,
  onImportOnly,
  onImportAndRun,
  onDiscard,
}) => {
  const [allowJs, setAllowJs] = useState(false);

  const buildFinalSuite = (): EvalSuite => ({
    ...report.suite,
    untrusted: true,
    allowDynamicJsEval: report.hasDynamicJsEval ? allowJs : false,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDiscard();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border pb-border pb-panel shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b pb-border">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
            <div>
              <h2 className="text-sm font-semibold pb-text">{t(locale, 'sharePreviewTitle')}</h2>
              <p className="text-xs pb-muted">{t(locale, 'sharePreviewSub')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDiscard}
            className="p-1.5 rounded-lg border pb-border pb-muted hover:text-indigo-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Suite Overview */}
          <div className="rounded-xl border pb-border pb-surface p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold pb-text">{report.suite.name}</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                {report.suite.category}
              </span>
            </div>
            <p className="pb-muted leading-relaxed">{report.suite.description}</p>
            <div className="grid grid-cols-3 gap-2 pt-2">
              <div className="rounded-lg pb-code border pb-border p-2.5">
                <div className="text-[10px] pb-muted">{t(locale, 'shareStatVariants')}</div>
                <div className="text-base font-bold font-mono pb-text mt-0.5">{report.variantCount}</div>
              </div>
              <div className="rounded-lg pb-code border pb-border p-2.5">
                <div className="text-[10px] pb-muted">{t(locale, 'shareStatCases')}</div>
                <div className="text-base font-bold font-mono pb-text mt-0.5">{report.testCaseCount}</div>
              </div>
              <div className="rounded-lg pb-code border pb-border p-2.5">
                <div className="text-[10px] pb-muted">{t(locale, 'shareStatRules')}</div>
                <div className="text-[11px] font-mono pb-text-soft mt-1 truncate">
                  {report.assertionTypes.join(', ') || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Dynamic JS Warning if present */}
          {report.hasDynamicJsEval && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-amber-500 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{t(locale, 'shareJsWarningTitle')}</span>
              </div>
              <p className="text-amber-500/90 leading-relaxed">{t(locale, 'shareJsWarningBody')}</p>
              <pre className="rounded-lg pb-code border border-amber-500/30 p-2.5 font-mono text-[11px] pb-text-soft whitespace-pre-wrap break-all max-h-28 overflow-y-auto">
                {report.jsExpressions.join('\n')}
              </pre>
              <label className="inline-flex items-center gap-2 pt-1 cursor-pointer pb-text font-medium">
                <input
                  type="checkbox"
                  checked={allowJs}
                  onChange={(e) => setAllowJs(e.target.checked)}
                  className="accent-amber-500 rounded cursor-pointer"
                />
                <span>{t(locale, 'shareAllowJsToggle')}</span>
              </label>
            </div>
          )}

          {/* Read-Only Variants & Cases Preview */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider pb-muted">
              {t(locale, 'shareReadOnlyPrompts')}
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {report.suite.variants.map((v) => (
                <div key={v.id} className="rounded-lg border pb-border pb-code p-2.5 space-y-1">
                  <div className="font-semibold pb-text">{v.name}</div>
                  <pre className="font-mono text-[11px] pb-muted whitespace-pre-wrap break-words line-clamp-3">
                    {v.systemPrompt}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t pb-border pb-surface flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onDiscard}
            className="px-3 py-1.5 rounded-lg border pb-border text-xs pb-muted hover:text-rose-400 cursor-pointer"
          >
            {t(locale, 'shareDiscardBtn')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onImportOnly(buildFinalSuite())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border pb-border pb-panel hover:border-indigo-500/50 text-xs font-medium pb-text cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-400" />
              {t(locale, 'shareImportOnlyBtn')}
            </button>
            <button
              type="button"
              onClick={() => onImportAndRun(buildFinalSuite())}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {t(locale, 'shareConfirmRunBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
