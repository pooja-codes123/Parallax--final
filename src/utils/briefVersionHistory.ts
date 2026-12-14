import {
  BriefDeliverable,
  ClarificationQuestion,
  ClarificationStatus,
  DeliverableStatus,
  RequirementItem,
  RequirementStatus,
  ScopeAnalysis,
} from '../types/parallax';
import { buildBriefFromAnalysis, buildScopeValidationReportDemo } from '../services/demoAnalyzer';
import {
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
  resolveSafeStorageForWrite,
} from './storageIsolation';

export const BRIEF_VERSIONS_STORAGE_KEY = 'parallax_brief_versions_v1';
export const MAX_VERSION_NOTE_LENGTH = 160;

export interface BriefRequirementSnapshot {
  id: string;
  name: string;
  category: string;
  status: RequirementStatus;
  evidence: string | null;
  vagueTerm: string | null;
  explanation: string;
  riskNote: string;
  ambiguity: number;
  scopeImpact: number;
  relativeEffort: number;
  evidenceClassification?: RequirementItem['evidenceClassification'];
  missingInformation?: string | null;
}

export interface BriefClarificationSnapshot {
  id: string;
  requirementId: string;
  requirementName: string;
  question: string;
  status: ClarificationStatus;
}

export interface BriefSnapshotPayload {
  title: string;
  clientName: string;
  overview: string;
  deliverables: BriefDeliverable[];
  workingAssumptions: string[];
  requirements: BriefRequirementSnapshot[];
  clarifications: BriefClarificationSnapshot[];
  briefLastUpdated: string;
  backendSessionSnapshot?: Record<string, unknown>;
}

export interface BriefVersionRecord {
  id: string;
  analysisId: string;
  versionNumber: number;
  label: string;
  note?: string;
  createdAt: string;
  contentHash: string;
  snapshot: BriefSnapshotPayload;
}

export type SaveBriefVersionResult =
  | {
      status: 'created';
      version: BriefVersionRecord;
      versions: BriefVersionRecord[];
    }
  | {
      status: 'duplicate';
      version: BriefVersionRecord;
      versions: BriefVersionRecord[];
      message: string;
    }
  | {
      status: 'storage_error';
      versions: BriefVersionRecord[];
      message: string;
    }
  | {
      status: 'invalid_data';
      versions: BriefVersionRecord[];
      message: string;
    };

export interface RequirementDiffItem {
  id: string;
  name: string;
  category: string;
  oldStatus?: RequirementStatus;
  newStatus?: RequirementStatus;
  oldEvidence?: string | null;
  newEvidence?: string | null;
  changes: string[];
}

export interface DeliverableDiffItem {
  id: string;
  name: string;
  oldStatus?: DeliverableStatus;
  newStatus?: DeliverableStatus;
  oldText?: string;
  newText?: string;
}

export interface BriefVersionComparison {
  olderLabel: string;
  newerLabel: string;
  overviewChanged: boolean;
  oldOverview: string;
  newOverview: string;
  addedRequirements: RequirementDiffItem[];
  modifiedRequirements: RequirementDiffItem[];
  removedRequirements: RequirementDiffItem[];
  unchangedRequirementCount: number;
  addedDeliverables: DeliverableDiffItem[];
  modifiedDeliverables: DeliverableDiffItem[];
  removedDeliverables: DeliverableDiffItem[];
  addedAssumptions: string[];
  removedAssumptions: string[];
  clarificationChangesCount: number;
  totalChanges: number;
}

type StoredVersionMap = Record<string, BriefVersionRecord[]>;

function getDefaultStorage(analysisId?: string): Storage | null {
  return resolveDefaultStorage(analysisId);
}

function isRequirementStatus(val: unknown): val is RequirementStatus {
  return val === 'Confirmed' || val === 'Unclear' || val === 'Missing';
}

function isClarificationStatus(val: unknown): val is ClarificationStatus {
  return val === 'Pending' || val === 'Asked' || val === 'Answered' || val === 'Deferred';
}

function normalizeDeliverableStatus(rawStatus: unknown, completed: boolean): DeliverableStatus {
  if (completed || rawStatus === 'Completed') return 'Completed';
  if (rawStatus === 'In Progress') return 'In Progress';
  return 'Pending';
}

