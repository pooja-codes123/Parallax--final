import { ScopeAnalysis } from '../types/parallax';
import { OutOfScopeItem } from './scopeRegister';
import {
  isBrowserLocalStorage,
  isDemoAnalysisId,
  isDemoAuthSessionActive,
  resolveDefaultStorage,
  resolveSafeStorageForWrite,
} from './storageIsolation';

export type RiskPriority = 'Low' | 'Medium' | 'High';
export type RiskStatus = 'Open' | 'Monitoring' | 'Resolved';

export type DependencyParty = 'Client' | 'Freelancer' | 'Third Party';
export type DependencyStatus = 'Pending' | 'Received' | 'Completed';

export interface ProjectRisk {
  id: string;
  analysisId: string;
  title: string;
  description: string;
  category?: string;
  impact: string;
  mitigation?: string;
  priority: RiskPriority;
  status: RiskStatus;
  sourceLabel: 'Manual' | 'Suggested from Scope Gap';
  sourceRefId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectDependency {
  id: string;
  analysisId: string;
  title: string;
  description?: string;
  responsibleParty: DependencyParty;
  status: DependencyStatus;
  dueDate?: string;
  sourceLabel: 'Manual' | 'Suggested from Project Data';
  sourceRefId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectRiskDependencyState {
  risks: ProjectRisk[];
  dependencies: ProjectDependency[];
}

export interface RiskSummary {
  total: number;
  highPriority: number;
  open: number;
  monitoring: number;
  resolved: number;
}

export interface DependencySummary {
  total: number;
  pending: number;
  received: number;
  completed: number;
}

export interface RiskSuggestion {
  refId: string;
  title: string;
  description: string;
  category: string;
  impact: string;
  suggestedPriority: RiskPriority;
  originTag: string;
}

export interface DependencySuggestion {
  refId: string;
  title: string;
  description: string;
  responsibleParty: DependencyParty;
  originTag: string;
}

export const RISK_DEPENDENCY_STORAGE_KEY = 'parallax_risks_dependencies_v1';

type StoredMap = Record<string, ProjectRiskDependencyState>;

function getDefaultStorage(analysisId?: string): Storage | null {
  return resolveDefaultStorage(analysisId);
}

function readAllStored(storage: Storage | null): StoredMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(RISK_DEPENDENCY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredMap;
  } catch {
    return {};
  }
}

function isRiskPriority(val: unknown): val is RiskPriority {
  return val === 'Low' || val === 'Medium' || val === 'High';
}

function isRiskStatus(val: unknown): val is RiskStatus {
  return val === 'Open' || val === 'Monitoring' || val === 'Resolved';
}

function isDependencyParty(val: unknown): val is DependencyParty {
  return val === 'Client' || val === 'Freelancer' || val === 'Third Party';
}

function isDependencyStatus(val: unknown): val is DependencyStatus {
  return val === 'Pending' || val === 'Received' || val === 'Completed';
}

function sanitizeRisk(raw: unknown, fallbackAnalysisId: string): ProjectRisk | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim()) {
    return null;
  }
  return {
    id: item.id,
    analysisId:
      typeof item.analysisId === 'string' && item.analysisId
        ? item.analysisId
        : fallbackAnalysisId,
    title: item.title.trim(),
    description: typeof item.description === 'string' ? item.description.trim() : '',
    category:
      typeof item.category === 'string' && item.category.trim() ? item.category.trim() : undefined,
    impact: typeof item.impact === 'string' ? item.impact.trim() : '',
    mitigation:
      typeof item.mitigation === 'string' && item.mitigation.trim()
        ? item.mitigation.trim()
        : undefined,
    priority: isRiskPriority(item.priority) ? item.priority : 'Medium',
    status: isRiskStatus(item.status) ? item.status : 'Open',
    sourceLabel:
      item.sourceLabel === 'Suggested from Scope Gap' ? 'Suggested from Scope Gap' : 'Manual',
    sourceRefId: typeof item.sourceRefId === 'string' ? item.sourceRefId : undefined,
    createdAt:
      typeof item.createdAt === 'string' && item.createdAt
        ? item.createdAt
        : new Date().toISOString(),
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

function sanitizeDependency(raw: unknown, fallbackAnalysisId: string): ProjectDependency | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !item.title.trim()) {
    return null;
  }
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
    responsibleParty: isDependencyParty(item.responsibleParty)
      ? item.responsibleParty
      : 'Client',
    status: isDependencyStatus(item.status) ? item.status : 'Pending',
    dueDate:
      typeof item.dueDate === 'string' && item.dueDate.trim() ? item.dueDate.trim() : undefined,
    sourceLabel:
      item.sourceLabel === 'Suggested from Project Data'
        ? 'Suggested from Project Data'
        : 'Manual',
    sourceRefId: typeof item.sourceRefId === 'string' ? item.sourceRefId : undefined,
    createdAt:
      typeof item.createdAt === 'string' && item.createdAt
        ? item.createdAt
        : new Date().toISOString(),
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

export function loadRisksAndDependencies(
  analysisId: string,
  storage: Storage | null = getDefaultStorage(analysisId)
): ProjectRiskDependencyState {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return { risks: [], dependencies: [] };
  }
  const safeStorage =
    (isDemoAuthSessionActive() || isDemoAnalysisId(analysisId)) && isBrowserLocalStorage(storage)
      ? resolveSafeStorageForWrite(analysisId, storage)
      : storage;
  const all = readAllStored(safeStorage);
  const entry = all[analysisId];
  if (!entry || typeof entry !== 'object') {
    return { risks: [], dependencies: [] };
  }

  const risks = Array.isArray(entry.risks)
    ? entry.risks
        .map((r) => sanitizeRisk(r, analysisId))
        .filter((r): r is ProjectRisk => r !== null)
    : [];

  const dependencies = Array.isArray(entry.dependencies)
    ? entry.dependencies
        .map((d) => sanitizeDependency(d, analysisId))
        .filter((d): d is ProjectDependency => d !== null)
    : [];

  return { risks, dependencies };
}

