import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileDown,
  Plus,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { BriefVersionHistory } from '../components/brief/BriefVersionHistory';
import { RiskAndDependencyTracker } from '../components/brief/RiskAndDependencyTracker';
import { ScopeChangeTracker } from '../components/brief/ScopeChangeTracker';
import { ScopeDriftDetector } from '../components/brief/ScopeDriftDetector';
import { ScopeRegister } from '../components/brief/ScopeRegister';
import { CopyButton } from '../components/ui/CopyButton';
import { EvidenceClassificationBadge, StatusBadge } from '../components/ui/StatusBadge';
import {
  BackendUnavailableError,
  generateBrief,
  generateBriefLocalDemo,
} from '../services/api';
import {
  buildExportableBriefMarkdown,
  downloadProjectBriefPdf,
  resolveStructuredBrief,
} from '../services/pdfExport';
import { buildBriefFromAnalysis } from '../services/demoAnalyzer';
import {
  DeliverableStatus,
  PageId,
  ProjectBrief,
  ReplyEvaluationOutcome,
  ReplyIssueType,
  ScopeAnalysis,
} from '../types/parallax';
import { BriefVersionRecord, loadBriefVersions, hasUnsavedBriefChanges } from '../utils/briefVersionHistory';
import { loadScopeChangeRequests, ScopeChangeRequest } from '../utils/scopeChangeRequests';
import { loadScopeRegister, OutOfScopeItem } from '../utils/scopeRegister';

const OUTCOME_LABELS: Record<ReplyEvaluationOutcome, string> = {
  answered: 'Answered',
  partially_answered: 'Partially Answered',
  unanswered: 'Unanswered',
  unclear: 'Unclear',
};

const ISSUE_LABELS: Record<ReplyIssueType, string> = {
  incomplete: 'Incomplete',
  vague: 'Vague',
  irrelevant: 'Irrelevant',
  contradictory: 'Contradictory',
};

const STATUS_BADGE_CLASSES: Record<DeliverableStatus, string> = {
  Pending: 'border-[#E5E2D9] bg-[#F7F5EF] text-[#777A73]',
  'In Progress': 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  Completed: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
};

interface ProjectBriefPageProps {
  analysis: ScopeAnalysis;
  onUpdateBrief: (
    brief: ProjectBrief,
    updatedScopeValidation?: ScopeAnalysis['scopeValidation']
  ) => void;
  onRestoreAnalysis?: (restoredAnalysis: ScopeAnalysis, restoredLabel: string) => void;
  onNavigate: (page: PageId, focusRequirementId?: string, focusQuestionId?: string) => void;
}

