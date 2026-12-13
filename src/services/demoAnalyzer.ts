import {
  BriefDeliverable,
  ClarificationQuestion,
  ClarificationStatus,
  ConflictDetails,
  DeliverableStatus,
  EvidenceClassification,
  ProjectBrief,
  ReplyEvaluationDetails,
  ReplyEvaluationOutcome,
  ReplyIssueType,
  RequirementItem,
  RequirementStatus,
  ResolveResponse,
  ScopeAnalysis,
  ScopeValidationReport,
  StructuredProjectBrief,
} from '../types/parallax';

const CANONICAL_EXAMPLE = 'Build a modern, mobile-friendly website quickly.';

const VAGUE_TERMS_DICT: Array<{ term: string; category: string; why: string }> = [
  { term: 'modern', category: 'Design', why: 'Subjective aesthetic descriptor with no visual reference, layout density, or brand guidelines.' },
  { term: 'quickly', category: 'Timeline', why: 'Relative urgency without a calendar date, milestone window, or launch dependency.' },
  { term: 'asap', category: 'Timeline', why: 'Unbounded urgency that creates misaligned delivery expectations.' },
  { term: 'soon', category: 'Timeline', why: 'No concrete target date or review cadence specified.' },
  { term: 'fast', category: 'Performance / Timeline', why: 'Ambiguous between delivery speed and runtime performance metrics.' },
  { term: 'clean', category: 'Design', why: 'Subjective visual preference without typography, spacing, or component references.' },
  { term: 'sleek', category: 'Design', why: 'Aesthetic adjective lacking concrete reference sites or design tokens.' },
  { term: 'simple', category: 'Scope', why: 'Clients often call complex workflows "simple" without listing states or edge cases.' },
  { term: 'user-friendly', category: 'UX', why: 'General usability goal with no defined user personas, accessibility level, or flows.' },
  { term: 'seamless', category: 'Integration / UX', why: 'Hides technical complexity around data sync, error handling, and edge states.' },
  { term: 'scalable', category: 'Architecture', why: 'Undefined traffic volume, concurrency, or growth horizon.' },
  { term: 'affordable', category: 'Budget', why: 'No numeric budget range or phased scope constraint.' },
  { term: 'budget-friendly', category: 'Budget', why: 'No ceiling or trade-off priority established.' },
  { term: 'flexible', category: 'Scope', why: 'Unclear which fields, layouts, or workflows must be configurable.' },
  { term: 'professional', category: 'Design / Content', why: 'Unclear visual tone, photography needs, and brand assets.' },
];

function extractQuotedMatch(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[0]) {
      return match[0].trim();
    }
  }
  return null;
}

function extractContextSnippetDemo(rawRequest: string, quote: string | null): string[] {
  if (!rawRequest || !quote) return [];
  const idx = rawRequest.toLowerCase().indexOf(quote.toLowerCase());
  if (idx === -1) return [];
  const sentences = rawRequest.split(/(?<=[.!?\n])\s+/);
  let cursor = 0;
  for (const s of sentences) {
    const end = cursor + s.length;
    if (idx >= cursor && idx <= end + 1) {
      const trimmed = s.trim();
      return trimmed ? [trimmed] : [];
    }
    cursor = end + 1;
  }
  const start = Math.max(0, idx - 60);
  const stop = Math.min(rawRequest.length, idx + quote.length + 60);
  return [rawRequest.slice(start, stop).trim()];
}

const DEMO_POLARITY_CONFLICT_RULES: Array<{
  topicKey: string;
  requirementName: string;
  category: string;
  posRe: RegExp;
  negRe: RegExp;
}> = [
  {
    topicKey: 'registration',
    requirementName: 'User accounts / registration',
    category: 'Technical',
    posRe:
      /\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?)\b(?=[^.!?\n]*(?:\b(?:is|are|must\s+be|should\s+be|will\s+be)\s+(?:required|mandatory|needed|enabled)|\b(?:required|mandatory|needed)\b))|\b(?:require|must\s+have|must\s+support|must\s+include|need)\s+(?:user\s+)?(?:registration|login|user\s+accounts?)\b/i,
    negRe:
      /\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?)\s+(?:is\s+not\s+required|are\s+not\s+required|not\s+required|not\s+needed|optional|disabled|unnecessary)\b|\b(?:no|without|skip|browse\s+without|guest\s+checkout\s+without)\s+(?:user\s+)?(?:registration|login|accounts?|sign[\s-]?up)\b/i,
  },
  {
    topicKey: 'payments',
    requirementName: 'Payment / checkout integration',
    category: 'Integrations',
    posRe:
      /\b(?:upi(?:\s+payments?)?|online\s+payments?|payment\s+(?:gateway|processing)|stripe|paypal|checkout)\b(?=[^.!?\n]*\b(?:required|mandatory|needed|supported|support|accept|include|must|enable)\b)|\b(?:support|accept|include|require|enable|need)\s+(?:upi(?:\s+payments?)?|online\s+payments?|stripe|paypal|checkout)\b/i,
    negRe:
      /\b(?:no|without|not\s+accept|disable|exclude)\s+(?:upi(?:\s+payments?)?|online\s+payments?|payments?|checkout)\b|\b(?:upi(?:\s+payments?)?|online\s+payments?|payments?|checkout)\s+(?:is\s+not\s+required|not\s+needed|disabled|not\s+supported)\b/i,
  },
  {
    topicKey: 'mobile',
    requirementName: 'Mobile responsiveness',
    category: 'Technical',
    posRe: /\b(?:mobile-friendly|mobile\s+responsive|responsive\s+(?:design|layout)|mobile\s+support|mobile-first)\b/i,
    negRe: /\b(?:desktop[\s-]only|not\s+mobile|no\s+mobile|skip\s+mobile|mobile\s+(?:is\s+)?not\s+(?:needed|required))\b/i,
  },
];

function detectDemoConflictsInRequest(rawRequest: string): Map<string, ConflictDetails> {
  const conflicts = new Map<string, ConflictDetails>();
  const clauses = rawRequest
    .split(/(?<=[.!?\n;])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const rule of DEMO_POLARITY_CONFLICT_RULES) {
    let stmtA: string | null = null;
    let evA: string | null = null;
    let stmtB: string | null = null;
    let evB: string | null = null;

    for (const clause of clauses) {
      const mNeg = clause.match(rule.negRe);
      if (mNeg && !evB) {
        stmtB = clause;
        evB = mNeg[0].trim();
        continue;
      }
      const mPos = clause.match(rule.posRe);
      if (mPos && !evA) {
        stmtA = clause;
        evA = mPos[0].trim();
      }
    }

    if (stmtA && evA && stmtB && evB) {
      conflicts.set(rule.topicKey, {
        slot_id: rule.topicKey,
        requirement_name: rule.requirementName,
        statement_a: stmtA,
        evidence_a: evA,
        statement_b: stmtB,
        evidence_b: evB,
        explanation: `Contradictory statements found for ${rule.requirementName}: "${evA}" vs "${evB}". Neither statement is selected automatically.`,
        clarification_question: `Your request contains conflicting statements for ${rule.requirementName}: "${stmtA}" versus "${stmtB}". Which requirement should be included in the confirmed scope?`,
      });
    }
  }

  // Page count conflict
  const pageMatches: Array<{ num: string; clause: string; quote: string }> = [];
  for (const clause of clauses) {
    const matches = clause.matchAll(/\b(?:(\d+)\s*[-\s]?(?:pages?|screens?|views?)|(single|one)[-\s]page)\b/gi);
    for (const m of matches) {
      const num = m[1] || '1';
      if (!pageMatches.some((p) => p.num === num)) {
        pageMatches.push({ num, clause, quote: m[0].trim() });
      }
    }
  }
  if (pageMatches.length >= 2) {
    const [a, b] = pageMatches;
    conflicts.set('page_count', {
      slot_id: 'page_count',
      requirement_name: 'Number of pages',
      statement_a: a.clause,
      evidence_a: a.quote,
      statement_b: b.clause,
      evidence_b: b.quote,
      explanation: `Conflicting page counts detected: "${a.quote}" versus "${b.quote}".`,
      clarification_question: `Your message mentions both "${a.quote}" and "${b.quote}". How many total pages should be included in Phase 1?`,
    });
  }

  return conflicts;
}