export function saveRisksAndDependencies(
  analysisId: string,
  state: ProjectRiskDependencyState,
  storage: Storage | null = getDefaultStorage(analysisId)
): void {
  if (!analysisId || analysisId === 'interactive-demo-sample') {
    return;
  }
  const targetStorage = resolveSafeStorageForWrite(analysisId, storage);
  if (!targetStorage) return;
  try {
    const all = readAllStored(targetStorage);
    all[analysisId] = state;
    targetStorage.setItem(RISK_DEPENDENCY_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or restricted browser storage errors cleanly
  }
}

export function summarizeRisks(risks: ProjectRisk[]): RiskSummary {
  let highPriority = 0;
  let open = 0;
  let monitoring = 0;
  let resolved = 0;

  for (const r of risks) {
    if (r.priority === 'High') highPriority += 1;
    if (r.status === 'Resolved') resolved += 1;
    else if (r.status === 'Monitoring') monitoring += 1;
    else open += 1;
  }

  return {
    total: risks.length,
    highPriority,
    open,
    monitoring,
    resolved,
  };
}

export function summarizeDependencies(dependencies: ProjectDependency[]): DependencySummary {
  let pending = 0;
  let received = 0;
  let completed = 0;

  for (const d of dependencies) {
    if (d.status === 'Completed') completed += 1;
    else if (d.status === 'Received') received += 1;
    else pending += 1;
  }

  return {
    total: dependencies.length,
    pending,
    received,
    completed,
  };
}

/**
 * Generates optional, non-automatic risk suggestions from existing unresolved gaps,
 * open clarifications, and out-of-scope exclusions. Requires explicit user click to add.
 */
export function getRiskSuggestions(
  analysis: ScopeAnalysis,
  outOfScopeItems: OutOfScopeItem[],
  existingRisks: ProjectRisk[]
): RiskSuggestion[] {
  const existingRefs = new Set(
    existingRisks.map((r) => r.sourceRefId).filter((id): id is string => Boolean(id))
  );
  const suggestions: RiskSuggestion[] = [];

  for (const req of analysis.requirements || []) {
    if (req.status === 'Confirmed') continue;
    const refId = `req:${req.id}`;
    if (existingRefs.has(refId)) continue;

    const isConflict =
      req.evidenceClassification === 'CONFLICTING' || Boolean(req.conflictDetails);
    suggestions.push({
      refId,
      title: isConflict
        ? `Conflicting requirement: ${req.name}`
        : `Unresolved scope gap: ${req.name}`,
      description:
        req.missingInformation || req.explanation || 'Requires explicit client confirmation.',
      category: req.category || 'Scope',
      impact: req.riskNote || 'Could cause rework or timeline delay if left unclarified.',
      suggestedPriority: isConflict || req.ambiguity >= 3 ? 'High' : 'Medium',
      originTag: isConflict ? 'Conflicting' : req.status,
    });
  }

  for (const outItem of outOfScopeItems) {
    const refId = `out:${outItem.id}`;
    if (existingRefs.has(refId)) continue;
    suggestions.push({
      refId,
      title: `Scope creep risk around excluded item: ${outItem.title}`,
      description:
        outItem.explanation || 'Client may still expect this excluded feature unless signed off.',
      category: 'Scope Boundary',
      impact: outItem.reason || 'Potential unbudgeted work if boundary is not acknowledged.',
      suggestedPriority: 'Low',
      originTag: 'Out-of-Scope',
    });
  }

  return suggestions.slice(0, 8);
}

/**
 * Generates optional, non-automatic dependency suggestions from open clarification questions,
 * pending deliverables, and unresolved requirements. Requires explicit user click to add.
 */
export function getDependencySuggestions(
  analysis: ScopeAnalysis,
  existingDependencies: ProjectDependency[]
): DependencySuggestion[] {
  const existingRefs = new Set(
    existingDependencies.map((d) => d.sourceRefId).filter((id): id is string => Boolean(id))
  );
  const suggestions: DependencySuggestion[] = [];

  for (const q of analysis.clarifications || []) {
    if (q.status === 'Answered' || q.status === 'Deferred') continue;
    const refId = `clar:${q.id}`;
    if (existingRefs.has(refId)) continue;

    const lower = `${q.requirementName} ${q.question}`.toLowerCase();
    const party: DependencyParty =
      lower.includes('stripe') ||
      lower.includes('payment') ||
      lower.includes('api') ||
      lower.includes('hosting') ||
      lower.includes('domain')
        ? 'Third Party'
        : 'Client';

    suggestions.push({
      refId,
      title: `Client confirmation needed: ${q.requirementName}`,
      description: q.question,
      responsibleParty: party,
      originTag: `Clarification (${q.status})`,
    });
  }

  for (const del of analysis.brief?.deliverables || []) {
    if (del.completed || del.status === 'Completed') continue;
    const refId = `del:${del.id}`;
    if (existingRefs.has(refId)) continue;

    suggestions.push({
      refId,
      title: `Prerequisite / sign-off for: ${del.name || del.text}`,
      description: del.description || del.text,
      responsibleParty: 'Freelancer',
      originTag: 'Pending Deliverable',
    });
  }

  return suggestions.slice(0, 8);
}