function sanitizeDeliverable(raw: unknown): BriefDeliverable | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  const text = typeof item.text === 'string' ? item.text.trim() : '';
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  if (!text && !name) return null;

  const completed = Boolean(item.completed);
  const status = normalizeDeliverableStatus(item.status, completed);

  return {
    id: item.id,
    text: text || name,
    completed: status === 'Completed',
    linkedRequirementId:
      typeof item.linkedRequirementId === 'string' ? item.linkedRequirementId : undefined,
    name: name || text,
    description:
      typeof item.description === 'string' ? item.description : undefined,
    relatedRequirement:
      typeof item.relatedRequirement === 'string' ? item.relatedRequirement : undefined,
    status,
    verifiedEvidence:
      typeof item.verifiedEvidence === 'string' ? item.verifiedEvidence : undefined,
  };
}

function sanitizeRequirementSnapshot(raw: unknown): BriefRequirementSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.name !== 'string' ||
    !item.name.trim() ||
    !isRequirementStatus(item.status)
  ) {
    return null;
  }

  return {
    id: item.id,
    name: item.name.trim(),
    category: typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'General',
    status: item.status,
    evidence: typeof item.evidence === 'string' ? item.evidence : null,
    vagueTerm: typeof item.vagueTerm === 'string' ? item.vagueTerm : null,
    explanation: typeof item.explanation === 'string' ? item.explanation : '',
    riskNote: typeof item.riskNote === 'string' ? item.riskNote : '',
    ambiguity: typeof item.ambiguity === 'number' && Number.isFinite(item.ambiguity) ? item.ambiguity : 2,
    scopeImpact:
      typeof item.scopeImpact === 'number' && Number.isFinite(item.scopeImpact)
        ? item.scopeImpact
        : 2,
    relativeEffort:
      typeof item.relativeEffort === 'number' && Number.isFinite(item.relativeEffort)
        ? item.relativeEffort
        : 2,
    evidenceClassification:
      item.evidenceClassification === 'CONFIRMED' ||
      item.evidenceClassification === 'UNSUPPORTED' ||
      item.evidenceClassification === 'UNCLEAR' ||
      item.evidenceClassification === 'CONFLICTING'
        ? item.evidenceClassification
        : undefined,
    missingInformation:
      typeof item.missingInformation === 'string' ? item.missingInformation : null,
  };
}

function sanitizeClarificationSnapshot(raw: unknown): BriefClarificationSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    typeof item.requirementId !== 'string' ||
    typeof item.requirementName !== 'string' ||
    typeof item.question !== 'string'
  ) {
    return null;
  }
  return {
    id: item.id,
    requirementId: item.requirementId,
    requirementName: item.requirementName,
    question: item.question,
    status: isClarificationStatus(item.status) ? item.status : 'Pending',
  };
}

