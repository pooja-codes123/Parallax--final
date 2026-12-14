import {
  AnalyzeRequestPayload,
  AnalyzeResponse,
  BackendPriorityItem,
  BackendSummaryCounts,
  BriefRequestPayload,
  BriefResponse,
  DemoAuthStatus,
  DemoAuthTokenResponse,
  DemoSessionInfo,
  HealthResponse,
  ProjectBrief,
  ReplyEvaluationDetails,
  ResolveRequestPayload,
  ResolveResponse,
  ScopeAnalysis,
  ScopeValidationReport,
} from '../types/parallax';
import {
  analyzeClientRequestDemo,
  buildBriefFromAnalysis,
  evaluateClientReplyDemo,
} from './demoAnalyzer';

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');

let activeDemoBearerToken: string | null = null;
const demoSessionExpiredListeners = new Set<() => void>();

export function setActiveDemoBearerToken(token: string | null): void {
  activeDemoBearerToken = token && token.trim() ? token.trim() : null;
}

export function getActiveDemoBearerToken(): string | null {
  return activeDemoBearerToken;
}

export function onDemoSessionExpired(listener: () => void): () => void {
  demoSessionExpiredListeners.add(listener);
  return () => {
    demoSessionExpiredListeners.delete(listener);
  };
}

function buildRequestHeaders(
  extra: Record<string, string> = {},
  tokenOverride?: string
): Record<string, string> {
  const token = tokenOverride ?? activeDemoBearerToken;
  if (token) {
    return {
      ...extra,
      Authorization: `Bearer ${token}`,
    };
  }
  return extra;
}

function hydrateAnalyzePayload(data: RawAnalyzePayload): AnalyzeResponse {
  if (!data?.analysis) {
    throw new ApiHttpError(500, 'Backend returned an invalid analysis payload.');
  }

  const aiFallbackMode = Boolean(data.ai_fallback_mode);
  const hydratedAnalysis: ScopeAnalysis = {
    ...data.analysis,
    sourceMode: data.analysis.sourceMode || (aiFallbackMode ? 'api-fallback' : 'api-verified'),
    backendSession: data.session,
    aiProvider: data.ai_provider,
    aiFallbackMode,
    aiStatusMessage: data.ai_status_message,
    summaryCounts: data.summary_counts,
    priorityRanking: data.priority_ranking,
    scoringScale: data.scoring_scale,
    rejectedEvidenceCount: Array.isArray(data.rejected_evidence_spans)
      ? data.rejected_evidence_spans.length
      : 0,
    scopeValidation: data.scope_validation ?? data.analysis.scopeValidation,
  };

  return {
    source: 'api',
    analysis: hydratedAnalysis,
    aiFallbackMode,
    aiStatusMessage: data.ai_status_message,
  };
}

export class ApiHttpError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiHttpError';
    this.status = status;
    this.detail = detail;
  }
}