export function classifyRequirementDemo(req: RequirementItem): EvidenceClassification {
  if (req.conflictDetails) return 'CONFLICTING';
  if (req.status === 'Confirmed') return 'CONFIRMED';
  if (req.assumptionDetails || req.status === 'Missing') return 'UNSUPPORTED';
  return 'UNCLEAR';
}

export function enrichRequirementsValidationDemo(
  rawRequest: string,
  requirements: RequirementItem[]
): RequirementItem[] {
  return requirements.map((req) => {
    const cls = classifyRequirementDemo(req);
    const context =
      req.supportingContext && req.supportingContext.length > 0
        ? req.supportingContext
        : extractContextSnippetDemo(rawRequest, req.evidence);

    let missingInfo = req.missingInformation ?? null;
    if (cls === 'CONFIRMED') {
      missingInfo = null;
    } else if (cls === 'CONFLICTING' && req.conflictDetails) {
      missingInfo = req.conflictDetails.explanation;
    } else if (cls === 'UNCLEAR') {
      missingInfo =
        missingInfo ||
        (req.vagueTerm
          ? `Clarify measurable acceptance criteria for "${req.vagueTerm}".`
          : 'Concrete measurable specifics are missing.');
    } else if (!missingInfo) {
      missingInfo = `No supporting evidence for ${req.name.toLowerCase()} was stated in client text.`;
    }

    return {
      ...req,
      evidenceClassification: cls,
      supportingContext: context,
      missingInformation: missingInfo,
    };
  });
}

export function buildScopeValidationReportDemo(
  requirements: RequirementItem[],
  clarifications: ClarificationQuestion[],
  workingAssumptions: string[]
): ScopeValidationReport {
  const qByReq = new Map(clarifications.map((q) => [q.requirementId, q.question]));
  const counts = { CONFIRMED: 0, UNSUPPORTED: 0, UNCLEAR: 0, CONFLICTING: 0, total: requirements.length };

  const confirmed_requirements: ScopeValidationReport['confirmed_requirements'] = [];
  const unsupported_assumptions: ScopeValidationReport['unsupported_assumptions'] = [];
  const unclear_statements: ScopeValidationReport['unclear_statements'] = [];
  const conflicting_information: ScopeValidationReport['conflicting_information'] = [];

  for (const req of requirements) {
    const cls = req.evidenceClassification || classifyRequirementDemo(req);
    counts[cls] += 1;

    if (cls === 'CONFIRMED') {
      confirmed_requirements.push({
        slot_id: req.id,
        requirement_name: req.name,
        exact_evidence: req.evidence ? `"${req.evidence}"` : '',
        supporting_context: req.supportingContext || [],
        reason: req.explanation,
      });
    } else if (cls === 'CONFLICTING' && req.conflictDetails) {
      conflicting_information.push({
        slot_id: req.id,
        requirement_name: req.name,
        statement_a: req.conflictDetails.statement_a,
        evidence_a: req.conflictDetails.evidence_a,
        statement_b: req.conflictDetails.statement_b,
        evidence_b: req.conflictDetails.evidence_b,
        explanation: req.conflictDetails.explanation,
        clarification_question: req.conflictDetails.clarification_question || qByReq.get(req.id) || '',
      });
    } else if (cls === 'UNCLEAR') {
      unclear_statements.push({
        slot_id: req.id,
        requirement_name: req.name,
        original_statement: req.evidence ? `"${req.evidence}"` : req.name,
        supporting_context: req.supportingContext || [],
        missing_information: req.missingInformation || req.explanation,
        vague_terms: req.vagueTerm ? [req.vagueTerm] : [],
        clarification_question: qByReq.get(req.id) || '',
      });
    } else {
      unsupported_assumptions.push({
        id: `unsup-${req.id}`,
        slot_id: req.id,
        requirement_name: req.name,
        inferred_requirement: req.assumptionDetails?.inferred_requirement || req.name,
        reason_unsupported:
          req.assumptionDetails?.reason_unsupported || req.missingInformation || req.explanation,
        available_evidence: req.evidence,
        clarification_question: qByReq.get(req.id) || '',
      });
    }
  }

  workingAssumptions.forEach((wa, idx) => {
    unsupported_assumptions.push({
      id: `unsup-wa-${idx + 1}`,
      slot_id: 'working_assumption',
      requirement_name: 'Working Assumption',
      inferred_requirement: wa,
      reason_unsupported:
        'Logged as a working assumption without verified client confirmation; excluded from confirmed scope.',
      available_evidence: null,
      clarification_question: '',
    });
  });

  return {
    classification_counts: counts,
    confirmed_requirements,
    unsupported_assumptions,
    unclear_statements,
    conflicting_information,
    is_scope_ready_for_lock:
      counts.CONFLICTING === 0 && counts.UNCLEAR === 0 && counts.CONFIRMED > 0,
  };
}

function buildClarificationsForRequirements(requirements: RequirementItem[]): ClarificationQuestion[] {
  const unresolved = requirements.filter((r) => r.status !== 'Confirmed');

  return unresolved.map((req, idx) => {
    const lower = req.name.toLowerCase();

    if (lower.includes('design') || lower.includes('brand') || lower.includes('ui')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: req.vagueTerm
          ? `You mentioned "${req.vagueTerm}" for the visual direction. Could you share 2–3 reference websites you like and confirm whether brand guidelines (logo, colors, fonts) already exist?`
          : 'Do you have existing brand guidelines, typography, and color palettes, or should visual direction be included in scope?',
        whyItMatters: 'Prevents subjective redesign cycles after layout implementation begins.',
        suggestedOptions: [
          'We have a Figma / brand kit ready',
          'Here are 2–3 reference URLs to guide style',
          'Need visual direction proposed as part of scope',
        ],
        status: 'Pending',
      };
    }

    if (lower.includes('deadline') || lower.includes('timeline') || lower.includes('launch')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: req.vagueTerm
          ? `To plan milestones around "${req.vagueTerm}", what is your target launch date, and is it tied to a fixed external event?`
          : 'What is your target launch date, and how quickly can your team turn around feedback between review rounds?',
        whyItMatters: 'Establishes realistic sprint pacing, review windows, and rush-fee boundaries.',
        suggestedOptions: [
          'Target launch within 3–4 weeks',
          'Fixed launch date (please specify calendar date)',
          'Flexible timeline — quality over speed',
        ],
        status: 'Pending',
      };
    }

    if (lower.includes('page') || lower.includes('screen') || lower.includes('view')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: 'How many distinct pages or unique layout templates are required for the initial launch (for example: Home, About, Services, Contact)?',
        whyItMatters: 'Page count and unique layout complexity directly drive design and build effort.',
        suggestedOptions: [
          'Single-page landing site (4–6 sections)',
          'Standard 4–5 page marketing site',
          '6+ pages or dynamic CMS collections',
        ],
        status: 'Pending',
      };
    }

    if (lower.includes('content') || lower.includes('copy')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: 'Who will provide final copywriting, imagery, and product assets—and when will those assets be ready before build?',
        whyItMatters: 'Missing or late client copy is the most common cause of stalled website launches.',
        suggestedOptions: [
          'Client will supply final copy and images before design',
          'Client provides rough draft; freelancer edits for web',
          'Copywriting and asset sourcing should be quoted separately',
        ],
        status: 'Pending',
      };
    }

    if (lower.includes('hosting') || lower.includes('domain') || lower.includes('deploy')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: 'Where should the finished site be hosted, and do you already have domain/DNS access ready?',
        whyItMatters: 'Avoids launch-day delays around registrar access, SSL, or CMS hosting fees.',
        suggestedOptions: [
          'Client already has hosting & domain (Vercel / Netlify / Webflow / WP)',
          'Need recommendation and initial setup included',
        ],
        status: 'Pending',
      };
    }

    if (lower.includes('budget')) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: 'Do you have an allocated budget range for this phase so we can align deliverables accordingly?',
        whyItMatters: 'Ensures proposed technical architecture and polish match financial constraints.',
        suggestedOptions: [
          'Under $2,500 (focused MVP scope)',
          '$2,500 – $6,000 (custom responsive build)',
          '$6,000+ (full custom design + integrations)',
        ],
        status: 'Pending',
      };
    }

    if (req.conflictDetails?.clarification_question) {
      return {
        id: `clar-${req.id}-${idx}`,
        requirementId: req.id,
        requirementName: req.name,
        question: req.conflictDetails.clarification_question,
        whyItMatters: req.riskNote,
        suggestedOptions: [
          `Confirm: ${req.conflictDetails.evidence_a}`,
          `Confirm: ${req.conflictDetails.evidence_b}`,
          'Neither / clarify alternative',
        ],
        status: 'Pending',
      };
    }

    return {
      id: `clar-${req.id}-${idx}`,
      requirementId: req.id,
      requirementName: req.name,
      question: `Could you clarify the exact scope and acceptance criteria for "${req.name}"${req.vagueTerm ? ` (currently described as "${req.vagueTerm}")` : ''}?`,
      whyItMatters: req.riskNote,
      suggestedOptions: [
        'Required for initial launch (Phase 1)',
        'Nice-to-have for Phase 2 after launch',
        'Out of scope for this engagement',
      ],
      status: 'Pending',
    };
  });
}

