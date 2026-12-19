import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Compass, X } from 'lucide-react';
import { t, type I18nKey } from '../i18n';
import type { Locale } from '../types';

export interface TourStepSpec {
  id: string;
  selector: string;
  titleKey: I18nKey;
  bodyKey: I18nKey;
  requiredTab?: 'matrix' | 'prompts' | 'dataset' | 'analytics';
}

export const TOUR_STEPS: TourStepSpec[] = [
  {
    id: 'suites',
    selector: '[data-tour="suites"]',
    titleKey: 'tour1Title',
    bodyKey: 'tour1Body',
    requiredTab: 'matrix',
  },
  {
    id: 'models',
    selector: '[data-tour="models"]',
    titleKey: 'tour2Title',
    bodyKey: 'tour2Body',
    requiredTab: 'matrix',
  },
  {
    id: 'matrix-toolbar',
    selector: '[data-tour="matrix-toolbar"]',
    titleKey: 'tour3Title',
    bodyKey: 'tour3Body',
    requiredTab: 'matrix',
  },
  {
    id: 'auto-opt',
    selector: '[data-tour="auto-opt"]',
    titleKey: 'tour4Title',
    bodyKey: 'tour4Body',
    requiredTab: 'matrix',
  },
  {
    id: 'analytics',
    selector: '[data-tour="tab-analytics"]',
    titleKey: 'tour5Title',
    bodyKey: 'tour5Body',
    requiredTab: 'analytics',
  },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface OnboardingTourProps {
  locale: Locale;
  open: boolean;
  onSwitchTab: (tab: 'matrix' | 'prompts' | 'dataset' | 'analytics') => void;
  onClose: () => void;
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({
  locale,
  open,
  onSwitchTab,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);

  const step = TOUR_STEPS[stepIdx];

  useEffect(() => {
    if (open) {
      setStepIdx(0);
    }
  }, [open]);

  const measure = useCallback(() => {
    if (!open || !step) return;
    const el = document.querySelector(step.selector);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setTargetRect(null);
      return;
    }
    const pad = 6;
    setTargetRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: r.width + pad * 2,
      height: r.height + pad * 2,
    });
  }, [open, step]);

  useEffect(() => {
    if (!open || !step) return;
    if (step.requiredTab) {
      onSwitchTab(step.requiredTab);
    }
    const timer = setTimeout(() => {
      const el = document.querySelector(step.selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
      measure();
    }, 60);

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step, onSwitchTab, measure]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (stepIdx < TOUR_STEPS.length - 1) setStepIdx((s) => s + 1);
        else {
          onSwitchTab('matrix');
          onClose();
        }
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        e.preventDefault();
        setStepIdx((s) => s - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIdx, onClose, onSwitchTab]);

  if (!open || !step) return null;

  const isLast = stepIdx === TOUR_STEPS.length - 1;

  // Smart popover positioning so it never clips off viewport edges
  const cardWidth = 360;
  const cardEstHeight = 225;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  let cardStyle: React.CSSProperties;
  if (!targetRect) {
    cardStyle = {
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: Math.min(cardWidth, vw - 24),
    };
  } else {
    const spaceBelow = vh - (targetRect.top + targetRect.height);
    const spaceRight = vw - (targetRect.left + targetRect.width);
    let top: number;
    let left: number;

    if (targetRect.width < 300 && spaceRight > cardWidth + 24 && targetRect.top < vh - cardEstHeight) {
      // Place cleanly to the right (great for left sidebar!)
      top = Math.max(16, Math.min(vh - cardEstHeight - 16, targetRect.top));
      left = targetRect.left + targetRect.width + 16;
    } else if (spaceBelow >= cardEstHeight + 20) {
      // Place below target
      top = targetRect.top + targetRect.height + 14;
      left = Math.max(16, Math.min(vw - cardWidth - 16, targetRect.left));
    } else {
      // Place above target
      top = Math.max(16, targetRect.top - cardEstHeight - 14);
      left = Math.max(16, Math.min(vw - cardWidth - 16, targetRect.left));
    }

    cardStyle = {
      top,
      left,
      width: Math.min(cardWidth, vw - 24),
    };
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, step.titleKey)}
      className="fixed inset-0 z-50 pointer-events-auto"
    >
      {/* Backdrop overlay: spotlight hole via giant box-shadow around target or plain dim backdrop */}
      {targetRect ? (
        <div
          onClick={onClose}
          className="fixed rounded-xl border-2 border-indigo-400 transition-all duration-200 pointer-events-none"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.62), 0 0 24px rgba(99, 102, 241, 0.55)',
          }}
        />
      ) : (
        <div onClick={onClose} className="fixed inset-0 bg-black/65 backdrop-blur-xs" />
      )}

      {/* Click-outside scrim layer */}
      <div onClick={onClose} className="fixed inset-0 bg-transparent" />

      {/* Floating Guide Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={cardStyle}
        className="fixed z-10 rounded-2xl border border-indigo-500/45 pb-panel shadow-2xl p-4 space-y-3 transition-all duration-200"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-indigo-400">
                {stepIdx + 1} {t(locale, 'tourStepOf')} {TOUR_STEPS.length}
              </div>
              <h3 className="text-sm font-bold pb-text leading-snug">{t(locale, step.titleKey)}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg pb-muted hover:text-indigo-400 cursor-pointer"
            title={t(locale, 'tourSkip')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs pb-text-soft leading-relaxed">{t(locale, step.bodyKey)}</p>

        {/* Step dots */}
        <div className="flex items-center gap-1.5 pt-0.5">
          {TOUR_STEPS.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStepIdx(idx)}
              aria-label={`Step ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === stepIdx ? 'w-6 bg-indigo-500' : 'w-1.5 pb-surface hover:bg-indigo-400/50'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between pt-2 border-t pb-border">
          <button
            type="button"
            onClick={onClose}
            className="text-xs pb-muted hover:text-indigo-400 cursor-pointer"
          >
            {t(locale, 'tourSkip')}
          </button>

          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((s) => s - 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border pb-border pb-surface text-xs pb-text-soft hover:border-indigo-500/40 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                {t(locale, 'tourPrev')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!isLast) {
                  setStepIdx((s) => s + 1);
                } else {
                  onSwitchTab('matrix');
                  onClose();
                }
              }}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm cursor-pointer"
            >
              {isLast ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  {t(locale, 'tourFinish')}
                </>
              ) : (
                <>
                  {t(locale, 'tourNext')}
                  <ArrowRight className="w-3 h-3" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