export class BackendUnavailableError extends Error {
  constructor(
    message = 'PARALLAX backend service is unreachable. Start the Python API server or retry.'
  ) {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

interface RawHealthPayload {
  status?: string;
  mode?: string;
  api_version?: string;
  ai_provider?: string;
  ai_configured?: boolean;
  timestamp?: string;
  message?: string;
}

interface RawAnalyzePayload {
  analysis: ScopeAnalysis;
  session?: Record<string, unknown>;
  ai_provider?: string;
  ai_fallback_mode?: boolean;
  ai_status_message?: string;
  summary_counts?: BackendSummaryCounts;
  priority_ranking?: BackendPriorityItem[];
  scoring_scale?: Record<string, string>;
  rejected_evidence_spans?: unknown[];
  scope_validation?: ScopeValidationReport;
}

interface RawResolvePayload extends ResolveResponse {
  analysis?: ScopeAnalysis;
  session?: Record<string, unknown>;
  ai_fallback_mode?: boolean;
  ai_status_message?: string;
  summary_counts?: BackendSummaryCounts;
  updated_priority_ranking?: BackendPriorityItem[];
  working_assumptions?: string[];
  reply_evaluation?: ReplyEvaluationDetails | null;
  scope_validation?: ScopeValidationReport;
}

interface RawBriefPayload {
  brief: ProjectBrief;
  ai_fallback_mode?: boolean;
  scope_validation?: ScopeValidationReport;
}

function mapFrontendWorkflowToBackend(status: string): string {
  if (status === 'Asked') return 'Asked';
  if (status === 'Answered') return 'Answered';
  if (status === 'Deferred') return 'Deferred';
  return 'Open';
}

function stripLocalMetadataForBackend(analysis: ScopeAnalysis): Record<string, unknown> {
  const {
    backendSession: _session,
    priorityRanking: _ranking,
    scoringScale: _scale,
    summaryCounts: _counts,
    rejectedEvidenceCount: _rejected,
    scopeValidation: _sv,
    ...rest
  } = analysis;
  return rest;
}

/**
 * Keeps stateless backend session hydrated with user edits made on frontend tabs
 * (A/S/E priority sliders, clarification text/status edits, working assumptions).
 */
export function buildSyncedSessionPayload(analysis: ScopeAnalysis): Record<string, unknown> {
  if (!analysis.backendSession) {
    return stripLocalMetadataForBackend(analysis);
  }

  const baseSession = { ...analysis.backendSession };
  const reqById = new Map(analysis.requirements.map((r) => [r.id, r]));
  const clarById = new Map(analysis.clarifications.map((q) => [q.id, q]));

  if (Array.isArray(baseSession.slots)) {
    baseSession.slots = (baseSession.slots as Array<Record<string, unknown>>).map((slot) => {
      const sid = String(slot.slot_id || '');
      const localReq = reqById.get(sid);
      if (!localReq) return slot;
      const priorityScore =
        localReq.ambiguity * (localReq.scopeImpact + localReq.relativeEffort);
      const statusChanged = String(slot.status || '') !== localReq.status;
      return {
        ...slot,
        ...(statusChanged
          ? {
              status: localReq.status,
              exact_evidence:
                localReq.evidence ??
                (localReq.status === 'Missing' ? 'No evidence' : 'Unclear evidence'),
              ...(localReq.status !== 'Confirmed'
                ? {
                    candidate_interpretations: Array.isArray(slot.candidate_interpretations)
                      ? (slot.candidate_interpretations as Array<Record<string, unknown>>).map(
                          (c) => ({
                            ...c,
                            pass1_entailed: false,
                            pass2_entailed: false,
                            surviving: false,
                          })
                        )
                      : [],
                  }
                : {}),
            }
          : {}),
        ambiguity_score: localReq.ambiguity,
        scope_impact_score: localReq.scopeImpact,
        relative_effort_score: localReq.relativeEffort,
        priority_score: priorityScore,
      };
    });
  }

  if (Array.isArray(baseSession.clarifications)) {
    baseSession.clarifications = (baseSession.clarifications as Array<Record<string, unknown>>).map(
      (q) => {
        const qid = String(q.question_id || '');
        const localQ = clarById.get(qid);
        if (!localQ) return q;
        return {
          ...q,
          question: localQ.question,
          workflow_status: mapFrontendWorkflowToBackend(localQ.status),
          asked_questions: localQ.askedQuestions ?? q.asked_questions,
          next_action: localQ.nextAction ?? q.next_action,
        };
      }
    );
  }

  baseSession.working_assumptions = [...analysis.brief.workingAssumptions];
  return baseSession;
}

async function parseErrorOrThrowUnavailable(response: Response): Promise<never> {
  const contentType = response.headers.get('content-type') || '';
  let jsonDetail: string | undefined;

  if (contentType.includes('application/json')) {
    try {
      const errBody = (await response.json()) as { detail?: unknown; message?: string };
      if (typeof errBody?.detail === 'string') {
        jsonDetail = errBody.detail;
      } else if (Array.isArray(errBody?.detail)) {
        jsonDetail = errBody.detail
          .map((item) =>
            typeof item === 'object' && item && 'msg' in item
              ? String((item as { msg: unknown }).msg)
              : String(item)
          )
          .join('; ');
      } else if (typeof errBody?.message === 'string') {
        jsonDetail = errBody.message;
      }
    } catch {
      // Malformed JSON error payload
    }
  }

  // Gateway / proxy 502, 503, 504 (JSON or plain text) indicates backend service is unreachable
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new BackendUnavailableError(
      jsonDetail ||
        `PARALLAX backend could not be reached (HTTP ${response.status}). Ensure the Python API server is running.`
    );
  }

  if (contentType.includes('application/json')) {
    throw new ApiHttpError(response.status, jsonDetail || `Backend returned HTTP ${response.status}.`);
  }

  if (response.status >= 500) {
    throw new BackendUnavailableError(
      `PARALLAX backend could not be reached (HTTP ${response.status}). Ensure the Python API server is running.`
    );
  }

  throw new ApiHttpError(response.status, `Unexpected server response (HTTP ${response.status}).`);
}

async function executeJsonFetch<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new BackendUnavailableError(
        'Request timed out waiting for the PARALLAX backend server.'
      );
    }
    throw new BackendUnavailableError(
      'Unable to connect to the PARALLAX backend API. Verify the backend server is running.'
    );
  }

  if (!response.ok) {
    if (response.status === 401 && activeDemoBearerToken) {
      const hadAuthHeader =
        init.headers &&
        typeof init.headers === 'object' &&
        !Array.isArray(init.headers) &&
        'Authorization' in (init.headers as Record<string, unknown>);
      if (hadAuthHeader) {
        activeDemoBearerToken = null;
        for (const listener of demoSessionExpiredListeners) {
          try {
            listener();
          } catch {
            // Ignore UI listener cleanup errors
          }
        }
      }
    }
    await parseErrorOrThrowUnavailable(response);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new BackendUnavailableError(
      'Received non-JSON response instead of PARALLAX API JSON. Check VITE_API_BASE_URL or dev proxy configuration.'
    );
  }

  return (await response.json()) as T;
}

