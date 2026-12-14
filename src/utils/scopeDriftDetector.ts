import { RequirementItem, ScopeAnalysis } from '../types/parallax';
import {
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
  resolveSafeStorageForWrite,
} from './storageIsolation';

export type DriftClassification =
  | 'NEW'
  | 'CHANGED'
  | 'CONFLICTING'
  | 'UNCHANGED'
  | 'NEEDS REVIEW';

export type DriftReviewStatus = 'Pending' | 'Accepted' | 'Rejected';

export interface ScopeDriftItem {
  id: string;
  analysisId: string;
  slotId: string | null;
  originalRequirement: string;
  originalQuote: string | null;
  newQuote: string;
  classification: DriftClassification;
  explanation: string;
  reviewStatus: DriftReviewStatus;
  createdAt: string;
  updatedAt?: string;
}

export interface ScopeDriftSnapshot {
  lastMessage: string;
  comparedAt: string | null;
  confirmedCountAtRun: number;
  items: ScopeDriftItem[];
}

export interface ScopeDriftSummary {
  total: number;
  newCount: number;
  changedCount: number;
  conflictingCount: number;
  unchangedCount: number;
  needsReviewCount: number;
  pendingReview: number;
  acceptedReview: number;
  rejectedReview: number;
}

export const SCOPE_DRIFT_STORAGE_KEY = 'parallax_scope_drift_detector_v1';

type StoredDriftMap = Record<string, ScopeDriftSnapshot>;

const EMPTY_SNAPSHOT: ScopeDriftSnapshot = {
  lastMessage: '',
  comparedAt: null,
  confirmedCountAtRun: 0,
  items: [],
};

const VALID_CLASSIFICATIONS = new Set<DriftClassification>([
  'NEW',
  'CHANGED',
  'CONFLICTING',
  'UNCHANGED',
  'NEEDS REVIEW',
]);

const VALID_REVIEW_STATUSES = new Set<DriftReviewStatus>(['Pending', 'Accepted', 'Rejected']);

function getDefaultStorage(analysisId?: string): Storage | null {
  return resolveDefaultStorage(analysisId);
}

function readAllSnapshots(storage: Storage | null): StoredDriftMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SCOPE_DRIFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredDriftMap;
  } catch {
    return {};
  }
}

function sanitizeDriftItem(raw: unknown, fallbackAnalysisId: string): ScopeDriftItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    typeof item.newQuote !== 'string' ||
    !item.newQuote.trim() ||
    typeof item.originalRequirement !== 'string'
  ) {
    return null;
  }
  const classification = VALID_CLASSIFICATIONS.has(item.classification as DriftClassification)
    ? (item.classification as DriftClassification)
    : 'NEEDS REVIEW';
  const reviewStatus = VALID_REVIEW_STATUSES.has(item.reviewStatus as DriftReviewStatus)
    ? (item.reviewStatus as DriftReviewStatus)
    : 'Pending';

  return {
    id: item.id,
    analysisId:
      typeof item.analysisId === 'string' && item.analysisId
        ? item.analysisId
        : fallbackAnalysisId,
    slotId: typeof item.slotId === 'string' ? item.slotId : null,
    originalRequirement: item.originalRequirement,
    originalQuote: typeof item.originalQuote === 'string' ? item.originalQuote : null,
    newQuote: item.newQuote,
    classification,
    explanation: typeof item.explanation === 'string' ? item.explanation : '',
    reviewStatus,
    createdAt:
      typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

export function loadScopeDriftSnapshot(
  analysisId: string,
  storage: Storage | null = getDefaultStorage(analysisId)
): ScopeDriftSnapshot {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return { ...EMPTY_SNAPSHOT, items: [] };
  }
  const safeStorage =
    (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId)) && isBrowserLocalStorage(storage)
      ? resolveSafeStorageForWrite(analysisId, storage)
      : storage;
  const all = readAllSnapshots(safeStorage);
  const entry = all[analysisId];
  if (!entry || typeof entry !== 'object') {
    return { ...EMPTY_SNAPSHOT, items: [] };
  }
  const items = Array.isArray(entry.items)
    ? entry.items
        .map((item) => sanitizeDriftItem(item, analysisId))
        .filter((item): item is ScopeDriftItem => item !== null)
    : [];

  return {
    lastMessage: typeof entry.lastMessage === 'string' ? entry.lastMessage : '',
    comparedAt: typeof entry.comparedAt === 'string' ? entry.comparedAt : null,
    confirmedCountAtRun:
      typeof entry.confirmedCountAtRun === 'number' ? entry.confirmedCountAtRun : 0,
    items,
  };
}

