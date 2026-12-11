import {
  AlertTriangle,
  Check,
  CheckCircle2,
  GitCompareArrows,
  HelpCircle,
  PlusCircle,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ScopeAnalysis } from '../../types/parallax';
import {
  detectScopeDrift,
  DriftClassification,
  DriftReviewStatus,
  extractConfirmedScopeEntries,
  loadScopeDriftSnapshot,
  saveScopeDriftSnapshot,
  ScopeDriftItem,
  ScopeDriftSnapshot,
  summarizeScopeDrift,
} from '../../utils/scopeDriftDetector';

interface ScopeDriftDetectorProps {
  analysis: ScopeAnalysis;
}

type ClassificationFilter = 'All' | DriftClassification;

const CLASSIFICATION_BADGE_CLASSES: Record<DriftClassification, string> = {
  NEW: 'border-[#B9C8D9] bg-[#EEF3F8] text-[#2F4B66]',
  CHANGED: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  CONFLICTING: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
  UNCHANGED: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
  'NEEDS REVIEW': 'border-[#D5D1C7] bg-[#F7F5EF] text-[#5C5E58]',
};

const REVIEW_BADGE_CLASSES: Record<DriftReviewStatus, string> = {
  Pending: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  Accepted: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
  Rejected: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
};

function buildSampleFollowUpMessage(analysis: ScopeAnalysis): string {
  const confirmed = extractConfirmedScopeEntries(analysis);
  const parts: string[] = [];

  const hasPages = confirmed.some((c) => c.slotKey === 'page_count');
  const hasMobile = confirmed.some((c) => c.slotKey === 'mobile_responsiveness');
  const hasDeadline = confirmed.some((c) => c.slotKey === 'deadline');
  const hasHosting = confirmed.some((c) => c.slotKey === 'hosting_deployment');

  if (hasPages) {
    parts.push('Update the site from 5 pages to 8 pages with a dedicated Case Studies page.');
  } else {
    parts.push('We need 6 pages including Home, About, Services, Pricing, FAQ, and Contact.');
  }

  parts.push('Also add a client login portal and HubSpot CRM integration.');

  if (hasMobile) {
    parts.push('Actually make the launch desktop-only and skip mobile responsiveness.');
  } else {
    parts.push('Keep the layout mobile-friendly across phones and tablets.');
  }

  if (hasDeadline) {
    parts.push('Launch date remains within 4 weeks as confirmed.');
  } else if (hasHosting) {
    parts.push('Keep hosting on the previously confirmed platform.');
  }

  parts.push('Maybe make the hero feel more modern and sleek if possible.');
  return parts.join('\n');
}

