export type PageId =
  | 'landing'
  | 'dashboard'
  | 'new-analysis'
  | 'results'
  | 'intelligence'
  | 'clarification'
  | 'reply'
  | 'brief';

export type RequirementStatus = 'Confirmed' | 'Unclear' | 'Missing';

export type EvidenceClassification =
  | 'CONFIRMED'
  | 'UNSUPPORTED'
  | 'UNCLEAR'
  | 'CONFLICTING';

export type ClarificationStatus = 'Pending' | 'Asked' | 'Answered' | 'Deferred';

export type AnalysisSourceMode = 'demo-illustrative' | 'api-verified' | 'api-fallback';

export type ReplyEvaluationOutcome =
  | 'answered'
  | 'partially_answered'
  | 'unanswered'
  | 'unclear';

export type ReplyIssueType =
  | 'incomplete'
  | 'vague'
  | 'irrelevant'
  | 'contradictory';

export interface ReplyEvaluationDetails {
  question_id: string;
  slot_id: string;
  question_text: string;
  client_reply: string;
  evaluation_outcome: ReplyEvaluationOutcome;
  detected_issues: ReplyIssueType[];
  issue_details: string[];
  addressed_aspects: string[];
  missing_aspects: string[];
  recommended_workflow_status: string;
  clarification_status_label: ClarificationStatus;
  scope_updated: boolean;
  summary: string;
  evaluated_at: string;
  follow_up_question?: string | null;
  next_action?: string | null;
}

export interface ResolutionRecord {
  id: string;
  replyText: string;
  extractedEvidence: string | null;
  previousStatus: RequirementStatus;
  newStatus: RequirementStatus;
  timestamp: string;
  note: string;
  questionId?: string;
  questionText?: string;
  evaluationOutcome?: ReplyEvaluationOutcome;
  detectedIssues?: ReplyIssueType[];
  issueDetails?: string[];
  clarificationStatusAfter?: ClarificationStatus;
  scopeUpdated?: boolean;
  followUpQuestion?: string | null;
  nextAction?: string | null;
}

export interface ConflictDetails {
  slot_id: string;
  requirement_name: string;
  statement_a: string;
  evidence_a: string;
  statement_b: string;
  evidence_b: string;
  explanation: string;
  clarification_question: string;
}

export interface AssumptionDetails {
  inferred_requirement: string;
  reason_unsupported: string;
  available_evidence: string | null;
}

export interface ScopeValidationReport {
  classification_counts: {
    CONFIRMED: number;
    UNSUPPORTED: number;
    UNCLEAR: number;
    CONFLICTING: number;
    total: number;
  };
  confirmed_requirements: Array<{
    slot_id: string;
    requirement_name: string;
    exact_evidence: string;
    supporting_context: string[];
    reason: string;
  }>;
  unsupported_assumptions: Array<{
    id: string;
    slot_id: string;
    requirement_name: string;
    inferred_requirement: string;
    reason_unsupported: string;
    available_evidence: string | null;
    clarification_question: string;
  }>;
  unclear_statements: Array<{
    slot_id: string;
    requirement_name: string;
    original_statement: string;
    supporting_context: string[];
    missing_information: string;
    vague_terms: string[];
    clarification_question: string;
  }>;
  conflicting_information: Array<{
    slot_id: string;
    requirement_name: string;
    statement_a: string;
    evidence_a: string;
    statement_b: string;
    evidence_b: string;
    explanation: string;
    clarification_question: string;
  }>;
  is_scope_ready_for_lock: boolean;
}

export interface RequirementItem {
  id: string;
  name: string;
  category: string;
  status: RequirementStatus;
  evidence: string | null;
  vagueTerm: string | null;
  explanation: string;
  riskNote: string;
  ambiguity: number; // A (1-3)
  scopeImpact: number; // S (1-3)
  relativeEffort: number; // E (1-3)
  resolvedAt?: string;
  resolutionHistory?: ResolutionRecord[];
  evidenceClassification?: EvidenceClassification;
  supportingContext?: string[];
  missingInformation?: string | null;
  conflictDetails?: ConflictDetails | null;
  assumptionDetails?: AssumptionDetails | null;
}

export interface ClarificationQuestion {
  id: string;
  requirementId: string;
  requirementName: string;
  question: string;
  whyItMatters: string;
  suggestedOptions: string[];
  status: ClarificationStatus;
  isCustom?: boolean;
  evaluationOutcome?: ReplyEvaluationOutcome | null;
  evaluationIssues?: ReplyIssueType[];
  evaluationSummary?: string | null;
  lastEvaluatedAt?: string | null;
  askedQuestions?: string[];
  nextAction?: string | null;
}

export type DeliverableStatus = 'Pending' | 'In Progress' | 'Completed';

export interface BriefDeliverable {
  id: string;
  text: string;
  completed: boolean;
  linkedRequirementId?: string;
  name?: string;
  description?: string;
  relatedRequirement?: string;
  status?: DeliverableStatus;
  verifiedEvidence?: string;
}

