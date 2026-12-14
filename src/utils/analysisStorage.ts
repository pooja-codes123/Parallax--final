import { ScopeAnalysis, RequirementItem, ClarificationQuestion, ProjectBrief } from '../types/parallax';
import {
  demoSandboxStorage,
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
} from './storageIsolation';

export const WORKSPACE_ANALYSES_STORAGE_KEY = 'parallax_workspace_analyses_v1';
export const ACTIVE_ANALYSIS_STORAGE_KEY = 'parallax_active_analysis_id_v1';
export const LEGACY_BRIEF_PROGRESS_STORAGE_KEY = 'parallax_brief_progress_v1';

const DEMO_SAMPLE_ID = 'interactive-demo-sample';

function getDefaultStorage(): Storage | null {
  return resolveDefaultStorage();
}

function isValidRequirement(raw: unknown): raw is RequirementItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.trim().length > 0 &&
    typeof r.name === 'string' &&
    r.name.trim().length > 0 &&
    (r.status === 'Confirmed' || r.status === 'Unclear' || r.status === 'Missing')
  );
}

function isValidClarification(raw: unknown): raw is ClarificationQuestion {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const q = raw as Record<string, unknown>;
  return (
    typeof q.id === 'string' &&
    typeof q.requirementId === 'string' &&
    typeof q.question === 'string'
  );
}

function isValidBrief(raw: unknown): raw is ProjectBrief {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const b = raw as Record<string, unknown>;
  return (
    typeof b.overview === 'string' &&
    Array.isArray(b.deliverables) &&
    Array.isArray(b.workingAssumptions)
  );
}

export function validateStoredAnalysis(raw: unknown): ScopeAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    item.id === DEMO_SAMPLE_ID ||
    typeof item.title !== 'string' ||
    !item.title.trim() ||
    typeof item.rawRequest !== 'string' ||
    !Array.isArray(item.requirements) ||
    !Array.isArray(item.clarifications) ||
    !isValidBrief(item.brief)
  ) {
    return null;
  }

  const validRequirements = item.requirements.filter(isValidRequirement);
  if (validRequirements.length === 0 && item.requirements.length > 0) {
    return null;
  }

  const validClarifications = item.clarifications.filter(isValidClarification);
  const now = new Date().toISOString();

  return {
    id: item.id,
    title: item.title.trim(),
    clientName:
      typeof item.clientName === 'string' && item.clientName.trim()
        ? item.clientName.trim()
        : 'Client Inquiry',
    createdAt:
      typeof item.createdAt === 'string' && item.createdAt.trim() ? item.createdAt : now,
    updatedAt:
      typeof item.updatedAt === 'string' && item.updatedAt.trim() ? item.updatedAt : now,
    sourceMode:
      item.sourceMode === 'api-verified' ||
      item.sourceMode === 'api-fallback' ||
      item.sourceMode === 'demo-illustrative'
        ? item.sourceMode
        : 'demo-illustrative',
    aiProvider:
      typeof item.aiProvider === 'string' ? item.aiProvider : undefined,
    aiFallbackMode:
      typeof item.aiFallbackMode === 'boolean' ? item.aiFallbackMode : undefined,
    aiStatusMessage:
      typeof item.aiStatusMessage === 'string' ? item.aiStatusMessage : undefined,
    rawRequest: item.rawRequest,
    requirements: validRequirements,
    clarifications: validClarifications,
    brief: item.brief,
    summaryCounts:
      item.summaryCounts && typeof item.summaryCounts === 'object'
        ? (item.summaryCounts as ScopeAnalysis['summaryCounts'])
        : undefined,
    priorityRanking: Array.isArray(item.priorityRanking) ? item.priorityRanking : undefined,
    scoringScale:
      item.scoringScale && typeof item.scoringScale === 'object' && !Array.isArray(item.scoringScale)
        ? (item.scoringScale as Record<string, string>)
        : undefined,
    rejectedEvidenceCount:
      typeof item.rejectedEvidenceCount === 'number' ? item.rejectedEvidenceCount : undefined,
    scopeValidation:
      item.scopeValidation && typeof item.scopeValidation === 'object'
        ? (item.scopeValidation as ScopeAnalysis['scopeValidation'])
        : undefined,
    backendSession:
      item.backendSession && typeof item.backendSession === 'object'
        ? (item.backendSession as Record<string, unknown>)
        : undefined,
  };
}

function loadLegacyBriefProgress(storage: Storage | null): Record<string, ProjectBrief> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(LEGACY_BRIEF_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, ProjectBrief>)
      : {};
  } catch {
    return {};
  }
}