/**
 * GET /health
 * Checks whether a live PARALLAX backend service is reachable.
 * Never exposes API keys in frontend code.
 */
export async function checkHealth(): Promise<HealthResponse> {
  try {
    const data = await executeJsonFetch<RawHealthPayload>(
      `${API_BASE}/health`,
      { method: 'GET' },
      2500
    );
    if (data?.status === 'ok') {
      return {
        status: 'ok',
        mode: 'api',
        apiVersion: data.api_version,
        aiProvider: data.ai_provider,
        aiConfigured: data.ai_configured,
        timestamp: data.timestamp || new Date().toISOString(),
        message: data.message || 'PARALLAX backend API connected',
      };
    }
  } catch {
    // Backend unavailable or not running
  }

  return {
    status: 'unavailable',
    mode: 'demo-local',
    timestamp: new Date().toISOString(),
    message: 'Backend API unavailable (demo mode available for offline walkthroughs)',
  };
}

/**
 * POST /api/v1/analyze
 * Sends a client request for live backend evidence-based requirement extraction.
 * Throws ApiHttpError on validation/API errors and BackendUnavailableError when unreachable.
 */
export async function analyzeRequest(payload: AnalyzeRequestPayload): Promise<AnalyzeResponse> {
  const data = await executeJsonFetch<RawAnalyzePayload>(
    `${API_BASE}/api/v1/analyze`,
    {
      method: 'POST',
      headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        raw_request: payload.rawRequest,
        title: payload.title,
        client_name: payload.clientName,
      }),
    },
    35000
  );

  return hydrateAnalyzePayload(data);
}

/**
 * Explicit local Demo Mode fallback invoked only when backend is unavailable
 * and the user explicitly chooses illustrative browser-only demo mode.
 */
export async function analyzeRequestLocalDemo(
  payload: AnalyzeRequestPayload
): Promise<AnalyzeResponse> {
  const analysis = analyzeClientRequestDemo(
    payload.rawRequest,
    payload.title,
    payload.clientName
  );
  return {
    source: 'demo-local',
    analysis,
    aiFallbackMode: true,
    aiStatusMessage: 'Offline browser demo mode active (backend server unreachable).',
  };
}

/**
 * POST /api/v1/resolve
 * Evaluates a pasted client reply (and/or working assumption) via backend verification.
 * Only verified evidence can transition a requirement to Confirmed.
 */