export function buildBriefFromAnalysis(
  title: string,
  rawRequest: string,
  requirements: RequirementItem[],
  clarifications: ClarificationQuestion[],
  existingBrief?: Partial<ProjectBrief>,
  clientName?: string
): ProjectBrief {
  const confirmed = requirements.filter((r) => r.status === 'Confirmed');
  const unresolved = requirements.filter((r) => r.status !== 'Confirmed');
  const confirmedById = new Map(confirmed.map((r) => [r.id, r]));

  const rawDeliverables: BriefDeliverable[] =
    existingBrief?.deliverables && existingBrief.deliverables.length > 0
      ? existingBrief.deliverables.map((d) => {
          const linked = d.linkedRequirementId ? confirmedById.get(d.linkedRequirementId) : undefined;
          const completed = d.completed || d.status === 'Completed';
          const status: DeliverableStatus = completed
            ? 'Completed'
            : d.status || 'Pending';
          return {
            ...d,
            completed,
            status,
            name: d.name || linked?.name || d.text,
            description:
              d.description ||
              (linked
                ? `${linked.explanation} Verified evidence: "${linked.evidence}".`
                : d.text),
            relatedRequirement:
              d.relatedRequirement || linked?.name || 'Custom Confirmed Deliverable',
            verifiedEvidence: d.verifiedEvidence || linked?.evidence || undefined,
          };
        })
      : confirmed.map((req, index) => ({
          id: `del-${req.id}-${index}`,
          text: `${req.name} (evidenced by "${req.evidence}")`,
          completed: false,
          linkedRequirementId: req.id,
          name: `${req.name} Deliverable`,
          description: `${req.explanation} Verified quote: "${req.evidence}".`,
          relatedRequirement: req.name,
          status: 'Pending' as const,
          verifiedEvidence: req.evidence || undefined,
        }));

  const defaultOverview =
    existingBrief?.overview ||
    `Project "${title}" based strictly on verified client evidence. ${confirmed.length} requirement${confirmed.length === 1 ? '' : 's'} confirmed from client statements; ${requirements.length - confirmed.length} item${requirements.length - confirmed.length === 1 ? '' : 's'} remain open pending client clarification.`;

  const defaultAssumptions =
    existingBrief?.workingAssumptions && existingBrief.workingAssumptions.length > 0
      ? existingBrief.workingAssumptions
      : [
          'Work proceeds only on confirmed deliverables; unconfirmed items are excluded from fixed pricing.',
          'Client feedback turnaround is assumed within 2 business days per milestone.',
          'Third-party hosting, font licenses, and paid plugins are billed directly to the client.',
        ];

  const report = buildScopeValidationReportDemo(requirements, clarifications, defaultAssumptions);
  const openQuestions = clarifications.filter(
    (q) => q.status !== 'Answered' && q.status !== 'Deferred'
  );
  const lastUpdated = new Date().toISOString();

  const lowerMatch = (req: RequirementItem, keys: string[]) => {
    const n = req.name.toLowerCase();
    const c = req.category.toLowerCase();
    return keys.some((k) => n.includes(k) || c.includes(k));
  };

  const structuredBrief: StructuredProjectBrief = {
    project_title: title,
    client_name: clientName || 'Client Inquiry',
    generated_at: lastUpdated,
    project_overview: defaultOverview,
    project_objectives: confirmed
      .filter((r) => lowerMatch(r, ['deliverable', 'website', 'timeline', 'audience', 'strategy']))
      .map((r) => `${r.name}: ${r.explanation} (Evidence: "${r.evidence}")`),
    confirmed_requirements: report.confirmed_requirements.map((item) => {
      const matchReq = confirmedById.get(item.slot_id);
      return {
        slot_id: item.slot_id,
        requirement_name: item.requirement_name,
        category: matchReq?.category || 'General',
        exact_evidence: item.exact_evidence,
        supporting_context: item.supporting_context,
        summary: item.reason,
      };
    }),
    project_scope: confirmed.map((r) => `${r.name} — Verified evidence: "${r.evidence}"`),
    functional_requirements: confirmed
      .filter((r) =>
        lowerMatch(r, ['deliverable', 'scope', 'page', 'feature', 'form', 'booking', 'account', 'integration'])
      )
      .map((r) => ({
        slot_id: r.id,
        requirement_name: r.name,
        evidence: `"${r.evidence}"`,
        details: r.explanation,
      })),
    non_functional_requirements: confirmed
      .filter((r) =>
        lowerMatch(r, ['technical', 'mobile', 'responsive', 'design', 'brand', 'seo', 'timeline', 'hosting'])
      )
      .map((r) => ({
        slot_id: r.id,
        requirement_name: r.name,
        evidence: `"${r.evidence}"`,
        details: r.explanation,
      })),
    expected_features: confirmed
      .filter((r) =>
        lowerMatch(r, ['deliverable', 'feature', 'form', 'integration', 'page', 'cms', 'payment', 'booking'])
      )
      .map((r) => `${r.name} — "${r.evidence}"`),
    deliverables: rawDeliverables.map((d) => ({
      deliverable_id: d.id,
      name: d.name || d.text,
      description: d.description || d.text,
      related_requirement: d.relatedRequirement || 'Confirmed Requirement',
      linked_slot_id: d.linkedRequirementId,
      status: d.status || (d.completed ? 'Completed' : 'Pending'),
      completed: d.completed,
      verified_evidence: d.verifiedEvidence,
      text: d.text,
    })),
    technology_requirements: confirmed
      .filter((r) => lowerMatch(r, ['mobile', 'cms', 'payment', 'integration', 'hosting', 'seo']))
      .map((r) => `${r.name}: "${r.evidence}"`),
    client_responsibilities: confirmed
      .filter((r) => lowerMatch(r, ['content', 'copy', 'media', 'brand', 'design assets', 'hosting']))
      .map((r) => `${r.name}: "${r.evidence}"`),
    pending_clarification_points: openQuestions.map((q) => ({
      question_id: q.id,
      slot_id: q.requirementId,
      requirement_name: q.requirementName,
      question: q.question,
      status: q.status,
      evaluation_outcome: q.evaluationOutcome,
      evaluation_summary: q.evaluationSummary,
    })),
    unclear_statements: report.unclear_statements,
    unsupported_assumptions: report.unsupported_assumptions,
    conflicting_requirements: report.conflicting_information,
    project_limitations_and_exclusions: [
      ...(unresolved.length > 0
        ? [
            `${unresolved.length} unresolved requirement(s) remain outside confirmed scope until clarified by the client.`,
          ]
        : []),
      ...(defaultAssumptions.length > 0
        ? [
            `${defaultAssumptions.length} working assumption(s) are tracked separately and excluded from fixed deliverables.`,
          ]
        : []),
      ...(report.conflicting_information.length > 0
        ? [
            `${report.conflicting_information.length} conflicting requirement(s) are blocked from deliverables until resolved.`,
          ]
        : []),
    ],
    important_notes: [
      'All confirmed scope items and deliverables below are derived exclusively from verified client text.',
      report.is_scope_ready_for_lock
        ? 'Scope validation passed with zero conflicting or unclear blockers.'
        : 'Scope lock pending: resolve remaining conflicting, unclear, or missing requirements before finalizing fixed scope.',
    ],
    scope_ready_for_lock: report.is_scope_ready_for_lock,
  };

  void rawRequest;

  return {
    overview: defaultOverview,
    deliverables: rawDeliverables,
    workingAssumptions: defaultAssumptions,
    lastUpdated,
    structuredBrief,
  };
}

