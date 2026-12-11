import {
  buildBriefFromAnalysis,
  buildScopeValidationReportDemo,
  enrichRequirementsValidationDemo,
} from '../services/demoAnalyzer';
import {
  ClarificationQuestion,
  PageId,
  RequirementItem,
  ScopeAnalysis,
} from '../types/parallax';

export interface InteractiveDemoStep {
  id: string;
  stepNumber: number;
  title: string;
  page: PageId;
  target: string;
  description: string;
  actionHint: string;
}

export const INTERACTIVE_DEMO_STEPS: InteractiveDemoStep[] = [
  {
    id: 'client-request-analysis',
    stepNumber: 1,
    title: 'Client Request Analysis',
    page: 'results',
    target: 'demo-results-overview',
    description:
      'PARALLAX analyzes the raw client inquiry and summarizes Confirmed, Unclear, and Missing requirements without guessing unstated details.',
    actionHint: 'Review the top status counts or click any status card to filter requirements.',
  },
  {
    id: 'evidence-extraction',
    stepNumber: 2,
    title: 'Evidence Extraction',
    page: 'results',
    target: 'demo-source-evidence',
    description:
      'Every extracted requirement is anchored to verbatim phrases inside the original client request so nothing enters scope unverified.',
    actionHint: 'Click any highlighted phrase in the Original Client Request to inspect its linked item.',
  },
  {
    id: 'requirement-classifications',
    stepNumber: 3,
    title: '4-Way Evidence Classification',
    page: 'results',
    target: 'demo-evidence-classification',
    description:
      'Requirements are separated into Confirmed, Unclear, Unsupported, and Conflicting statements—flagging contradictions and unsupported inferences automatically.',
    actionHint: 'Inspect the Conflicting Statements and Unsupported Assumptions banners above the breakdown.',
  },
  {
    id: 'client-clarification',
    stepNumber: 4,
    title: 'Client Clarification',
    page: 'clarification',
    target: 'demo-clarification-list',
    description:
      'Unresolved gaps and contradictions generate targeted clarification questions with suggested options while keeping full manual control.',
    actionHint: 'Edit any prompt, switch status filters, or copy questions ready for the client.',
  },
  {
    id: 'reply-evaluation',
    stepNumber: 5,
    title: 'Interactive Reply Evaluation',
    page: 'reply',
    target: 'demo-reply-evaluator',
    description:
      'Paste or test client replies against a clarification question. Incomplete, vague, irrelevant, or contradictory replies are flagged before scope changes.',
    actionHint: 'Try clicking "Insert specific reply" or "Test vague reply", then click Re-Evaluate Requirement.',
  },
  {
    id: 'scope-validation',
    stepNumber: 6,
    title: 'Scope Validation Gate',
    page: 'reply',
    target: 'demo-scope-validation-gate',
    description:
      'Confirmed requirements are strictly isolated from unresolved items, and every reply evaluation is recorded in the Resolution Audit Trail.',
    actionHint: 'Compare Confirmed Requirements against Still Needs Clarification and review the audit history.',
  },
  {
    id: 'project-brief',
    stepNumber: 7,
    title: 'Project Brief',
    page: 'brief',
    target: 'demo-project-brief-scope',
    description:
      'The editable Project Brief includes only verified requirements in Confirmed Scope, keeping open questions and working assumptions quarantined.',
    actionHint: 'Click "Preview Export Sections" to inspect functional, non-functional, and excluded scope.',
  },
  {
    id: 'deliverables-checklist',
    stepNumber: 8,
    title: 'Deliverables Checklist',
    page: 'brief',
    target: 'demo-deliverables-checklist',
    description:
      'Concrete deliverables are generated directly from confirmed requirements with interactive Pending, In Progress, and Completed tracking.',
    actionHint: 'Toggle checkboxes or change a deliverable status dropdown in the isolated demo.',
  },
  {
    id: 'pdf-export',
    stepNumber: 9,
    title: 'PDF & Markdown Export',
    page: 'brief',
    target: 'demo-pdf-export',
    description:
      'Export a client-ready Project Brief PDF (with optional Deliverables Checklist) or copy structured Markdown directly from verified scope.',
    actionHint: 'Click "Download PDF" or "Copy Brief (Markdown)" to test the live export output.',
  },
];

const DEMO_RAW_REQUEST =
  'We need a modern, fast 6-page online storefront for Northstar Goods with Stripe checkout, mobile-friendly layout, and custom product filtering. User registration is mandatory for order history, though customers must also browse without registration. Hoping to launch quickly with clean branding.';

