import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { EvidenceClassificationBadge, StatusBadge } from '../components/ui/StatusBadge';
import {
  BackendUnavailableError,
  resolveRequirement,
  resolveRequirementLocalDemo,
} from '../services/api';
import {
  ClarificationQuestion,
  PageId,
  ReplyEvaluationOutcome,
  ReplyIssueType,
  ResolveResponse,
  ScopeAnalysis,
} from '../types/parallax';

const OUTCOME_META: Record<
  ReplyEvaluationOutcome,
  { label: string; badgeClass: string }
> = {
  answered: {
    label: 'Answered',
    badgeClass: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
  },
  partially_answered: {
    label: 'Partially Answered',
    badgeClass: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  },
  unanswered: {
    label: 'Unanswered',
    badgeClass: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
  },
  unclear: {
    label: 'Unclear',
    badgeClass: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  },
};

const ISSUE_LABELS: Record<ReplyIssueType, string> = {
  incomplete: 'Incomplete',
  vague: 'Vague',
  irrelevant: 'Irrelevant',
  contradictory: 'Contradictory',
};

interface ReplyResolutionPageProps {
  analysis: ScopeAnalysis;
  focusedRequirementId?: string | null;
  focusedQuestionId?: string | null;
  onApplyResolution: (
    requirementId: string,
    replyText: string,
    evaluation: ResolveResponse,
    questionId?: string
  ) => void;
  onNavigate: (page: PageId, focusRequirementId?: string, focusQuestionId?: string) => void;
}

function findMatchingQuestion(
  clarifications: ClarificationQuestion[],
  requirementId: string,
  preferredQuestionId?: string | null
): string {
  if (preferredQuestionId && clarifications.some((q) => q.id === preferredQuestionId)) {
    return preferredQuestionId;
  }
  const openMatch = clarifications.find(
    (q) =>
      q.requirementId === requirementId &&
      q.status !== 'Answered' &&
      q.status !== 'Deferred'
  );
  if (openMatch) return openMatch.id;
  return clarifications.find((q) => q.requirementId === requirementId)?.id || '';
}