export function loadWorkspaceAnalyses(
  seedAnalyses: ScopeAnalysis[],
  storage: Storage | null = getDefaultStorage()
): ScopeAnalysis[] {
  const effectiveStorage =
    isDemoAuthSessionActive() && isBrowserLocalStorage(storage)
      ? demoSandboxStorage
      : storage;
  const readingRealLocalStorage = isBrowserLocalStorage(effectiveStorage);

  const legacyBriefs = readingRealLocalStorage || !isDemoAuthSessionActive()
    ? loadLegacyBriefProgress(effectiveStorage)
    : {};
  let storedList: ScopeAnalysis[] = [];

  if (effectiveStorage) {
    try {
      const raw = effectiveStorage.getItem(WORKSPACE_ANALYSES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const seen = new Set<string>();
          for (const entry of parsed) {
            const validated = validateStoredAnalysis(entry);
            if (
              validated &&
              !seen.has(validated.id) &&
              !(readingRealLocalStorage && isDemoAnalysisId(validated.id))
            ) {
              seen.add(validated.id);
              storedList.push(validated);
            }
          }
        }
      }
    } catch {
      storedList = [];
    }
  }

  const storedById = new Map(storedList.map((a) => [a.id, a]));
  const seedIds = new Set(seedAnalyses.map((a) => a.id));

  // Preserve custom user-created projects first (in saved order)
  const customAnalyses = storedList.filter((a) => !seedIds.has(a.id));

  // Always preserve seeded demo projects (overlaying saved state or legacy brief edits if any)
  const mergedSeeded = seedAnalyses.map((seed) => {
    const saved = storedById.get(seed.id);
    if (saved) return saved;
    const legacyBrief = legacyBriefs[seed.id];
    if (legacyBrief && isValidBrief(legacyBrief)) {
      return {
        ...seed,
        brief: {
          ...seed.brief,
          ...legacyBrief,
          structuredBrief: legacyBrief.structuredBrief ?? seed.brief.structuredBrief,
        },
      };
    }
    return seed;
  });

  return [...customAnalyses, ...mergedSeeded];
}

export function saveWorkspaceAnalyses(
  analyses: ScopeAnalysis[],
  storage: Storage | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  const writingRealLocalStorage = isBrowserLocalStorage(storage);
  if (writingRealLocalStorage && isDemoAuthSessionActive()) {
    return false;
  }

  const deduped: ScopeAnalysis[] = [];
  const seen = new Set<string>();
  for (const item of analyses) {
    if (
      !item ||
      !item.id ||
      item.id === DEMO_SAMPLE_ID ||
      seen.has(item.id) ||
      (writingRealLocalStorage && isDemoAnalysisId(item.id))
    ) {
      continue;
    }
    seen.add(item.id);
    deduped.push(item);
  }

  if (writingRealLocalStorage && deduped.length === 0 && analyses.length > 0) {
    return false;
  }

  try {
    storage.setItem(WORKSPACE_ANALYSES_STORAGE_KEY, JSON.stringify(deduped));
    return true;
  } catch (err) {
    if (err instanceof Error && err.name === 'QuotaExceededError') {
      // Retry with heavy backendSession omitted on older non-primary items
      try {
        const compacted = deduped.map((item, idx) =>
          idx === 0 || !item.backendSession ? item : { ...item, backendSession: undefined }
        );
        storage.setItem(WORKSPACE_ANALYSES_STORAGE_KEY, JSON.stringify(compacted));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export function loadActiveAnalysisId(
  analyses: ScopeAnalysis[],
  storage: Storage | null = getDefaultStorage()
): string {
  const fallbackId = analyses[0]?.id || '';
  const effectiveStorage =
    isDemoAuthSessionActive() && isBrowserLocalStorage(storage)
      ? demoSandboxStorage
      : storage;
  if (!effectiveStorage) return fallbackId;
  try {
    const raw = effectiveStorage.getItem(ACTIVE_ANALYSIS_STORAGE_KEY);
    if (!raw || raw === DEMO_SAMPLE_ID) return fallbackId;
    if (isBrowserLocalStorage(effectiveStorage) && isDemoAnalysisId(raw)) return fallbackId;
    return analyses.some((a) => a.id === raw) ? raw : fallbackId;
  } catch {
    return fallbackId;
  }
}

export function saveActiveAnalysisId(
  analysisId: string,
  storage: Storage | null = getDefaultStorage()
): void {
  if (!storage || !analysisId || analysisId === DEMO_SAMPLE_ID) return;
  if (isBrowserLocalStorage(storage) && (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId))) {
    return;
  }
  try {
    storage.setItem(ACTIVE_ANALYSIS_STORAGE_KEY, analysisId);
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}
