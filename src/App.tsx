import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { DemoLoginModal } from './components/auth/DemoLoginModal';
import { InteractiveDemoGuide } from './components/demo/InteractiveDemoGuide';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { INITIAL_DEMO_ANALYSES, INITIAL_DEMO_ACTIVITIES } from './data/demoData';
import {
  createInteractiveDemoAnalysis,
  INTERACTIVE_DEMO_STEPS,
} from './data/interactiveDemo';
import { LandingPage } from './pages/LandingPage';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const NewAnalysisPage = lazy(() =>
  import('./pages/NewAnalysisPage').then((m) => ({ default: m.NewAnalysisPage }))
);
const AnalysisResultsPage = lazy(() =>
  import('./pages/AnalysisResultsPage').then((m) => ({ default: m.AnalysisResultsPage }))
);
const ScopeIntelligencePage = lazy(() =>
  import('./pages/ScopeIntelligencePage').then((m) => ({ default: m.ScopeIntelligencePage }))
);
const ClientClarificationPage = lazy(() =>
  import('./pages/ClientClarificationPage').then((m) => ({ default: m.ClientClarificationPage }))
);
const ReplyResolutionPage = lazy(() =>
  import('./pages/ReplyResolutionPage').then((m) => ({ default: m.ReplyResolutionPage }))
);
const ProjectBriefPage = lazy(() =>
  import('./pages/ProjectBriefPage').then((m) => ({ default: m.ProjectBriefPage }))
);
import {
  checkHealth,
  fetchDemoWorkspaceSeed,
  logoutDemoAccount,
  onDemoSessionExpired,
  setActiveDemoBearerToken,
} from './services/api';
import {
  buildBriefFromAnalysis,
  buildScopeValidationReportDemo,
  enrichRequirementsValidationDemo,
} from './services/demoAnalyzer';
import {
  loadActiveAnalysisId,
  loadWorkspaceAnalyses,
  saveActiveAnalysisId,
  saveWorkspaceAnalyses,
} from './utils/analysisStorage';
import {
  clearDemoSandboxStorage,
  isDemoAuthSessionActive,
  setDemoAuthSessionActive,
} from './utils/storageIsolation';
import {
  ActivityEntry,
  ClarificationStatus,
  DemoAuthTokenResponse,
  DemoSessionInfo,
  HealthResponse,
  PageId,
  ProjectBrief,
  ResolveResponse,
  ScopeAnalysis,
} from './types/parallax';

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageId>('landing');
  const [analyses, setAnalyses] = useState<ScopeAnalysis[]>(() =>
    loadWorkspaceAnalyses(INITIAL_DEMO_ANALYSES)
  );
  const [activeAnalysisId, setActiveAnalysisId] = useState<string>(() =>
    loadActiveAnalysisId(loadWorkspaceAnalyses(INITIAL_DEMO_ANALYSES))
  );
  const [focusedRequirementId, setFocusedRequirementId] = useState<string | null>(null);
  const [focusedQuestionId, setFocusedQuestionId] = useState<string | null>(null);
  const [activities, setActivities] = useState<ActivityEntry[]>(INITIAL_DEMO_ACTIVITIES);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(true);
  const [health, setHealth] = useState<HealthResponse>({
    status: 'unavailable',
    mode: 'demo-local',
    timestamp: new Date().toISOString(),
    message: 'Checking PARALLAX backend status...',
  });
  const [demoModeActive, setDemoModeActive] = useState<boolean>(false);
  const [demoStepIndex, setDemoStepIndex] = useState<number>(0);
  const [demoCompleted, setDemoCompleted] = useState<boolean>(false);
  const [demoAnalysis, setDemoAnalysis] = useState<ScopeAnalysis | null>(null);
  const [preDemoPage, setPreDemoPage] = useState<PageId>('dashboard');

  // Pre-Created Demo Account session state (strictly ephemeral JS memory; never written to localStorage)
  const [demoSession, setDemoSession] = useState<DemoSessionInfo | null>(null);
  const [demoAnalyses, setDemoAnalyses] = useState<ScopeAnalysis[]>([]);
  const [demoActiveAnalysisId, setDemoActiveAnalysisId] = useState<string>('');
  const [demoActivities, setDemoActivities] = useState<ActivityEntry[]>([]);
  const [demoLoginModalOpen, setDemoLoginModalOpen] = useState<boolean>(false);
  const [demoExpiredMessage, setDemoExpiredMessage] = useState<string | null>(null);

  const isAuthenticatedDemo = Boolean(demoSession);

  const clearClientDemoSessionState = useCallback((expiredReason?: string) => {
    setActiveDemoBearerToken(null);
    setDemoAuthSessionActive(false);
    clearDemoSandboxStorage();
    setDemoSession(null);
    setDemoAnalyses([]);
    setDemoActiveAnalysisId('');
    setDemoActivities([]);
    if (expiredReason) {
      setDemoExpiredMessage(expiredReason);
      setDemoLoginModalOpen(true);
    }
  }, []);

  const handleLogoutDemo = useCallback(async () => {
    await logoutDemoAccount();
    clearClientDemoSessionState();
  }, [clearClientDemoSessionState]);

  const handleDemoAuthenticated = useCallback(async (auth: DemoAuthTokenResponse) => {
    setActiveDemoBearerToken(auth.access_token);
    setDemoAuthSessionActive(true);
    const seed = await fetchDemoWorkspaceSeed(auth.access_token);
    setDemoModeActive(false);
    setDemoCompleted(false);
    setDemoAnalysis(null);
    setDemoSession(auth.session);
    setDemoAnalyses([seed.analysis]);
    setDemoActiveAnalysisId(seed.analysis.id);
    setDemoActivities([
      {
        id: `demo-act-${Date.now()}`,
        analysisId: seed.analysis.id,
        analysisTitle: seed.analysis.title,
        action:
          auth.session.auth_mode === 'credentialed'
            ? 'Signed in to Pre-Created Demo Account'
            : 'Started Temporary Demo Session',
        detail:
          'Loaded isolated predefined demo workspace (0 AI calls, ephemeral memory sandbox).',
        timestamp: new Date().toISOString(),
      },
    ]);
    setDemoExpiredMessage(null);
    setDemoLoginModalOpen(false);
    setFocusedRequirementId(null);
    setFocusedQuestionId(null);
    setCurrentPage('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const unsubscribe = onDemoSessionExpired(() => {
      clearClientDemoSessionState(
        'Your demo session expired or was revoked. Sign in again to continue.'
      );
    });
    return unsubscribe;
  }, [clearClientDemoSessionState]);

  useEffect(() => {
    if (!demoSession) return;
    const msRemaining = demoSession.exp * 1000 - Date.now();
    if (msRemaining <= 0) {
      clearClientDemoSessionState('Your demo session expired. Please sign in again.');
      return;
    }
    const timer = window.setTimeout(() => {
      clearClientDemoSessionState('Your demo session expired. Please sign in again.');
    }, msRemaining);
    return () => window.clearTimeout(timer);
  }, [demoSession, clearClientDemoSessionState]);

  const refreshHealth = useCallback(async () => {
    setIsCheckingHealth(true);
    try {
      const res = await checkHealth();
      setHealth(res);
      return res;
    } finally {
      setIsCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    if (!isAuthenticatedDemo && !isDemoAuthSessionActive()) {
      saveWorkspaceAnalyses(analyses);
    }
  }, [analyses, isAuthenticatedDemo]);

  useEffect(() => {
    if (!demoModeActive && !isAuthenticatedDemo && !isDemoAuthSessionActive() && activeAnalysisId) {
      saveActiveAnalysisId(activeAnalysisId);
    }
  }, [activeAnalysisId, demoModeActive, isAuthenticatedDemo]);

  const activeAnalysis =
    analyses.find((a) => a.id === activeAnalysisId) || analyses[0];

  const visibleAnalyses =
    isAuthenticatedDemo && demoAnalyses.length > 0 ? demoAnalyses : analyses;

  const visibleActiveAnalysis =
    isAuthenticatedDemo && demoAnalyses.length > 0
      ? demoAnalyses.find((a) => a.id === demoActiveAnalysisId) || demoAnalyses[0]
      : activeAnalysis;

  const effectiveAnalysis =
    demoModeActive && demoAnalysis ? demoAnalysis : visibleActiveAnalysis;

  const visibleActivities = isAuthenticatedDemo ? demoActivities : activities;

  const logActivity = (analysisId: string, analysisTitle: string, action: string, detail: string) => {
    if (demoModeActive) return;
    const entry: ActivityEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId,
      analysisTitle,
      action,
      detail,
      timestamp: new Date().toISOString(),
    };
    if (isAuthenticatedDemo) {
      setDemoActivities((prev) => [entry, ...prev]);
      return;
    }
    setActivities((prev) => [entry, ...prev]);
  };

  const navigate = (page: PageId, focusReqId?: string, focusQId?: string) => {
    if (demoModeActive && (page === 'new-analysis' || page === 'landing')) {
      setDemoModeActive(false);
      setDemoCompleted(false);
      setDemoAnalysis(null);
    }
    setFocusedRequirementId(focusReqId ?? null);
    setFocusedQuestionId(focusQId ?? null);
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectAndOpen = (id: string, targetPage: PageId) => {
    if (isAuthenticatedDemo) {
      setDemoActiveAnalysisId(id);
    } else {
      setActiveAnalysisId(id);
    }
    navigate(targetPage);
  };

  const handleStartInteractiveDemo = () => {
    setPreDemoPage(currentPage === 'landing' ? 'dashboard' : currentPage);
    setDemoAnalysis(createInteractiveDemoAnalysis());
    setDemoStepIndex(0);
    setDemoCompleted(false);
    setDemoModeActive(true);
    setFocusedRequirementId(null);
    setFocusedQuestionId(null);
    setCurrentPage(INTERACTIVE_DEMO_STEPS[0].page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleJumpToDemoStep = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(nextIndex, INTERACTIVE_DEMO_STEPS.length - 1));
    const step = INTERACTIVE_DEMO_STEPS[clamped];
    setDemoCompleted(false);
    setDemoStepIndex(clamped);
    setFocusedRequirementId(null);
    setFocusedQuestionId(null);
    setCurrentPage(step.page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDemoPrev = () => {
    if (demoStepIndex > 0) {
      handleJumpToDemoStep(demoStepIndex - 1);
    }
  };

  const handleDemoNext = () => {
    if (demoStepIndex < INTERACTIVE_DEMO_STEPS.length - 1) {
      handleJumpToDemoStep(demoStepIndex + 1);
    } else {
      setDemoCompleted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleExitDemo = (targetPage?: PageId) => {
    setDemoModeActive(false);
    setDemoCompleted(false);
    setDemoAnalysis(null);
    setFocusedRequirementId(null);
    setFocusedQuestionId(null);
    setCurrentPage(targetPage || preDemoPage || 'dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTryCanonicalExample = () => {
    handleStartInteractiveDemo();
  };

  const handleAnalysisCreated = (newAnalysis: ScopeAnalysis, source: 'api' | 'demo-local') => {
    const confirmed = newAnalysis.requirements.filter((r) => r.status === 'Confirmed').length;
    const unclear = newAnalysis.requirements.filter((r) => r.status === 'Unclear').length;
    const missing = newAnalysis.requirements.filter((r) => r.status === 'Missing').length;

    const actionLabel =
      source === 'api'
        ? newAnalysis.aiFallbackMode
          ? 'Analyzed via Backend API'
          : 'Analyzed via API (Gemini AI)'
        : 'Analyzed in Offline Demo Mode';

    if (isAuthenticatedDemo) {
      const scopedAnalysis: ScopeAnalysis = {
        ...newAnalysis,
        id: newAnalysis.id.startsWith('demo-acct-') ? newAnalysis.id : `demo-acct-${newAnalysis.id}`,
      };
      setDemoAnalyses((prev) => [scopedAnalysis, ...prev]);
      setDemoActiveAnalysisId(scopedAnalysis.id);
      logActivity(
        scopedAnalysis.id,
        scopedAnalysis.title,
        actionLabel,
        `${confirmed} Confirmed, ${unclear} Unclear, ${missing} Missing items extracted (isolated demo session).`
      );
      navigate('results');
      return;
    }

    setAnalyses((prev) => [newAnalysis, ...prev]);
    setActiveAnalysisId(newAnalysis.id);
    logActivity(
      newAnalysis.id,
      newAnalysis.title,
      actionLabel,
      `${confirmed} Confirmed, ${unclear} Unclear, ${missing} Missing items extracted.`
    );
    navigate('results');
  };

  const updateActiveAnalysis = (updater: (prev: ScopeAnalysis) => ScopeAnalysis) => {
    if (demoModeActive) {
      setDemoAnalysis((prev) => (prev ? updater(prev) : prev));
      return;
    }
    if (isAuthenticatedDemo) {
      setDemoAnalyses((prevList) =>
        prevList.map((item) => (item.id === visibleActiveAnalysis.id ? updater(item) : item))
      );
      return;
    }
    setAnalyses((prevList) =>
      prevList.map((item) => (item.id === activeAnalysis.id ? updater(item) : item))
    );
  };

  const handleUpdateScores = (
    requirementId: string,
    scores: { ambiguity: number; scopeImpact: number; relativeEffort: number }
  ) => {
    updateActiveAnalysis((prev) => {
      const updatedReqs = prev.requirements.map((req) =>
        req.id === requirementId ? { ...req, ...scores } : req
      );
      const updatedPriorityRanking = prev.priorityRanking
        ? [...prev.priorityRanking]
            .map((item) => {
              if (item.slot_id !== requirementId) return item;
              const nextScore = scores.ambiguity * (scores.scopeImpact + scores.relativeEffort);
              return {
                ...item,
                ambiguity_score: scores.ambiguity,
                scope_impact_score: scores.scopeImpact,
                relative_effort_score: scores.relativeEffort,
                priority_score: nextScore,
                formula_breakdown: `${scores.ambiguity} * (${scores.scopeImpact} + ${scores.relativeEffort}) = ${nextScore}`,
              };
            })
            .sort((a, b) => b.priority_score - a.priority_score)
            .map((item, idx) => ({ ...item, rank: idx + 1 }))
        : undefined;

      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        requirements: updatedReqs,
        priorityRanking: updatedPriorityRanking,
      };
    });
  };

  const handleUpdateQuestion = (questionId: string, updatedText: string) => {
    updateActiveAnalysis((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      clarifications: prev.clarifications.map((q) =>
        q.id === questionId ? { ...q, question: updatedText } : q
      ),
    }));
    logActivity(
      effectiveAnalysis.id,
      effectiveAnalysis.title,
      'Edited clarification question',
      'Updated wording of client clarification prompt.'
    );
  };

  const handleUpdateQuestionStatus = (questionId: string, status: ClarificationStatus) => {
    const targetQ = effectiveAnalysis.clarifications.find((q) => q.id === questionId);
    updateActiveAnalysis((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      clarifications: prev.clarifications.map((q) =>
        q.id === questionId ? { ...q, status } : q
      ),
    }));
    if (targetQ) {
      logActivity(
        effectiveAnalysis.id,
        effectiveAnalysis.title,
        `Marked question ${status}`,
        `Requirement: ${targetQ.requirementName}`
      );
    }
  };

  const handleAddCustomQuestion = (
    requirementId: string,
    questionText: string,
    whyItMatters: string
  ) => {
    const req = effectiveAnalysis.requirements.find((r) => r.id === requirementId);
    if (!req) return;
    updateActiveAnalysis((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      clarifications: [
        {
          id: `clar-custom-${Date.now()}`,
          requirementId: req.id,
          requirementName: req.name,
          question: questionText,
          whyItMatters,
          suggestedOptions: [],
          status: 'Pending',
          isCustom: true,
        },
        ...prev.clarifications,
      ],
    }));
    logActivity(
      effectiveAnalysis.id,
      effectiveAnalysis.title,
      'Added custom question',
      `Added clarification question for "${req.name}".`
    );
  };

  const handleApplyResolution = (
    requirementId: string,
    replyText: string,
    evaluation: ResolveResponse,
    questionId?: string
  ) => {
    const targetReq = effectiveAnalysis.requirements.find((r) => r.id === requirementId);
    if (!targetReq) return;

    const now = new Date().toISOString();

    if (evaluation.source === 'api' && evaluation.updatedAnalysis) {
      const backendAnalysis = evaluation.updatedAnalysis;
      updateActiveAnalysis(() => backendAnalysis);
    } else {
      updateActiveAnalysis((prev) => {
        const replyEval = evaluation.replyEvaluation;
        const matchedQuestion =
          (questionId && prev.clarifications.find((q) => q.id === questionId)) ||
          prev.clarifications.find((q) => q.requirementId === requirementId);

        const updatedReqs = prev.requirements.map((req) => {
          if (req.id !== requirementId) return req;
          const isContradictory = Boolean(
            replyEval?.detected_issues?.includes('contradictory')
          );
          const nextEvidence = evaluation.canConfirm
            ? evaluation.extractedEvidence || req.evidence
            : req.evidence;
          const nextConflict = evaluation.canConfirm
            ? null
            : isContradictory
              ? req.conflictDetails || {
                  slot_id: req.id,
                  requirement_name: req.name,
                  statement_a:
                    (req.supportingContext && req.supportingContext[0]) ||
                    req.evidence ||
                    req.name,
                  evidence_a: req.evidence || 'Existing evidence',
                  statement_b: replyText.trim(),
                  evidence_b: evaluation.extractedEvidence || replyText.trim().slice(0, 90),
                  explanation: evaluation.explanation,
                  clarification_question:
                    matchedQuestion?.question ||
                    `Please confirm which requirement applies for ${req.name}.`,
                }
              : req.conflictDetails ?? null;
          const nextContext =
            evaluation.canConfirm && replyText.trim()
              ? Array.from(new Set([...(req.supportingContext || []), replyText.trim()]))
              : req.supportingContext;

          const historyRecord = {
            id: `res-${Date.now()}`,
            replyText,
            extractedEvidence: evaluation.extractedEvidence,
            previousStatus: req.status,
            newStatus: evaluation.proposedStatus,
            timestamp: now,
            note: replyEval?.summary || evaluation.explanation,
            questionId: replyEval?.question_id || matchedQuestion?.id,
            questionText: replyEval?.question_text || matchedQuestion?.question,
            evaluationOutcome: replyEval?.evaluation_outcome,
            detectedIssues: replyEval?.detected_issues,
            issueDetails: replyEval?.issue_details,
            clarificationStatusAfter: replyEval?.clarification_status_label,
            scopeUpdated: evaluation.canConfirm,
            followUpQuestion: replyEval?.follow_up_question,
            nextAction: replyEval?.next_action,
          };
          return {
            ...req,
            status: evaluation.proposedStatus,
            evidence: nextEvidence,
            vagueTerm: evaluation.canConfirm ? null : evaluation.vagueTerm ?? req.vagueTerm,
            explanation: evaluation.explanation,
            supportingContext: nextContext,
            conflictDetails: nextConflict,
            missingInformation: evaluation.canConfirm ? null : evaluation.explanation,
            evidenceClassification: evaluation.canConfirm
              ? ('CONFIRMED' as const)
              : nextConflict
                ? ('CONFLICTING' as const)
                : evaluation.proposedStatus === 'Missing'
                  ? ('UNSUPPORTED' as const)
                  : ('UNCLEAR' as const),
            resolvedAt: evaluation.canConfirm ? now : req.resolvedAt,
            resolutionHistory: [historyRecord, ...(req.resolutionHistory || [])],
          };
        });

        const hasReplyText = replyText.trim().length > 0;
        const nextClarStatus: ClarificationStatus = replyEval
          ? replyEval.clarification_status_label
          : evaluation.canConfirm
            ? 'Answered'
            : 'Pending';

        const updatedClarifications = hasReplyText
          ? prev.clarifications.map((q) => {
              const matches = questionId
                ? q.id === questionId
                : q.requirementId === requirementId;
              if (!matches) return q;
              const nextQuestionText =
                !evaluation.canConfirm && replyEval?.follow_up_question
                  ? replyEval.follow_up_question
                  : q.question;
              const nextAsked = Array.from(
                new Set([
                  ...(q.askedQuestions || [q.question]),
                  q.question,
                  nextQuestionText,
                ])
              );
              return {
                ...q,
                question: nextQuestionText,
                status: nextClarStatus,
                evaluationOutcome: replyEval?.evaluation_outcome ?? q.evaluationOutcome,
                evaluationIssues: replyEval?.detected_issues ?? q.evaluationIssues,
                evaluationSummary: replyEval?.summary ?? q.evaluationSummary,
                lastEvaluatedAt: replyEval?.evaluated_at ?? now,
                askedQuestions: nextAsked,
                nextAction: replyEval?.next_action ?? q.nextAction,
              };
            })
          : prev.clarifications;

        const nextAssumptions = evaluation.workingAssumptionAdded
          ? Array.from(new Set([...prev.brief.workingAssumptions, evaluation.workingAssumptionAdded]))
          : prev.brief.workingAssumptions;

        const shouldRefreshAutoOverview = prev.brief.overview.startsWith('Project "');
        const updatedBrief = evaluation.canConfirm
          ? {
              ...prev.brief,
              overview: shouldRefreshAutoOverview ? undefined : prev.brief.overview,
              workingAssumptions: nextAssumptions,
              deliverables: [
                ...prev.brief.deliverables,
                ...(prev.brief.deliverables.some((d) => d.linkedRequirementId === requirementId)
                  ? []
                  : [
                      {
                        id: `del-${requirementId}-${Date.now()}`,
                        text: `${targetReq.name} (evidenced by "${evaluation.extractedEvidence}")`,
                        completed: false,
                        linkedRequirementId: requirementId,
                        name: `${targetReq.name} Deliverable`,
                        description: `${evaluation.explanation} Verified evidence: "${evaluation.extractedEvidence}".`,
                        relatedRequirement: targetReq.name,
                        status: 'Pending' as const,
                        verifiedEvidence: evaluation.extractedEvidence || undefined,
                      },
                    ]),
              ],
              lastUpdated: now,
            }
          : {
              ...prev.brief,
              workingAssumptions: nextAssumptions,
              lastUpdated: now,
            };

        const enrichedUpdatedReqs = enrichRequirementsValidationDemo(prev.rawRequest, updatedReqs);
        const freshSummaryBrief = buildBriefFromAnalysis(
          prev.title,
          prev.rawRequest,
          enrichedUpdatedReqs,
          updatedClarifications,
          updatedBrief
        );

        return {
          ...prev,
          updatedAt: now,
          requirements: enrichedUpdatedReqs,
          clarifications: updatedClarifications,
          brief: freshSummaryBrief,
          scopeValidation: buildScopeValidationReportDemo(
            enrichedUpdatedReqs,
            updatedClarifications,
            freshSummaryBrief.workingAssumptions
          ),
        };
      });
    }

    const prefix = evaluation.source === 'api' ? 'Verified via API: ' : 'Demo: ';
    logActivity(
      effectiveAnalysis.id,
      effectiveAnalysis.title,
      evaluation.canConfirm
        ? `${prefix}Confirmed requirement from reply`
        : `${prefix}Logged unresolved reply`,
      evaluation.canConfirm
        ? `"${targetReq.name}" confirmed with evidence "${evaluation.extractedEvidence}".`
        : `"${targetReq.name}" remained ${evaluation.proposedStatus} due to insufficient evidence.`
    );
  };

  const handleUpdateBrief = (brief: ProjectBrief, updatedScopeValidation?: ScopeAnalysis['scopeValidation']) => {
    updateActiveAnalysis((prev) => {
      const nextValidation = updatedScopeValidation
        ? updatedScopeValidation
        : prev.scopeValidation
          ? {
              ...prev.scopeValidation,
              unsupported_assumptions: [
                ...prev.scopeValidation.unsupported_assumptions.filter(
                  (u) => u.slot_id !== 'working_assumption'
                ),
                ...brief.workingAssumptions.map((wa, idx) => ({
                  id: `unsup-wa-${idx + 1}`,
                  slot_id: 'working_assumption',
                  requirement_name: 'Working Assumption',
                  inferred_requirement: wa,
                  reason_unsupported:
                    'Logged as a working assumption without verified client confirmation; excluded from confirmed scope.',
                  available_evidence: null,
                  clarification_question: '',
                })),
              ],
            }
          : buildScopeValidationReportDemo(
              enrichRequirementsValidationDemo(prev.rawRequest, prev.requirements),
              prev.clarifications,
              brief.workingAssumptions
            );
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        brief,
        scopeValidation: nextValidation,
      };
    });
  };

  const handleRestoreBriefVersion = (restoredAnalysis: ScopeAnalysis, restoredLabel: string) => {
    updateActiveAnalysis(() => restoredAnalysis);
    logActivity(
      effectiveAnalysis.id,
      effectiveAnalysis.title,
      'Restored brief version',
      `Restored project brief snapshot (${restoredLabel}).`
    );
  };

  const openDemoLoginModal = () => {
    setDemoExpiredMessage(null);
    setDemoLoginModalOpen(true);
  };

  return (
    <>
      {currentPage === 'landing' ? (
        <LandingPage
          onNavigate={navigate}
          onTryCanonicalExample={handleTryCanonicalExample}
          demoSession={demoSession}
          onOpenDemoLogin={openDemoLoginModal}
          onLogoutDemo={handleLogoutDemo}
        />
      ) : (
        <WorkspaceShell
          currentPage={currentPage}
          onNavigate={navigate}
          analyses={visibleAnalyses}
          activeAnalysis={effectiveAnalysis}
          onSelectAnalysis={(id) => {
            if (isAuthenticatedDemo) {
              setDemoActiveAnalysisId(id);
            } else {
              setActiveAnalysisId(id);
            }
            setFocusedRequirementId(null);
          }}
          health={health}
          isCheckingHealth={isCheckingHealth}
          onRetryHealth={refreshHealth}
          demoModeActive={demoModeActive}
          onStartDemo={handleStartInteractiveDemo}
          demoSession={demoSession}
          onOpenDemoLogin={openDemoLoginModal}
          onLogoutDemo={handleLogoutDemo}
          demoGuide={
            demoModeActive ? (
              <InteractiveDemoGuide
                stepIndex={demoStepIndex}
                completed={demoCompleted}
                currentPage={currentPage}
                onPrev={handleDemoPrev}
                onNext={handleDemoNext}
                onJumpToStep={handleJumpToDemoStep}
                onSkip={() => handleExitDemo()}
                onFinishExitToNewAnalysis={() => handleExitDemo('new-analysis')}
                onFinishExitToWorkspace={() => handleExitDemo()}
              />
            ) : undefined
          }
        >
          <Suspense
            fallback={
              <div className="rounded-xl border border-[#E5E2D9] bg-white p-8 text-center text-sm text-[#777A73]">
                Loading workspace view...
              </div>
            }
          >
            {currentPage === 'dashboard' && (
              <DashboardPage
                analyses={visibleAnalyses}
                activeAnalysisId={visibleActiveAnalysis.id}
                activities={visibleActivities}
                onSelectAndOpen={handleSelectAndOpen}
                onNavigate={navigate}
              />
            )}

            {currentPage === 'new-analysis' && (
              <NewAnalysisPage
                health={health}
                isCheckingHealth={isCheckingHealth}
                onRetryHealth={refreshHealth}
                onAnalysisCreated={handleAnalysisCreated}
              />
            )}

            {currentPage === 'results' && (
              <AnalysisResultsPage analysis={effectiveAnalysis} onNavigate={navigate} />
            )}

            {currentPage === 'intelligence' && (
              <ScopeIntelligencePage
                analysis={effectiveAnalysis}
                onUpdateScores={handleUpdateScores}
                onNavigate={navigate}
              />
            )}

            {currentPage === 'clarification' && (
              <ClientClarificationPage
                analysis={effectiveAnalysis}
                focusedRequirementId={focusedRequirementId}
                onUpdateQuestion={handleUpdateQuestion}
                onUpdateStatus={handleUpdateQuestionStatus}
                onAddCustomQuestion={handleAddCustomQuestion}
                onNavigate={navigate}
              />
            )}

            {currentPage === 'reply' && (
              <ReplyResolutionPage
                analysis={effectiveAnalysis}
                focusedRequirementId={focusedRequirementId}
                focusedQuestionId={focusedQuestionId}
                onApplyResolution={handleApplyResolution}
                onNavigate={navigate}
              />
            )}

            {currentPage === 'brief' && (
              <ProjectBriefPage
                analysis={effectiveAnalysis}
                onUpdateBrief={handleUpdateBrief}
                onRestoreAnalysis={handleRestoreBriefVersion}
                onNavigate={navigate}
              />
            )}
          </Suspense>
        </WorkspaceShell>
      )}

      <DemoLoginModal
        open={demoLoginModalOpen}
        expiredMessage={demoExpiredMessage}
        onClose={() => {
          setDemoLoginModalOpen(false);
          setDemoExpiredMessage(null);
        }}
        onAuthenticated={handleDemoAuthenticated}
      />
    </>
  );
}