export async function resolveRequirement(
  payload: ResolveRequestPayload,
  analysis: ScopeAnalysis
): Promise<ResolveResponse> {
  const evaluationMode =
    payload.evaluationMode ||
    (payload.questionId || payload.clarificationQuestion ? 'interactive' : undefined);

  const data = await executeJsonFetch<RawResolvePayload>(
    `${API_BASE}/api/v1/resolve`,
    {
      method: 'POST',
      headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        analysis_id: payload.analysisId,
        slot_id: payload.requirementId,
        client_reply: payload.replyText,
        working_assumption: payload.workingAssumption?.trim() || undefined,
        question_id: payload.questionId,
        clarification_question: payload.clarificationQuestion,
        evaluation_mode: evaluationMode,
        session: buildSyncedSessionPayload(analysis),
      }),
    },
    35000
  );

  if (!data?.requirementId) {
    throw new ApiHttpError(500, 'Backend returned an invalid reply resolution payload.');
  }

  const aiFallbackMode = Boolean(data.ai_fallback_mode);
  const replyEval = data.reply_evaluation ?? null;
  let updatedAnalysis: ScopeAnalysis | undefined;

  if (data.analysis) {
    const hasReplyText = payload.replyText.trim().length > 0;
    const nextClarificationStatus = replyEval
      ? replyEval.clarification_status_label
      : 'Answered';
    const customQuestions = analysis.clarifications
      .filter((q) => q.isCustom)
      .map((q) => {
        const matchesCustom = payload.questionId
          ? q.id === payload.questionId
          : q.requirementId === payload.requirementId;
        if (hasReplyText && matchesCustom) {
          return {
            ...q,
            question:
              hasReplyText && replyEval && !replyEval.scope_updated && replyEval.follow_up_question
                ? replyEval.follow_up_question
                : q.question,
            status: nextClarificationStatus,
            evaluationOutcome: replyEval?.evaluation_outcome ?? q.evaluationOutcome,
            evaluationIssues: replyEval?.detected_issues ?? q.evaluationIssues,
            evaluationSummary: replyEval?.summary ?? q.evaluationSummary,
            lastEvaluatedAt: replyEval?.evaluated_at ?? q.lastEvaluatedAt,
            askedQuestions:
              hasReplyText && replyEval?.follow_up_question
                ? Array.from(new Set([...(q.askedQuestions || [q.question]), replyEval.follow_up_question]))
                : q.askedQuestions,
            nextAction: replyEval?.next_action ?? q.nextAction,
          };
        }
        return q;
      });
    const prevById = new Map(analysis.requirements.map((r) => [r.id, r]));
    const now = new Date().toISOString();

    const mergedRequirements = data.analysis.requirements.map((req) => {
      const prev = prevById.get(req.id);
      const prevHistory = prev?.resolutionHistory || [];
      if (req.id !== payload.requirementId) {
        return {
          ...req,
          resolvedAt: prev?.resolvedAt,
          resolutionHistory: prevHistory,
        };
      }
      const newRecord = {
        id: `res-${Date.now()}`,
        replyText: payload.replyText,
        extractedEvidence: data.extractedEvidence,
        previousStatus: data.previousStatus,
        newStatus: data.proposedStatus,
        timestamp: now,
        note: replyEval?.summary || data.explanation,
        questionId: replyEval?.question_id || payload.questionId,
        questionText: replyEval?.question_text || payload.clarificationQuestion,
        evaluationOutcome: replyEval?.evaluation_outcome,
        detectedIssues: replyEval?.detected_issues,
        issueDetails: replyEval?.issue_details,
        clarificationStatusAfter: replyEval?.clarification_status_label,
        scopeUpdated: replyEval?.scope_updated ?? data.canConfirm,
        followUpQuestion: replyEval?.follow_up_question,
        nextAction: replyEval?.next_action,
      };
      return {
        ...req,
        resolvedAt: data.canConfirm ? now : prev?.resolvedAt,
        resolutionHistory: [newRecord, ...prevHistory],
      };
    });

    const prevDeliverableById = new Map(analysis.brief.deliverables.map((d) => [d.id, d]));
    const prevDeliverableByReq = new Map(
      analysis.brief.deliverables
        .filter((d) => d.linkedRequirementId)
        .map((d) => [d.linkedRequirementId!, d])
    );

    const mergedDeliverables = data.analysis.brief.deliverables.map((d) => {
      const prevD =
        prevDeliverableById.get(d.id) ||
        (d.linkedRequirementId ? prevDeliverableByReq.get(d.linkedRequirementId) : undefined);
      const isCompleted = d.completed || Boolean(prevD?.completed) || prevD?.status === 'Completed';
      const nextStatus = isCompleted
        ? ('Completed' as const)
        : prevD?.status || d.status || ('Pending' as const);
      return {
        ...d,
        completed: isCompleted,
        status: nextStatus,
      };
    });

    updatedAnalysis = {
      ...data.analysis,
      createdAt: analysis.createdAt,
      sourceMode: aiFallbackMode ? 'api-fallback' : 'api-verified',
      requirements: mergedRequirements,
      clarifications: [...data.analysis.clarifications, ...customQuestions],
      brief: {
        ...data.analysis.brief,
        deliverables: mergedDeliverables,
      },
      backendSession: data.session,
      aiProvider: analysis.aiProvider,
      aiFallbackMode,
      aiStatusMessage: data.ai_status_message,
      summaryCounts: data.summary_counts,
      priorityRanking: data.updated_priority_ranking,
      scoringScale: analysis.scoringScale,
      scopeValidation: data.scope_validation ?? data.analysis.scopeValidation,
    };
  }

  return {
    source: 'api',
    requirementId: data.requirementId,
    previousStatus: data.previousStatus,
    proposedStatus: data.proposedStatus,
    extractedEvidence: data.extractedEvidence,
    vagueTerm: data.vagueTerm,
    explanation: data.explanation,
    canConfirm: data.canConfirm,
    workingAssumptionAdded: payload.workingAssumption?.trim() || null,
    replyEvaluation: replyEval,
    updatedAnalysis,
    aiFallbackMode,
    aiStatusMessage: data.ai_status_message,
    scope_validation: data.scope_validation ?? data.analysis?.scopeValidation,
  };
}