export function ProjectBriefPage({
  analysis,
  onUpdateBrief,
  onRestoreAnalysis,
  onNavigate,
}: ProjectBriefPageProps) {
  const [newDeliverable, setNewDeliverable] = useState('');
  const [newAssumption, setNewAssumption] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [overviewDirty, setOverviewDirty] = useState(false);
  const [includeChecklistInPdf, setIncludeChecklistInPdf] = useState(true);
  const [showExportStructure, setShowExportStructure] = useState(false);
  const [briefVersionLabel, setBriefVersionLabel] = useState<string>(() => {
    const initialVersions = loadBriefVersions(analysis.id);
    if (initialVersions.length === 0) return 'Working Draft';
    return hasUnsavedBriefChanges(analysis, initialVersions)
      ? `Working Draft (based on v${initialVersions[0].versionNumber})`
      : `v${initialVersions[0].versionNumber}`;
  });
  const [changeRequests, setChangeRequests] = useState<ScopeChangeRequest[]>(() =>
    loadScopeChangeRequests(analysis.id)
  );
  const [outOfScopeItems, setOutOfScopeItems] = useState<OutOfScopeItem[]>(() =>
    loadScopeRegister(analysis.id).outOfScope
  );

  useEffect(() => {
    setOverviewDirty(false);
    setSyncError(null);
    setSyncNotice(null);
    setBackendUnavailable(false);
    setChangeRequests(loadScopeChangeRequests(analysis.id));
    setOutOfScopeItems(loadScopeRegister(analysis.id).outOfScope);
  }, [analysis.id]);

  const handleVersionsChange = useCallback(
    (versions: BriefVersionRecord[], unsaved: boolean) => {
      if (versions.length === 0) {
        setBriefVersionLabel('Working Draft');
      } else if (unsaved) {
        setBriefVersionLabel(`Working Draft (based on v${versions[0].versionNumber})`);
      } else {
        setBriefVersionLabel(`v${versions[0].versionNumber}`);
      }
    },
    []
  );

  const confirmedRequirements = useMemo(
    () => analysis.requirements.filter((r) => r.status === 'Confirmed'),
    [analysis.requirements]
  );

  const toBeConfirmed = useMemo(
    () => analysis.requirements.filter((r) => r.status !== 'Confirmed'),
    [analysis.requirements]
  );

  const openQuestions = useMemo(
    () =>
      analysis.clarifications.filter(
        (q) => q.status !== 'Deferred' && q.status !== 'Answered'
      ),
    [analysis.clarifications]
  );

  const unverifiedInferences = useMemo(() => {
    if (!analysis.scopeValidation?.unsupported_assumptions) return [];
    return analysis.scopeValidation.unsupported_assumptions.filter(
      (u) =>
        u.slot_id !== 'working_assumption' &&
        (u.id.startsWith('unsup-cand-') || u.id.startsWith('unsup-rej-') || u.available_evidence !== null)
    );
  }, [analysis.scopeValidation]);

  const structuredBrief = useMemo(() => resolveStructuredBrief(analysis), [analysis]);

  const getDeliverableStatus = (d: ScopeAnalysis['brief']['deliverables'][number]): DeliverableStatus => {
    if (d.completed || d.status === 'Completed') return 'Completed';
    if (d.status === 'In Progress') return 'In Progress';
    return 'Pending';
  };

  const completedDeliverables = analysis.brief.deliverables.filter(
    (d) => getDeliverableStatus(d) === 'Completed'
  ).length;
  const inProgressDeliverables = analysis.brief.deliverables.filter(
    (d) => getDeliverableStatus(d) === 'In Progress'
  ).length;
  const pendingDeliverables =
    analysis.brief.deliverables.length - completedDeliverables - inProgressDeliverables;

  const handleOverviewChange = (value: string) => {
    setOverviewDirty(true);
    onUpdateBrief({
      ...analysis.brief,
      overview: value,
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleToggleDeliverable = (id: string) => {
    onUpdateBrief({
      ...analysis.brief,
      deliverables: analysis.brief.deliverables.map((d) => {
        if (d.id !== id) return d;
        const nextCompleted = !d.completed;
        return {
          ...d,
          completed: nextCompleted,
          status: nextCompleted ? 'Completed' : 'Pending',
        };
      }),
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleDeliverableStatusChange = (id: string, status: DeliverableStatus) => {
    onUpdateBrief({
      ...analysis.brief,
      deliverables: analysis.brief.deliverables.map((d) =>
        d.id === id
          ? {
              ...d,
              status,
              completed: status === 'Completed',
            }
          : d
      ),
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleEditDeliverableText = (id: string, text: string) => {
    onUpdateBrief({
      ...analysis.brief,
      deliverables: analysis.brief.deliverables.map((d) => (d.id === id ? { ...d, text } : d)),
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleRemoveDeliverable = (id: string) => {
    onUpdateBrief({
      ...analysis.brief,
      deliverables: analysis.brief.deliverables.filter((d) => d.id !== id),
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleAddDeliverable = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newDeliverable.trim();
    if (!trimmed) return;
    onUpdateBrief({
      ...analysis.brief,
      deliverables: [
        ...analysis.brief.deliverables,
        {
          id: `del-custom-${Date.now()}`,
          text: trimmed,
          completed: false,
          name: trimmed,
          description: trimmed,
          relatedRequirement: 'Custom Confirmed Deliverable',
          status: 'Pending',
        },
      ],
      lastUpdated: new Date().toISOString(),
    });
    setNewDeliverable('');
  };

  const handleEditAssumption = (idx: number, value: string) => {
    const next = [...analysis.brief.workingAssumptions];
    next[idx] = value;
    onUpdateBrief({
      ...analysis.brief,
      workingAssumptions: next,
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleRemoveAssumption = (idx: number) => {
    onUpdateBrief({
      ...analysis.brief,
      workingAssumptions: analysis.brief.workingAssumptions.filter((_, i) => i !== idx),
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleAddAssumption = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newAssumption.trim();
    if (!trimmed) return;
    onUpdateBrief({
      ...analysis.brief,
      workingAssumptions: [...analysis.brief.workingAssumptions, trimmed],
      lastUpdated: new Date().toISOString(),
    });
    setNewAssumption('');
  };

  const mergeDeliverableProgress = (nextBrief: ProjectBrief): ProjectBrief => {
    const byId = new Map(analysis.brief.deliverables.map((d) => [d.id, d]));
    const byReqId = new Map(
      analysis.brief.deliverables
        .filter((d) => d.linkedRequirementId)
        .map((d) => [d.linkedRequirementId!, d])
    );

    return {
      ...nextBrief,
      deliverables: nextBrief.deliverables.map((d) => {
        const prev =
          byId.get(d.id) || (d.linkedRequirementId ? byReqId.get(d.linkedRequirementId) : undefined);
        if (!prev) return d;
        const prevStatus = getDeliverableStatus(prev);
        const completed = d.completed || prevStatus === 'Completed';
        return {
          ...d,
          completed,
          status: completed ? 'Completed' : prevStatus,
        };
      }),
    };
  };

  const handleRegenerateFromVerified = async () => {
    setIsSyncing(true);
    setSyncError(null);
    setBackendUnavailable(false);
    setSyncNotice(null);
    try {
      const response = await generateBrief({
        analysis,
        editedOverview: overviewDirty ? analysis.brief.overview : undefined,
        editedDeliverables: analysis.brief.deliverables,
        editedWorkingAssumptions: analysis.brief.workingAssumptions,
      });
      onUpdateBrief(mergeDeliverableProgress(response.brief), response.scope_validation);
      setSyncNotice('Project brief and deliverables checklist synced from verified backend evidence.');
    } catch (err) {
      if (err instanceof BackendUnavailableError) {
        setBackendUnavailable(true);
      }
      setSyncError(
        err instanceof Error ? err.message : 'Unable to sync brief from backend right now.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLocalDemoSync = async () => {
    setIsSyncing(true);
    setSyncError(null);
    setBackendUnavailable(false);
    setSyncNotice(null);
    try {
      const response = await generateBriefLocalDemo({ analysis });
      onUpdateBrief(mergeDeliverableProgress(response.brief));
      setSyncNotice('Project brief refreshed using Offline Demo Mode builder.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDownloadPdf = () => {
    setSyncError(null);
    setIsExportingPdf(true);
    try {
      const filename = downloadProjectBriefPdf(analysis, {
        includeChecklist: includeChecklistInPdf,
        briefVersionLabel,
        scopeChangeRequests: changeRequests,
        scopeRegister: loadScopeRegister(analysis.id),
      });
      setSyncNotice(`Downloaded PDF brief (${briefVersionLabel}): ${filename}`);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to generate PDF export right now.'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const markdownBrief = useMemo(
    () =>
      buildExportableBriefMarkdown(analysis, includeChecklistInPdf, {
        briefVersionLabel,
        scopeChangeRequests: changeRequests,
        scopeRegister: loadScopeRegister(analysis.id),
      }),
    [analysis, includeChecklistInPdf, briefVersionLabel, changeRequests, outOfScopeItems]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#343B38]">
              Project Brief Generator
            </h1>
            <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#557665]">
              {briefVersionLabel}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-[#777A73]">
            Editable scope brief for <span className="font-medium text-[#343B38]">{analysis.title}</span>.
            Only verified requirements appear in Confirmed Scope.
          </p>
        </div>

        <div
          data-demo-target="demo-pdf-export"
          className="flex flex-wrap items-center gap-2.5 shrink-0 rounded-lg"
        >
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-2 text-xs text-[#343B38] cursor-pointer min-h-[38px]">
            <input
              type="checkbox"
              checked={includeChecklistInPdf}
              onChange={(e) => setIncludeChecklistInPdf(e.target.checked)}
              className="accent-[#557665]"
            />
            <span>Include Checklist in PDF</span>
          </label>
          <button
            type="button"
            onClick={() => void handleRegenerateFromVerified()}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-white px-3.5 py-2 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF] transition-colors min-h-[38px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isSyncing ? 'Syncing...' : 'Sync from Evidence'}</span>
          </button>
          <CopyButton
            text={markdownBrief}
            label="Copy Brief (Markdown)"
            copiedLabel="Brief Copied"
            variant="secondary"
          />
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#466253] disabled:opacity-60 transition-colors min-h-[38px]"
          >
            <FileDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {syncNotice && (
        <div
          role="status"
          className="rounded-xl border border-[#B9D1C2] bg-[#DCE8DF] px-4 py-3 flex items-center gap-2 text-xs font-medium text-[#343B38]"
        >
          <CheckCircle2 className="h-4 w-4 text-[#557665] shrink-0" aria-hidden="true" />
          <span>{syncNotice}</span>
        </div>
      )}

      {syncError && (
        <div
          role="alert"
          className="rounded-xl border border-[#E6C3B8] bg-[#F9ECE8] px-4 py-3 space-y-2 text-xs text-[#9B4E38]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#C9826B]" aria-hidden="true" />
            <span>{syncError}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              onClick={() => void handleRegenerateFromVerified()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1 rounded-lg border border-[#C9826B] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry Backend Sync</span>
            </button>
            {backendUnavailable && (
              <button
                type="button"
                onClick={() => void handleLocalDemoSync()}
                disabled={isSyncing}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8]"
              >
                <span>Sync in Offline Demo Mode</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1. Project Overview */}
      <section className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[#343B38]">
            01. Project Overview
          </h2>
          <span className="text-xs text-[#777A73]">Editable</span>
        </div>
        <textarea
          rows={3}
          value={analysis.brief.overview}
          onChange={(e) => handleOverviewChange(e.target.value)}
          aria-label="Project Overview"
          className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 p-3.5 text-sm leading-relaxed text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
        />
      </section>

      {/* 2. Confirmed Requirements (Strictly Confirmed Only) */}
      <section
        data-demo-target="demo-project-brief-scope"
        className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              02. Confirmed Requirements
            </h2>
            <p className="text-xs text-[#777A73] mt-0.5">
              Populated strictly from requirements backed by verified client evidence.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#557665]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {confirmedRequirements.length} Confirmed
              </span>
            </span>
            <button
              type="button"
              onClick={() => setShowExportStructure((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors"
            >
              <span>{showExportStructure ? 'Hide Structured Export Sections' : 'Preview Export Sections'}</span>
              {showExportStructure ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {confirmedRequirements.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/50 p-5 text-xs text-[#777A73]">
            No requirements are confirmed yet. Resolve open items with verified client replies before
            moving them into confirmed scope.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2D9] border border-[#E5E2D9] rounded-lg overflow-hidden">
            {confirmedRequirements.map((req) => (
              <div key={req.id} className="p-3.5 sm:px-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between bg-[#F7F5EF]/25">
                <div className="flex flex-wrap items-center gap-2">
                  <Check className="h-4 w-4 text-[#557665] shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium text-[#343B38]">{req.name}</span>
                  <EvidenceClassificationBadge classification="CONFIRMED" compact />
                </div>
                <span className="font-mono text-xs text-[#777A73]">
                  Evidence: &ldquo;{req.evidence}&rdquo;
                </span>
              </div>
            ))}
          </div>
        )}

        {showExportStructure && (
          <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E2D9] pb-2">
              <span className="font-semibold text-[#343B38]">
                Exportable Structured Brief Sections (Evidence-Derived Only)
              </span>
              <span className="font-mono text-[11px] text-[#557665]">
                {structuredBrief.scope_ready_for_lock ? 'Ready for Scope Lock' : 'Clarification Pending'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <p className="font-semibold text-[#343B38]">Functional & Feature Scope</p>
                {structuredBrief.functional_requirements.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1 text-[#343B38]">
                    {structuredBrief.functional_requirements.map((item) => (
                      <li key={item.slot_id}>
                        <span className="font-medium">{item.requirement_name}</span>{' '}
                        <span className="text-[#777A73]">({item.evidence})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[#777A73]">No functional requirements confirmed yet.</p>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="font-semibold text-[#343B38]">Non-Functional & Technical Scope</p>
                {structuredBrief.non_functional_requirements.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-1 text-[#343B38]">
                    {structuredBrief.non_functional_requirements.map((item) => (
                      <li key={item.slot_id}>
                        <span className="font-medium">{item.requirement_name}</span>{' '}
                        <span className="text-[#777A73]">({item.evidence})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[#777A73]">No non-functional requirements confirmed yet.</p>
                )}
              </div>

              {structuredBrief.technology_requirements.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-[#343B38]">Technology Requirements</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#343B38]">
                    {structuredBrief.technology_requirements.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}

              {structuredBrief.client_responsibilities.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-[#343B38]">Client Responsibilities</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#343B38]">
                    {structuredBrief.client_responsibilities.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {structuredBrief.conflicting_requirements.length > 0 && (
              <div className="rounded border border-[#E6C3B8] bg-[#F9ECE8] p-2.5 text-[#9B4E38]">
                <p className="font-semibold">Conflicting Requirements Excluded from Deliverables:</p>
                <ul className="list-disc pl-4 mt-1 space-y-0.5">
                  {structuredBrief.conflicting_requirements.map((c) => (
                    <li key={c.slot_id}>
                      {c.requirement_name}: &ldquo;{c.evidence_a}&rdquo; vs &ldquo;{c.evidence_b}&rdquo;
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {structuredBrief.important_notes.length > 0 && (
              <div className="border-t border-[#E5E2D9] pt-2 text-[#777A73]">
                {structuredBrief.important_notes.map((note, idx) => (
                  <p key={idx}>&bull; {note}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Deliverables Checklist */}
      <section
        data-demo-target="demo-deliverables-checklist"
        className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              03. Deliverables Checklist
            </h2>
            <p className="text-xs text-[#777A73] mt-0.5">
              Generated strictly from confirmed scope requirements. Progress saves automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#777A73]">
            <span>{completedDeliverables} Completed</span>
            <span>&middot;</span>
            <span>{inProgressDeliverables} In Progress</span>
            <span>&middot;</span>
            <span>{pendingDeliverables} Pending</span>
            <span className="text-[#557665] font-semibold">
              ({completedDeliverables} / {analysis.brief.deliverables.length})
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {analysis.brief.deliverables.map((item) => {
            const status = getDeliverableStatus(item);
            return (
              <div
                key={item.id}
                className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2.5 space-y-1.5"
              >
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleToggleDeliverable(item.id)}
                    className="text-[#557665] shrink-0 p-1"
                    aria-label={item.completed ? 'Uncheck deliverable' : 'Check deliverable'}
                  >
                    {item.completed ? (
                      <CheckSquare className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Square className="h-4 w-4 text-[#777A73]" aria-hidden="true" />
                    )}
                  </button>
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) => handleEditDeliverableText(item.id, e.target.value)}
                    aria-label="Deliverable text"
                    className={`flex-1 min-w-0 bg-transparent text-sm focus:outline-none ${
                      status === 'Completed' ? 'line-through text-[#777A73]' : 'text-[#343B38]'
                    }`}
                  />
                  <select
                    value={status}
                    onChange={(e) =>
                      handleDeliverableStatusChange(item.id, e.target.value as DeliverableStatus)
                    }
                    aria-label={`Status for ${item.name || item.text}`}
                    className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${STATUS_BADGE_CLASSES[status]}`}
                  >
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleRemoveDeliverable(item.id)}
                    className="text-[#777A73] hover:text-[#9B4E38] p-1 shrink-0"
                    aria-label="Remove deliverable"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {(item.relatedRequirement || item.description) && (
                  <div className="pl-8 flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between text-[11px] text-[#777A73]">
                    <span className="truncate">{item.description || item.text}</span>
                    {item.relatedRequirement && (
                      <span className="shrink-0 font-mono text-[#557665]">
                        Req: {item.relatedRequirement}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <form onSubmit={handleAddDeliverable} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={newDeliverable}
            onChange={(e) => setNewDeliverable(e.target.value)}
            placeholder="Add deliverable tied to confirmed scope..."
            className="flex-1 min-w-0 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2 text-sm text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-white px-4 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors min-h-[38px] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Deliverable</span>
          </button>
        </form>
      </section>

      {/* 4. Open Questions & 5. Working Assumptions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 4. Open Questions */}
        <section className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              04. Open Questions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('clarification')}
              className="text-xs font-medium text-[#557665] hover:underline"
            >
              Manage Questions
            </button>
          </div>

          {openQuestions.length === 0 ? (
            <p className="text-xs text-[#777A73]">No pending or asked clarification questions.</p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {openQuestions.map((q) => (
                <li
                  key={q.id}
                  className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/50 p-3 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[#777A73]">
                    <span className="font-medium text-[#343B38]">{q.requirementName}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {q.evaluationOutcome && (
                        <span className="rounded border border-[#E4CEB4] bg-[#F7EFE4] px-1.5 py-0.5 text-[11px] font-medium text-[#8C5A2B]">
                          {OUTCOME_LABELS[q.evaluationOutcome]}
                        </span>
                      )}
                      {q.evaluationIssues?.map((issue) => (
                        <span
                          key={issue}
                          className="rounded border border-[#E6C3B8] bg-[#F9ECE8] px-1.5 py-0.5 text-[11px] font-medium text-[#9B4E38]"
                        >
                          {ISSUE_LABELS[issue]}
                        </span>
                      ))}
                      <span>{q.status}</span>
                    </div>
                  </div>
                  <p className="text-[#343B38] leading-relaxed">{q.question}</p>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigate('reply', q.requirementId, q.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#557665] hover:underline"
                    >
                      <span>Evaluate Reply</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 5. Working Assumptions */}
        <section className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              05. Working Assumptions
            </h2>
            <p className="text-xs text-[#777A73] mt-0.5">
              Kept strictly separate from confirmed requirements until verified by the client.
            </p>
          </div>

          <div className="space-y-2">
            {analysis.brief.workingAssumptions.map((assumption, idx) => (
              <div
                key={`assumption-${idx}`}
                className="flex items-start gap-2 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2"
              >
                <input
                  type="text"
                  value={assumption}
                  onChange={(e) => handleEditAssumption(idx, e.target.value)}
                  aria-label={`Working assumption ${idx + 1}`}
                  className="flex-1 min-w-0 bg-transparent text-xs leading-relaxed text-[#343B38] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveAssumption(idx)}
                  className="text-[#777A73] hover:text-[#9B4E38] p-0.5 shrink-0"
                  aria-label="Remove assumption"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddAssumption} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newAssumption}
              onChange={(e) => setNewAssumption(e.target.value)}
              placeholder="Add working assumption..."
              className="flex-1 min-w-0 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2 text-xs text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </form>

          {unverifiedInferences.length > 0 && (
            <div className="pt-2 border-t border-[#E5E2D9] space-y-1.5">
              <p className="text-[11px] font-semibold text-[#8C5A2B]">
                Unsupported Inferences Flagged (Excluded from Confirmed Scope)
              </p>
              <ul className="space-y-1 text-xs">
                {unverifiedInferences.map((inf) => (
                  <li
                    key={inf.id}
                    className="rounded border border-[#E4CEB4] bg-[#F7EFE4]/60 px-2.5 py-1.5 text-[#343B38]"
                  >
                    <span className="font-medium">{inf.inferred_requirement}</span>
                    <span className="text-[#777A73]"> — {inf.reason_unsupported}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* 6. To Be Confirmed */}
      <section className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              06. To Be Confirmed
            </h2>
            <p className="text-xs text-[#777A73] mt-0.5">
              Items currently marked Unclear or Missing that require client evidence before work
              begins.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#8C5A2B]">
            {toBeConfirmed.length} pending confirmation
          </span>
        </div>

        {toBeConfirmed.length === 0 ? (
          <div className="rounded-lg border border-[#B9D1C2] bg-[#E8EEE8]/60 p-4 text-xs text-[#365445]">
            All identified requirements have been confirmed with client evidence.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E2D9] border border-[#E5E2D9] rounded-lg overflow-hidden">
            {toBeConfirmed.map((req) => (
              <div
                key={req.id}
                className="p-3.5 sm:px-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[#343B38]">{req.name}</span>
                    <StatusBadge status={req.status} compact />
                    {req.evidenceClassification && (
                      <EvidenceClassificationBadge
                        classification={req.evidenceClassification}
                        compact
                      />
                    )}
                  </div>
                  <p className="text-xs text-[#777A73]">
                    {req.conflictDetails
                      ? `Conflicting statements: "${req.conflictDetails.evidence_a}" vs "${req.conflictDetails.evidence_b}"`
                      : req.evidence
                        ? `Current wording: "${req.evidence}"`
                        : 'No evidence provided yet'}
                  </p>
                  {req.missingInformation && (
                    <p className="text-xs text-[#8C5A2B]">{req.missingInformation}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('reply', req.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#DCE8DF] transition-colors self-start sm:self-auto whitespace-nowrap"
                >
                  <span>Resolve with Reply</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 7. Scope Change Request Tracker (Strictly Separate from Original Confirmed Scope) */}
      <ScopeChangeTracker
        analysisId={analysis.id}
        projectTitle={analysis.title}
        onRequestsChange={setChangeRequests}
      />

      {/* 8. In-Scope & Out-of-Scope Register */}
      <ScopeRegister
        analysis={analysis}
        changeRequests={changeRequests}
        onOutOfScopeChange={setOutOfScopeItems}
      />

      {/* 9 & 10. Project Risk & Dependency Tracker */}
      <RiskAndDependencyTracker analysis={analysis} outOfScopeItems={outOfScopeItems} />

      {/* 11. Evidence-Based Scope Drift Detector (On-Demand Comparison Only) */}
      <ScopeDriftDetector analysis={analysis} />

      {/* 12. Smart Brief Version History */}
      <BriefVersionHistory
        analysis={analysis}
        onRestoreVersion={(restored, label) => {
          const autoOverview = buildBriefFromAnalysis(
            restored.title,
            restored.rawRequest,
            restored.requirements,
            restored.clarifications,
            undefined,
            restored.clientName
          ).overview;
          if (onRestoreAnalysis) {
            onRestoreAnalysis(restored, label);
          } else {
            onUpdateBrief(restored.brief, restored.scopeValidation);
          }
          setOverviewDirty(restored.brief.overview.trim() !== autoOverview.trim());
          setSyncNotice(`Restored project brief to ${label}.`);
        }}
        onVersionsChange={handleVersionsChange}
      />
    </div>
  );
}