export function ReplyResolutionPage({
  analysis,
  focusedRequirementId,
  focusedQuestionId,
  onApplyResolution,
  onNavigate,
}: ReplyResolutionPageProps) {
  const unresolved = analysis.requirements.filter((r) => r.status !== 'Confirmed');
  const focusedQuestion = focusedQuestionId
    ? analysis.clarifications.find((q) => q.id === focusedQuestionId)
    : undefined;

  const initialReqId = focusedQuestion
    ? focusedQuestion.requirementId
    : focusedRequirementId && analysis.requirements.some((r) => r.id === focusedRequirementId)
      ? focusedRequirementId
      : unresolved[0]?.id || analysis.requirements[0]?.id || '';

  const [selectedReqId, setSelectedReqId] = useState(initialReqId);
  const [selectedQuestionId, setSelectedQuestionId] = useState(() =>
    findMatchingQuestion(analysis.clarifications, initialReqId, focusedQuestionId)
  );
  const [replyText, setReplyText] = useState('');
  const [workingAssumption, setWorkingAssumption] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<ResolveResponse | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const prevAnalysisIdRef = useRef(analysis.id);

  useEffect(() => {
    const qFromFocus = focusedQuestionId
      ? analysis.clarifications.find((q) => q.id === focusedQuestionId)
      : undefined;

    if (prevAnalysisIdRef.current !== analysis.id) {
      prevAnalysisIdRef.current = analysis.id;
      const nextUnresolved = analysis.requirements.filter((r) => r.status !== 'Confirmed');
      const nextReqId = qFromFocus
        ? qFromFocus.requirementId
        : focusedRequirementId && analysis.requirements.some((r) => r.id === focusedRequirementId)
          ? focusedRequirementId
          : nextUnresolved[0]?.id || analysis.requirements[0]?.id || '';
      setSelectedReqId(nextReqId);
      setSelectedQuestionId(
        findMatchingQuestion(analysis.clarifications, nextReqId, focusedQuestionId)
      );
      setReplyText('');
      setWorkingAssumption('');
      setEvaluation(null);
      setAppliedBanner(null);
      setValidationError(null);
      setBackendUnavailable(false);
      return;
    }

    if (qFromFocus) {
      setSelectedReqId(qFromFocus.requirementId);
      setSelectedQuestionId(qFromFocus.id);
      setEvaluation(null);
      setAppliedBanner(null);
      setValidationError(null);
      setBackendUnavailable(false);
      return;
    }

    if (
      focusedRequirementId &&
      analysis.requirements.some((r) => r.id === focusedRequirementId)
    ) {
      setSelectedReqId(focusedRequirementId);
      setSelectedQuestionId(
        findMatchingQuestion(analysis.clarifications, focusedRequirementId, null)
      );
      setEvaluation(null);
      setAppliedBanner(null);
      setValidationError(null);
      setBackendUnavailable(false);
    }
  }, [analysis.id, focusedRequirementId, focusedQuestionId, analysis.requirements, analysis.clarifications]);

  // Keep selected question valid when clarifications update
  useEffect(() => {
    if (
      selectedQuestionId &&
      !analysis.clarifications.some((q) => q.id === selectedQuestionId)
    ) {
      setSelectedQuestionId(findMatchingQuestion(analysis.clarifications, selectedReqId, null));
    }
  }, [analysis.clarifications, selectedQuestionId, selectedReqId]);

  const selectedReq = analysis.requirements.find((r) => r.id === selectedReqId);
  const selectedQuestion = analysis.clarifications.find((q) => q.id === selectedQuestionId);

  const clarificationStats = useMemo(() => {
    const counts = {
      pending: 0,
      answered: 0,
      partiallyAnswered: 0,
      unanswered: 0,
      unclear: 0,
    };
    for (const q of analysis.clarifications) {
      if (q.status === 'Pending' || q.status === 'Asked') counts.pending += 1;
      if (q.evaluationOutcome === 'answered' || q.status === 'Answered') counts.answered += 1;
      if (q.evaluationOutcome === 'partially_answered') counts.partiallyAnswered += 1;
      if (q.evaluationOutcome === 'unanswered') counts.unanswered += 1;
      if (q.evaluationOutcome === 'unclear') counts.unclear += 1;
    }
    return counts;
  }, [analysis.clarifications]);

  const confirmedRequirements = useMemo(
    () => analysis.requirements.filter((r) => r.status === 'Confirmed'),
    [analysis.requirements]
  );

  const unresolvedRequirements = useMemo(
    () => analysis.requirements.filter((r) => r.status !== 'Confirmed'),
    [analysis.requirements]
  );

  const pendingQuestions = useMemo(
    () =>
      analysis.clarifications.filter(
        (q) => q.status !== 'Answered' && q.status !== 'Deferred'
      ),
    [analysis.clarifications]
  );

  const insertSampleReply = (kind: 'concrete' | 'vague' | 'partial' | 'offtopic') => {
    setValidationError(null);
    setBackendUnavailable(false);
    setEvaluation(null);
    setAppliedBanner(null);

    if (kind === 'vague') {
      setReplyText('We just need it to look modern and go live asap.');
      return;
    }

    if (kind === 'offtopic') {
      setReplyText('Thanks for sending this over! Let us know when you are free for coffee.');
      return;
    }

    const name = selectedReq?.name.toLowerCase() || '';
    if (kind === 'partial') {
      if (name.includes('content')) {
        setReplyText('Our internal team will handle the copywriting.');
      } else if (name.includes('page')) {
        setReplyText('We need at least 5 pages, though we are still deciding on the rest.');
      } else if (name.includes('deadline') || name.includes('timeline')) {
        setReplyText('We are aiming for sometime next month, depending on internal sign-off.');
      } else {
        setReplyText('We want something in that direction for Phase 1, still confirming final details.');
      }
      return;
    }

    if (name.includes('page')) {
      setReplyText('We need 5 pages: Home, About, Services, Case Studies, and Contact.');
    } else if (name.includes('deadline') || name.includes('timeline')) {
      setReplyText('Our target launch date is June 15, roughly 4 weeks from kickoff.');
    } else if (name.includes('design')) {
      setReplyText(
        'We already have our brand kit in Figma and want to match the layout density of stripe.com/docs.'
      );
    } else if (name.includes('content')) {
      setReplyText(
        'We will provide all written copy and product photography in Google Drive by May 25.'
      );
    } else {
      setReplyText(
        'Confirmed for Phase 1: hosted on Vercel with our existing domain and delivered within 4 weeks.'
      );
    }
  };

  const validateInputs = (): boolean => {
    setValidationError(null);
    setAppliedBanner(null);

    if (!selectedReq) {
      setValidationError('Please select a requirement to evaluate.');
      return false;
    }

    if (replyText.trim().length < 3 && workingAssumption.trim().length < 3) {
      setValidationError('Please paste a client reply (or enter a working assumption) to evaluate.');
      return false;
    }

    return true;
  };

  const isLocalIllustrativeDemo =
    analysis.sourceMode === 'demo-illustrative' && !analysis.backendSession;

  const buildResolvePayload = () => ({
    analysisId: analysis.id,
    requirementId: selectedReq!.id,
    replyText: replyText.trim(),
    workingAssumption: workingAssumption.trim() || undefined,
    questionId: selectedQuestion?.id,
    clarificationQuestion: selectedQuestion?.question,
    evaluationMode: 'interactive' as const,
  });

  const runBackendResolution = async () => {
    setBackendUnavailable(false);
    if (!validateInputs() || !selectedReq) return;

    setIsEvaluating(true);
    try {
      const payload = buildResolvePayload();
      const result = isLocalIllustrativeDemo
        ? await resolveRequirementLocalDemo(payload, analysis)
        : await resolveRequirement(payload, analysis);
      setEvaluation(result);
    } catch (err) {
      if (err instanceof BackendUnavailableError) {
        setBackendUnavailable(true);
      }
      setValidationError(
        err instanceof Error ? err.message : 'Unable to evaluate client reply.'
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const runLocalDemoResolution = async () => {
    if (!validateInputs() || !selectedReq) return;
    setBackendUnavailable(false);
    setValidationError(null);
    setIsEvaluating(true);
    try {
      const result = await resolveRequirementLocalDemo(buildResolvePayload(), analysis);
      setEvaluation(result);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unable to evaluate in demo mode.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleEvaluate = async (e: FormEvent) => {
    e.preventDefault();
    await runBackendResolution();
  };

  const handleConfirmApply = () => {
    if (!selectedReq || !evaluation) return;
    onApplyResolution(selectedReq.id, replyText.trim(), evaluation, selectedQuestion?.id);
    const outcome = evaluation.replyEvaluation?.evaluation_outcome;
    setAppliedBanner(
      evaluation.canConfirm
        ? `"${selectedReq.name}" updated to Confirmed with verified evidence and added to Confirmed Scope.`
        : outcome === 'partially_answered'
          ? `Reply logged as Partially Answered for "${selectedReq.name}". Clarification remains Pending until remaining details are confirmed.`
          : outcome === 'unanswered'
            ? `Reply logged as Unanswered for "${selectedReq.name}". Question remains Pending and scope is unchanged.`
            : `Reply logged for "${selectedReq.name}". Status remains ${evaluation.proposedStatus} and question stays Pending until concrete specifics are provided.`
    );
    setReplyText('');
    setWorkingAssumption('');
    setEvaluation(null);
  };

  const allHistory = useMemo(
    () =>
      analysis.requirements
        .flatMap((req) =>
          (req.resolutionHistory || []).map((rec) => ({
            ...rec,
            requirementName: req.name,
          }))
        )
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    [analysis.requirements]
  );

  const replyEval = evaluation?.replyEvaluation;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#343B38]">
            Client Reply Resolution
          </h1>
          <p className="mt-1.5 text-sm text-[#777A73]">
            Evaluate client replies against clarification questions via{' '}
            <code className="font-mono text-[#557665]">POST /api/v1/resolve</code>, detect gaps or
            contradictions, and update confirmed scope only when verified.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('brief')}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#E5E2D9] bg-white px-4 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors min-h-[38px] whitespace-nowrap shrink-0"
        >
          <span>View Project Brief</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Evidence Rule Banner */}
      <div className="rounded-xl border border-[#E5E2D9] bg-[#E8EEE8]/65 px-4 py-3 flex items-start gap-2.5 text-xs text-[#343B38]">
        <ShieldAlert className="h-4 w-4 text-[#557665] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-semibold">Evidence Gate:</span> Only verified, specific evidence
          from the client&apos;s reply that directly answers the clarification question can change a
          requirement to <strong>Confirmed</strong>. Incomplete, vague, irrelevant, or contradictory
          replies keep the question <strong>Pending</strong>.
        </p>
      </div>

      {/* Compact Clarification Evaluation Status Strip */}
      {analysis.clarifications.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2D9] bg-white px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-[#777A73]">
            <span className="font-semibold text-[#343B38]">Clarification Tracker:</span>
            <span>
              <strong className="font-mono text-[#343B38]">{clarificationStats.pending}</strong>{' '}
              Pending / Open
            </span>
            <span>&middot;</span>
            <span>
              <strong className="font-mono text-[#365445]">{clarificationStats.answered}</strong>{' '}
              Answered
            </span>
            {clarificationStats.partiallyAnswered > 0 && (
              <>
                <span>&middot;</span>
                <span>
                  <strong className="font-mono text-[#8C5A2B]">
                    {clarificationStats.partiallyAnswered}
                  </strong>{' '}
                  Partially Answered
                </span>
              </>
            )}
            {clarificationStats.unclear > 0 && (
              <>
                <span>&middot;</span>
                <span>
                  <strong className="font-mono text-[#8C5A2B]">{clarificationStats.unclear}</strong>{' '}
                  Unclear
                </span>
              </>
            )}
            {clarificationStats.unanswered > 0 && (
              <>
                <span>&middot;</span>
                <span>
                  <strong className="font-mono text-[#9B4E38]">
                    {clarificationStats.unanswered}
                  </strong>{' '}
                  Unanswered
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('clarification')}
            className="text-xs font-medium text-[#557665] hover:underline whitespace-nowrap"
          >
            Manage All Questions
          </button>
        </div>
      )}

      {appliedBanner && (
        <div
          role="status"
          className="rounded-xl border border-[#B9D1C2] bg-[#DCE8DF] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-[#343B38]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#557665] shrink-0" aria-hidden="true" />
            <span>{appliedBanner}</span>
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('brief')}
              className="text-[#557665] underline whitespace-nowrap"
            >
              View Project Brief
            </button>
            <button
              type="button"
              onClick={() => onNavigate('results')}
              className="text-[#557665] underline whitespace-nowrap"
            >
              View Updated Results
            </button>
          </div>
        </div>
      )}

      <div
        data-demo-target="demo-reply-evaluator"
        className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start rounded-xl"
      >
        {/* Left: Input Form */}
        <form
          onSubmit={handleEvaluate}
          className="lg:col-span-7 rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-5"
        >
          {/* Paired Clarification Question & Requirement Selectors */}
          <div className="grid grid-cols-1 gap-4">
            {analysis.clarifications.length > 0 && (
              <div>
                <label
                  htmlFor="resolve-question-select"
                  className="block text-xs font-medium text-[#343B38] mb-1.5"
                >
                  Select Clarification Question to Answer
                </label>
                <select
                  id="resolve-question-select"
                  value={selectedQuestionId}
                  onChange={(e) => {
                    const qId = e.target.value;
                    setSelectedQuestionId(qId);
                    const matchedQ = analysis.clarifications.find((q) => q.id === qId);
                    if (matchedQ) {
                      setSelectedReqId(matchedQ.requirementId);
                    }
                    setEvaluation(null);
                    setAppliedBanner(null);
                    setValidationError(null);
                    setBackendUnavailable(false);
                  }}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/50 px-3.5 py-2.5 text-sm text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                >
                  <option value="">General requirement reply (no specific question)</option>
                  {analysis.clarifications.map((q) => (
                    <option key={q.id} value={q.id}>
                      [{q.status}
                      {q.evaluationOutcome ? ` · ${OUTCOME_META[q.evaluationOutcome].label}` : ''}]
                      {' '}
                      {q.requirementName} — {q.question}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="resolve-req-select"
                className="block text-xs font-medium text-[#343B38] mb-1.5"
              >
                Select Related Requirement
              </label>
              <select
                id="resolve-req-select"
                value={selectedReqId}
                onChange={(e) => {
                  const reqId = e.target.value;
                  setSelectedReqId(reqId);
                  setSelectedQuestionId(
                    findMatchingQuestion(analysis.clarifications, reqId, null)
                  );
                  setEvaluation(null);
                  setAppliedBanner(null);
                  setValidationError(null);
                  setBackendUnavailable(false);
                }}
                className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/50 px-3.5 py-2.5 text-sm text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
              >
                {analysis.requirements.map((req) => (
                  <option key={req.id} value={req.id}>
                    {req.name} — [{req.status}]
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Selected Clarification Question Card */}
          {selectedQuestion && (
            <div className="rounded-lg border border-[#B9D1C2] bg-[#E8EEE8]/45 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#343B38]">
                  Clarification Question ({selectedQuestion.status})
                  {selectedQuestion.askedQuestions &&
                    selectedQuestion.askedQuestions.length > 1 && (
                      <span className="ml-2 font-mono text-[11px] font-normal text-[#557665]">
                        Turn {selectedQuestion.askedQuestions.length}
                      </span>
                    )}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedQuestion.evaluationOutcome && (
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        OUTCOME_META[selectedQuestion.evaluationOutcome].badgeClass
                      }`}
                    >
                      {OUTCOME_META[selectedQuestion.evaluationOutcome].label}
                    </span>
                  )}
                  {selectedQuestion.evaluationIssues?.map((issue) => (
                    <span
                      key={issue}
                      className="inline-flex items-center rounded-md border border-[#E6C3B8] bg-[#F9ECE8] px-2 py-0.5 text-[11px] font-medium text-[#9B4E38]"
                    >
                      {ISSUE_LABELS[issue]}
                    </span>
                  ))}
                </div>
              </div>
              <p className="text-sm font-medium text-[#343B38] leading-relaxed">
                {selectedQuestion.question}
              </p>
              <p className="text-[#777A73]">
                <span className="font-medium text-[#343B38]">Why this matters:</span>{' '}
                {selectedQuestion.whyItMatters}
              </p>
              {selectedQuestion.nextAction && selectedQuestion.status !== 'Answered' && (
                <p className="text-[#8C5A2B]">
                  <span className="font-medium">Next action: </span>
                  {selectedQuestion.nextAction}
                </p>
              )}
              {selectedQuestion.suggestedOptions.length > 0 && (
                <p className="text-[#777A73]">
                  <span className="font-medium text-[#343B38]">Expected options:</span>{' '}
                  {selectedQuestion.suggestedOptions.join(' · ')}
                </p>
              )}
            </div>
          )}

          {selectedReq && (
            <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#343B38]">Current Requirement State</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={selectedReq.status} compact />
                  {selectedReq.evidenceClassification && (
                    <EvidenceClassificationBadge
                      classification={selectedReq.evidenceClassification}
                      compact
                    />
                  )}
                </div>
              </div>
              <p className="text-[#777A73]">
                Current evidence:{' '}
                {selectedReq.evidence ? (
                  <span className="font-mono text-[#343B38]">
                    &ldquo;{selectedReq.evidence}&rdquo;
                  </span>
                ) : (
                  <span className="italic text-[#9B4E38]">No evidence</span>
                )}
              </p>
              {selectedReq.supportingContext && selectedReq.supportingContext.length > 0 ? (
                <p className="text-[#777A73]">
                  <span className="font-medium text-[#343B38]">Original client context: </span>
                  &ldquo;{selectedReq.supportingContext[0]}&rdquo;
                </p>
              ) : (
                analysis.rawRequest.trim() && (
                  <p className="text-[#777A73]">
                    <span className="font-medium text-[#343B38]">Original client request: </span>
                    &ldquo;
                    {analysis.rawRequest.trim().length > 180
                      ? `${analysis.rawRequest.trim().slice(0, 177)}...`
                      : analysis.rawRequest.trim()}
                    &rdquo;
                  </p>
                )
              )}
              {selectedReq.resolutionHistory && selectedReq.resolutionHistory.length > 0 && (
                <p className="text-[#777A73]">
                  <span className="font-medium text-[#343B38]">Previous client reply: </span>
                  &ldquo;{selectedReq.resolutionHistory[0].replyText}&rdquo;
                </p>
              )}
              {selectedReq.missingInformation && selectedReq.status !== 'Confirmed' && (
                <p className="text-[#8C5A2B]">
                  <span className="font-medium">Needs confirmation: </span>
                  {selectedReq.missingInformation}
                </p>
              )}
              {selectedReq.conflictDetails && (
                <div className="rounded border border-[#E6C3B8] bg-[#F9ECE8]/75 p-2.5 space-y-1.5">
                  <p className="font-semibold text-[#9B4E38]">Conflicting Statements to Resolve</p>
                  <p className="text-[#343B38]">
                    <span className="font-semibold text-[#777A73]">Statement A: </span>
                    {selectedReq.conflictDetails.statement_a}
                  </p>
                  <p className="text-[#343B38]">
                    <span className="font-semibold text-[#777A73]">Statement B: </span>
                    {selectedReq.conflictDetails.statement_b}
                  </p>
                </div>
              )}
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="client-reply-input" className="text-xs font-medium text-[#343B38]">
                Paste Client Reply
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => insertSampleReply('concrete')}
                  className="text-xs font-medium text-[#557665] hover:underline"
                >
                  Insert specific reply
                </button>
                <span className="text-[#E5E2D9]" aria-hidden="true">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => insertSampleReply('partial')}
                  className="text-xs font-medium text-[#8C5A2B] hover:underline"
                >
                  Test partial reply
                </button>
                <span className="text-[#E5E2D9]" aria-hidden="true">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => insertSampleReply('vague')}
                  className="text-xs font-medium text-[#8C5A2B] hover:underline"
                >
                  Test vague reply
                </button>
                <span className="text-[#E5E2D9]" aria-hidden="true">
                  |
                </span>
                <button
                  type="button"
                  onClick={() => insertSampleReply('offtopic')}
                  className="text-xs font-medium text-[#9B4E38] hover:underline"
                >
                  Test off-topic reply
                </button>
              </div>
            </div>

            <textarea
              id="client-reply-input"
              rows={5}
              value={replyText}
              onChange={(e) => {
                setReplyText(e.target.value);
                setValidationError(null);
                setBackendUnavailable(false);
              }}
              placeholder="Paste the client's email or chat response to this clarification question..."
              className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 p-3.5 text-sm text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="working-assumption-input"
              className="block text-xs font-medium text-[#343B38] mb-1.5"
            >
              Optional Working Assumption{' '}
              <span className="font-normal text-[#777A73]">
                (logged separately; never marks requirement Confirmed)
              </span>
            </label>
            <input
              id="working-assumption-input"
              type="text"
              value={workingAssumption}
              onChange={(e) => setWorkingAssumption(e.target.value)}
              placeholder="e.g., Assuming 5 standard marketing pages unless client specifies otherwise"
              className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3.5 py-2 text-xs text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:bg-white focus:outline-none"
            />
          </div>

          {validationError && (
            <div
              role="alert"
              className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8] p-3.5 space-y-2.5 text-xs text-[#9B4E38]"
            >
              <p className="flex items-start gap-1.5 font-medium">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{validationError}</span>
              </p>
              <div className="flex flex-wrap items-center gap-2 pl-5">
                <button
                  type="button"
                  onClick={() => void runBackendResolution()}
                  disabled={isEvaluating}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#C9826B] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry Backend</span>
                </button>
                {backendUnavailable && (
                  <button
                    type="button"
                    onClick={() => void runLocalDemoResolution()}
                    disabled={isEvaluating}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8]"
                  >
                    <span>Evaluate in Offline Demo Mode</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isEvaluating || !selectedReq}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#557665] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#466253] disabled:opacity-60 transition-colors min-h-[42px]"
          >
            {isEvaluating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Evaluating Reply...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Re-Evaluate Requirement</span>
              </>
            )}
          </button>
        </form>

        {/* Right: Evaluation Output & Status Transition */}
        <section className="lg:col-span-5 rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#343B38]">
            Evidence Re-Evaluation
          </h2>

          {!evaluation ? (
            <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/50 p-6 text-center text-xs text-[#777A73]">
              Select a clarification question, paste a client reply, and click{' '}
              <strong>Re-Evaluate Requirement</strong> to check whether the reply answers the
              question or has gaps, vagueness, irrelevance, or contradictions.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Source / Fallback Indicator */}
              {evaluation.source === 'demo-local' && (
                <div className="rounded-lg border border-[#E5E2D9] bg-[#E8EEE8]/60 px-3 py-2 text-xs text-[#343B38]">
                  Evaluated in <strong>Offline Demo Mode</strong> (not backend-verified).
                </div>
              )}
              {evaluation.source === 'api' &&
                evaluation.aiFallbackMode &&
                Boolean(evaluation.aiStatusMessage?.startsWith('Fallback mode active')) && (
                  <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/70 px-3 py-2 text-xs text-[#8C5A2B]">
                    {evaluation.aiStatusMessage}
                  </div>
                )}

              {/* Question Evaluation Outcome & Detected Issues */}
              {replyEval && (
                <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#777A73]">
                      Clarification Outcome
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                        OUTCOME_META[replyEval.evaluation_outcome].badgeClass
                      }`}
                    >
                      {OUTCOME_META[replyEval.evaluation_outcome].label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#777A73]">Updated Question Status:</span>
                    <span className="font-semibold text-[#343B38]">
                      {replyEval.clarification_status_label}
                    </span>
                  </div>

                  {/* Detected Issues */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#777A73]">Detected Response Issues</p>
                    {replyEval.detected_issues.length === 0 ? (
                      <p className="text-xs text-[#365445] font-medium">
                        No incomplete, vague, irrelevant, or contradictory issues detected.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {replyEval.detected_issues.map((issue) => (
                            <span
                              key={issue}
                              className="inline-flex items-center rounded-md border border-[#E6C3B8] bg-[#F9ECE8] px-2 py-0.5 text-[11px] font-medium text-[#9B4E38]"
                            >
                              {ISSUE_LABELS[issue]}
                            </span>
                          ))}
                        </div>
                        {replyEval.issue_details.length > 0 && (
                          <ul className="space-y-1 text-xs text-[#9B4E38]">
                            {replyEval.issue_details.map((detail) => (
                              <li key={detail} className="flex items-start gap-1.5">
                                <MessageSquareWarning
                                  className="h-3.5 w-3.5 shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>{detail}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Addressed vs Still Missing Aspects */}
                  {(replyEval.addressed_aspects.length > 0 ||
                    replyEval.missing_aspects.length > 0) && (
                    <div className="grid grid-cols-1 gap-2 pt-2 border-t border-[#E5E2D9] text-xs">
                      {replyEval.addressed_aspects.length > 0 && (
                        <div>
                          <span className="font-medium text-[#365445]">Addressed: </span>
                          <span className="text-[#343B38]">
                            {replyEval.addressed_aspects.join(', ')}
                          </span>
                        </div>
                      )}
                      {replyEval.missing_aspects.length > 0 && (
                        <div>
                          <span className="font-medium text-[#8C5A2B]">Still needed: </span>
                          <span className="text-[#343B38]">
                            {replyEval.missing_aspects.join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Adaptive Next Follow-Up & Action */}
                  {(replyEval.follow_up_question || replyEval.next_action) && (
                    <div className="rounded-md border border-[#E5E2D9] bg-white px-3 py-2.5 space-y-1 text-xs">
                      {replyEval.next_action && (
                        <p className="text-[#777A73]">
                          <span className="font-semibold text-[#343B38]">Next action: </span>
                          {replyEval.next_action}
                        </p>
                      )}
                      {replyEval.follow_up_question && !replyEval.scope_updated && (
                        <p className="text-[#343B38]">
                          <span className="font-semibold text-[#557665]">
                            Next follow-up question:{' '}
                          </span>
                          {replyEval.follow_up_question}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Scope & Brief Update Gate */}
                  <div
                    className={`rounded-md border px-3 py-2 text-xs font-medium ${
                      replyEval.scope_updated
                        ? 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]'
                        : 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]'
                    }`}
                  >
                    {replyEval.scope_updated
                      ? 'Scope & Brief Impact: Confirmed — updates Confirmed Scope and Project Brief.'
                      : 'Scope & Brief Impact: Not Confirmed — keeps question Pending and Confirmed Scope unchanged.'}
                  </div>
                </div>
              )}

              {/* Status Change Comparison */}
              <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 p-4">
                <p className="text-xs font-medium text-[#777A73] mb-2">
                  Requirement Status Evaluation
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <StatusBadge status={evaluation.previousStatus} />
                  <ArrowRight className="h-4 w-4 text-[#777A73]" aria-hidden="true" />
                  <StatusBadge status={evaluation.proposedStatus} />
                </div>
              </div>

              {/* Extracted Evidence */}
              <div>
                <p className="text-xs font-medium text-[#777A73]">Extracted New Evidence</p>
                <p className="mt-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 font-mono text-xs text-[#343B38]">
                  {evaluation.extractedEvidence
                    ? `"${evaluation.extractedEvidence}"`
                    : 'No verifiable evidence extracted'}
                </p>
              </div>

              {/* Explanation */}
              <div
                className={`rounded-lg border p-3.5 text-xs leading-relaxed ${
                  evaluation.canConfirm
                    ? 'border-[#B9D1C2] bg-[#E8EEE8]/70 text-[#343B38]'
                    : 'border-[#E4CEB4] bg-[#F7EFE4]/80 text-[#8C5A2B]'
                }`}
              >
                {evaluation.explanation}
              </div>

              <button
                type="button"
                onClick={handleConfirmApply}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#557665] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#466253] transition-colors min-h-[42px]"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {evaluation.canConfirm
                    ? 'Apply Verified Confirmation'
                    : 'Log Reply & Keep Clarification Pending'}
                </span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Confirmed Scope vs. Needs Clarification Distinction */}
      <section
        data-demo-target="demo-scope-validation-gate"
        className="grid grid-cols-1 gap-6 lg:grid-cols-2 rounded-xl"
      >
        <div className="rounded-xl border border-[#E5E2D9] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#343B38] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#557665]" aria-hidden="true" />
              <span>Confirmed Requirements (In Project Brief)</span>
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#557665]">
              {confirmedRequirements.length} Confirmed
            </span>
          </div>
          {confirmedRequirements.length === 0 ? (
            <p className="text-xs text-[#777A73]">
              No confirmed requirements yet. Unresolved replies will not appear in Confirmed Scope.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {confirmedRequirements.map((req) => (
                <li
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2"
                >
                  <span className="font-medium text-[#343B38]">{req.name}</span>
                  <span className="font-mono text-[#557665] truncate max-w-[240px]">
                    &ldquo;{req.evidence}&rdquo;
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[#E5E2D9] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#343B38] flex items-center gap-2">
              <MessageSquareWarning className="h-4 w-4 text-[#8C5A2B]" aria-hidden="true" />
              <span>Still Needs Clarification (Kept Pending)</span>
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#8C5A2B]">
              {unresolvedRequirements.length} Unresolved · {pendingQuestions.length} Open Questions
            </span>
          </div>
          {unresolvedRequirements.length === 0 && pendingQuestions.length === 0 ? (
            <p className="text-xs text-[#365445]">
              All requirements and clarification questions are resolved.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {unresolvedRequirements.slice(0, 5).map((req) => {
                const openQ = pendingQuestions.find((q) => q.requirementId === req.id);
                return (
                  <li
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[#343B38]">{req.name}</span>
                      {openQ?.evaluationOutcome && (
                        <span className="ml-2 text-[11px] text-[#8C5A2B]">
                          ({OUTCOME_META[openQ.evaluationOutcome].label})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {req.evidenceClassification === 'CONFLICTING' && (
                        <EvidenceClassificationBadge classification="CONFLICTING" compact />
                      )}
                      <StatusBadge status={req.status} compact />
                    </div>
                  </li>
                );
              })}
              {unresolvedRequirements.length > 5 && (
                <li className="text-[11px] text-[#777A73] pl-1">
                  +{unresolvedRequirements.length - 5} more items pending confirmation in Brief
                </li>
              )}
            </ul>
          )}
        </div>
      </section>

      {/* Resolution History */}
      {allHistory.length > 0 && (
        <section className="rounded-xl border border-[#E5E2D9] bg-white overflow-hidden">
          <div className="border-b border-[#E5E2D9] px-5 py-3.5">
            <h2 className="font-display text-sm font-semibold text-[#343B38]">
              Resolution Audit Trail
            </h2>
          </div>
          <div className="divide-y divide-[#E5E2D9]">
            {allHistory.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:px-5 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[#343B38]">{item.requirementName}</span>
                    <span className="text-[#777A73]">&middot;</span>
                    <span className="text-[#777A73]">
                      {item.previousStatus} &rarr; {item.newStatus}
                    </span>
                    {item.evaluationOutcome && (
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          OUTCOME_META[item.evaluationOutcome].badgeClass
                        }`}
                      >
                        {OUTCOME_META[item.evaluationOutcome].label}
                      </span>
                    )}
                    {item.detectedIssues?.map((issue) => (
                      <span
                        key={issue}
                        className="inline-flex items-center rounded-md border border-[#E6C3B8] bg-[#F9ECE8] px-2 py-0.5 text-[11px] font-medium text-[#9B4E38]"
                      >
                        {ISSUE_LABELS[issue]}
                      </span>
                    ))}
                  </div>
                  {item.questionText && (
                    <p className="text-xs text-[#343B38]">
                      <span className="font-medium text-[#777A73]">Question: </span>
                      {item.questionText}
                    </p>
                  )}
                  <p className="text-xs text-[#777A73]">
                    Client reply: &ldquo;{item.replyText}&rdquo;
                  </p>
                  {item.extractedEvidence && (
                    <p className="font-mono text-xs text-[#557665]">
                      Verified quote: &ldquo;{item.extractedEvidence}&rdquo;
                    </p>
                  )}
                  {item.note && (
                    <p className="text-[11px] text-[#777A73]">{item.note}</p>
                  )}
                </div>
                <div className="flex flex-row sm:flex-col items-end gap-1.5 shrink-0">
                  <StatusBadge status={item.newStatus} compact />
                  {item.clarificationStatusAfter && (
                    <span className="text-[11px] text-[#777A73]">
                      Question: {item.clarificationStatusAfter}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