/**
 * Explicit local Demo reply evaluator used only for illustrative offline demo mode.
 */
export async function resolveRequirementLocalDemo(
  payload: ResolveRequestPayload,
  analysis: ScopeAnalysis
): Promise<ResolveResponse> {
  const targetReq = analysis.requirements.find((r) => r.id === payload.requirementId);
  if (!targetReq) {
    throw new Error('Selected requirement could not be found in this analysis.');
  }
  const targetQuestion =
    (payload.questionId &&
      analysis.clarifications.find((q) => q.id === payload.questionId)) ||
    analysis.clarifications.find((q) => q.requirementId === payload.requirementId);

  const effectiveQuestion =
    payload.clarificationQuestion && targetQuestion
      ? { ...targetQuestion, question: payload.clarificationQuestion }
      : targetQuestion;

  const priorValidReplies = (targetReq.resolutionHistory || [])
    .filter(
      (rec) =>
        rec.evaluationOutcome !== 'unanswered' &&
        !rec.detectedIssues?.includes('contradictory') &&
        !rec.detectedIssues?.includes('vague') &&
        rec.replyText.trim().length > 0
    )
    .map((rec) => rec.replyText.trim());
  const askedHistory = Array.from(
    new Set([
      ...(targetQuestion?.askedQuestions || []),
      ...(effectiveQuestion?.question ? [effectiveQuestion.question] : []),
    ])
  );

  const result = evaluateClientReplyDemo(
    payload.analysisId,
    targetReq,
    payload.replyText,
    effectiveQuestion,
    priorValidReplies,
    askedHistory
  );
  const trimmedAssumption = payload.workingAssumption?.trim() || null;
  if (!payload.replyText.trim() && trimmedAssumption) {
    return {
      ...result,
      explanation:
        'Logged working assumption separately in the brief; requirement remains unresolved until verified client evidence is provided.',
      workingAssumptionAdded: trimmedAssumption,
    };
  }
  return {
    ...result,
    workingAssumptionAdded: trimmedAssumption,
  };
}

/**
 * POST /api/v1/brief
 * Generates or refreshes the structured Project Brief from confirmed backend evidence.
 */