export function createInteractiveDemoAnalysis(): ScopeAnalysis {
  const now = new Date().toISOString();

  const rawRequirements: RequirementItem[] = [
    {
      id: 'demo-req-purpose',
      name: 'Website purpose / storefront',
      category: 'Scope',
      status: 'Confirmed',
      evidence: 'online storefront for Northstar Goods',
      vagueTerm: null,
      explanation: 'Confirmed directly by explicit storefront purpose in the client inquiry.',
      riskNote: 'Core business domain verified from client text.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 2,
      evidenceClassification: 'CONFIRMED',
      supportingContext: [
        'We need a modern, fast 6-page online storefront for Northstar Goods with Stripe checkout, mobile-friendly layout, and custom product filtering.',
      ],
      missingInformation: null,
    },
    {
      id: 'demo-req-pages',
      name: 'Number of pages',
      category: 'Scope',
      status: 'Confirmed',
      evidence: '6-page online storefront',
      vagueTerm: null,
      explanation: 'Confirmed 6-page layout count directly stated in client request.',
      riskNote: 'Exact page templates (Home, Catalog, Product, Cart, About, Contact) still good to list.',
      ambiguity: 1,
      scopeImpact: 2,
      relativeEffort: 2,
      evidenceClassification: 'CONFIRMED',
      supportingContext: ['6-page online storefront for Northstar Goods'],
      missingInformation: null,
    },
    {
      id: 'demo-req-payments',
      name: 'Stripe checkout integration',
      category: 'Integrations',
      status: 'Confirmed',
      evidence: 'Stripe checkout with standard card and Apple Pay support',
      vagueTerm: null,
      explanation: 'Confirmed through initial mention and verified client follow-up reply.',
      riskNote: 'Third-party payment webhook and tax settings require test keys.',
      ambiguity: 1,
      scopeImpact: 3,
      relativeEffort: 2,
      evidenceClassification: 'CONFIRMED',
      supportingContext: [
        'with Stripe checkout',
        'Confirmed for Phase 1: Stripe checkout with standard card and Apple Pay support.',
      ],
      missingInformation: null,
      resolvedAt: now,
      resolutionHistory: [
        {
          id: 'demo-hist-stripe',
          replyText: 'Confirmed for Phase 1: Stripe checkout with standard card and Apple Pay support.',
          extractedEvidence: 'Stripe checkout with standard card and Apple Pay support',
          previousStatus: 'Unclear',
          newStatus: 'Confirmed',
          timestamp: '2026-12-09T11:15:00.000Z',
          note: 'Client reply directly confirmed payment methods and Phase 1 scope.',
          questionId: 'demo-clar-payments',
          questionText: 'Which Stripe checkout payment methods and currencies should Phase 1 support?',
          evaluationOutcome: 'answered',
          detectedIssues: [],
          issueDetails: [],
          clarificationStatusAfter: 'Answered',
          scopeUpdated: true,
        },
      ],
    },
    {
      id: 'demo-req-mobile',
      name: 'Mobile responsiveness',
      category: 'Technical',
      status: 'Confirmed',
      evidence: 'mobile-friendly layout',
      vagueTerm: null,
      explanation: 'Client explicitly requested responsive layout support for mobile devices.',
      riskNote: 'Verify mobile breakpoint priority during QA.',
      ambiguity: 1,
      scopeImpact: 2,
      relativeEffort: 2,
      evidenceClassification: 'CONFIRMED',
      supportingContext: ['mobile-friendly layout, and custom product filtering'],
      missingInformation: null,
    },
    {
      id: 'demo-req-registration',
      name: 'User accounts / registration',
      category: 'Technical',
      status: 'Unclear',
      evidence: 'User registration is mandatory for order history',
      vagueTerm: null,
      explanation:
        'Contradictory statements found for User accounts / registration: mandatory registration vs browsing without registration.',
      riskNote: 'Conflicting account rules cannot enter confirmed scope until the client chooses a flow.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 3,
      evidenceClassification: 'CONFLICTING',
      supportingContext: [
        'User registration is mandatory for order history, though customers must also browse without registration.',
      ],
      missingInformation: 'Confirm whether guest checkout is allowed alongside optional order-history accounts.',
      conflictDetails: {
        slot_id: 'demo-req-registration',
        requirement_name: 'User accounts / registration',
        statement_a: 'User registration is mandatory for order history',
        evidence_a: 'User registration is mandatory',
        statement_b: 'customers must also browse without registration',
        evidence_b: 'browse without registration',
        explanation:
          'Contradictory statements found for User accounts / registration. Neither statement is selected automatically.',
        clarification_question:
          'Should visitors be able to browse and check out as guests, with registration only optional for viewing order history?',
      },
    },
    {
      id: 'demo-req-design',
      name: 'Design direction & references',
      category: 'Design',
      status: 'Unclear',
      evidence: 'modern',
      vagueTerm: 'modern',
      explanation: 'Uses subjective descriptor "modern" without brand guidelines or reference URLs.',
      riskNote: 'Subjective design phrasing causes rework unless anchored to examples.',
      ambiguity: 3,
      scopeImpact: 3,
      relativeEffort: 2,
      evidenceClassification: 'UNCLEAR',
      supportingContext: ['We need a modern, fast 6-page online storefront'],
      missingInformation: 'Share 2–3 reference storefronts and confirm whether a logo/brand kit exists.',
    },
    {
      id: 'demo-req-timeline',
      name: 'Target launch timeline',
      category: 'Timeline',
      status: 'Unclear',
      evidence: 'launch quickly',
      vagueTerm: 'quickly',
      explanation: 'Client mentioned launching "quickly" and later replied with a non-specific target month.',
      riskNote: 'Unbounded urgency creates misaligned delivery expectations.',
      ambiguity: 3,
      scopeImpact: 2,
      relativeEffort: 2,
      evidenceClassification: 'UNCLEAR',
      supportingContext: ['Hoping to launch quickly with clean branding.'],
      missingInformation: 'Confirm exact calendar launch date and content readiness milestone.',
      resolutionHistory: [
        {
          id: 'demo-hist-timeline',
          replyText: 'We are aiming for sometime next month, depending on internal sign-off.',
          extractedEvidence: null,
          previousStatus: 'Unclear',
          newStatus: 'Unclear',
          timestamp: '2026-12-09T14:30:00.000Z',
          note: 'Partially answered: general timeframe noted, but exact calendar date and review sign-off window remain vague.',
          questionId: 'demo-clar-timeline',
          questionText: 'What is your target calendar launch date and internal feedback turnaround window?',
          evaluationOutcome: 'partially_answered',
          detectedIssues: ['incomplete', 'vague'],
          issueDetails: [
            '"Sometime next month" lacks a specific date or hard milestone.',
            'Internal sign-off SLA is not yet defined.',
          ],
          clarificationStatusAfter: 'Pending',
          scopeUpdated: false,
        },
      ],
    },
    {
      id: 'demo-req-analytics-inference',
      name: 'Automated BI & Tax Reporting Suite',
      category: 'Architecture',
      status: 'Missing',
      evidence: 'online storefront',
      vagueTerm: null,
      explanation:
        'Unverified assumption inferred from "online storefront"; excluded from confirmed scope until requested.',
      riskNote: 'Never assume enterprise reporting or tax automation unless explicitly confirmed.',
      ambiguity: 2,
      scopeImpact: 3,
      relativeEffort: 3,
      evidenceClassification: 'UNSUPPORTED',
      supportingContext: [],
      missingInformation: 'Confirm whether any reporting dashboard or automated tax engine is needed.',
      assumptionDetails: {
        inferred_requirement: 'Automated BI Analytics & Tax Filing Dashboard',
        reason_unsupported:
          'Inferred from "online storefront" without explicit client confirmation; excluded from confirmed scope.',
        available_evidence: 'online storefront',
      },
    },
    {
      id: 'demo-req-content',
      name: 'Product catalog & copy readiness',
      category: 'Content',
      status: 'Missing',
      evidence: null,
      vagueTerm: null,
      explanation: 'No statement specifies who prepares product descriptions, SKU photos, or legal pages.',
      riskNote: 'Missing product assets commonly stall e-commerce launches.',
      ambiguity: 2,
      scopeImpact: 3,
      relativeEffort: 2,
      evidenceClassification: 'UNSUPPORTED',
      supportingContext: [],
      missingInformation: 'Confirm product count, asset readiness date, and copywriting ownership.',
    },
  ];

  const enrichedReqs = enrichRequirementsValidationDemo(DEMO_RAW_REQUEST, rawRequirements);

  const clarifications: ClarificationQuestion[] = [
    {
      id: 'demo-clar-registration',
      requirementId: 'demo-req-registration',
      requirementName: 'User accounts / registration',
      question:
        'Should visitors be able to browse and check out as guests, with registration only optional for viewing order history?',
      whyItMatters: 'Resolves conflicting account statements before database and auth flows are designed.',
      suggestedOptions: [
        'Public browsing + optional account for order history',
        'Public browsing + mandatory registration at checkout',
      ],
      status: 'Pending',
    },
    {
      id: 'demo-clar-timeline',
      requirementId: 'demo-req-timeline',
      requirementName: 'Target launch timeline',
      question: 'What is your target calendar launch date and internal feedback turnaround window?',
      whyItMatters: 'Replaces "quickly" and "sometime next month" with firm sprint milestones.',
      suggestedOptions: [
        'Specific launch date (e.g., May 30)',
        '4-week milestone schedule from kickoff',
      ],
      status: 'Pending',
      evaluationOutcome: 'partially_answered',
      evaluationIssues: ['incomplete', 'vague'],
      evaluationSummary:
        'Client suggested "sometime next month", which still lacks an exact target date and sign-off turnaround.',
      lastEvaluatedAt: '2026-12-09T14:30:00.000Z',
    },
    {
      id: 'demo-clar-design',
      requirementId: 'demo-req-design',
      requirementName: 'Design direction & references',
      question:
        'You mentioned "modern" and "clean branding". Could you share 2–3 reference stores and confirm whether brand assets exist?',
      whyItMatters: 'Prevents subjective redesign cycles once storefront templates begin.',
      suggestedOptions: [
        'We have a Figma / brand kit ready',
        'Sharing 2–3 reference storefront links',
      ],
      status: 'Asked',
    },
    {
      id: 'demo-clar-content',
      requirementId: 'demo-req-content',
      requirementName: 'Product catalog & copy readiness',
      question:
        'How many products will launch in Phase 1, and will Northstar Goods supply copy and photography before build?',
      whyItMatters: 'Product catalog size directly shapes template layout and import work.',
      suggestedOptions: [
        'Under 25 SKUs, photos & copy supplied by client',
        '25–100 SKUs, CSV import needed',
      ],
      status: 'Pending',
    },
    {
      id: 'demo-clar-payments',
      requirementId: 'demo-req-payments',
      requirementName: 'Stripe checkout integration',
      question: 'Which Stripe checkout payment methods and currencies should Phase 1 support?',
      whyItMatters: 'Establishes supported checkout tenders before configuring payment webhooks.',
      suggestedOptions: ['Cards + Apple Pay', 'Cards only'],
      status: 'Answered',
      evaluationOutcome: 'answered',
      evaluationIssues: [],
      evaluationSummary:
        'Client confirmed standard cards and Apple Pay for Phase 1.',
      lastEvaluatedAt: '2026-12-09T11:15:00.000Z',
    },
  ];

  const baseBrief = buildBriefFromAnalysis(
    '[DEMO DATA] Northstar E-Commerce Storefront',
    DEMO_RAW_REQUEST,
    enrichedReqs,
    clarifications,
    {
      overview:
        'Illustrative DEMO DATA brief for Northstar Goods: a 6-page mobile-friendly online storefront featuring Stripe checkout (cards and Apple Pay). Unresolved items such as guest vs. mandatory registration, exact launch date, visual references, and catalog assets remain excluded from confirmed deliverables until client confirmation.',
      workingAssumptions: [
        'Assuming initial catalog launch is under 50 products until Northstar Goods confirms SKU count.',
      ],
      deliverables: [
        {
          id: 'demo-del-1',
          text: 'Storefront Information Architecture & 6-Page Responsive Layout',
          completed: true,
          linkedRequirementId: 'demo-req-pages',
          name: '6-Page Responsive Storefront',
          description: 'Verified from "6-page online storefront" and "mobile-friendly layout".',
          relatedRequirement: 'Number of pages',
          status: 'Completed',
          verifiedEvidence: '6-page online storefront',
        },
        {
          id: 'demo-del-2',
          text: 'Stripe Checkout Integration (Cards & Apple Pay)',
          completed: false,
          linkedRequirementId: 'demo-req-payments',
          name: 'Stripe Checkout Integration',
          description: 'Verified from confirmed client reply for Phase 1 card and Apple Pay support.',
          relatedRequirement: 'Stripe checkout integration',
          status: 'In Progress',
          verifiedEvidence: 'Stripe checkout with standard card and Apple Pay support',
        },
        {
          id: 'demo-del-3',
          text: 'Mobile Breakpoint QA & Storefront Core Flows',
          completed: false,
          linkedRequirementId: 'demo-req-mobile',
          name: 'Mobile Responsiveness QA',
          description: 'Verified from explicit "mobile-friendly layout" requirement.',
          relatedRequirement: 'Mobile responsiveness',
          status: 'Pending',
          verifiedEvidence: 'mobile-friendly layout',
        },
      ],
    }
  );

  const scopeValidation = buildScopeValidationReportDemo(
    enrichedReqs,
    clarifications,
    baseBrief.workingAssumptions
  );

  return {
    id: 'interactive-demo-sample',
    title: '[DEMO DATA] Northstar E-Commerce Storefront',
    clientName: 'Northstar Goods (Demo Client)',
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: now,
    sourceMode: 'demo-illustrative',
    rawRequest: DEMO_RAW_REQUEST,
    requirements: enrichedReqs,
    clarifications,
    brief: baseBrief,
    scopeValidation,
  };
}
