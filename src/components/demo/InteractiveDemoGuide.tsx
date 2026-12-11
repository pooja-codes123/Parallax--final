import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { INTERACTIVE_DEMO_STEPS } from '../../data/interactiveDemo';
import { PageId } from '../../types/parallax';

interface InteractiveDemoGuideProps {
  stepIndex: number;
  completed: boolean;
  currentPage: PageId;
  onPrev: () => void;
  onNext: () => void;
  onJumpToStep: (index: number) => void;
  onSkip: () => void;
  onFinishExitToNewAnalysis: () => void;
  onFinishExitToWorkspace: () => void;
}

const HIGHLIGHT_CLASSES = [
  'ring-2',
  'ring-[#557665]',
  'ring-offset-2',
  'ring-offset-[#F7F5EF]',
  'transition-shadow',
];

export function InteractiveDemoGuide({
  stepIndex,
  completed,
  currentPage,
  onPrev,
  onNext,
  onJumpToStep,
  onSkip,
  onFinishExitToNewAnalysis,
  onFinishExitToWorkspace,
}: InteractiveDemoGuideProps) {
  const totalSteps = INTERACTIVE_DEMO_STEPS.length;
  const step = INTERACTIVE_DEMO_STEPS[stepIndex] || INTERACTIVE_DEMO_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;
  const onDifferentPage = !completed && currentPage !== step.page;

  useEffect(() => {
    if (completed || currentPage !== step.page) {
      return;
    }

    const timer = window.setTimeout(() => {
      const targetEl = document.querySelector<HTMLElement>(
        `[data-demo-target="${step.target}"]`
      );
      if (!targetEl) return;

      targetEl.classList.add(...HIGHLIGHT_CLASSES);
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);

    return () => {
      window.clearTimeout(timer);
      const highlighted = document.querySelectorAll<HTMLElement>('[data-demo-target]');
      highlighted.forEach((el) => el.classList.remove(...HIGHLIGHT_CLASSES));
    };
  }, [completed, currentPage, step.page, step.target]);

  if (completed) {
    return (
      <div
        role="region"
        aria-label="Interactive Demo Complete"
        className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6"
      >
        <div className="rounded-xl border border-[#B9D1C2] bg-[#DCE8DF]/80 p-4 sm:p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-[#557665]/30 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#365445]">
                DEMO DATA
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#365445]">
                <CheckCircle2 className="h-4 w-4 text-[#557665]" aria-hidden="true" />
                <span>Interactive Demo Complete (9 of 9 Steps)</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#343B38] leading-relaxed">
              You have toured PARALLAX from raw client inquiry and 4-way evidence verification
              through reply evaluation, confirmed brief generation, deliverables tracking, and PDF
              export. Your real workspace data remained untouched.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onFinishExitToWorkspace}
              className="inline-flex items-center justify-center rounded-lg border border-[#E5E2D9] bg-white px-3.5 py-2 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF] transition-colors min-h-[38px]"
            >
              Exit Demo
            </button>
            <button
              type="button"
              onClick={onFinishExitToNewAnalysis}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[38px]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Analyze a Real Request</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Interactive Demo Walkthrough"
      className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6"
    >
      <div className="rounded-xl border border-[#B9D1C2] bg-white shadow-xs overflow-hidden">
        {/* Progress hairline */}
        <div className="h-1 w-full bg-[#E8EEE8]" aria-hidden="true">
          <div
            className="h-full bg-[#557665] transition-all duration-300"
            style={{ width: `${((stepIndex + 1) / totalSteps) * 100}%` }}
          />
        </div>

        <div className="p-4 sm:px-5 sm:py-4 flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-[#557665]/30 bg-[#DCE8DF]/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#365445]">
                DEMO DATA
              </span>
              <span className="font-mono text-xs font-semibold text-[#557665] tabular-nums">
                Step {step.stepNumber} of {totalSteps}
              </span>
              <span className="text-[#E5E2D9]" aria-hidden="true">
                &middot;
              </span>
              <h2 className="font-display text-sm sm:text-base font-semibold text-[#343B38]">
                {step.title}
              </h2>
            </div>

            <p className="text-xs sm:text-sm text-[#343B38] leading-relaxed max-w-3xl">
              {step.description}
            </p>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#777A73]">
              <Sparkles className="h-3.5 w-3.5 text-[#557665] shrink-0" aria-hidden="true" />
              <span>{step.actionHint}</span>
              {onDifferentPage && (
                <button
                  type="button"
                  onClick={() => onJumpToStep(stepIndex)}
                  className="inline-flex items-center gap-1 font-medium text-[#557665] underline ml-1"
                >
                  <Compass className="h-3 w-3" aria-hidden="true" />
                  <span>Go to highlighted section</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={isFirst}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] disabled:opacity-45 disabled:pointer-events-none transition-colors min-h-[36px]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[36px]"
            >
              <span>{isLast ? 'Finish Demo' : 'Next'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs font-medium text-[#777A73] hover:text-[#343B38] hover:bg-[#F7F5EF] transition-colors min-h-[36px]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Skip Demo</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