export async function generateBrief(payload: BriefRequestPayload): Promise<BriefResponse> {
  const validDeliverables = payload.editedDeliverables
    ?.filter((d) => d.text.trim().length > 0)
    .map((d) => ({
      deliverable_id: d.id,
      text: d.text.trim(),
      completed: d.completed || d.status === 'Completed',
      linked_slot_id: d.linkedRequirementId || '',
      verified_evidence: d.verifiedEvidence || '',
      name: d.name,
      description: d.description,
      related_requirement: d.relatedRequirement,
      status: d.completed ? 'Completed' : d.status || 'Pending',
    }));

  const data = await executeJsonFetch<RawBriefPayload>(
    `${API_BASE}/api/v1/brief`,
    {
      method: 'POST',
      headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        session: buildSyncedSessionPayload(payload.analysis),
        edited_overview: payload.editedOverview,
        edited_deliverables: validDeliverables,
        edited_working_assumptions: payload.editedWorkingAssumptions,
      }),
    },
    15000
  );

  if (!data?.brief) {
    throw new ApiHttpError(500, 'Backend returned an invalid project brief payload.');
  }

  return {
    source: 'api',
    brief: data.brief,
    aiFallbackMode: Boolean(data.ai_fallback_mode),
    scope_validation: data.scope_validation,
  };
}

/**
 * Explicit local Demo brief builder used only when backend is unavailable in Demo Mode.
 */
export async function generateBriefLocalDemo(
  payload: BriefRequestPayload
): Promise<BriefResponse> {
  const brief = buildBriefFromAnalysis(
    payload.analysis.title,
    payload.analysis.rawRequest,
    payload.analysis.requirements,
    payload.analysis.clarifications,
    payload.analysis.brief
  );
  return {
    source: 'demo-local',
    brief,
  };
}

/**
 * GET /api/v1/auth/status
 * Queries whether server-side Demo Account login or optional temporary demo session is enabled.
 */
export async function fetchDemoAuthStatus(): Promise<DemoAuthStatus> {
  return executeJsonFetch<DemoAuthStatus>(
    `${API_BASE}/api/v1/auth/status`,
    { method: 'GET' },
    5000
  );
}

/**
 * POST /api/v1/auth/login
 * Primary access method: authenticates against server-side Pre-Created Demo Account credentials.
 */
export async function loginDemoAccount(
  email: string,
  password: string
): Promise<DemoAuthTokenResponse> {
  return executeJsonFetch<DemoAuthTokenResponse>(
    `${API_BASE}/api/v1/auth/login`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    },
    8000
  );
}

/**
 * POST /api/v1/auth/demo-session
 * Optional, disabled-by-default temporary credential-less demo session.
 */
export async function startTemporaryDemoSession(): Promise<DemoAuthTokenResponse> {
  return executeJsonFetch<DemoAuthTokenResponse>(
    `${API_BASE}/api/v1/auth/demo-session`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
    8000
  );
}

/**
 * GET /api/v1/auth/session
 * Validates the currently held in-memory demo Bearer token.
 */
export async function fetchCurrentDemoSession(
  tokenOverride?: string
): Promise<{ authenticated: boolean; session: DemoSessionInfo }> {
  return executeJsonFetch<{ authenticated: boolean; session: DemoSessionInfo }>(
    `${API_BASE}/api/v1/auth/session`,
    {
      method: 'GET',
      headers: buildRequestHeaders({}, tokenOverride),
    },
    5000
  );
}

/**
 * POST /api/v1/auth/logout
 * Revokes the active demo Bearer token on the server.
 */
export async function logoutDemoAccount(tokenOverride?: string): Promise<void> {
  const token = tokenOverride ?? activeDemoBearerToken;
  if (!token) return;
  try {
    await executeJsonFetch<{ status: string }>(
      `${API_BASE}/api/v1/auth/logout`,
      {
        method: 'POST',
        headers: buildRequestHeaders({ 'Content-Type': 'application/json' }, token),
        body: JSON.stringify({}),
      },
      5000
    );
  } catch {
    // Token may already be expired or server restarting; caller always clears local state
  }
}

/**
 * GET /api/v1/auth/demo-workspace
 * Loads the predefined zero-AI demo workspace fixture for the authenticated Demo Account.
 */
export async function fetchDemoWorkspaceSeed(tokenOverride?: string): Promise<AnalyzeResponse> {
  const data = await executeJsonFetch<RawAnalyzePayload>(
    `${API_BASE}/api/v1/auth/demo-workspace`,
    {
      method: 'GET',
      headers: buildRequestHeaders({}, tokenOverride),
    },
    8000
  );
  return hydrateAnalyzePayload(data);
}
