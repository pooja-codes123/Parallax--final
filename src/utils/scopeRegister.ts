import { RequirementItem, ScopeAnalysis } from '../types/parallax';
import { ScopeChangeRequest } from './scopeChangeRequests';
import {
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
  resolveSafeStorageForWrite,
} from './storageIsolation';

export type InScopeStatus = 'Included' | 'Completed';

export type ScopeRegisterSource =
  | 'Manual'
  | 'Confirmed Requirement'
  | 'Approved Change Request'
  | 'Rejected Change Request';

export interface InScopeItem {
  id: string;
  analysisId: string;
  title: string;
  description?: string;
  status: InScopeStatus;
  sourceLabel: ScopeRegisterSource;
  sourceRefId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface OutOfScopeItem {
  id: string;
  analysisId: string;
  title: string;
  explanation?: string;
  reason?: string;
  sourceLabel: ScopeRegisterSource;
  sourceRefId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectScopeRegister {
  inScope: InScopeItem[];
  outOfScope: OutOfScopeItem[];
}

export interface ScopeRegisterSummary {
  totalInScope: number;
  completedInScope: number;
  remainingInScope: number;
  totalOutOfScope: number;
}

export const SCOPE_REGISTER_STORAGE_KEY = 'parallax_scope_register_v1';

type StoredRegisterMap = Record<string, ProjectScopeRegister>;

const EMPTY_REGISTER: ProjectScopeRegister = { inScope: [], outOfScope: [] };

function getDefaultStorage(analysisId?: string): Storage | null {
  return resolveDefaultStorage(analysisId);
}

function readAllRegisters(storage: Storage | null): StoredRegisterMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SCOPE_REGISTER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredRegisterMap;
  } catch {
    return {};
  }
}

function isValidSource(value: unknown): value is ScopeRegisterSource {
  return (
    value === 'Manual' ||
    value === 'Confirmed Requirement' ||
    value === 'Approved Change Request' ||
    value === 'Rejected Change Request'
  );
}

function sanitizeInScopeItem(raw: unknown, fallbackAnalysisId: string): InScopeItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim()) {
    return null;
  }
  const status: InScopeStatus = item.status === 'Completed' ? 'Completed' : 'Included';
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString();

  return {
    id: item.id,
    analysisId:
      typeof item.analysisId === 'string' && item.analysisId
        ? item.analysisId
        : fallbackAnalysisId,
    title: item.title.trim(),
    description:
      typeof item.description === 'string' && item.description.trim()
        ? item.description.trim()
        : undefined,
    status,
    sourceLabel: isValidSource(item.sourceLabel) ? item.sourceLabel : 'Manual',
    sourceRefId: typeof item.sourceRefId === 'string' ? item.sourceRefId : undefined,
    createdAt,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

function sanitizeOutOfScopeItem(raw: unknown, fallbackAnalysisId: string): OutOfScopeItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim()) {
    return null;
  }
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString();

  return {
    id: item.id,
    analysisId:
      typeof item.analysisId === 'string' && item.analysisId
        ? item.analysisId
        : fallbackAnalysisId,
    title: item.title.trim(),
    explanation:
      typeof item.explanation === 'string' && item.explanation.trim()
        ? item.explanation.trim()
        : undefined,
    reason: typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim() : undefined,
    sourceLabel: isValidSource(item.sourceLabel) ? item.sourceLabel : 'Manual',
    sourceRefId: typeof item.sourceRefId === 'string' ? item.sourceRefId : undefined,
    createdAt,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

export function loadScopeRegister(
  analysisId: string,
  storage: Storage | null = getDefaultStorage(analysisId)
): ProjectScopeRegister {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return { inScope: [], outOfScope: [] };
  }
  const safeStorage =
    (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId)) && isBrowserLocalStorage(storage)
      ? resolveSafeStorageForWrite(analysisId, storage)
      : storage;
  const all = readAllRegisters(safeStorage);
  const entry = all[analysisId];
  if (!entry || typeof entry !== 'object') {
    return { inScope: [], outOfScope: [] };
  }

  const inScope = Array.isArray(entry.inScope)
    ? entry.inScope
        .map((item) => sanitizeInScopeItem(item, analysisId))
        .filter((item): item is InScopeItem => item !== null)
    : [];

  const outOfScope = Array.isArray(entry.outOfScope)
    ? entry.outOfScope
        .map((item) => sanitizeOutOfScopeItem(item, analysisId))
        .filter((item): item is OutOfScopeItem => item !== null)
    : [];

  return { inScope, outOfScope };
}

export function saveScopeRegister(
  analysisId: string,
  register: ProjectScopeRegister,
  storage: Storage | null = getDefaultStorage(analysisId)
): void {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return;
  }
  const targetStorage = resolveSafeStorageForWrite(analysisId, storage);
  if (!targetStorage) return;
  try {
    const all = readAllRegisters(targetStorage);
    all[analysisId] = register;
    targetStorage.setItem(SCOPE_REGISTER_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota or restricted browser storage errors cleanly
  }
}

export function summarizeScopeRegister(
  register: ProjectScopeRegister = EMPTY_REGISTER
): ScopeRegisterSummary {
  const totalInScope = register.inScope.length;
  const completedInScope = register.inScope.filter((item) => item.status === 'Completed').length;
  const remainingInScope = totalInScope - completedInScope;
  const totalOutOfScope = register.outOfScope.length;

  return {
    totalInScope,
    completedInScope,
    remainingInScope,
    totalOutOfScope,
  };
}

/**
 * Returns strictly Confirmed requirements (never Unclear, Missing, Conflicting, or Unsupported)
 * that are not yet added to the In-Scope register, strictly as optional manual suggestions.
 */
export function getConfirmedScopeSuggestions(
  analysis: Pick<ScopeAnalysis, 'requirements'> | null | undefined,
  existingInScope: InScopeItem[]
): RequirementItem[] {
  const requirements = Array.isArray(analysis?.requirements) ? analysis.requirements : [];
  const existingRefs = new Set(
    existingInScope.map((item) => item.sourceRefId).filter((id): id is string => Boolean(id))
  );

  return requirements.filter(
    (req) =>
      req.status === 'Confirmed' &&
      !req.conflictDetails &&
      req.evidenceClassification !== 'CONFLICTING' &&
      !req.assumptionDetails &&
      Boolean(req.evidence && req.evidence.trim().length > 0) &&
      !existingRefs.has(`req:${req.id}`)
  );
}

/**
 * Returns Approved or Rejected change requests as optional manual suggestions for In-Scope
 * or Out-of-Scope without mutating change request records.
 */
export function getChangeRequestSuggestions(
  changeRequests: ScopeChangeRequest[],
  register: ProjectScopeRegister
): {
  approvedForInScope: ScopeChangeRequest[];
  rejectedForOutOfScope: ScopeChangeRequest[];
} {
  const existingInRefs = new Set(
    register.inScope.map((item) => item.sourceRefId).filter((id): id is string => Boolean(id))
  );
  const existingOutRefs = new Set(
    register.outOfScope.map((item) => item.sourceRefId).filter((id): id is string => Boolean(id))
  );

  return {
    approvedForInScope: changeRequests.filter(
      (cr) => cr.status === 'Approved' && !existingInRefs.has(`scr:${cr.id}`)
    ),
    rejectedForOutOfScope: changeRequests.filter(
      (cr) => cr.status === 'Rejected' && !existingOutRefs.has(`scr:${cr.id}`)
    ),
  };
}