function formatComparisonTime(iso: string | null): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ScopeDriftDetector({ analysis }: ScopeDriftDetectorProps) {
  const [snapshot, setSnapshot] = useState<ScopeDriftSnapshot>(() =>
    loadScopeDriftSnapshot(analysis.id)
  );
  const [messageInput, setMessageInput] = useState<string>(() =>
    loadScopeDriftSnapshot(analysis.id).lastMessage
  );
  const [filter, setFilter] = useState<ClassificationFilter>('All');
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadScopeDriftSnapshot(analysis.id);
    setSnapshot(loaded);
    setMessageInput(loaded.lastMessage);
    setFilter('All');
    setInputError(null);
  }, [analysis.id]);

  const confirmedEntries = useMemo(
    () => extractConfirmedScopeEntries(analysis),
    [analysis]
  );

  const summary = useMemo(() => summarizeScopeDrift(snapshot.items), [snapshot.items]);

  const filteredItems = useMemo(
    () =>
      filter === 'All'
        ? snapshot.items
        : snapshot.items.filter((item) => item.classification === filter),
    [snapshot.items, filter]
  );

  const persistSnapshot = (next: ScopeDriftSnapshot) => {
    setSnapshot(next);
    saveScopeDriftSnapshot(analysis.id, next);
  };

  const handleCompare = (e: FormEvent) => {
    e.preventDefault();
    setInputError(null);
    const trimmed = messageInput.trim();
    if (trimmed.length < 4) {
      setInputError('Please paste a new client message or follow-up note to compare.');
      return;
    }

    const detected = detectScopeDrift(analysis, trimmed);
    const nextSnapshot: ScopeDriftSnapshot = {
      lastMessage: messageInput,
      comparedAt: new Date().toISOString(),
      confirmedCountAtRun: confirmedEntries.length,
      items: detected,
    };
    setFilter('All');
    persistSnapshot(nextSnapshot);
  };

  const handleReviewStatusChange = (id: string, nextStatus: DriftReviewStatus) => {
    const now = new Date().toISOString();
    const nextItems: ScopeDriftItem[] = snapshot.items.map((item) =>
      item.id === id ? { ...item, reviewStatus: nextStatus, updatedAt: now } : item
    );
    persistSnapshot({
      ...snapshot,
      items: nextItems,
    });
  };

  const handleRemoveItem = (id: string) => {
    persistSnapshot({
      ...snapshot,
      items: snapshot.items.filter((item) => item.id !== id),
    });
  };

  const handleClear = () => {
    setInputError(null);
    setMessageInput('');
    setFilter('All');
    persistSnapshot({
      lastMessage: '',
      comparedAt: null,
      confirmedCountAtRun: 0,
      items: [],
    });
  };

  const handleLoadSample = () => {
    setInputError(null);
    setMessageInput(buildSampleFollowUpMessage(analysis));
  };

  const comparedLabel = formatComparisonTime(snapshot.comparedAt);

  return (
    <section
      aria-labelledby="scope-drift-detector-heading"
      className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="scope-drift-detector-heading"
              className="font-display text-base font-semibold text-[#343B38]"
            >
              11. Evidence-Based Scope Drift Detector
            </h2>
            <span className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-[#F7F5EF] px-2 py-0.5 text-[11px] font-medium text-[#777A73]">
              On-Demand Comparison Only
            </span>
          </div>
          <p className="text-xs text-[#777A73] mt-1">
            Compare a follow-up client message against the{' '}
            <span className="font-medium text-[#343B38]">
              {confirmedEntries.length} Confirmed Brief{' '}
              {confirmedEntries.length === 1 ? 'requirement' : 'requirements'}
            </span>
            . Runs only when clicked, never modifies the locked Confirmed Brief automatically, and
            never invents estimates or evidence.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors self-start whitespace-nowrap"
        >
          <PlusCircle className="h-3.5 w-3.5 text-[#557665]" aria-hidden="true" />
          <span>Load Sample Follow-Up</span>
        </button>
      </div>

      {/* Confirmed Baseline Notice */}
      {confirmedEntries.length === 0 && (
        <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/60 px-3.5 py-2.5 text-xs text-[#8C5A2B]">
          No requirements are currently confirmed in this brief. Any concrete additions detected
          in the follow-up message will be flagged as <strong>NEW</strong> and vague statements as{' '}
          <strong>NEEDS REVIEW</strong>.
        </div>
      )}

      {/* Input Form */}
      <form onSubmit={handleCompare} className="space-y-3">
        <div className="space-y-1.5">
          <label
            htmlFor="scope-drift-message-input"
            className="block text-xs font-medium text-[#343B38]"
          >
            New Client Message / Follow-Up Email
          </label>
          <textarea
            id="scope-drift-message-input"
            rows={4}
            value={messageInput}
            onChange={(e) => {
              setMessageInput(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="Paste a new client message (e.g., 'Expand from 5 pages to 8 pages, add a client portal, drop mobile support, keep launch within 4 weeks, and make the design feel more modern')..."
            className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 p-3 text-xs sm:text-sm leading-relaxed text-[#343B38] placeholder:text-[#777A73]/80 focus:border-[#557665] focus:bg-white focus:outline-none"
          />
          {inputError && <p className="text-xs text-[#9B4E38]">{inputError}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors"
            >
              <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Compare Against Confirmed Brief</span>
            </button>

            {(messageInput.trim().length > 0 || snapshot.items.length > 0) && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs font-medium text-[#777A73] hover:text-[#343B38] hover:bg-[#F7F5EF] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {comparedLabel && (
            <span className="font-mono text-[11px] text-[#777A73]">
              Last compared: {comparedLabel}
            </span>
          )}
        </div>
      </form>

      {/* Summary & Filters */}
      {snapshot.comparedAt && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/55 px-3 py-2">
              <p className="text-[11px] text-[#777A73]">Total Statements</p>
              <p className="font-mono text-base font-semibold text-[#343B38] tabular-nums">
                {summary.total}
              </p>
            </div>
            <div className="rounded-lg border border-[#B9C8D9] bg-[#EEF3F8]/60 px-3 py-2">
              <p className="text-[11px] text-[#2F4B66]">New</p>
              <p className="font-mono text-base font-semibold text-[#2F4B66] tabular-nums">
                {summary.newCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/60 px-3 py-2">
              <p className="text-[11px] text-[#8C5A2B]">Changed</p>
              <p className="font-mono text-base font-semibold text-[#8C5A2B] tabular-nums">
                {summary.changedCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8]/70 px-3 py-2">
              <p className="text-[11px] text-[#9B4E38]">Conflicting</p>
              <p className="font-mono text-base font-semibold text-[#9B4E38] tabular-nums">
                {summary.conflictingCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/55 px-3 py-2">
              <p className="text-[11px] text-[#365445]">Unchanged</p>
              <p className="font-mono text-base font-semibold text-[#365445] tabular-nums">
                {summary.unchangedCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#D5D1C7] bg-[#F7F5EF] px-3 py-2">
              <p className="text-[11px] text-[#5C5E58]">Needs Review</p>
              <p className="font-mono text-base font-semibold text-[#5C5E58] tabular-nums">
                {summary.needsReviewCount}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#E5E2D9] pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                ['All', 'NEW', 'CHANGED', 'CONFLICTING', 'UNCHANGED', 'NEEDS REVIEW'] as const
              ).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    filter === tab
                      ? 'border-[#557665] bg-[#DCE8DF] text-[#365445]'
                      : 'border-[#E5E2D9] bg-[#F7F5EF]/60 text-[#777A73] hover:text-[#343B38]'
                  }`}
                >
                  {tab === 'All' ? `All (${summary.total})` : tab}
                </button>
              ))}
            </div>

            <div className="font-mono text-[11px] text-[#777A73] tabular-nums">
              Review: {summary.pendingReview} Pending · {summary.acceptedReview} Accepted ·{' '}
              {summary.rejectedReview} Rejected
            </div>
          </div>
        </>
      )}

      {/* Results List */}
      {!snapshot.comparedAt ? (
        <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-xs text-[#777A73]">
          Paste a follow-up client message above and click{' '}
          <strong className="text-[#343B38]">Compare Against Confirmed Brief</strong> to detect new
          additions, modified requirements, contradictions, consistent clauses, and items needing
          manual review.
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-xs text-[#777A73]">
          {snapshot.items.length === 0
            ? 'No substantive scope statements were detected in that message.'
            : `No statements matched the "${filter}" filter.`}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/30 p-4 space-y-3"
            >
              {/* Top Bar: Classification + Original Requirement + Review Status */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${
                      CLASSIFICATION_BADGE_CLASSES[item.classification]
                    }`}
                  >
                    {item.classification === 'CONFLICTING' && (
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    )}
                    {item.classification === 'UNCHANGED' && (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    )}
                    {item.classification === 'NEEDS REVIEW' && (
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{item.classification}</span>
                  </span>

                  <span className="text-xs font-semibold text-[#343B38]">
                    Original Requirement: {item.originalRequirement}
                  </span>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span
                    className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${
                      REVIEW_BADGE_CLASSES[item.reviewStatus]
                    }`}
                  >
                    Review: {item.reviewStatus}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    className="rounded p-1 text-[#777A73] hover:bg-[#F9ECE8] hover:text-[#9B4E38] transition-colors"
                    aria-label="Remove drift entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Verbatim Evidence Quotations */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <div className="rounded-md border border-[#E5E2D9] bg-white px-3 py-2 space-y-1">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#777A73]">
                    Original Supporting Quotation
                  </p>
                  {item.originalQuote ? (
                    <p className="font-mono text-xs text-[#343B38] leading-relaxed">
                      &ldquo;{item.originalQuote}&rdquo;
                    </p>
                  ) : (
                    <p className="text-xs italic text-[#777A73]">
                      Not present in original confirmed brief
                    </p>
                  )}
                </div>

                <div className="rounded-md border border-[#E5E2D9] bg-white px-3 py-2 space-y-1">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#777A73]">
                    New Client Quotation
                  </p>
                  <p className="font-mono text-xs text-[#343B38] leading-relaxed">
                    &ldquo;{item.newQuote}&rdquo;
                  </p>
                </div>
              </div>

              {/* Classification Explanation */}
              <p className="text-xs text-[#343B38] leading-relaxed">
                <span className="font-semibold">Why classified as {item.classification}: </span>
                {item.explanation}
              </p>

              {/* Review Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E5E2D9]/80">
                <span className="text-[11px] text-[#777A73]">
                  Review decisions update this drift log only and do not overwrite Confirmed Brief
                  requirements.
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleReviewStatusChange(item.id, 'Accepted')}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      item.reviewStatus === 'Accepted'
                        ? 'border-[#557665] bg-[#DCE8DF] text-[#365445]'
                        : 'border-[#E5E2D9] bg-white text-[#343B38] hover:bg-[#DCE8DF]/60'
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewStatusChange(item.id, 'Rejected')}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      item.reviewStatus === 'Rejected'
                        ? 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]'
                        : 'border-[#E5E2D9] bg-white text-[#343B38] hover:bg-[#F9ECE8]/60'
                    }`}
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Reject</span>
                  </button>
                  {item.reviewStatus !== 'Pending' && (
                    <button
                      type="button"
                      onClick={() => handleReviewStatusChange(item.id, 'Pending')}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-[11px] font-medium text-[#777A73] hover:text-[#343B38] hover:bg-[#F7F5EF] transition-colors"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Pending</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Storage Disclosure */}
      <p className="text-[11px] text-[#777A73] border-t border-[#E5E2D9] pt-3">
        Disclosure: Locally saved drift comparison snapshots and review statuses are stored in this
        browser&apos;s localStorage only (for non-demo projects) and are not shared across devices
        or browsers.
      </p>
    </section>
  );
}
