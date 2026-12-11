import { ScopeAnalysis } from '../types/parallax';

export type ReadinessTier = 'ready' | 'moderate' | 'low' | 'insufficient';

export interface ReadinessFactor {
  id: 'confirmed' | 'unclear' | 'missing' | 'conflicting' | 'unsupported' | 'clarifications';
  label: string;
  count: number;
  effect: 'positive' | 'negative' | 'neutral';
  detail: string;
  targetFilter?: 'Confirmed' | 'Unclear' | 'Missing';
  targetPage?: 'intelligence' | 'clarification' | 'reply' | 'brief';
}

export interface ScopeReadinessResult {
  score: number | null;
  tier: ReadinessTier;
  tierLabel: string;
  summary: string;
  coveragePoints: number;
  penaltyPoints: number;
  factors: ReadinessFactor[];
  counts: {
    total: number;
    confirmed: number;
    unclear: number;
    missing: number;
    conflicting: number;
    unsupportedAssumptions: number;
    workingAssumptions: number;
    openClarifications: number;
  };
}

/**
 * Computes a deterministic, transparent 0-100 Scope Readiness Score strictly from
 * already-computed analysis results on the frontend. Never calls AI/APIs or invents evidence.
 */
export function calculateScopeReadiness(
  analysis: Partial<ScopeAnalysis> | null | undefined
): ScopeReadinessResult {
  const requirements = Array.isArray(analysis?.requirements) ? analysis.requirements : [];
  const clarifications = Array.isArray(analysis?.clarifications) ? analysis.clarifications : [];
  const workingAssumptions = Array.isArray(analysis?.brief?.workingAssumptions)
    ? analysis.brief.workingAssumptions.filter((w) => typeof w === 'string' && w.trim().length > 0)
    : [];

  let confirmed = 0;
  let unclear = 0;
  let missing = 0;
  let conflicting = 0;
  let evidenceQuoteCount = 0;

  for (const req of requirements) {
    const isConflicting =
      req.evidenceClassification === 'CONFLICTING' || Boolean(req.conflictDetails);
    if (req.evidence && req.evidence.trim().length > 0) {
      evidenceQuoteCount += 1;
    }

    if (isConflicting) {
      conflicting += 1;
    } else if (req.status === 'Confirmed') {
      confirmed += 1;
    } else if (req.status === 'Unclear') {
      unclear += 1;
    } else {
      missing += 1;
    }
  }

  // Fallback for legacy/summary-only analysis payloads lacking a requirements array
  if (requirements.length === 0 && analysis?.summaryCounts) {
    confirmed = Math.max(0, Number(analysis.summaryCounts.Confirmed) || 0);
    unclear = Math.max(0, Number(analysis.summaryCounts.Unclear) || 0);
    missing = Math.max(0, Number(analysis.summaryCounts.Missing) || 0);
    evidenceQuoteCount = confirmed + unclear;
  }

  const svConflicts = Array.isArray(analysis?.scopeValidation?.conflicting_information)
    ? analysis.scopeValidation.conflicting_information.length
    : 0;
  if (svConflicts > conflicting) {
    conflicting = svConflicts;
  }

  const total = requirements.length > 0 ? requirements.length : confirmed + unclear + missing;

  const unsupportedInferencesFromSv = Array.isArray(
    analysis?.scopeValidation?.unsupported_assumptions
  )
    ? analysis.scopeValidation.unsupported_assumptions.filter(
        (u) =>
          u.slot_id !== 'working_assumption' &&
          (u.id?.startsWith('unsup-cand-') ||
            u.id?.startsWith('unsup-rej-') ||
            u.available_evidence !== null)
      ).length
    : 0;

  const unsupportedInferencesFromReqs = requirements.filter((r) => Boolean(r.assumptionDetails)).length;
  const unsupportedAssumptions = Math.max(
    unsupportedInferencesFromSv,
    unsupportedInferencesFromReqs
  );

  const openClarifications = clarifications.filter(
    (q) => q.status !== 'Answered' && q.status !== 'Deferred'
  ).length;

  const baseCounts = {
    total,
    confirmed,
    unclear,
    missing,
    conflicting,
    unsupportedAssumptions,
    workingAssumptions: workingAssumptions.length,
    openClarifications,
  };

  // Honest insufficient-evidence guard: never fabricate a readiness score without extracted evidence
  const hasAnyEvidence = confirmed > 0 || unclear > 0 || conflicting > 0 || evidenceQuoteCount > 0;
  if (total === 0 || !hasAnyEvidence) {
    return {
      score: null,
      tier: 'insufficient',
      tierLabel: 'Insufficient Evidence',
      summary:
        'Not enough evidence to calculate readiness. Provide concrete project details or clarify missing requirements first.',
      coveragePoints: 0,
      penaltyPoints: 0,
      factors: [
        ...(missing > 0
          ? [
              {
                id: 'missing' as const,
                label: `${missing} Missing`,
                count: missing,
                effect: 'negative' as const,
                detail: 'No supporting client evidence extracted yet.',
                targetFilter: 'Missing' as const,
              },
            ]
          : []),
        ...(openClarifications > 0
          ? [
              {
                id: 'clarifications' as const,
                label: `${openClarifications} Open Questions`,
                count: openClarifications,
                effect: 'negative' as const,
                detail: 'Clarification required before scope readiness can be scored.',
                targetPage: 'clarification' as const,
              },
            ]
          : []),
      ],
      counts: baseCounts,
    };
  }

  // Deterministic weighted evidence coverage (0-100)
  const weightedCredits = confirmed * 1.0 + unclear * 0.35;
  const coveragePoints = Math.min(100, Math.max(0, Math.round((weightedCredits / total) * 100)));

  // Bounded transparent penalties for unresolved risks
  const conflictPenalty = Math.min(25, conflicting * 10);
  const assumptionPenalty =
    Math.min(12, unsupportedAssumptions * 4) + Math.min(6, workingAssumptions.length * 2);
  const clarificationPenalty = Math.min(12, openClarifications * 2);
  const penaltyPoints = conflictPenalty + assumptionPenalty + clarificationPenalty;

  const score = Math.max(0, Math.min(100, coveragePoints - penaltyPoints));

  let tier: ReadinessTier = 'low';
  let tierLabel = 'Low Readiness';
  if (score >= 80 && conflicting === 0) {
    tier = 'ready';
    tierLabel = 'High Readiness';
  } else if (score >= 45) {
    tier = 'moderate';
    tierLabel = 'Moderate Readiness';
  }

  // Build concise, factual explanation of primary score drivers
  const blockers: string[] = [];
  if (conflicting > 0) {
    blockers.push(
      `${conflicting} conflicting ${conflicting === 1 ? 'statement' : 'statements'}`
    );
  }
  if (missing > 0) {
    blockers.push(`${missing} missing ${missing === 1 ? 'requirement' : 'requirements'}`);
  }
  if (unclear > 0) {
    blockers.push(`${unclear} unclear ${unclear === 1 ? 'item' : 'items'}`);
  }
  if (unsupportedAssumptions > 0) {
    blockers.push(
      `${unsupportedAssumptions} unverified ${unsupportedAssumptions === 1 ? 'assumption' : 'assumptions'}`
    );
  }
  if (openClarifications > 0 && blockers.length < 3) {
    blockers.push(
      `${openClarifications} open clarification ${openClarifications === 1 ? 'question' : 'questions'}`
    );
  }

  const summary =
    blockers.length === 0
      ? `All ${confirmed} tracked requirements are backed by verified client evidence.`
      : `${confirmed} of ${total} requirements confirmed; readiness is reduced by ${blockers.join(', ')}.`;

  const factors: ReadinessFactor[] = [
    {
      id: 'confirmed',
      label: `${confirmed} Confirmed`,
      count: confirmed,
      effect: confirmed > 0 ? 'positive' : 'neutral',
      detail: 'Directly verified by quoted client evidence.',
      targetFilter: 'Confirmed',
    },
    ...(unclear > 0
      ? [
          {
            id: 'unclear' as const,
            label: `${unclear} Unclear`,
            count: unclear,
            effect: 'negative' as const,
            detail: 'Contains vague wording needing measurable criteria.',
            targetFilter: 'Unclear' as const,
          },
        ]
      : []),
    ...(missing > 0
      ? [
          {
            id: 'missing' as const,
            label: `${missing} Missing`,
            count: missing,
            effect: 'negative' as const,
            detail: 'Unstated scope with zero supporting evidence.',
            targetFilter: 'Missing' as const,
          },
        ]
      : []),
    ...(conflicting > 0
      ? [
          {
            id: 'conflicting' as const,
            label: `${conflicting} Conflicting (-${conflictPenalty} pts)`,
            count: conflicting,
            effect: 'negative' as const,
            detail: 'Contradictory statements block scope lock.',
            targetPage: 'reply' as const,
          },
        ]
      : []),
    ...(unsupportedAssumptions + workingAssumptions.length > 0
      ? [
          {
            id: 'unsupported' as const,
            label: `${unsupportedAssumptions + workingAssumptions.length} Unverified Assumptions (-${assumptionPenalty} pts)`,
            count: unsupportedAssumptions + workingAssumptions.length,
            effect: 'negative' as const,
            detail: 'Assumptions remain excluded from confirmed scope.',
            targetPage: 'brief' as const,
          },
        ]
      : []),
    ...(openClarifications > 0
      ? [
          {
            id: 'clarifications' as const,
            label: `${openClarifications} Open Questions (-${clarificationPenalty} pts)`,
            count: openClarifications,
            effect: 'negative' as const,
            detail: 'Pending client clarification before sign-off.',
            targetPage: 'clarification' as const,
          },
        ]
      : []),
  ];

  return {
    score,
    tier,
    tierLabel,
    summary,
    coveragePoints,
    penaltyPoints,
    factors,
    counts: baseCounts,
  };
}