export function saveScopeDriftSnapshot(
  analysisId: string,
  snapshot: ScopeDriftSnapshot,
  storage: Storage | null = getDefaultStorage(analysisId)
): void {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return;
  }
  const targetStorage = resolveSafeStorageForWrite(analysisId, storage);
  if (!targetStorage) return;
  try {
    const all = readAllSnapshots(targetStorage);
    all[analysisId] = snapshot;
    targetStorage.setItem(SCOPE_DRIFT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function summarizeScopeDrift(items: ScopeDriftItem[]): ScopeDriftSummary {
  let newCount = 0;
  let changedCount = 0;
  let conflictingCount = 0;
  let unchangedCount = 0;
  let needsReviewCount = 0;
  let pendingReview = 0;
  let acceptedReview = 0;
  let rejectedReview = 0;

  for (const item of items) {
    if (item.classification === 'NEW') newCount += 1;
    else if (item.classification === 'CHANGED') changedCount += 1;
    else if (item.classification === 'CONFLICTING') conflictingCount += 1;
    else if (item.classification === 'UNCHANGED') unchangedCount += 1;
    else needsReviewCount += 1;

    if (item.reviewStatus === 'Accepted') acceptedReview += 1;
    else if (item.reviewStatus === 'Rejected') rejectedReview += 1;
    else pendingReview += 1;
  }

  return {
    total: items.length,
    newCount,
    changedCount,
    conflictingCount,
    unchangedCount,
    needsReviewCount,
    pendingReview,
    acceptedReview,
    rejectedReview,
  };
}

interface ConfirmedScopeEntry {
  slotKey: string;
  requirementId: string;
  requirementName: string;
  category: string;
  originalQuote: string;
  normalizedHaystack: string;
}

function inferCanonicalSlotKey(id: string, name: string): string {
  const combined = `${id} ${name}`.toLowerCase();
  if (/\bpage_count\b|\bnumber of pages\b|\bpages\b/.test(combined)) return 'page_count';
  if (/\bmobile\b|\bresponsive\b/.test(combined)) return 'mobile_responsiveness';
  if (/\bdeadline\b|\btimeline\b|\blaunch\b|\bschedule\b/.test(combined)) return 'deadline';
  if (/\bhosting\b|\bdeploy\b|\bdomain\b/.test(combined)) return 'hosting_deployment';
  if (/\bintegration\b|\bpayment\b|\bstripe\b|\bupi\b|\bcrm\b/.test(combined)) return 'integrations';
  if (/\bform\b|\binteraction\b|\bcontact\b/.test(combined)) return 'forms_interactions';
  if (/\bcontent\b|\bcopy\b/.test(combined)) return 'content_responsibility';
  if (/\bmedia\b|\bimage\b|\bphoto\b/.test(combined)) return 'media_responsibility';
  if (/\bbrand\b|\blogo\b/.test(combined)) return 'branding_assets';
  if (/\bdesign\b|\bstyle\b|\bvisual\b/.test(combined)) return 'design_style';
  if (/\bseo\b|\bsearch opt/.test(combined)) return 'seo_requirements';
  if (/\bmaintenance\b|\bsupport\b|\bretainer\b/.test(combined)) return 'maintenance_support';
  if (/\bfeature\b|\bfunctional\b|\bcapabilit/.test(combined)) return 'required_features';
  if (/\baudience\b|\bvisitor\b/.test(combined)) return 'target_audience';
  if (/\bwebsite\b|\bdeliverable\b|\bpurpose\b/.test(combined)) return 'website_purpose';
  return id.toLowerCase();
}

export function extractConfirmedScopeEntries(analysis: ScopeAnalysis): ConfirmedScopeEntry[] {
  const entries: ConfirmedScopeEntry[] = [];
  const seenKeys = new Set<string>();

  const structuredConfirmed = analysis.brief.structuredBrief?.confirmed_requirements || [];
  const structuredBySlot = new Map(structuredConfirmed.map((item) => [item.slot_id, item]));

  const addEntry = (req: RequirementItem) => {
    if (req.status !== 'Confirmed') return;
    const structMatch = structuredBySlot.get(req.id);
    const evidence = (req.evidence || structMatch?.exact_evidence || '').trim();
    if (!evidence) return;
    const key = `${req.id}::${evidence.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const contextJoined = (req.supportingContext || structMatch?.supporting_context || []).join(' ');
    entries.push({
      slotKey: inferCanonicalSlotKey(req.id, req.name),
      requirementId: req.id,
      requirementName: `${req.name} (${req.category})`,
      category: req.category,
      originalQuote: evidence,
      normalizedHaystack: `${req.name} ${evidence} ${contextJoined}`.toLowerCase(),
    });
  };

  for (const req of analysis.requirements) {
    addEntry(req);
  }

  for (const sc of structuredConfirmed) {
    const already = entries.some((e) => e.requirementId === sc.slot_id);
    const explicitlyUnconfirmed = analysis.requirements.some(
      (r) => r.id === sc.slot_id && r.status !== 'Confirmed'
    );
    if (!already && !explicitlyUnconfirmed && sc.exact_evidence?.trim()) {
      const evidence = sc.exact_evidence.trim();
      entries.push({
        slotKey: inferCanonicalSlotKey(sc.slot_id, sc.requirement_name),
        requirementId: sc.slot_id,
        requirementName: `${sc.requirement_name} (${sc.category})`,
        category: sc.category,
        originalQuote: evidence,
        normalizedHaystack: `${sc.requirement_name} ${evidence} ${(sc.supporting_context || []).join(' ')}`.toLowerCase(),
      });
    }
  }

  return entries;
}

interface ClauseSpan {
  text: string;
  start: number;
  end: number;
}

function splitMessageClauses(rawMessage: string): ClauseSpan[] {
  const results: ClauseSpan[] = [];
  // First split by major sentence/line delimiters while preserving offsets
  const sentenceRegex = /[^.!?\n;]+(?:[.!?\n;]+|$)/g;
  let match: RegExpExecArray | null;

  while ((match = sentenceRegex.exec(rawMessage)) !== null) {
    const rawSegment = match[0];
    const segStart = match.index;

    // Trim trailing sentence delimiters for cleaner sub-clause splitting
    const cleanRight = rawSegment.replace(/[.!?\n;]+$/, '');
    if (!cleanRight.trim()) continue;

    // Split contrast & additive action connectors cleanly inside a single sentence
    const connectorRe =
      /(?:,\s*(?=(?:but|however|though|although|whereas|yet|also|plus)\b)|\s+(?=(?:but|however|though|although|whereas|yet)\b)|\s+\band\s+(?=(?:also\s+)?(?:add|include|remove|drop|switch|change|keep|maintain|update|need|want|make|use|integrate)\b))/gi;

    const splitPoints: number[] = [0];
    let connMatch: RegExpExecArray | null;
    while ((connMatch = connectorRe.exec(cleanRight)) !== null) {
      const nextIdx = connMatch.index + (connMatch[0].startsWith(',') ? 1 : 0);
      if (nextIdx > splitPoints[splitPoints.length - 1]) {
        splitPoints.push(nextIdx);
      }
    }
    splitPoints.push(cleanRight.length);

    for (let i = 0; i < splitPoints.length - 1; i += 1) {
      const slice = cleanRight.slice(splitPoints[i], splitPoints[i + 1]);
      // Strip leading bullet markers (- , * , 1. ) cleanly while maintaining exact slice offsets
      const strippedLead = slice.replace(/^[\s\-*\u2022]+/, '').replace(/^\d+\.\s+/, '');
      const leadOffset = slice.length - strippedLead.length;
      const cleanBody = strippedLead.replace(/[\s,;]+$/, '');
      if (!cleanBody) continue;
      const absStart = segStart + splitPoints[i] + leadOffset;
      const absEnd = absStart + cleanBody.length;
      const exactQuote = rawMessage.slice(absStart, absEnd).trim();
      if (exactQuote) {
        results.push({ text: exactQuote, start: absStart, end: absEnd });
      }
    }
  }

  return results;
}

const CONVERSATIONAL_FILLER_RE =
  /^(?:hi|hello|hey|dear\s+\w+|good\s+(?:morning|afternoon|evening)|thanks?(?:\s+so\s+much|\s+a\s+lot|\s+for\s+sending|\s+again)?|thank\s+you|best\s+regards|kind\s+regards|regards|sincerely|cheers|talk\s+soon|let\s+me\s+know(?:\s+what\s+you\s+think|\s+if\s+you\s+have\s+questions)?|looking\s+forward\s+to\s+(?:working|hearing)|hope\s+you(?:'re|\s+are)\s+doing\s+well|please\s+see\s+below)[,!.\s]*$/i;

const UNCERTAINTY_RE =
  /\b(?:maybe|perhaps|possibly|might|could\s+be|not\s+sure|unsure|tbd|to\s+be\s+decided|thinking\s+about|considering|if\s+possible|depending\s+on|we'?ll\s+see|still\s+deciding|either\s+way|potentially|eventually)\b/i;

const VAGUE_MODIFIER_RE =
  /\b(?:modern|sleek|clean|fast|quickly|asap|soon|user-friendly|nice|cool|better|premium|engaging|intuitive|pop|professional|fresh|dynamic|smooth|seamless|scalable|flexible|good\s+enough|like\s+other\s+sites)\b/i;

const NEGATION_RE =
  /\b(?:no|not|without|skip|remove|drop|cancel|disable|exclude|won't|will\s+not|don't\s+need|do\s+not\s+need|no\s+longer(?:\s+need|\s+want)?|desktop[\s-]only)\b/i;

const REPLACEMENT_MODIFIER_RE =
  /\b(?:change\s+(?:to|from)|switch\s+(?:to|from)|replace\s+.*\bwith\b|instead\s+of|update\s+(?:to|from)|expand\s+(?:to|from)|increase\s+(?:to|from)|reduce\s+(?:to|from)|move\s+(?:to|from)|push\s+(?:back\s+)?to|rather\s+than)\b/i;

const REITERATE_RE =
  /\b(?:keep|still\s+(?:want|need|include|keep|use)|remains?|stays?|as\s+confirmed|stick\s+with|confirmed|unchanged|same\s+as\s+before)\b/i;

const PAGE_COUNT_RE =
  /\b(?:(\d+)\s*[-\s]?(?:pages?|screens?|views?|templates?)|(single|one)[-\s]page)\b/i;

const DEADLINE_CONCRETE_RE =
  /\b(\d+\s*(?:weeks?|days?|months?)|(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\s+\d{1,2}(?:,?\s+\d{4})?|\d{4}-\d{2}-\d{2}|q[1-4](?:\s+\d{4})?)\b/i;

const HOSTING_PROVIDERS_RE =
  /\b(vercel|netlify|cloudflare(?:\s+pages)?|aws|wp\s*engine|bluehost|godaddy|webflow(?:\s+hosting)?|wordpress\s+hosting|shopify|render|railway|heroku|digitalocean)\b/i;

interface CapabilityRule {
  key: string;
  label: string;
  slotKey: string;
  pattern: RegExp;
  synonyms: RegExp;
}

const CAPABILITY_RULES: CapabilityRule[] = [
  {
    key: 'client_portal',
    label: 'Client / member portal',
    slotKey: 'required_features',
    pattern: /\b(?:client|customer|member)\s+portal\b/i,
    synonyms: /\b(?:client|customer|member)\s+portal\b/i,
  },
  {
    key: 'registration_login',
    label: 'User registration / login',
    slotKey: 'required_features',
    pattern: /\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?|authentication)\b/i,
    synonyms: /\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?|authentication)\b/i,
  },
  {
    key: 'dashboard',
    label: 'Admin / analytics dashboard',
    slotKey: 'required_features',
    pattern: /\b(?:admin\s+panel|admin\s+dashboard|analytics\s+dashboard|dashboard)\b/i,
    synonyms: /\b(?:admin\s+panel|admin\s+dashboard|analytics\s+dashboard|dashboard)\b/i,
  },
  {
    key: 'ecommerce',
    label: 'E-commerce / shopping cart',
    slotKey: 'required_features',
    pattern: /\b(?:e-?commerce|online\s+store|shopping\s+cart|product\s+catalog)\b/i,
    synonyms: /\b(?:e-?commerce|online\s+store|shopping\s+cart|product\s+catalog)\b/i,
  },
  {
    key: 'booking',
    label: 'Booking / appointment scheduling',
    slotKey: 'required_features',
    pattern: /\b(?:booking(?:\s+system)?|appointment\s+scheduling|scheduling\s+calendar|reservations?)\b/i,
    synonyms: /\b(?:booking|appointment|scheduling|reservation|calendly)\b/i,
  },
  {
    key: 'blog_cms',
    label: 'Blog / CMS',
    slotKey: 'required_features',
    pattern: /\b(?:blog(?:\s+section)?|cms|content\s+management\s+system|news\s+section)\b/i,
    synonyms: /\b(?:blog|cms|content\s+management|articles)\b/i,
  },
  {
    key: 'search_filter',
    label: 'Search / catalog filtering',
    slotKey: 'required_features',
    pattern: /\b(?:search\s+bar|site\s+search|faceted\s+filter(?:ing)?|catalog\s+filter(?:ing)?|search\s+and\s+filter(?:ing)?)\b/i,
    synonyms: /\b(?:search|filter(?:ing)?)\b/i,
  },
  {
    key: 'multilang',
    label: 'Multi-language / localization',
    slotKey: 'required_features',
    pattern: /\b(?:multi[\s-]?language|multilingual|localization|language\s+switcher|translations?)\b/i,
    synonyms: /\b(?:multi[\s-]?language|multilingual|localization|translations?)\b/i,
  },
  {
    key: 'chatbot',
    label: 'Live chat / chatbot',
    slotKey: 'required_features',
    pattern: /\b(?:ai\s+chatbot|chatbot|live\s+chat(?:\s+widget)?|chat\s+support)\b/i,
    synonyms: /\b(?:chatbot|live\s+chat)\b/i,
  },
  {
    key: 'dark_mode',
    label: 'Dark mode / theme toggle',
    slotKey: 'required_features',
    pattern: /\b(?:dark\s+mode|theme\s+toggle)\b/i,
    synonyms: /\b(?:dark\s+mode|theme\s+toggle)\b/i,
  },
  {
    key: 'payments',
    label: 'Online payments / checkout',
    slotKey: 'integrations',
    pattern: /\b(?:stripe|paypal|razorpay|upi(?:\s+payments?)?|online\s+payments?|payment\s+(?:gateway|processing)|checkout)\b/i,
    synonyms: /\b(?:stripe|paypal|razorpay|upi|online\s+payments?|payment\s+gateway|checkout)\b/i,
  },
  {
    key: 'crm',
    label: 'CRM integration',
    slotKey: 'integrations',
    pattern: /\b(?:hubspot|salesforce|pipedrive|zoho\s*crm|crm(?:\s+integration)?)\b/i,
    synonyms: /\b(?:hubspot|salesforce|pipedrive|zoho|crm)\b/i,
  },
  {
    key: 'analytics',
    label: 'Analytics tracking',
    slotKey: 'integrations',
    pattern: /\b(?:google\s+analytics|ga4|plausible|mixpanel|analytics\s+integration)\b/i,
    synonyms: /\b(?:google\s+analytics|ga4|plausible|mixpanel|analytics)\b/i,
  },
  {
    key: 'contact_form',
    label: 'Contact / inquiry form',
    slotKey: 'forms_interactions',
    pattern: /\b(?:contact\s+form|inquiry\s+form|lead\s+(?:capture\s+)?form|quote\s+form|intake\s+form|newsletter\s+signup)\b/i,
    synonyms: /\b(?:contact\s+form|inquiry\s+form|lead\s+form|quote\s+form|form|newsletter)\b/i,
  },
  {
    key: 'seo',
    label: 'SEO / redirects / sitemap',
    slotKey: 'seo_requirements',
    pattern: /\b(?:seo|301\s+redirects?|url\s+redirects?|xml\s+sitemap|sitemap|schema\s+markup|structured\s+data)\b/i,
    synonyms: /\b(?:seo|redirects?|sitemap|schema\s+markup|meta\s+tags?)\b/i,
  },
  {
    key: 'branding',
    label: 'Branding / logo / style kit',
    slotKey: 'branding_assets',
    pattern: /\b(?:brand\s+(?:kit|guidelines|identity)|logo\s+design|color\s+palette|typography\s+system)\b/i,
    synonyms: /\b(?:brand|logo|color\s+palette|typography)\b/i,
  },
  {
    key: 'design_reference',
    label: 'Design / Figma / reference URL',
    slotKey: 'design_style',
    pattern: /\b(?:figma(?:\s+(?:file|kit|design))?|wireframes?|mockups?|https?:\/\/\S+|[a-z0-9-]+\.(?:com|io|dev|org)\/\S*)\b/i,
    synonyms: /\b(?:figma|wireframes?|mockups?|reference|style\s+guide)\b/i,
  },
  {
    key: 'maintenance',
    label: 'Maintenance / post-launch support',
    slotKey: 'maintenance_support',
    pattern: /\b(?:monthly\s+maintenance|maintenance\s+retainer|post[\s-]?launch\s+support|bug[\s-]?fix\s+window|ongoing\s+retainer)\b/i,
    synonyms: /\b(?:maintenance|post[\s-]?launch\s+support|retainer|handoff)\b/i,
  },
];

function extractAllNumericPageValues(text: string): string[] {
  const re = new RegExp(PAGE_COUNT_RE.source, 'gi');
  const values: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    values.push(m[1] ? m[1] : '1');
  }
  return values;
}

function extractNumericPageValue(text: string, preferLast = false): string | null {
  const values = extractAllNumericPageValues(text);
  if (values.length === 0) return null;
  return preferLast ? values[values.length - 1] : values[0];
}

function extractAllConcreteMatches(text: string, baseRe: RegExp): string[] {
  const re = new RegExp(baseRe.source, 'gi');
  const values: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    values.push(m[1] || m[0]);
  }
  return values;
}

function normalizeTimelineToken(raw: string): string {
  return raw.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

function buildDriftItem(
  analysisId: string,
  idx: number,
  slotId: string | null,
  originalRequirement: string,
  originalQuote: string | null,
  newQuote: string,
  classification: DriftClassification,
  explanation: string,
  timestamp: string
): ScopeDriftItem {
  return {
    id: `drift-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    analysisId,
    slotId,
    originalRequirement,
    originalQuote,
    newQuote,
    classification,
    explanation,
    reviewStatus: 'Pending',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function detectScopeDrift(analysis: ScopeAnalysis, rawNewMessage: string): ScopeDriftItem[] {
  const trimmedMsg = rawNewMessage.trim();
  if (!trimmedMsg) return [];

  const confirmedEntries = extractConfirmedScopeEntries(analysis);
  const bySlot = new Map<string, ConfirmedScopeEntry[]>();
  for (const entry of confirmedEntries) {
    const existing = bySlot.get(entry.slotKey) || [];
    existing.push(entry);
    bySlot.set(entry.slotKey, existing);
  }

  const findConfirmedBySlot = (slotKey: string): ConfirmedScopeEntry | undefined =>
    bySlot.get(slotKey)?.[0];

  const clauses = splitMessageClauses(trimmedMsg);
  const detected: ScopeDriftItem[] = [];
  const seenSignatures = new Set<string>();
  const now = new Date().toISOString();
  let itemCounter = 1;

  const pushUnique = (
    slotId: string | null,
    originalRequirement: string,
    originalQuote: string | null,
    newQuote: string,
    classification: DriftClassification,
    explanation: string
  ) => {
    const sig = `${classification}::${originalRequirement}::${newQuote.toLowerCase()}`;
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);
    detected.push(
      buildDriftItem(
        analysis.id,
        itemCounter++,
        slotId,
        originalRequirement,
        originalQuote,
        newQuote,
        classification,
        explanation,
        now
      )
    );
  };

  for (const clause of clauses) {
    const text = clause.text;
    const lower = text.toLowerCase();

    if (CONVERSATIONAL_FILLER_RE.test(text)) {
      continue;
    }

    const hasUncertainty = UNCERTAINTY_RE.test(text);
    const hasNegation = NEGATION_RE.test(text);
    const hasReplacement = REPLACEMENT_MODIFIER_RE.test(text);
    const hasReiterate = REITERATE_RE.test(text);

    // 1. Uncertainty gate: anything phrased tentatively cannot be auto-classified as concrete
    if (hasUncertainty) {
      const candidateEntry =
        CAPABILITY_RULES.map((r) =>
          r.pattern.test(text) ? findConfirmedBySlot(r.slotKey) : undefined
        ).find(Boolean) ||
        (PAGE_COUNT_RE.test(text) ? findConfirmedBySlot('page_count') : undefined) ||
        (HOSTING_PROVIDERS_RE.test(text) ? findConfirmedBySlot('hosting_deployment') : undefined) ||
        (/\b(?:mobile|responsive)\b/i.test(text)
          ? findConfirmedBySlot('mobile_responsiveness')
          : undefined) ||
        (/\b(?:launch|deadline|timeline|weeks?|months?|date)\b/i.test(text)
          ? findConfirmedBySlot('deadline')
          : undefined);

      pushUnique(
        candidateEntry?.requirementId || null,
        candidateEntry?.requirementName || 'Uncertain / Tentative Statement',
        candidateEntry?.originalQuote || null,
        text,
        'NEEDS REVIEW',
        'Client statement uses tentative or conditional phrasing ("maybe", "not sure", "TBD", or "if possible") and cannot be confidently classified without follow-up confirmation.'
      );
      continue;
    }

    let handledClause = false;

    // 2. Mobile responsiveness checks (CONFLICTING vs UNCHANGED vs NEW)
    if (/\b(?:desktop[\s-]only|mobile|responsive|tablet)\b/i.test(text)) {
      const mobileConfirmed = findConfirmedBySlot('mobile_responsiveness');
      const isNegativeMobile = /\b(?:desktop[\s-]only|(?:no|not|without|skip|remove|drop)\s+(?:mobile|responsive|tablet))\b/i.test(
        text
      );
      if (mobileConfirmed) {
        if (isNegativeMobile) {
          pushUnique(
            mobileConfirmed.requirementId,
            mobileConfirmed.requirementName,
            mobileConfirmed.originalQuote,
            text,
            'CONFLICTING',
            `New statement "${text}" directly contradicts the confirmed mobile responsiveness requirement ("${mobileConfirmed.originalQuote}").`
          );
        } else {
          pushUnique(
            mobileConfirmed.requirementId,
            mobileConfirmed.requirementName,
            mobileConfirmed.originalQuote,
            text,
            'UNCHANGED',
            `New statement remains consistent with the confirmed mobile responsiveness evidence ("${mobileConfirmed.originalQuote}").`
          );
        }
        handledClause = true;
      } else if (!isNegativeMobile) {
        pushUnique(
          'mobile_responsiveness',
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          'Mobile / responsive requirement stated in the new message does not appear in the original confirmed brief.'
        );
        handledClause = true;
      }
    }

    // 3. Page count checks (CHANGED vs UNCHANGED vs NEW vs NEEDS REVIEW)
    const allNewPageNums = extractAllNumericPageValues(text);
    const newPageNum = allNewPageNums.length
      ? hasReplacement
        ? allNewPageNums[allNewPageNums.length - 1]
        : allNewPageNums[0]
      : null;
    const mentionsPageChange =
      /\b(?:additional|more|extra|fewer|less)\s+pages?\b/i.test(text) ||
      /\b(?:page\s+count|number\s+of\s+pages|pages?)\b/i.test(text);

    if (newPageNum || (mentionsPageChange && /\b(?:add|increase|reduce|expand|change|switch|remove|keep|same)\b/i.test(text))) {
      const pageConfirmed = findConfirmedBySlot('page_count');
      if (pageConfirmed) {
        const origPageNum = extractNumericPageValue(pageConfirmed.originalQuote);
        const differsFromOriginal =
          origPageNum !== null && allNewPageNums.some((val) => val !== origPageNum);
        if (hasNegation && /\b(?:remove|drop|cut)\b/i.test(text) && !newPageNum) {
          pushUnique(
            pageConfirmed.requirementId,
            pageConfirmed.requirementName,
            pageConfirmed.originalQuote,
            text,
            'CONFLICTING',
            `New statement removes page scope against confirmed "${pageConfirmed.originalQuote}" without specifying a concrete revised page count.`
          );
          handledClause = true;
        } else if (newPageNum && origPageNum) {
          if (!differsFromOriginal && !/\b(?:additional|extra|more)\b/i.test(text)) {
            pushUnique(
              pageConfirmed.requirementId,
              pageConfirmed.requirementName,
              pageConfirmed.originalQuote,
              text,
              'UNCHANGED',
              `Page count (${newPageNum}) matches the original confirmed requirement ("${pageConfirmed.originalQuote}").`
            );
          } else {
            pushUnique(
              pageConfirmed.requirementId,
              pageConfirmed.requirementName,
              pageConfirmed.originalQuote,
              text,
              'CHANGED',
              `Page count changed from confirmed "${pageConfirmed.originalQuote}" to "${text}".`
            );
          }
          handledClause = true;
        } else if (/\b(?:additional|more|extra|fewer|reduce|expand)\s+pages?\b/i.test(text)) {
          pushUnique(
            pageConfirmed.requirementId,
            pageConfirmed.requirementName,
            pageConfirmed.originalQuote,
            text,
            'CHANGED',
            `Client requests modifying the confirmed page scope ("${pageConfirmed.originalQuote}"), though the exact final page count still needs confirmation.`
          );
          handledClause = true;
        } else if (newPageNum) {
          pushUnique(
            pageConfirmed.requirementId,
            pageConfirmed.requirementName,
            pageConfirmed.originalQuote,
            text,
            'CHANGED',
            `Confirmed brief referenced "${pageConfirmed.originalQuote}", while the new message states "${text}".`
          );
          handledClause = true;
        }
      } else if (newPageNum) {
        pushUnique(
          'page_count',
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          `Specific page count ("${text}") was not present in the original confirmed brief.`
        );
        handledClause = true;
      }
    }

    // 4. Hosting / deployment checks
    const allHosts = extractAllConcreteMatches(text, HOSTING_PROVIDERS_RE);
    const chosenHost = allHosts.length
      ? hasReplacement
        ? allHosts[allHosts.length - 1]
        : allHosts[0]
      : null;
    if (chosenHost) {
      const newHost = chosenHost.toLowerCase().replace(/\s+/g, ' ').trim();
      const hostConfirmed = findConfirmedBySlot('hosting_deployment');
      if (hostConfirmed) {
        const origHostMatch = hostConfirmed.originalQuote.match(HOSTING_PROVIDERS_RE);
        const origHost = origHostMatch ? origHostMatch[1].toLowerCase().replace(/\s+/g, ' ').trim() : null;
        const distinctHostMentioned = origHost !== null && allHosts.some((h) => h.toLowerCase().replace(/\s+/g, ' ').trim() !== origHost);

        if (hasNegation && (!origHost || lower.includes(origHost)) && !hasReplacement) {
          pushUnique(
            hostConfirmed.requirementId,
            hostConfirmed.requirementName,
            hostConfirmed.originalQuote,
            text,
            'CONFLICTING',
            `New statement rejects confirmed hosting target "${hostConfirmed.originalQuote}".`
          );
        } else if (origHost && origHost === newHost && !distinctHostMentioned && !hasReplacement) {
          pushUnique(
            hostConfirmed.requirementId,
            hostConfirmed.requirementName,
            hostConfirmed.originalQuote,
            text,
            'UNCHANGED',
            `Hosting platform remains "${chosenHost}" as confirmed in "${hostConfirmed.originalQuote}".`
          );
        } else {
          pushUnique(
            hostConfirmed.requirementId,
            hostConfirmed.requirementName,
            hostConfirmed.originalQuote,
            text,
            'CHANGED',
            `Hosting target changed from confirmed "${hostConfirmed.originalQuote}" to "${chosenHost}".`
          );
        }
        handledClause = true;
      } else if (!hasNegation) {
        pushUnique(
          'hosting_deployment',
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          `Hosting requirement ("${chosenHost}") is not part of the original confirmed brief.`
        );
        handledClause = true;
      }
    }

    // 5. Deadline / timeline checks
    const allDeadlines = extractAllConcreteMatches(text, DEADLINE_CONCRETE_RE);
    const chosenDeadline = allDeadlines.length
      ? hasReplacement
        ? allDeadlines[allDeadlines.length - 1]
        : allDeadlines[0]
      : null;
    if (chosenDeadline) {
      const deadlineConfirmed = findConfirmedBySlot('deadline');
      const newDateNorm = normalizeTimelineToken(chosenDeadline);
      if (deadlineConfirmed) {
        const origDateMatch = deadlineConfirmed.originalQuote.match(DEADLINE_CONCRETE_RE);
        const origDateNorm = origDateMatch ? normalizeTimelineToken(origDateMatch[1]) : null;
        const distinctDateMentioned =
          origDateNorm !== null &&
          allDeadlines.some((d) => normalizeTimelineToken(d) !== origDateNorm);
        if (origDateNorm && origDateNorm === newDateNorm && !distinctDateMentioned && !hasReplacement) {
          pushUnique(
            deadlineConfirmed.requirementId,
            deadlineConfirmed.requirementName,
            deadlineConfirmed.originalQuote,
            text,
            'UNCHANGED',
            `Timeline/deadline matches original confirmed evidence ("${deadlineConfirmed.originalQuote}").`
          );
        } else {
          pushUnique(
            deadlineConfirmed.requirementId,
            deadlineConfirmed.requirementName,
            deadlineConfirmed.originalQuote,
            text,
            'CHANGED',
            `Timeline/deadline differs from original confirmed evidence ("${deadlineConfirmed.originalQuote}") to "${chosenDeadline}".`
          );
        }
        handledClause = true;
      } else if (!hasNegation) {
        pushUnique(
          'deadline',
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          `Concrete timeline/deadline ("${chosenDeadline}") was not confirmed in the original brief.`
        );
        handledClause = true;
      }
    } else if (
      /\b(?:deadline|launch\s+date|delivery\s+date|timeline|go\s+live|milestone)\b/i.test(text) &&
      !hasReiterate
    ) {
      const deadlineConfirmed = findConfirmedBySlot('deadline');
      pushUnique(
        deadlineConfirmed?.requirementId || 'deadline',
        deadlineConfirmed?.requirementName || 'Deadline (Timeline)',
        deadlineConfirmed?.originalQuote || null,
        text,
        'NEEDS REVIEW',
        'Statement references launch timing or schedule without a concrete calendar date or duration.'
      );
      handledClause = true;
    }

    // 6. Content / Media ownership reversal vs confirmation
    if (/\b(?:copywriting|written\s+copy|website\s+copy|copy|photography|product\s+photos|imagery)\b/i.test(text)) {
      const isMedia = /\b(?:photography|product\s+photos|photos|imagery|images)\b/i.test(text);
      const slotKey = isMedia ? 'media_responsibility' : 'content_responsibility';
      const ownerConfirmed = findConfirmedBySlot(slotKey);
      if (ownerConfirmed) {
        const origClientOwns = /\b(?:client|we|our\s+team|internal\s+team|we\s+will|we'll)\b/i.test(
          ownerConfirmed.originalQuote
        );
        const newAgencyOwns = /\b(?:you|your\s+team|agency|freelancer|contractor)\s+(?:will|should|must|to)?\s*(?:write|provide|create|source|handle)\b/i.test(
          text
        );
        const newClientRefuses = /\b(?:we|client)\s+(?:won't|will\s+not|cannot|can't)\s+(?:write|provide|supply|handle)\b/i.test(
          text
        );
        const newClientConfirms = /\b(?:we|client|our\s+team)\s+(?:will|still)\s+(?:write|provide|supply|handle|deliver)\b/i.test(
          text
        );

        if ((origClientOwns && (newAgencyOwns || newClientRefuses)) || (hasNegation && !newClientConfirms)) {
          pushUnique(
            ownerConfirmed.requirementId,
            ownerConfirmed.requirementName,
            ownerConfirmed.originalQuote,
            text,
            'CONFLICTING',
            `New statement shifts or rejects responsibility compared to confirmed "${ownerConfirmed.originalQuote}".`
          );
          handledClause = true;
        } else if (newClientConfirms && origClientOwns && !hasReplacement) {
          pushUnique(
            ownerConfirmed.requirementId,
            ownerConfirmed.requirementName,
            ownerConfirmed.originalQuote,
            text,
            'UNCHANGED',
            `Content/media ownership aligns with original confirmed brief ("${ownerConfirmed.originalQuote}").`
          );
          handledClause = true;
        } else if (hasReplacement) {
          pushUnique(
            ownerConfirmed.requirementId,
            ownerConfirmed.requirementName,
            ownerConfirmed.originalQuote,
            text,
            'CHANGED',
            `Content/media delivery details updated relative to "${ownerConfirmed.originalQuote}".`
          );
          handledClause = true;
        }
      } else if (!hasNegation) {
        pushUnique(
          slotKey,
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          'Content or media ownership requirement stated in the new message was not present in the original confirmed brief.'
        );
        handledClause = true;
      }
    }

    // 7. Specific Feature / Integration / Form / SEO / Design / Branding capabilities
    for (const rule of CAPABILITY_RULES) {
      const capMatches = extractAllConcreteMatches(text, rule.pattern);
      if (capMatches.length === 0) continue;

      // Look for an exact confirmed match for this capability across confirmed entries
      const matchingConfirmed =
        confirmedEntries.find((e) => rule.synonyms.test(e.normalizedHaystack)) || null;
      const slotConfirmed = findConfirmedBySlot(rule.slotKey);

      if (matchingConfirmed) {
        const introducesDifferentProvider = capMatches.some((token) => {
          const normToken = token.toLowerCase().trim();
          return (
            normToken.length >= 3 &&
            !matchingConfirmed.normalizedHaystack.includes(normToken) &&
            /\b(?:stripe|paypal|razorpay|upi|hubspot|salesforce|pipedrive|zoho|ga4|plausible|mixpanel|figma|301|sitemap|schema)\b/i.test(
              normToken
            )
          );
        });

        if (hasNegation && !hasReplacement) {
          pushUnique(
            matchingConfirmed.requirementId,
            matchingConfirmed.requirementName,
            matchingConfirmed.originalQuote,
            text,
            'CONFLICTING',
            `New statement negates or removes "${rule.label}" which was confirmed via "${matchingConfirmed.originalQuote}".`
          );
        } else if (hasReplacement || introducesDifferentProvider) {
          pushUnique(
            matchingConfirmed.requirementId,
            matchingConfirmed.requirementName,
            matchingConfirmed.originalQuote,
            text,
            'CHANGED',
            `New statement modifies confirmed "${rule.label}" ("${matchingConfirmed.originalQuote}").`
          );
        } else {
          pushUnique(
            matchingConfirmed.requirementId,
            matchingConfirmed.requirementName,
            matchingConfirmed.originalQuote,
            text,
            'UNCHANGED',
            `"${rule.label}" remains consistent with original confirmed evidence ("${matchingConfirmed.originalQuote}").`
          );
        }
        handledClause = true;
      } else if (hasReplacement && slotConfirmed) {
        pushUnique(
          slotConfirmed.requirementId,
          slotConfirmed.requirementName,
          slotConfirmed.originalQuote,
          text,
          'CHANGED',
          `New statement updates confirmed ${slotConfirmed.requirementName} ("${slotConfirmed.originalQuote}") to "${rule.label}".`
        );
        handledClause = true;
      } else if (hasNegation) {
        // Negating something not in confirmed brief: flag NEEDS REVIEW if touching an unconfirmed slot or explicit contradiction ambiguity
        pushUnique(
          slotConfirmed?.requirementId || rule.slotKey,
          slotConfirmed?.requirementName || `${rule.label} (Not in Confirmed Brief)`,
          slotConfirmed?.originalQuote || null,
          text,
          'NEEDS REVIEW',
          `Client explicitly excludes "${rule.label}", which was not in the original confirmed brief; confirm as an explicit out-of-scope exclusion.`
        );
        handledClause = true;
      } else {
        pushUnique(
          rule.slotKey,
          'Not in Original Confirmed Brief',
          null,
          text,
          'NEW',
          `"${rule.label}" is newly requested in the follow-up message and was not present in the original confirmed brief.`
        );
        handledClause = true;
      }
    }

    // 8. Fallback for unmatched substantive statements: check vague wording or generic negation vs NEEDS REVIEW
    if (!handledClause) {
      // Check if clause mentions an existing confirmed requirement's literal evidence keywords
      const literalConfirmedMatch = confirmedEntries.find((entry) => {
        const quoteWords = entry.originalQuote
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4);
        return quoteWords.some((word) => new RegExp(`\\b${word}\\b`, 'i').test(text));
      });

      if (literalConfirmedMatch && hasNegation) {
        pushUnique(
          literalConfirmedMatch.requirementId,
          literalConfirmedMatch.requirementName,
          literalConfirmedMatch.originalQuote,
          text,
          'CONFLICTING',
          `New statement appears to negate or remove part of confirmed "${literalConfirmedMatch.originalQuote}".`
        );
        continue;
      }

      if (literalConfirmedMatch && hasReiterate && !hasReplacement && !VAGUE_MODIFIER_RE.test(text)) {
        pushUnique(
          literalConfirmedMatch.requirementId,
          literalConfirmedMatch.requirementName,
          literalConfirmedMatch.originalQuote,
          text,
          'UNCHANGED',
          `Statement reiterates confirmed scope element ("${literalConfirmedMatch.originalQuote}").`
        );
        continue;
      }

      // Skip tiny conversational tokens (< 3 words without numbers/URLs)
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      if (wordCount < 3 && !/\d/.test(text)) {
        continue;
      }

      const reason = VAGUE_MODIFIER_RE.test(text)
        ? 'Statement uses subjective or vague phrasing without measurable acceptance criteria and requires review before changing scope.'
        : 'Statement could not be confidently matched to an existing confirmed requirement or deterministic scope rule and requires manual review.';

      pushUnique(
        literalConfirmedMatch?.requirementId || null,
        literalConfirmedMatch?.requirementName || 'Unmapped / Ambiguous Scope Statement',
        literalConfirmedMatch?.originalQuote || null,
        text,
        'NEEDS REVIEW',
        reason
      );
    }
  }

  return detected;
}