export interface StructuredProjectBrief {
  project_title?: string;
  client_name?: string;
  generated_at?: string;
  project_overview: string;
  project_objectives: string[];
  confirmed_requirements: Array<{
    slot_id: string;
    requirement_name: string;
    category: string;
    exact_evidence: string;
    supporting_context: string[];
    summary: string;
  }>;
  project_scope: string[];
  functional_requirements: Array<{
    slot_id: string;
    requirement_name: string;
    evidence: string;
    details: string;
  }>;
  non_functional_requirements: Array<{
    slot_id: string;
    requirement_name: string;
    evidence: string;
    details: string;
  }>;
  expected_features: string[];
  deliverables: Array<{
    deliverable_id: string;
    name: string;
    description: string;
    related_requirement: string;
    linked_slot_id?: string;
    status: DeliverableStatus;
    completed: boolean;
    verified_evidence?: string;
    text: string;
  }>;
  technology_requirements: string[];
  client_responsibilities: string[];
  pending_clarification_points: Array<{
    question_id: string;
    slot_id: string;
    requirement_name: string;
    question: string;
    status: string;
    evaluation_outcome?: string | null;
    evaluation_summary?: string | null;
  }>;
  unclear_statements: ScopeValidationReport['unclear_statements'];
  unsupported_assumptions: ScopeValidationReport['unsupported_assumptions'];
  conflicting_requirements: ScopeValidationReport['conflicting_information'];
  project_limitations_and_exclusions: string[];
  important_notes: string[];
  scope_ready_for_lock?: boolean;
}

export interface ProjectBrief {
  overview: string;
  deliverables: BriefDeliverable[];
  workingAssumptions: string[];
  lastUpdated: string;
  structuredBrief?: StructuredProjectBrief;
}

export interface BackendSummaryCounts {
  Confirmed: number;
  Unclear: number;
  Missing: number;
  total: number;
}

export interface BackendPriorityItem {
  rank: number;
  slot_id: string;
  requirement_name: string;
  status: RequirementStatus;
  ambiguity_score: number;
  scope_impact_score: number;
  relative_effort_score: number;
  priority_score: number;
  formula_breakdown: string;
  ambiguity_reason?: string;
  scope_impact_reason?: string;
  relative_effort_reason?: string;
  ranking_reason?: string;
  heuristic_notice?: string;
}

export interface ScopeAnalysis {
  id: string;
  title: string;
  clientName: string;
  createdAt: string;
  updatedAt: string;
  sourceMode: AnalysisSourceMode;
  rawRequest: string;
  requirements: RequirementItem[];
  clarifications: ClarificationQuestion[];
  brief: ProjectBrief;
  backendSession?: Record<string, unknown>;
  aiProvider?: string;
  aiFallbackMode?: boolean;
  aiStatusMessage?: string;
  summaryCounts?: BackendSummaryCounts;
  priorityRanking?: BackendPriorityItem[];
  scoringScale?: Record<string, string>;
  rejectedEvidenceCount?: number;
  scopeValidation?: ScopeValidationReport;
}

export interface ActivityEntry {
  id: string;
  analysisId: string;
  analysisTitle: string;
  action: string;
  detail: string;
  timestamp: string;
}

export interface HealthResponse {
  status: 'ok' | 'unavailable';
  mode: 'api' | 'demo-local';
  apiVersion?: string;
  aiProvider?: string;
  aiConfigured?: boolean;
  timestamp: string;
  message: string;
}

export interface AnalyzeRequestPayload {
  title?: string;
  clientName?: string;
  rawRequest: string;
}

export interface AnalyzeResponse {
  source: 'api' | 'demo-local';
  analysis: ScopeAnalysis;
  aiFallbackMode: boolean;
  aiStatusMessage?: string;
}

export interface ResolveRequestPayload {
  analysisId: string;
  requirementId: string;
  replyText: string;
  workingAssumption?: string;
  questionId?: string;
  clarificationQuestion?: string;
  evaluationMode?: 'interactive' | 'legacy';
}

export interface ResolveResponse {
  source: 'api' | 'demo-local';
  requirementId: string;
  previousStatus: RequirementStatus;
  proposedStatus: RequirementStatus;
  extractedEvidence: string | null;
  vagueTerm: string | null;
  explanation: string;
  canConfirm: boolean;
  workingAssumptionAdded?: string | null;
  replyEvaluation?: ReplyEvaluationDetails | null;
  updatedAnalysis?: ScopeAnalysis;
  aiFallbackMode?: boolean;
  aiStatusMessage?: string;
  scope_validation?: ScopeValidationReport;
}

export interface BriefRequestPayload {
  analysis: ScopeAnalysis;
  editedOverview?: string;
  editedDeliverables?: BriefDeliverable[];
  editedWorkingAssumptions?: string[];
}

export interface BriefResponse {
  source: 'api' | 'demo-local';
  brief: ProjectBrief;
  aiFallbackMode?: boolean;
  scope_validation?: ScopeValidationReport;
}

export interface DemoAuthStatus {
  demo_auth_configured: boolean;
  credential_login_enabled: boolean;
  allow_public_demo_session: boolean;
  session_ttl_seconds: number;
  rate_limit_max: number;
  rate_limit_window_seconds: number;
}

export interface DemoSessionInfo {
  sub: string;
  email: string;
  role: string;
  is_admin: boolean;
  permissions: string[];
  auth_mode: 'credentialed' | 'temporary_session';
  iat: number;
  exp: number;
}

export interface DemoAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  session: DemoSessionInfo;
}

export function calculatePriority(
  req: Pick<RequirementItem, 'ambiguity' | 'scopeImpact' | 'relativeEffort'>
): number {
  return req.ambiguity * (req.scopeImpact + req.relativeEffort);
}
