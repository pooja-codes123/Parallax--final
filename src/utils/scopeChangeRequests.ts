import {
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
  resolveSafeStorageForWrite,
} from './storageIsolation';

export type ScopeChangeStatus = 'Pending' | 'Approved' | 'Rejected';

export interface ScopeChangeRequest {
  id: string;
  analysisId: string;
  title: string;
  description: string;
  reason?: string;
  impact?: string;
  status: ScopeChangeStatus;
  createdAt: string;
  updatedAt?: string;
}

export interface ScopeChangeSummary {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

export const SCOPE_CHANGE_STORAGE_KEY = 'parallax_scope_change_requests_v1';

type StoredChangeMap = Record<string, ScopeChangeRequest[]>;

function isValidStatus(value: unknown): value is ScopeChangeStatus {
  return value === 'Pending' || value === 'Approved' || value === 'Rejected';
}

function getDefaultStorage(analysisId?: string): Storage | null {
  return resolveDefaultStorage(analysisId);
}

function readAllStoredChanges(storage: Storage | null): StoredChangeMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SCOPE_CHANGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredChangeMap;
  } catch {
    return {};
  }
}

function sanitizeChangeItem(raw: unknown, fallbackAnalysisId: string): ScopeChangeRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim()) {
    return null;
  }
  const description = typeof item.description === 'string' ? item.description : '';
  const status: ScopeChangeStatus = isValidStatus(item.status) ? item.status : 'Pending';
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString();

  return {
    id: item.id,
    analysisId:
      typeof item.analysisId === 'string' && item.analysisId
        ? item.analysisId
        : fallbackAnalysisId,
    title: item.title.trim(),
    description: description.trim(),
    reason: typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim() : undefined,
    impact: typeof item.impact === 'string' && item.impact.trim() ? item.impact.trim() : undefined,
    status,
    createdAt,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

export function loadScopeChangeRequests(
  analysisId: string,
  storage: Storage | null = getDefaultStorage(analysisId)
): ScopeChangeRequest[] {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return [];
  }
  const safeStorage =
    (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId)) && isBrowserLocalStorage(storage)
      ? resolveSafeStorageForWrite(analysisId, storage)
      : storage;
  const all = readAllStoredChanges(safeStorage);
  const list = all[analysisId];
  if (!Array.isArray(list)) return [];

  return list
    .map((entry) => sanitizeChangeItem(entry, analysisId))
    .filter((entry): entry is ScopeChangeRequest => entry !== null);
}

export function saveScopeChangeRequests(
  analysisId: string,
  items: ScopeChangeRequest[],
  storage: Storage | null = getDefaultStorage(analysisId)
): void {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return;
  }
  const targetStorage = resolveSafeStorageForWrite(analysisId, storage);
  if (!targetStorage) return;
  try {
    const all = readAllStoredChanges(targetStorage);
    all[analysisId] = items;
    targetStorage.setItem(SCOPE_CHANGE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}

export function summarizeScopeChangeRequests(items: ScopeChangeRequest[]): ScopeChangeSummary {
  let pending = 0;
  let approved = 0;
  let rejected = 0;

  for (const item of items) {
    if (item.status === 'Approved') approved += 1;
    else if (item.status === 'Rejected') rejected += 1;
    else pending += 1;
  }

  return {
    total: items.length,
    pending,
    approved,
    rejected,
  };
}