export function computeBriefSnapshotHash(snapshot: BriefSnapshotPayload): string {
  const canonical = {
    title: snapshot.title.trim(),
    clientName: snapshot.clientName.trim(),
    overview: snapshot.overview.trim(),
    deliverables: snapshot.deliverables.map((d) => ({
      id: d.id,
      text: d.text.trim(),
      status: normalizeDeliverableStatus(d.status, d.completed),
      linkedRequirementId: d.linkedRequirementId || '',
    })),
    workingAssumptions: snapshot.workingAssumptions.map((a) => a.trim()).filter(Boolean),
    requirements: snapshot.requirements
      .map((r) => ({
        id: r.id,
        name: r.name.trim(),
        status: r.status,
        evidence: r.evidence ?? '',
        vagueTerm: r.vagueTerm ?? '',
        missingInformation: r.missingInformation ?? '',
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    clarifications: snapshot.clarifications
      .map((c) => ({
        id: c.id,
        status: c.status,
        question: c.question.trim(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };

  const json = JSON.stringify(canonical);
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < json.length; i += 1) {
    const code = json.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 16777619);
    h2 ^= code;
    h2 = Math.imul(h2, 2246822519);
  }
  return `bh-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildSnapshotFromAnalysis(analysis: ScopeAnalysis): BriefSnapshotPayload {
  const deliverables: BriefDeliverable[] = (analysis.brief?.deliverables || []).map((d) => {
    const status = normalizeDeliverableStatus(d.status, d.completed);
    return {
      ...d,
      status,
      completed: status === 'Completed',
    };
  });

  const requirements: BriefRequirementSnapshot[] = (analysis.requirements || []).map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    status: r.status,
    evidence: r.evidence,
    vagueTerm: r.vagueTerm,
    explanation: r.explanation,
    riskNote: r.riskNote,
    ambiguity: r.ambiguity,
    scopeImpact: r.scopeImpact,
    relativeEffort: r.relativeEffort,
    evidenceClassification: r.evidenceClassification,
    missingInformation: r.missingInformation ?? null,
  }));

  const clarifications: BriefClarificationSnapshot[] = (analysis.clarifications || []).map((q) => ({
    id: q.id,
    requirementId: q.requirementId,
    requirementName: q.requirementName,
    question: q.question,
    status: q.status,
  }));

  const backendSessionSnapshot =
    analysis.backendSession && typeof analysis.backendSession === 'object'
      ? (JSON.parse(JSON.stringify(analysis.backendSession)) as Record<string, unknown>)
      : undefined;

  return {
    title: analysis.title,
    clientName: analysis.clientName,
    overview: analysis.brief?.overview || '',
    deliverables,
    workingAssumptions: [...(analysis.brief?.workingAssumptions || [])],
    requirements,
    clarifications,
    briefLastUpdated: analysis.brief?.lastUpdated || analysis.updatedAt || new Date().toISOString(),
    ...(backendSessionSnapshot ? { backendSessionSnapshot } : {}),
  };
}

export function validateBriefVersionRecord(raw: unknown): BriefVersionRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.analysisId !== 'string' ||
    !item.analysisId.trim() ||
    typeof item.versionNumber !== 'number' ||
    !Number.isInteger(item.versionNumber) ||
    item.versionNumber < 1 ||
    typeof item.createdAt !== 'string' ||
    !item.createdAt.trim()
  ) {
    return null;
  }

  const parsedDate = Date.parse(item.createdAt);
  if (Number.isNaN(parsedDate)) return null;

  const snapRaw = item.snapshot;
  if (!snapRaw || typeof snapRaw !== 'object' || Array.isArray(snapRaw)) return null;
  const snapObj = snapRaw as Record<string, unknown>;

  if (typeof snapObj.overview !== 'string' || !Array.isArray(snapObj.deliverables)) {
    return null;
  }
  if (!Array.isArray(snapObj.requirements)) {
    return null;
  }

  const deliverables = snapObj.deliverables
    .map(sanitizeDeliverable)
    .filter((d): d is BriefDeliverable => d !== null);

  const requirements = snapObj.requirements
    .map(sanitizeRequirementSnapshot)
    .filter((r): r is BriefRequirementSnapshot => r !== null);

  if (requirements.length === 0 && snapObj.requirements.length > 0) {
    return null;
  }

  const clarifications = Array.isArray(snapObj.clarifications)
    ? snapObj.clarifications
        .map(sanitizeClarificationSnapshot)
        .filter((c): c is BriefClarificationSnapshot => c !== null)
    : [];

  const workingAssumptions = Array.isArray(snapObj.workingAssumptions)
    ? snapObj.workingAssumptions.filter((a): a is string => typeof a === 'string')
    : [];

  const backendSessionSnapshot =
    snapObj.backendSessionSnapshot &&
    typeof snapObj.backendSessionSnapshot === 'object' &&
    !Array.isArray(snapObj.backendSessionSnapshot)
      ? (snapObj.backendSessionSnapshot as Record<string, unknown>)
      : undefined;

  const snapshot: BriefSnapshotPayload = {
    title: typeof snapObj.title === 'string' && snapObj.title.trim() ? snapObj.title.trim() : 'Untitled Project',
    clientName:
      typeof snapObj.clientName === 'string' && snapObj.clientName.trim()
        ? snapObj.clientName.trim()
        : 'Client',
    overview: snapObj.overview,
    deliverables,
    workingAssumptions,
    requirements,
    clarifications,
    briefLastUpdated:
      typeof snapObj.briefLastUpdated === 'string' && snapObj.briefLastUpdated
        ? snapObj.briefLastUpdated
        : item.createdAt,
    ...(backendSessionSnapshot ? { backendSessionSnapshot } : {}),
  };

  const hash =
    typeof item.contentHash === 'string' && item.contentHash.trim()
      ? item.contentHash
      : computeBriefSnapshotHash(snapshot);

  return {
    id: item.id,
    analysisId: item.analysisId,
    versionNumber: item.versionNumber,
    label:
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : `v${item.versionNumber}`,
    note:
      typeof item.note === 'string' && item.note.trim()
        ? item.note.trim().slice(0, MAX_VERSION_NOTE_LENGTH)
        : undefined,
    createdAt: item.createdAt,
    contentHash: hash,
    snapshot,
  };
}

function readAllStoredVersions(storage: Storage | null): StoredVersionMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(BRIEF_VERSIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredVersionMap;
  } catch {
    return {};
  }
}

export function loadBriefVersions(
  analysisId: string,
  storage: Storage | null = getDefaultStorage(analysisId)
): BriefVersionRecord[] {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return [];
  }
  const safeStorage =
    (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId)) && isBrowserLocalStorage(storage)
      ? resolveSafeStorageForWrite(analysisId, storage)
      : storage;
  const all = readAllStoredVersions(safeStorage);
  const rawList = all[analysisId];
  if (!Array.isArray(rawList)) return [];

  return rawList
    .map(validateBriefVersionRecord)
    .filter((v): v is BriefVersionRecord => v !== null)
    .sort((a, b) => b.versionNumber - a.versionNumber);
}

export function saveBriefVersion(
  analysis: ScopeAnalysis,
  note?: string,
  storage: Storage | null = getDefaultStorage(analysis?.id),
  inMemoryVersions?: BriefVersionRecord[]
): SaveBriefVersionResult {
  if (!analysis || !analysis.id) {
    return {
      status: 'invalid_data',
      versions: inMemoryVersions || [],
      message: 'Cannot save a version without valid project brief data.',
    };
  }

  const isDemo = analysis.id === 'interactive-demo-sample';
  const existing = isDemo
    ? [...(inMemoryVersions || [])].sort((a, b) => b.versionNumber - a.versionNumber)
    : loadBriefVersions(analysis.id, storage);

  const snapshot = buildSnapshotFromAnalysis(analysis);
  const contentHash = computeBriefSnapshotHash(snapshot);

  const latest = existing[0];
  if (latest && latest.contentHash === contentHash) {
    return {
      status: 'duplicate',
      version: latest,
      versions: existing,
      message: `No changes detected since ${latest.label}. Duplicate version was not created.`,
    };
  }

  const nextVersionNum = existing.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;
  const trimmedNote = note?.trim().slice(0, MAX_VERSION_NOTE_LENGTH);
  const now = new Date().toISOString();

  const created: BriefVersionRecord = {
    id: `bv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    analysisId: analysis.id,
    versionNumber: nextVersionNum,
    label: trimmedNote ? `v${nextVersionNum} — ${trimmedNote}` : `v${nextVersionNum}`,
    note: trimmedNote || undefined,
    createdAt: now,
    contentHash,
    snapshot,
  };

  const nextList = [created, ...existing];

  if (isDemo) {
    return {
      status: 'created',
      version: created,
      versions: nextList,
    };
  }

  const targetStorage = resolveSafeStorageForWrite(analysis.id, storage);
  if (!targetStorage) {
    return {
      status: 'storage_error',
      versions: existing,
      message: 'Browser storage is unavailable, so brief version history could not be saved.',
    };
  }

  try {
    const all = readAllStoredVersions(targetStorage);
    all[analysis.id] = nextList;
    targetStorage.setItem(BRIEF_VERSIONS_STORAGE_KEY, JSON.stringify(all));
    return {
      status: 'created',
      version: created,
      versions: nextList,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Browser storage quota is full. Delete an older unused version or free browser space before saving.'
        : 'Unable to write brief version to browser storage. Existing saved versions were preserved.';
    return {
      status: 'storage_error',
      versions: existing,
      message: msg,
    };
  }
}

export function deleteBriefVersion(
  analysisId: string,
  versionId: string,
  storage: Storage | null = getDefaultStorage(analysisId),
  inMemoryVersions?: BriefVersionRecord[]
): { versions: BriefVersionRecord[]; error?: string } {
  if (analysisId === 'interactive-demo-sample') {
    return {
      versions: (inMemoryVersions || []).filter((v) => v.id !== versionId),
    };
  }
  const targetStorage = resolveSafeStorageForWrite(analysisId, storage);
  const existing = loadBriefVersions(analysisId, targetStorage);
  const next = existing.filter((v) => v.id !== versionId);
  if (!targetStorage) {
    return { versions: existing, error: 'Browser storage unavailable.' };
  }
  try {
    const all = readAllStoredVersions(targetStorage);
    all[analysisId] = next;
    targetStorage.setItem(BRIEF_VERSIONS_STORAGE_KEY, JSON.stringify(all));
    return { versions: next };
  } catch {
    return {
      versions: existing,
      error: 'Unable to update browser storage while removing version.',
    };
  }
}

export function hasUnsavedBriefChanges(
  analysis: ScopeAnalysis,
  versions: BriefVersionRecord[]
): boolean {
  if (versions.length === 0) return true;
  const currentHash = computeBriefSnapshotHash(buildSnapshotFromAnalysis(analysis));
  return versions[0].contentHash !== currentHash;
}

export function compareBriefSnapshots(
  older: BriefSnapshotPayload,
  newer: BriefSnapshotPayload,
  olderLabel: string,
  newerLabel: string
): BriefVersionComparison {
  const olderReqMap = new Map(older.requirements.map((r) => [r.id, r]));
  const newerReqMap = new Map(newer.requirements.map((r) => [r.id, r]));

  const addedRequirements: RequirementDiffItem[] = [];
  const modifiedRequirements: RequirementDiffItem[] = [];
  const removedRequirements: RequirementDiffItem[] = [];
  let unchangedRequirementCount = 0;

  for (const newReq of newer.requirements) {
    const oldReq = olderReqMap.get(newReq.id);
    if (!oldReq) {
      addedRequirements.push({
        id: newReq.id,
        name: newReq.name,
        category: newReq.category,
        newStatus: newReq.status,
        newEvidence: newReq.evidence,
        changes: [`Added as ${newReq.status}`],
      });
      continue;
    }

    const changes: string[] = [];
    if (oldReq.status !== newReq.status) {
      changes.push(`Status: ${oldReq.status} -> ${newReq.status}`);
    }
    if ((oldReq.evidence || '') !== (newReq.evidence || '')) {
      changes.push(
        oldReq.evidence
          ? newReq.evidence
            ? 'Verified/quoted evidence updated'
            : 'Evidence cleared'
          : 'Evidence added'
      );
    }
    if ((oldReq.vagueTerm || '') !== (newReq.vagueTerm || '')) {
      changes.push(newReq.vagueTerm ? `Flagged vague: "${newReq.vagueTerm}"` : 'Vague wording cleared');
    }
    if ((oldReq.missingInformation || '') !== (newReq.missingInformation || '')) {
      changes.push('Missing-information details updated');
    }

    if (changes.length > 0) {
      modifiedRequirements.push({
        id: newReq.id,
        name: newReq.name,
        category: newReq.category,
        oldStatus: oldReq.status,
        newStatus: newReq.status,
        oldEvidence: oldReq.evidence,
        newEvidence: newReq.evidence,
        changes,
      });
    } else {
      unchangedRequirementCount += 1;
    }
  }

  for (const oldReq of older.requirements) {
    if (!newerReqMap.has(oldReq.id)) {
      removedRequirements.push({
        id: oldReq.id,
        name: oldReq.name,
        category: oldReq.category,
        oldStatus: oldReq.status,
        oldEvidence: oldReq.evidence,
        changes: [`Removed (was ${oldReq.status})`],
      });
    }
  }

  const olderDelMap = new Map(older.deliverables.map((d) => [d.id, d]));
  const newerDelMap = new Map(newer.deliverables.map((d) => [d.id, d]));

  const addedDeliverables: DeliverableDiffItem[] = [];
  const modifiedDeliverables: DeliverableDiffItem[] = [];
  const removedDeliverables: DeliverableDiffItem[] = [];

  for (const newDel of newer.deliverables) {
    const oldDel = olderDelMap.get(newDel.id);
    const newStatus = normalizeDeliverableStatus(newDel.status, newDel.completed);
    if (!oldDel) {
      addedDeliverables.push({
        id: newDel.id,
        name: newDel.name || newDel.text,
        newStatus,
        newText: newDel.text,
      });
      continue;
    }
    const oldStatus = normalizeDeliverableStatus(oldDel.status, oldDel.completed);
    if (oldStatus !== newStatus || oldDel.text.trim() !== newDel.text.trim()) {
      modifiedDeliverables.push({
        id: newDel.id,
        name: newDel.name || newDel.text,
        oldStatus,
        newStatus,
        oldText: oldDel.text,
        newText: newDel.text,
      });
    }
  }

  for (const oldDel of older.deliverables) {
    if (!newerDelMap.has(oldDel.id)) {
      removedDeliverables.push({
        id: oldDel.id,
        name: oldDel.name || oldDel.text,
        oldStatus: normalizeDeliverableStatus(oldDel.status, oldDel.completed),
        oldText: oldDel.text,
      });
    }
  }

  const oldAssumpSet = new Set(older.workingAssumptions.map((a) => a.trim()).filter(Boolean));
  const newAssumpSet = new Set(newer.workingAssumptions.map((a) => a.trim()).filter(Boolean));
  const addedAssumptions = Array.from(newAssumpSet).filter((a) => !oldAssumpSet.has(a));
  const removedAssumptions = Array.from(oldAssumpSet).filter((a) => !newAssumpSet.has(a));

  const olderClarMap = new Map(older.clarifications.map((c) => [c.id, c]));
  const newerClarMap = new Map(newer.clarifications.map((c) => [c.id, c]));
  let clarificationChangesCount = 0;
  for (const c of newer.clarifications) {
    const oldC = olderClarMap.get(c.id);
    if (!oldC || oldC.status !== c.status || oldC.question !== c.question) {
      clarificationChangesCount += 1;
    }
  }
  for (const c of older.clarifications) {
    if (!newerClarMap.has(c.id)) clarificationChangesCount += 1;
  }

  const overviewChanged = older.overview.trim() !== newer.overview.trim();
  const totalChanges =
    (overviewChanged ? 1 : 0) +
    addedRequirements.length +
    modifiedRequirements.length +
    removedRequirements.length +
    addedDeliverables.length +
    modifiedDeliverables.length +
    removedDeliverables.length +
    addedAssumptions.length +
    removedAssumptions.length +
    clarificationChangesCount;

  return {
    olderLabel,
    newerLabel,
    overviewChanged,
    oldOverview: older.overview,
    newOverview: newer.overview,
    addedRequirements,
    modifiedRequirements,
    removedRequirements,
    unchangedRequirementCount,
    addedDeliverables,
    modifiedDeliverables,
    removedDeliverables,
    addedAssumptions,
    removedAssumptions,
    clarificationChangesCount,
    totalChanges,
  };
}

function mapFrontendStatusToBackendWorkflow(status: ClarificationStatus): string {
  if (status === 'Asked') return 'Asked';
  if (status === 'Answered') return 'Answered';
  if (status === 'Deferred') return 'Deferred';
  return 'Open';
}

function findOffsetInText(haystack: string, needle: string): { start: number; end: number; sourceType: 'original_request' | 'client_reply' } {
  const idx = haystack.indexOf(needle);
  if (idx >= 0) {
    return { start: idx, end: idx + needle.length, sourceType: 'original_request' };
  }
  return { start: 0, end: needle.length, sourceType: 'client_reply' };
}

function synchronizeBackendSession(
  baseSession: Record<string, unknown> | undefined,
  restoredRequirements: RequirementItem[],
  restoredClarifications: ClarificationQuestion[],
  workingAssumptions: string[],
  scopeValidation: ScopeAnalysis['scopeValidation'],
  rawRequest: string,
  title: string,
  clientName: string,
  now: string,
  usedEmbeddedSnapshot: boolean
): Record<string, unknown> | undefined {
  if (!baseSession || typeof baseSession !== 'object') return undefined;

  const synced = JSON.parse(JSON.stringify(baseSession)) as Record<string, unknown>;
  synced.title = title;
  synced.client_name = clientName;
  synced.updated_at = now;
  synced.working_assumptions = [...workingAssumptions];
  if (scopeValidation) {
    synced.scope_validation = scopeValidation;
  }

  const reqById = new Map(restoredRequirements.map((r) => [r.id, r]));
  const clarByReqId = new Map(restoredClarifications.map((q) => [q.requirementId, q]));
  const clarById = new Map(restoredClarifications.map((q) => [q.id, q]));

  const rawSpans = Array.isArray(synced.verified_spans)
    ? (synced.verified_spans as Array<Record<string, unknown>>)
    : [];
  const nextVerifiedSpans: Array<Record<string, unknown>> = [];
  const rawVague = Array.isArray(synced.vague_terms)
    ? (synced.vague_terms as Array<Record<string, unknown>>)
    : [];
  const nextVagueTerms: Array<Record<string, unknown>> = [];

  if (Array.isArray(synced.slots)) {
    synced.slots = (synced.slots as Array<Record<string, unknown>>).map((slot) => {
      const slotId = String(slot.slot_id || '');
      const req = reqById.get(slotId);
      if (!req) return slot;

      const matchingSpans = rawSpans.filter((sp) => String(sp.slot_id || '') === slotId);
      const matchingVague = rawVague.filter((vt) => String(vt.slot_id || '') === slotId);
      const priorityScore = req.ambiguity * (req.scopeImpact + req.relativeEffort);
      const existingCandidates = Array.isArray(slot.candidate_interpretations)
        ? (slot.candidate_interpretations as Array<Record<string, unknown>>)
        : [];

      let slotSpans: Array<Record<string, unknown>> = [];
      let slotVague: Array<Record<string, unknown>> = [];
      let slotCandidates: Array<Record<string, unknown>> = existingCandidates;

      if (req.status === 'Missing') {
        slotSpans = [];
        slotVague = [];
        slotCandidates = [];
      } else if (req.status === 'Unclear') {
        if (req.evidence) {
          const matchedExisting = matchingSpans.filter(
            (sp) => String(sp.text || '') === req.evidence
          );
          if (matchedExisting.length > 0) {
            slotSpans = matchedExisting;
          } else {
            const loc = findOffsetInText(rawRequest, req.evidence);
            slotSpans = [
              {
                span_id: `restored-${slotId}`,
                text: req.evidence,
                start_offset: loc.start,
                end_offset: loc.end,
                slot_id: slotId,
                source_type: loc.sourceType,
              },
            ];
          }
        }
        if (req.vagueTerm) {
          const matchedVague = matchingVague.filter(
            (vt) => String(vt.phrase || '').toLowerCase() === req.vagueTerm!.toLowerCase()
          );
          if (matchedVague.length > 0) {
            slotVague = matchedVague;
          } else {
            const loc = findOffsetInText(rawRequest, req.vagueTerm);
            slotVague = [
              {
                phrase: req.vagueTerm,
                start_offset: loc.start,
                end_offset: loc.end,
                slot_id: slotId,
                source_type: loc.sourceType,
                why_vague: 'Requires concrete confirmation',
                what_needs_clarification: req.missingInformation || 'Clarify concrete scope criteria.',
                blocks_confirmation: true,
              },
            ];
          }
        } else {
          slotVague = matchingVague;
        }
        slotCandidates = existingCandidates.map((c) => ({
          ...c,
          pass1_entailed: false,
          pass2_entailed: false,
          surviving: false,
        }));
      } else {
        // Confirmed
        slotVague = [];
        if (req.evidence) {
          const matchedExisting = matchingSpans.filter(
            (sp) => String(sp.text || '') === req.evidence
          );
          if (matchedExisting.length > 0) {
            slotSpans = matchedExisting;
          } else {
            const loc = findOffsetInText(rawRequest, req.evidence);
            slotSpans = [
              {
                span_id: `restored-${slotId}`,
                text: req.evidence,
                start_offset: loc.start,
                end_offset: loc.end,
                slot_id: slotId,
                source_type: loc.sourceType,
              },
            ];
          }
        } else {
          slotSpans = matchingSpans;
        }

        const spanIds = slotSpans.map((sp) => String(sp.span_id));
        const hasSurviving = existingCandidates.some((c) => Boolean(c.surviving));
        if (hasSurviving) {
          slotCandidates = existingCandidates.map((c) =>
            Boolean(c.surviving) && spanIds.length > 0
              ? { ...c, supporting_span_ids: spanIds }
              : c
          );
        } else {
          slotCandidates = [
            {
              candidate_id: `restored-cand-${slotId}`,
              interpretation: req.explanation || `${req.name} confirmed from restored brief evidence`,
              pass1_entailed: true,
              pass2_entailed: true,
              pass1_verdict: 'entailed',
              pass2_verdict: 'entailed',
              is_unknown_other: false,
              surviving: true,
              supporting_span_ids: spanIds,
              is_assumption: false,
            },
          ];
        }
      }

      nextVerifiedSpans.push(...slotSpans);
      nextVagueTerms.push(...slotVague);

      const hasConflict =
        Boolean(req.conflictDetails) || req.evidenceClassification === 'CONFLICTING';
      const defaultClassification =
        req.status === 'Confirmed'
          ? 'CONFIRMED'
          : hasConflict
            ? 'CONFLICTING'
            : req.status === 'Unclear'
              ? 'UNCLEAR'
              : 'UNSUPPORTED';

      return {
        ...slot,
        status: req.status,
        exact_evidence:
          req.evidence ??
          (req.status === 'Missing' ? 'No evidence' : 'Unclear evidence'),
        evidence_span_ids: slotSpans.map((sp) => String(sp.span_id)),
        candidate_interpretations: slotCandidates,
        has_conflicting_evidence: hasConflict,
        conflict_details: req.conflictDetails ?? null,
        reason_for_classification: req.explanation || slot.reason_for_classification,
        ambiguity_score: req.ambiguity,
        scope_impact_score: req.scopeImpact,
        relative_effort_score: req.relativeEffort,
        priority_score: priorityScore,
        clarification_question:
          req.status === 'Confirmed'
            ? null
            : (clarByReqId.get(slotId)?.question ?? slot.clarification_question ?? null),
        evidence_classification: req.evidenceClassification ?? defaultClassification,
        missing_information: req.missingInformation ?? null,
      };
    });
  }

  synced.verified_spans = nextVerifiedSpans;
  synced.vague_terms = nextVagueTerms;

  if (Array.isArray(synced.clarifications)) {
    synced.clarifications = (synced.clarifications as Array<Record<string, unknown>>).map((q) => {
      const qid = String(q.question_id || '');
      const sid = String(q.slot_id || '');
      const localQ = clarById.get(qid) || clarByReqId.get(sid);
      if (!localQ) return q;
      const req = reqById.get(sid);
      const workflow = mapFrontendStatusToBackendWorkflow(localQ.status);
      return {
        ...q,
        question: localQ.question,
        workflow_status: workflow,
        priority_score: req
          ? req.ambiguity * (req.scopeImpact + req.relativeEffort)
          : q.priority_score,
        asked_questions: localQ.askedQuestions ?? q.asked_questions ?? [localQ.question],
        next_action: localQ.nextAction ?? q.next_action,
        ...(localQ.status === 'Pending' && req?.status !== 'Confirmed' && !usedEmbeddedSnapshot
          ? {
              evaluation_outcome: null,
              evaluation_issues: [],
              evaluation_summary: null,
            }
          : {}),
      };
    });
  }

  if (!usedEmbeddedSnapshot && Array.isArray(synced.client_replies)) {
    synced.client_replies = (synced.client_replies as Array<Record<string, unknown>>).filter(
      (rep) => {
        const sid = String(rep.slot_id || '');
        const req = reqById.get(sid);
        if (!req || req.status === 'Missing') return false;
        if (req.status === 'Confirmed') return true;
        return Boolean(req.evidence);
      }
    );
  }

  return synced;
}

export function restoreBriefSnapshotToAnalysis(
  currentAnalysis: ScopeAnalysis,
  version: BriefVersionRecord
): ScopeAnalysis {
  const validated = validateBriefVersionRecord(version);
  if (!validated) {
    throw new Error('Cannot restore version: stored version snapshot is invalid or corrupted.');
  }

  const snap = validated.snapshot;
  const now = new Date().toISOString();

  const existingReqById = new Map(currentAnalysis.requirements.map((r) => [r.id, r]));
  const restoredRequirements: RequirementItem[] = snap.requirements.map((sr) => {
    const prev = existingReqById.get(sr.id);
    return {
      ...(prev || {}),
      id: sr.id,
      name: sr.name,
      category: sr.category,
      status: sr.status,
      evidence: sr.evidence,
      vagueTerm: sr.vagueTerm,
      explanation: sr.explanation || prev?.explanation || '',
      riskNote: sr.riskNote || prev?.riskNote || '',
      ambiguity: sr.ambiguity,
      scopeImpact: sr.scopeImpact,
      relativeEffort: sr.relativeEffort,
      evidenceClassification: sr.evidenceClassification ?? prev?.evidenceClassification,
      missingInformation: sr.missingInformation ?? null,
    };
  });

  const snapClarMap = new Map(snap.clarifications.map((c) => [c.id, c]));
  const restoredClarifications: ClarificationQuestion[] =
    currentAnalysis.clarifications.length > 0
      ? currentAnalysis.clarifications.map((q) => {
          const snapQ = snapClarMap.get(q.id);
          return snapQ
            ? {
                ...q,
                question: snapQ.question,
                status: snapQ.status,
              }
            : q;
        })
      : snap.clarifications.map((c) => ({
          id: c.id,
          requirementId: c.requirementId,
          requirementName: c.requirementName,
          question: c.question,
          whyItMatters: 'Clarification item from saved brief version.',
          suggestedOptions: [],
          status: c.status,
        }));

  const restoredDeliverables: BriefDeliverable[] = snap.deliverables.map((d) => {
    const status = normalizeDeliverableStatus(d.status, d.completed);
    return {
      ...d,
      status,
      completed: status === 'Completed',
    };
  });

  const restoredTitle = snap.title || currentAnalysis.title;
  const restoredClientName = snap.clientName || currentAnalysis.clientName;

  const restoredBrief = buildBriefFromAnalysis(
    restoredTitle,
    currentAnalysis.rawRequest,
    restoredRequirements,
    restoredClarifications,
    {
      overview: snap.overview,
      deliverables: restoredDeliverables,
      workingAssumptions: [...snap.workingAssumptions],
      lastUpdated: now,
    },
    restoredClientName
  );

  const restoredValidation = buildScopeValidationReportDemo(
    restoredRequirements,
    restoredClarifications,
    restoredBrief.workingAssumptions
  );

  const usedEmbeddedSnapshot = Boolean(snap.backendSessionSnapshot);
  const synchronizedBackendSession = synchronizeBackendSession(
    snap.backendSessionSnapshot ?? currentAnalysis.backendSession,
    restoredRequirements,
    restoredClarifications,
    restoredBrief.workingAssumptions,
    restoredValidation,
    currentAnalysis.rawRequest,
    restoredTitle,
    restoredClientName,
    now,
    usedEmbeddedSnapshot
  );

  return {
    ...currentAnalysis,
    title: restoredTitle,
    clientName: restoredClientName,
    updatedAt: now,
    requirements: restoredRequirements,
    clarifications: restoredClarifications,
    brief: restoredBrief,
    scopeValidation: restoredValidation,
    ...(synchronizedBackendSession ? { backendSession: synchronizedBackendSession } : {}),
  };
}