export function analyzeClientRequestDemo(rawInput: string, customTitle?: string, customClient?: string): ScopeAnalysis {
  const trimmed = rawInput.trim();
  const normalized = trimmed.toLowerCase();
  const now = new Date().toISOString();
  const id = `an-${Date.now()}`;

  // Exact canonical example from the PARALLAX proposal
  if (trimmed === CANONICAL_EXAMPLE || normalized === 'build a modern, mobile-friendly website quickly.') {
    const requirements: RequirementItem[] = [
      {
        id: 'req-web-1',
        name: 'Website requested',
        category: 'Deliverable',
        status: 'Confirmed',
        evidence: 'website',
        vagueTerm: null,
        explanation: 'The client explicitly requests a website as the core deliverable.',
        riskNote: 'Core deliverable is confirmed, though platform/CMS choice is still open.',
        ambiguity: 1,
        scopeImpact: 3,
        relativeEffort: 2,
      },
      {
        id: 'req-mob-2',
        name: 'Mobile responsiveness',
        category: 'Technical',
        status: 'Confirmed',
        evidence: 'mobile-friendly',
        vagueTerm: null,
        explanation: 'Responsive mobile layout support is explicitly stated in the request.',
        riskNote: 'Verify minimum supported breakpoints during design review.',
        ambiguity: 1,
        scopeImpact: 2,
        relativeEffort: 1,
      },
      {
        id: 'req-des-3',
        name: 'Design style',
        category: 'Design',
        status: 'Unclear',
        evidence: 'modern',
        vagueTerm: 'modern',
        explanation: '"modern" is subjective and gives no concrete layout, typography, or brand reference.',
        riskNote: 'High risk of subjective design revisions without visual benchmarks.',
        ambiguity: 2,
        scopeImpact: 2,
        relativeEffort: 2,
      },
      {
        id: 'req-dead-4',
        name: 'Deadline',
        category: 'Timeline',
        status: 'Unclear',
        evidence: 'quickly',
        vagueTerm: 'quickly',
        explanation: '"quickly" expresses urgency without specifying a calendar date or review cadence.',
        riskNote: 'Mismatched timeline expectations can trigger rush conflict mid-project.',
        ambiguity: 3,
        scopeImpact: 3,
        relativeEffort: 1,
      },
      {
        id: 'req-pages-5',
        name: 'Number of pages',
        category: 'Scope',
        status: 'Missing',
        evidence: null,
        vagueTerm: null,
        explanation: 'No page count, sitemap, or template list appears anywhere in the client request.',
        riskNote: 'Cannot estimate build effort reliably until page count is bounded.',
        ambiguity: 3,
        scopeImpact: 3,
        relativeEffort: 3,
      },
      {
        id: 'req-content-6',
        name: 'Content responsibility',
        category: 'Content',
        status: 'Missing',
        evidence: null,
        vagueTerm: null,
        explanation: 'Request does not state whether the client or contractor supplies copy, photos, and icons.',
        riskNote: 'Unassigned copywriting frequently stalls project delivery and causes scope creep.',
        ambiguity: 3,
        scopeImpact: 3,
        relativeEffort: 2,
      },
    ];

    const enrichedReqs = enrichRequirementsValidationDemo(trimmed, requirements);
    const clarifications = buildClarificationsForRequirements(enrichedReqs);
    const title = customTitle?.trim() || 'Quick Mobile-Friendly Website';
    const brief = buildBriefFromAnalysis(title, trimmed, enrichedReqs, clarifications);

    return {
      id,
      title,
      clientName: customClient?.trim() || 'Prospective Client',
      createdAt: now,
      updatedAt: now,
      sourceMode: 'demo-illustrative',
      rawRequest: trimmed,
      requirements: enrichedReqs,
      clarifications,
      brief,
      scopeValidation: buildScopeValidationReportDemo(
        enrichedReqs,
        clarifications,
        brief.workingAssumptions
      ),
    };
  }

  const detectedConflicts = detectDemoConflictsInRequest(trimmed);

  // General deterministic evidence-first extractor for arbitrary user inputs
  const requirements: RequirementItem[] = [];
  let reqCounter = 1;
  const pushReq = (item: Omit<RequirementItem, 'id'>) => {
    requirements.push({ ...item, id: `req-${Date.now()}-${reqCounter++}` });
  };

  // 1. Core deliverable detection
  const deliverableQuote = extractQuotedMatch(trimmed, [
    /\b(marketing\s+website|company\s+website|portfolio\s+website|e-?commerce\s+store|online\s+store|web\s+application|web\s+app|mobile\s+app|landing\s+page|saas\s+dashboard|client\s+portal|booking\s+system|website|site|platform|portal|dashboard)\b/i,
  ]);
  if (deliverableQuote) {
    pushReq({
      name: 'Primary digital deliverable',
      category: 'Deliverable',
      status: 'Confirmed',
      evidence: deliverableQuote,
      vagueTerm: null,
      explanation: `Core deliverable is directly evidenced by "${deliverableQuote}" in the client message.`,
      riskNote: 'Ensure technology stack and platform boundaries match client expectations.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 2,
    });
  } else {
    pushReq({
      name: 'Primary deliverable format',
      category: 'Deliverable',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No specific deliverable format (website, web app, landing page, or redesign) was stated.',
      riskNote: 'Deliverable architecture cannot be scoped without confirming format.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 3,
    });
  }

  // 2. Mobile / responsive check
  const mobileConflict = detectedConflicts.get('mobile');
  const mobileQuote = extractQuotedMatch(trimmed, [
    /\b(mobile-friendly|mobile\s+responsive|responsive\s+design|responsive|mobile\s+first|ios\s+and\s+android|mobile\s+view)\b/i,
  ]);
  if (mobileConflict) {
    pushReq({
      name: 'Mobile responsiveness',
      category: 'Technical',
      status: 'Unclear',
      evidence: `${mobileConflict.evidence_a} vs ${mobileConflict.evidence_b}`,
      vagueTerm: null,
      explanation: mobileConflict.explanation,
      riskNote: 'Conflicting platform statements must be clarified before responsive engineering begins.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 2,
      conflictDetails: mobileConflict,
    });
  } else if (mobileQuote) {
    pushReq({
      name: 'Mobile responsiveness',
      category: 'Technical',
      status: 'Confirmed',
      evidence: mobileQuote,
      vagueTerm: null,
      explanation: `Responsive/mobile compatibility is explicitly requested via "${mobileQuote}".`,
      riskNote: 'Confirm target devices and browser support matrix.',
      ambiguity: 1,
      scopeImpact: 2,
      relativeEffort: 1,
    });
  }

  // 3. Page count / screens check
  const pageConflict = detectedConflicts.get('page_count');
  const pageCountQuote = extractQuotedMatch(trimmed, [
    /\b(\d+\s*(?:-\s*\d+\s*)?(?:pages?|screens?|views?|sections?|templates?))\b/i,
    /\b(single[\s-]page|one[\s-]page|multi[\s-]page)\b/i,
  ]);
  if (pageConflict) {
    pushReq({
      name: 'Number of pages',
      category: 'Scope',
      status: 'Unclear',
      evidence: `${pageConflict.evidence_a} vs ${pageConflict.evidence_b}`,
      vagueTerm: null,
      explanation: pageConflict.explanation,
      riskNote: 'Conflicting page counts cannot be confirmed without explicit client resolution.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 3,
      conflictDetails: pageConflict,
    });
  } else if (pageCountQuote) {
    pushReq({
      name: 'Number of pages / screens',
      category: 'Scope',
      status: 'Confirmed',
      evidence: pageCountQuote,
      vagueTerm: null,
      explanation: `Page or screen count is bounded in the request ("${pageCountQuote}").`,
      riskNote: 'List exact page names in the project brief to lock scope.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 2,
    });
  } else {
    pushReq({
      name: 'Number of pages',
      category: 'Scope',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No specific number of pages, routes, or unique screen templates was mentioned.',
      riskNote: 'Unbounded page count is the #1 driver of scope expansion.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 3,
    });
  }

  // 4. Functional features present in text
  const featureChecks: Array<{
    name: string;
    category: string;
    patterns: RegExp[];
    effort: number;
    impact: number;
    conflictKey?: string;
  }> = [
    {
      name: 'Contact / lead capture form',
      category: 'Features',
      patterns: [/\b(contact\s+form|lead\s+form|inquiry\s+form|signup\s+form|newsletter\s+signup|newsletter)\b/i],
      effort: 1,
      impact: 2,
    },
    {
      name: 'Payment / checkout integration',
      category: 'Integrations',
      patterns: [/\b(upi(?:\s+payments?)?|razorpay|paytm|gpay|phonepe|stripe|paypal|checkout|payment\s+processing|online\s+payments?|subscriptions?|billing)\b/i],
      effort: 3,
      impact: 3,
      conflictKey: 'payments',
    },
    {
      name: 'Content management (CMS) / blog',
      category: 'Technical',
      patterns: [/\b(cms|wordpress|webflow|sanity|contentful|shopify|blog|admin\s+panel|edit\s+content)\b/i],
      effort: 2,
      impact: 3,
    },
    {
      name: 'Booking / scheduling workflow',
      category: 'Features',
      patterns: [/\b(booking|appointment|calendar|scheduling|calendly|reservations?)\b/i],
      effort: 2,
      impact: 3,
    },
    {
      name: 'User accounts / registration',
      category: 'Technical',
      patterns: [/\b(login|sign\s*in|user\s+accounts?|user\s+registration|registration|authentication|member\s+portal|roles?|permissions?)\b/i],
      effort: 3,
      impact: 3,
      conflictKey: 'registration',
    },
  ];

  for (const fc of featureChecks) {
    const fcConflict = fc.conflictKey ? detectedConflicts.get(fc.conflictKey) : undefined;
    if (fcConflict) {
      pushReq({
        name: fc.name,
        category: fc.category,
        status: 'Unclear',
        evidence: `${fcConflict.evidence_a} vs ${fcConflict.evidence_b}`,
        vagueTerm: null,
        explanation: fcConflict.explanation,
        riskNote: 'Conflicting client statements must be clarified before engineering work starts.',
        ambiguity: 3,
        scopeImpact: fc.impact,
        relativeEffort: fc.effort,
        conflictDetails: fcConflict,
      });
      continue;
    }
    const match = extractQuotedMatch(trimmed, fc.patterns);
    if (match) {
      pushReq({
        name: fc.name,
        category: fc.category,
        status: 'Confirmed',
        evidence: match,
        vagueTerm: null,
        explanation: `Explicitly requested via "${match}" in the client brief.`,
        riskNote: 'Confirm exact edge cases, fields, and third-party account credentials.',
        ambiguity: 1,
        scopeImpact: fc.impact,
        relativeEffort: fc.effort,
      });
    }
  }

  // 5. Explicit deadline vs vague timeline
  const concreteDateQuote = extractQuotedMatch(trimmed, [
    /\b(\d+\s*(?:weeks?|days?|months?))\b/i,
    /\b((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?)\b/i,
    /\b(by\s+q[1-4](?:\s+\d{4})?|by\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/i,
  ]);
  const vagueTimeQuote = extractQuotedMatch(trimmed, [/\b(quickly|asap|soon|urgently|right\s+away|fast\s+turnaround|tight\s+deadline)\b/i]);

  if (concreteDateQuote) {
    pushReq({
      name: 'Target timeline / deadline',
      category: 'Timeline',
      status: 'Confirmed',
      evidence: concreteDateQuote,
      vagueTerm: null,
      explanation: `A measurable timeframe or date ("${concreteDateQuote}") is stated in the request.`,
      riskNote: 'Confirm milestone review dates and client feedback turnaround.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 1,
    });
  } else if (vagueTimeQuote) {
    pushReq({
      name: 'Deadline',
      category: 'Timeline',
      status: 'Unclear',
      evidence: vagueTimeQuote,
      vagueTerm: vagueTimeQuote,
      explanation: `"${vagueTimeQuote}" signals urgency without a verifiable calendar date or launch window.`,
      riskNote: 'Urgency without dates often leads to uncompensated rush expectations.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 1,
    });
  } else {
    pushReq({
      name: 'Target deadline',
      category: 'Timeline',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No launch date, timeline window, or schedule constraint appears in the request.',
      riskNote: 'Schedule availability cannot be reserved without a target timeline.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 1,
    });
  }

  // 6. Design style / vague aesthetic terms
  const designRefQuote = extractQuotedMatch(trimmed, [
    /\b(figma\s+(?:file|design|mockups?)|brand\s+guidelines|style\s+guide|existing\s+branding)\b/i,
  ]);
  const vagueDesignQuote = extractQuotedMatch(trimmed, [
    /\b(modern|clean|sleek|minimalist|minimal|fresh|high-end|premium|professional|nice|stylish|eye-catching)\b/i,
  ]);

  if (designRefQuote) {
    pushReq({
      name: 'Design assets & direction',
      category: 'Design',
      status: 'Confirmed',
      evidence: designRefQuote,
      vagueTerm: null,
      explanation: `Visual direction references concrete assets ("${designRefQuote}").`,
      riskNote: 'Request direct access to source files before kickoff.',
      ambiguity: 1,
      scopeImpact: 2,
      relativeEffort: 2,
    });
  } else if (vagueDesignQuote) {
    pushReq({
      name: 'Design style',
      category: 'Design',
      status: 'Unclear',
      evidence: vagueDesignQuote,
      vagueTerm: vagueDesignQuote,
      explanation: `"${vagueDesignQuote}" is a subjective aesthetic term with no reference links or brand kit.`,
      riskNote: 'Subjective aesthetic expectations can trigger excessive design iterations.',
      ambiguity: 2,
      scopeImpact: 2,
      relativeEffort: 2,
    });
  } else {
    pushReq({
      name: 'Visual design & branding',
      category: 'Design',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No design direction, reference sites, or existing brand assets were specified.',
      riskNote: 'Clarify whether branding/UI design is supplied or part of deliverables.',
      ambiguity: 3,
      scopeImpact: 2,
      relativeEffort: 2,
    });
  }

  // 7. Content responsibility check
  const contentQuote = extractQuotedMatch(trimmed, [
    /\b(we\s+will\s+provide\s+(?:copy|content|text|photos)|copy\s+is\s+ready|content\s+provided|need\s+copywriting|write\s+the\s+copy)\b/i,
  ]);
  if (contentQuote) {
    pushReq({
      name: 'Content responsibility',
      category: 'Content',
      status: 'Confirmed',
      evidence: contentQuote,
      vagueTerm: null,
      explanation: `Content ownership is explicitly addressed ("${contentQuote}").`,
      riskNote: 'Set a firm content handoff date in the project schedule.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 2,
    });
  } else {
    pushReq({
      name: 'Content responsibility',
      category: 'Content',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No statement defines who supplies written copy, photography, or product media.',
      riskNote: 'Unassigned copywriting frequently delays final launch.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 2,
    });
  }

  // 8. Scan for any additional vague terms not yet captured
  for (const vt of VAGUE_TERMS_DICT) {
    const alreadyCaptured = requirements.some(
      (r) => r.vagueTerm?.toLowerCase() === vt.term.toLowerCase()
    );
    if (alreadyCaptured) continue;
    const regex = new RegExp(`\\b${vt.term.replace('-', '[-\\s]?')}\\b`, 'i');
    const found = trimmed.match(regex);
    if (found && found[0]) {
      pushReq({
        name: `${vt.category} expectations ("${found[0]}")`,
        category: vt.category,
        status: 'Unclear',
        evidence: found[0],
        vagueTerm: found[0],
        explanation: vt.why,
        riskNote: 'Clarify measurable acceptance criteria before locking scope.',
        ambiguity: 2,
        scopeImpact: 2,
        relativeEffort: 2,
      });
    }
  }

  // 9. Hosting / deployment check if not mentioned
  const hostingQuote = extractQuotedMatch(trimmed, [
    /\b(vercel|netlify|aws|cloudflare|godaddy|bluehost|hosting|domain\s+setup|deploy(?:ment)?)\b/i,
  ]);
  if (!hostingQuote) {
    pushReq({
      name: 'Hosting & deployment ownership',
      category: 'Technical',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'Request does not state where the project will be hosted or who owns domain/DNS setup.',
      riskNote: 'Avoid launch-day confusion over hosting accounts and recurring fees.',
      ambiguity: 3,
      scopeImpact: 2,
      relativeEffort: 1,
    });
  }

  const title =
    customTitle?.trim() ||
    (deliverableQuote
      ? `${deliverableQuote.charAt(0).toUpperCase() + deliverableQuote.slice(1)} Scope`
      : 'Client Request Analysis');

  const enrichedRequirements = enrichRequirementsValidationDemo(trimmed, requirements);
  const clarifications = buildClarificationsForRequirements(enrichedRequirements);
  const brief = buildBriefFromAnalysis(title, trimmed, enrichedRequirements, clarifications);

  return {
    id,
    title,
    clientName: customClient?.trim() || 'Client Inquiry',
    createdAt: now,
    updatedAt: now,
    sourceMode: 'demo-illustrative',
    rawRequest: trimmed,
    requirements: enrichedRequirements,
    clarifications,
    brief,
    scopeValidation: buildScopeValidationReportDemo(
      enrichedRequirements,
      clarifications,
      brief.workingAssumptions
    ),
  };
}

const DEMO_STOPWORDS = new Set([
  'what', 'which', 'when', 'where', 'who', 'whom', 'how', 'why', 'would', 'could',
  'should', 'will', 'does', 'do', 'are', 'is', 'the', 'a', 'an', 'and', 'or', 'for',
  'to', 'of', 'in', 'on', 'with', 'that', 'this', 'your', 'you', 'be', 'have', 'any',
  'need', 'needed', 'please', 'confirm', 'clarify', 'website', 'site', 'project',
  'there', 'already', 'such', 'as', 'beyond', 'after', 'before', 'from', 'into',
]);

function extractTokens(text: string): Set<string> {
  const matches = text.toLowerCase().match(/[a-z0-9-]{3,}/g) || [];
  return new Set(matches.filter((t) => !DEMO_STOPWORDS.has(t)));
}

function detectDemoContradiction(
  requirement: RequirementItem,
  replyText: string
): string | null {
  const prior = [
    requirement.evidence || '',
    ...(requirement.resolutionHistory || []).map((r) => r.replyText),
  ]
    .join(' ')
    .toLowerCase();
  const replyLower = replyText.toLowerCase();
  const reqName = requirement.name.toLowerCase();

  const isResolvingConflict =
    Boolean(requirement.conflictDetails) &&
    /\b(let'?s\s+stick\s+to|stick\s+to|we\s+decided|final\s+decision|go\s+with|choose|confirmed)\b/i.test(
      replyLower
    );

  if (reqName.includes('page') && !isResolvingConflict) {
    const priorNums = Array.from(prior.matchAll(/\b(\d+)\s*(?:pages?|screens?|views?)\b/g)).map(
      (m) => m[1]
    );
    const replyNums = Array.from(replyLower.matchAll(/\b(\d+)\s*(?:pages?|screens?|views?)\b/g)).map(
      (m) => m[1]
    );
    if (priorNums.length > 0 && replyNums.length > 0 && priorNums[0] !== replyNums[0]) {
      return `Reply specifies ${replyNums[0]} pages, conflicting with earlier statement (${priorNums[0]} pages).`;
    }
  }

  if ((reqName.includes('deadline') || reqName.includes('timeline')) && !isResolvingConflict) {
    const priorWeeks = Array.from(prior.matchAll(/\b(\d+)\s*(?:weeks?|days?|months?)\b/g)).map(
      (m) => m[0]
    );
    const replyWeeks = Array.from(
      replyLower.matchAll(/\b(\d+)\s*(?:weeks?|days?|months?)\b/g)
    ).map((m) => m[0]);
    if (priorWeeks.length > 0 && replyWeeks.length > 0 && priorWeeks[0] !== replyWeeks[0]) {
      return `Reply timeline ("${replyWeeks[0]}") conflicts with earlier statement ("${priorWeeks[0]}").`;
    }
  }

  for (const rule of DEMO_POLARITY_CONFLICT_RULES) {
    const repPos = rule.posRe.test(replyText);
    const repNeg = rule.negRe.test(replyText);
    if (repPos && repNeg) {
      return `Reply contains conflicting statements for ${rule.requirementName}.`;
    }
    if (!isResolvingConflict && prior) {
      const priorPos = rule.posRe.test(prior);
      const priorNeg = rule.negRe.test(prior);
      if ((priorPos && repNeg) || (priorNeg && repPos)) {
        return `Reply contradicts earlier statement for ${rule.requirementName}.`;
      }
    }
  }

  if (
    prior &&
    !isResolvingConflict &&
    /\b(actually|instead|changed\s+our\s+mind|no\s+longer|cancel|drop\s+that|not\s+needed\s+anymore)\b/i.test(
      replyLower
    )
  ) {
    return 'Reply explicitly revises or contradicts previously recorded requirement evidence.';
  }

  return null;
}

function checkDemoQuestionCompleteness(
  requirement: RequirementItem,
  questionText: string,
  replyText: string,
  priorReplies: string[] = []
): { addressed: string[]; missing: string[]; newlyAddressed: boolean } {
  const lower = replyText.toLowerCase();
  const priorLower = priorReplies.join(' ').toLowerCase();
  const combined = `${priorLower} ${lower}`.trim();
  const qLower = questionText.toLowerCase();
  const reqLower = requirement.name.toLowerCase();
  const addressed: string[] = [];
  const missing: string[] = [];
  let newlyAddressed = false;

  if (reqLower.includes('content') || reqLower.includes('copy')) {
    const ownerRe =
      /\b(we|our\s+team|internal\s+team|client|you|your\s+team|freelancer|agency|copywriter)\b[^.?!]*\b(provide|supply|write|deliver|send|handle|ready|included|not\s+needed)\b/i;
    const ownerCopyRe = /\b(copy\s+is\s+ready|copywriting\s+(?:is\s+)?(?:included|not\s+needed))\b/i;
    const timingRe =
      /\b(before\s+(?:build|design|kickoff)|already\s+ready|ready\s+now|by\s+[a-z]+\s+\d+|by\s+\d{1,2}\/\d{1,2}|within\s+\d+\s*(?:days?|weeks?)|next\s+week|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
    const hasOwner = ownerRe.test(combined) || ownerCopyRe.test(combined);
    const hasTiming = timingRe.test(combined);
    if (ownerRe.test(lower) || ownerCopyRe.test(lower) || timingRe.test(lower)) {
      newlyAddressed = true;
    }
    if (hasOwner) addressed.push('Content ownership identified');
    else if (qLower.includes('who') || !hasTiming)
      missing.push('Who will supply or write the copy is not specified');
    if (hasTiming) addressed.push('Asset readiness / handoff timing stated');
    else if (qLower.includes('when') || qLower.includes('ready'))
      missing.push('When the content and assets will be ready is missing');
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('design') || reqLower.includes('brand')) {
    const refRe = /(https?:\/\/\S+|figma|style\s+guide|brand\s+kit|mockups?|wireframes?)/i;
    const brandStatusRe = /\b(brand\s+guidelines|logo|colors|fonts|already\s+have|no\s+brand|propose)\b/i;
    const hasRef = refRe.test(combined);
    const hasBrandStatus = brandStatusRe.test(combined);
    if (refRe.test(lower) || brandStatusRe.test(lower)) newlyAddressed = true;
    if (hasRef) addressed.push('Visual reference or Figma link provided');
    if (hasBrandStatus) addressed.push('Brand guideline status addressed');
    else if (qLower.includes('brand guidelines') && hasRef && !hasBrandStatus) {
      missing.push('Confirm whether brand guidelines (logo, colors, fonts) already exist');
    }
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('hosting') || reqLower.includes('deploy')) {
    const hostRe =
      /\b(vercel|netlify|aws|cloudflare|webflow|wordpress|shopify|godaddy|bluehost|recommend|managed\s+hosting)\b/i;
    const domainRe = /\b(domain|dns|registrar|account|already\s+own|already\s+have|we\s+own)\b/i;
    const hasHost = hostRe.test(combined);
    const hasDomain = domainRe.test(combined);
    if (hostRe.test(lower) || domainRe.test(lower)) newlyAddressed = true;
    if (hasHost) addressed.push('Hosting target stated');
    else if (qLower.includes('where') || qLower.includes('hosted') || qLower.includes('hosting platform'))
      missing.push('Preferred hosting platform is missing');
    if (hasDomain) addressed.push('Domain / DNS ownership addressed');
    else if (qLower.includes('domain') || qLower.includes('dns'))
      missing.push('Domain and DNS access ownership is not confirmed');
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('page')) {
    const provisional = /\b(at\s+least|minimum\s+of|still\s+deciding|still\s+confirming|rough\s+estimate)\b/i.test(
      lower
    );
    const hasCount = /\b(single-page|one-page|\d+\s*(?:pages?|screens?|views?))\b/i.test(lower);
    if (hasCount) {
      newlyAddressed = true;
      if (provisional) {
        addressed.push('Provisional page count range mentioned');
        missing.push('Confirm the exact final page count and full page list');
      } else {
        addressed.push('Exact page count specified');
      }
    } else if (provisional) {
      missing.push('Confirm the exact final page count and full page list');
    }
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('deadline') || reqLower.includes('timeline')) {
    const conditional =
      /\b(depending\s+on|after\s+(?:board|internal)\s+approval|once\s+(?:copy|assets)\s+is\s+ready|pending\s+sign-?off)\b/i.test(
        lower
      );
    const hasDate =
      /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b|\b\d+\s*(?:weeks?|days?|months?)\b/i.test(
        lower
      );
    if (hasDate && !conditional) {
      newlyAddressed = true;
      addressed.push('Target delivery timeframe stated');
    } else if (conditional) {
      if (hasDate) {
        addressed.push('Tentative milestone window mentioned');
        newlyAddressed = true;
      }
      missing.push('Confirm a firm launch date or fixed number of weeks independent of approvals');
    }
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('integration') || reqLower.includes('payment')) {
    const providerRe = /\b(stripe|paypal|upi|razorpay|hubspot|salesforce|calendly|google\s+analytics|ga4|mailchimp|no\s+(?:third-party\s+)?integrations?|none\s+needed)\b/i;
    const uncertainRe = /\b(still\s+deciding|still\s+confirming|either\s+\w+\s+or|or\s+paypal)\b/i;
    if (providerRe.test(lower) && !uncertainRe.test(lower)) {
      newlyAddressed = true;
      addressed.push('Specific integration provider or non-integration scope stated');
    } else if (uncertainRe.test(lower) || /\b(payment|payments|crm|analytics|scheduling)\b/i.test(lower)) {
      newlyAddressed = true;
      addressed.push('Integration category mentioned');
      missing.push('Specify the exact third-party tools or providers needed at launch');
    }
    return { addressed, missing, newlyAddressed };
  }

  if (reqLower.includes('feature')) {
    const deferralRe = /\b(still\s+deciding|still\s+confirming|for\s+phase\s+1\s+only|not\s+sure\s+what\s+else)\b/i;
    const featRe = /\b(search|booking|login|member\s+accounts?|user\s+accounts?|filter|catalog|blog|cms|dashboard|portal|informational\s+only)\b/i;
    if (featRe.test(lower)) {
      newlyAddressed = true;
      addressed.push('Launch features named');
    }
    if (deferralRe.test(lower)) {
      missing.push('Confirm which interactive features must be included at launch vs. deferred');
    }
    return { addressed, missing, newlyAddressed };
  }

  return { addressed, missing, newlyAddressed };
}

function buildDemoAdaptiveFollowUp(
  requirement: RequirementItem,
  outcome: ReplyEvaluationOutcome,
  issues: ReplyIssueType[],
  addressed: string[],
  missing: string[],
  effectiveQuestion: string,
  askedQuestions: string[],
  vagueHint: string | null,
  contradictionReason: string | null
): { followUpQuestion: string | null; nextAction: string } {
  if (outcome === 'answered' && issues.length === 0) {
    return {
      followUpQuestion: null,
      nextAction: `Confirmed "${requirement.name}" in scope. No further clarification needed.`,
    };
  }

  const normalize = (q: string) => q.trim().replace(/\s+/g, ' ').toLowerCase();
  const seen = new Set(
    [effectiveQuestion, ...askedQuestions].filter((q) => q.trim().length > 0).map(normalize)
  );
  const reqLower = requirement.name.toLowerCase();
  let candidate: string;
  let nextAction: string;

  if (outcome === 'partially_answered') {
    const gap = missing[0] || `the remaining details for ${requirement.name}`;
    const ack = addressed[0]
      ? `Thanks—we noted ${addressed[0].replace(/\.$/, '').toLowerCase()}.`
      : `Thanks for the partial update on ${requirement.name}.`;
    if (reqLower.includes('content') && (gap.toLowerCase().includes('when') || gap.toLowerCase().includes('ready'))) {
      candidate = `${ack} When will the written copy be ready for handoff?`;
    } else if (reqLower.includes('content') && gap.toLowerCase().includes('who')) {
      candidate = `${ack} Who will write or supply the written copy?`;
    } else if (reqLower.includes('hosting') && gap.toLowerCase().includes('domain')) {
      candidate = `${ack} Do you already own the domain name and DNS registrar account?`;
    } else if (reqLower.includes('page')) {
      candidate = `${ack} What is the exact final page count and full list of pages?`;
    } else {
      candidate = `${ack} Could you confirm the remaining detail: ${gap.replace(/\.$/, '')}?`;
    }
    nextAction = `Follow up only on remaining detail: ${gap}`;
  } else if (issues.includes('contradictory')) {
    candidate = `We noticed conflicting statements for ${requirement.name} (${contradictionReason || 'latest reply conflicts with prior evidence'}). Which exact option should we lock as final?`;
    nextAction = `Ask client to resolve conflicting statements for ${requirement.name}.`;
  } else if (issues.includes('vague')) {
    const phrase = vagueHint || 'uncertain phrasing';
    candidate = `To clarify "${phrase}" for ${requirement.name}, could you confirm exact numbers, dates, or concrete criteria?`;
    nextAction = `Request specific, measurable criteria to replace "${phrase}".`;
  } else {
    candidate = `Your last reply did not cover ${requirement.name}. Could you share a direct decision so we can update scope?`;
    nextAction = `Re-prompt client specifically for ${requirement.name}; prior reply was off-topic or empty.`;
  }

  if (seen.has(normalize(candidate))) {
    const detail = missing[0] || requirement.name;
    candidate = `Follow-up #${seen.size} for ${requirement.name}: please specify ${detail.replace(/\.$/, '')}?`;
    let bump = 1;
    while (seen.has(normalize(candidate))) {
      bump += 1;
      candidate = `Follow-up #${seen.size + bump} for ${requirement.name}: please confirm a final decision on ${detail.replace(/\.$/, '')}?`;
    }
  }

  return { followUpQuestion: candidate, nextAction };
}

export function evaluateClientReplyDemo(
  analysisId: string,
  requirement: RequirementItem,
  replyText: string,
  clarificationQuestion?: ClarificationQuestion,
  priorReplies: string[] = [],
  askedQuestions: string[] = []
): ResolveResponse {
  void analysisId;
  const trimmed = replyText.trim();
  const now = new Date().toISOString();
  const questionId = clarificationQuestion?.id || `q-${requirement.id}`;
  const questionText =
    clarificationQuestion?.question ||
    `Clarify scope and acceptance criteria for "${requirement.name}".`;

  const vagueReplyMatch = extractQuotedMatch(trimmed, [
    /\b(asap|quickly|soon|not\s+sure|don'?t\s+know|unsure|maybe|probably|possibly|whatever\s+you\s+think|up\s+to\s+you|tbd|to\s+be\s+decided|depends|make\s+it\s+look\s+nice|modern|clean|something\s+simple|around|roughly|we'?ll\s+see|let\s+me\s+check)\b/i,
  ]);

  const concreteEvidencePatterns: RegExp[] = [
    /\b(\d+\s*(?:pages?|screens?|views?|sections?|weeks?|days?|months?|hours?))\b/i,
    /\b((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?)\b/i,
    /\b(\$\s?\d[\d,]*(?:\s*-\s*\$?\d[\d,]*)?)\b/i,
    /\b(we\s+will\s+provide[^.,;]*|our\s+(?:internal\s+)?team\s+will\s+(?:supply|write|handle)[^.,;]*|you\s+write[^.,;]*|copywriting\s+is\s+not\s+needed[^.,;]*|already\s+have\s+our\s+brand\s+kit[^.,;]*)\b/i,
    /\b(home,\s*about[^.;]*|figma\s+link[^.;]*|hosted\s+on\s+\w+|vercel|netlify|shopify|wordpress|webflow|stripe|upi(?:\s+payments?)?|registration\s+(?:is\s+)?(?:required|not\s+required))\b/i,
    /https?:\/\/\S+/i,
  ];

  const concreteEvidence = extractQuotedMatch(trimmed, concreteEvidencePatterns);
  const contradictionReason = detectDemoContradiction(requirement, trimmed);
  const { addressed, missing, newlyAddressed } = checkDemoQuestionCompleteness(
    requirement,
    questionText,
    trimmed,
    priorReplies
  );

  const isFiller =
    /^\s*(thanks|thank\s+you|sounds\s+good|looks\s+good|got\s+it|ok|okay|sure|great|cool|talk\s+soon|looking\s+forward(?:\s+to\s+working\s+together)?|received|noted|yes|no)\s*[!.]*\s*$/i.test(
      trimmed
    );

  const qTokens = extractTokens(`${questionText} ${requirement.name} ${requirement.category}`);
  const rTokens = extractTokens(trimmed);
  let overlapCount = 0;
  rTokens.forEach((tok) => {
    if (qTokens.has(tok)) overlapCount += 1;
  });

  const issues: ReplyIssueType[] = [];
  const issueDetails: string[] = [];

  if (contradictionReason) {
    issues.push('contradictory');
    issueDetails.push(contradictionReason);
  }
  if (vagueReplyMatch) {
    issues.push('vague');
    issueDetails.push(
      `Reply uses vague or non-committal wording ("${vagueReplyMatch}") without measurable acceptance criteria.`
    );
  }

  const isIrrelevant =
    trimmed.length > 0 &&
    !concreteEvidence &&
    !vagueReplyMatch &&
    !newlyAddressed &&
    (isFiller || (overlapCount === 0 && addressed.length === 0 && trimmed.length < 60));

  if (isIrrelevant) {
    issues.push('irrelevant');
    issueDetails.push(
      `Reply does not address the clarification question for "${requirement.name}".`
    );
  }

  if (!isIrrelevant && (missing.length > 0 || (!concreteEvidence && !newlyAddressed && trimmed.length < 20))) {
    issues.push('incomplete');
    if (missing.length > 0) {
      issueDetails.push(`Incomplete response: ${missing[0]}`);
    } else {
      issueDetails.push('Reply is too brief to confirm all parts of the clarification question.');
    }
  }

  let outcome: ReplyEvaluationOutcome;
  let canConfirm = false;
  let proposedStatus: RequirementStatus = requirement.status;
  let clarificationStatusLabel: ClarificationStatus = 'Pending';
  let explanation = '';
  let extractedEvidence: string | null = concreteEvidence;

  if (!trimmed) {
    outcome = 'unanswered';
    clarificationStatusLabel = 'Pending';
    explanation = 'No reply provided; question remains pending for further clarification.';
  } else if (issues.includes('irrelevant')) {
    outcome = 'unanswered';
    clarificationStatusLabel = 'Pending';
    proposedStatus = requirement.status;
    extractedEvidence = null;
    explanation = `Reply did not address "${requirement.name}". Question remains Pending for further clarification.`;
  } else if (issues.includes('contradictory') || issues.includes('vague')) {
    outcome = 'unclear';
    clarificationStatusLabel = 'Pending';
    proposedStatus = 'Unclear';
    extractedEvidence = vagueReplyMatch || concreteEvidence || trimmed;
    explanation = issues.includes('contradictory')
      ? `${contradictionReason} Requirement marked Unclear and question remains open.`
      : `Reply still contains vague wording ("${vagueReplyMatch}") without measurable criteria. Requirement stays Unclear until concrete specifics are given.`;
  } else if (issues.includes('incomplete')) {
    outcome = 'partially_answered';
    clarificationStatusLabel = 'Pending';
    proposedStatus = requirement.status === 'Missing' ? 'Unclear' : requirement.status;
    if (!extractedEvidence && trimmed.length > 0) {
      const firstClause = trimmed.split(/[.!?\n]/)[0]?.trim() || trimmed;
      extractedEvidence = firstClause.length > 90 ? `${firstClause.slice(0, 87)}...` : firstClause;
    }
    explanation = `Question was partially answered${addressed.length ? ` (${addressed.join('; ')})` : ''}, but still needs follow-up: ${missing[0] || 'more specific details required before confirming scope.'}`;
  } else if (concreteEvidence || trimmed.length >= 20) {
    outcome = 'answered';
    canConfirm = true;
    proposedStatus = 'Confirmed';
    clarificationStatusLabel = 'Answered';
    if (!extractedEvidence) {
      const firstClause = trimmed.split(/[.!?\n]/)[0]?.trim() || trimmed;
      extractedEvidence = firstClause.length > 90 ? `${firstClause.slice(0, 87)}...` : firstClause;
    }
    explanation = `Verified client reply supplies concrete evidence ("${extractedEvidence}") answering the clarification question and confirming "${requirement.name}".`;
  } else {
    outcome = 'unclear';
    clarificationStatusLabel = 'Pending';
    proposedStatus = requirement.status === 'Missing' ? 'Unclear' : requirement.status;
    extractedEvidence = trimmed;
    explanation =
      'Reply is too brief to verify concrete scope facts. Ask for specific numbers, dates, or deliverables before confirming.';
  }

  const effectiveAddressed = isIrrelevant
    ? []
    : addressed.length > 0
      ? addressed
      : canConfirm && extractedEvidence
        ? [`Verified statement provided: "${extractedEvidence}"`]
        : [];
  const effectiveMissing = isIrrelevant
    ? [`A direct response addressing ${requirement.name} is still required.`]
    : missing;

  const { followUpQuestion, nextAction } = buildDemoAdaptiveFollowUp(
    requirement,
    outcome,
    issues,
    effectiveAddressed,
    effectiveMissing,
    questionText,
    askedQuestions,
    vagueReplyMatch,
    contradictionReason
  );

  const replyEvaluation: ReplyEvaluationDetails = {
    question_id: questionId,
    slot_id: requirement.id,
    question_text: questionText,
    client_reply: replyText,
    evaluation_outcome: outcome,
    detected_issues: issues,
    issue_details: issueDetails,
    addressed_aspects: effectiveAddressed,
    missing_aspects: effectiveMissing,
    recommended_workflow_status: clarificationStatusLabel === 'Answered' ? 'Answered' : 'Open',
    clarification_status_label: clarificationStatusLabel,
    scope_updated: canConfirm,
    summary: explanation,
    evaluated_at: now,
    follow_up_question: followUpQuestion,
    next_action: nextAction,
  };

  return {
    source: 'demo-local',
    requirementId: requirement.id,
    previousStatus: requirement.status,
    proposedStatus,
    extractedEvidence,
    vagueTerm: issues.includes('vague') ? vagueReplyMatch || 'vague wording' : null,
    explanation,
    canConfirm,
    replyEvaluation,
  };
}
