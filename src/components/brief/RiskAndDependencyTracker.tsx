import {
  AlertTriangle,
  Calendar,
  Check,
  Edit3,
  Link2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ScopeAnalysis } from '../../types/parallax';
import {
  DependencyParty,
  DependencyStatus,
  DependencySuggestion,
  getDependencySuggestions,
  getRiskSuggestions,
  loadRisksAndDependencies,
  ProjectDependency,
  ProjectRisk,
  ProjectRiskDependencyState,
  RiskPriority,
  RiskStatus,
  RiskSuggestion,
  saveRisksAndDependencies,
  summarizeDependencies,
  summarizeRisks,
} from '../../utils/riskAndDependencies';
import { OutOfScopeItem } from '../../utils/scopeRegister';

interface RiskAndDependencyTrackerProps {
  analysis: ScopeAnalysis;
  outOfScopeItems: OutOfScopeItem[];
}

const PRIORITY_BADGE_CLASSES: Record<RiskPriority, string> = {
  Low: 'border-[#E5E2D9] bg-[#F7F5EF] text-[#777A73]',
  Medium: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  High: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
};

const RISK_STATUS_BADGE_CLASSES: Record<RiskStatus, string> = {
  Open: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
  Monitoring: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  Resolved: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
};

const DEP_STATUS_BADGE_CLASSES: Record<DependencyStatus, string> = {
  Pending: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  Received: 'border-[#E5E2D9] bg-[#F7F5EF] text-[#343B38]',
  Completed: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
};

function formatDateLabel(dateStr?: string): string | null {
  if (!dateStr) return null;
  try {
    const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

export function RiskAndDependencyTracker({
  analysis,
  outOfScopeItems,
}: RiskAndDependencyTrackerProps) {
  const [state, setState] = useState<ProjectRiskDependencyState>(() =>
    loadRisksAndDependencies(analysis.id)
  );

  // Risk Add form state
  const [showAddRisk, setShowAddRisk] = useState(false);
  const [showRiskSuggestions, setShowRiskSuggestions] = useState(false);
  const [riskTitle, setRiskTitle] = useState('');
  const [riskDesc, setRiskDesc] = useState('');
  const [riskCategory, setRiskCategory] = useState('');
  const [riskImpact, setRiskImpact] = useState('');
  const [riskMitigation, setRiskMitigation] = useState('');
  const [riskPriority, setRiskPriority] = useState<RiskPriority>('Medium');
  const [riskError, setRiskError] = useState<string | null>(null);

  // Risk Edit & Delete state
  const [editingRiskId, setEditingRiskId] = useState<string | null>(null);
  const [editRiskTitle, setEditRiskTitle] = useState('');
  const [editRiskDesc, setEditRiskDesc] = useState('');
  const [editRiskCategory, setEditRiskCategory] = useState('');
  const [editRiskImpact, setEditRiskImpact] = useState('');
  const [editRiskMitigation, setEditRiskMitigation] = useState('');
  const [editRiskError, setEditRiskError] = useState<string | null>(null);
  const [confirmDeleteRiskId, setConfirmDeleteRiskId] = useState<string | null>(null);

  // Dependency Add form state
  const [showAddDep, setShowAddDep] = useState(false);
  const [showDepSuggestions, setShowDepSuggestions] = useState(false);
  const [depTitle, setDepTitle] = useState('');
  const [depDesc, setDepDesc] = useState('');
  const [depParty, setDepParty] = useState<DependencyParty>('Client');
  const [depStatus, setDepStatus] = useState<DependencyStatus>('Pending');
  const [depDueDate, setDepDueDate] = useState('');
  const [depError, setDepError] = useState<string | null>(null);

  // Dependency Edit & Delete state
  const [editingDepId, setEditingDepId] = useState<string | null>(null);
  const [editDepTitle, setEditDepTitle] = useState('');
  const [editDepDesc, setEditDepDesc] = useState('');
  const [editDepParty, setEditDepParty] = useState<DependencyParty>('Client');
  const [editDepStatus, setEditDepStatus] = useState<DependencyStatus>('Pending');
  const [editDepDueDate, setEditDepDueDate] = useState('');
  const [editDepError, setEditDepError] = useState<string | null>(null);
  const [confirmDeleteDepId, setConfirmDeleteDepId] = useState<string | null>(null);

  useEffect(() => {
    setState(loadRisksAndDependencies(analysis.id));
    setShowAddRisk(false);
    setShowAddDep(false);
    setEditingRiskId(null);
    setEditingDepId(null);
    setConfirmDeleteRiskId(null);
    setConfirmDeleteDepId(null);
    setRiskError(null);
    setDepError(null);
    setEditRiskError(null);
    setEditDepError(null);
  }, [analysis.id]);

  const updateAndPersist = (
    updater: (prev: ProjectRiskDependencyState) => ProjectRiskDependencyState
  ) => {
    setState((prev) => {
      const next = updater(prev);
      saveRisksAndDependencies(analysis.id, next);
      return next;
    });
  };

  const riskSummary = useMemo(() => summarizeRisks(state.risks), [state.risks]);
  const depSummary = useMemo(
    () => summarizeDependencies(state.dependencies),
    [state.dependencies]
  );

  const riskSuggestions = useMemo(
    () => getRiskSuggestions(analysis, outOfScopeItems, state.risks),
    [analysis, outOfScopeItems, state.risks]
  );

  const depSuggestions = useMemo(
    () => getDependencySuggestions(analysis, state.dependencies),
    [analysis, state.dependencies]
  );

  // --- Risk Handlers ---
  const handleAddRiskSubmit = (e: FormEvent) => {
    e.preventDefault();
    setRiskError(null);
    if (riskTitle.trim().length < 3) {
      setRiskError('Please enter a risk title (at least 3 characters).');
      return;
    }
    if (riskDesc.trim().length < 5) {
      setRiskError('Please provide a short description of the risk.');
      return;
    }
    if (riskImpact.trim().length < 3) {
      setRiskError('Please specify the potential impact on scope or delivery.');
      return;
    }

    const now = new Date().toISOString();
    const newRisk: ProjectRisk = {
      id: `risk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId: analysis.id,
      title: riskTitle.trim(),
      description: riskDesc.trim(),
      category: riskCategory.trim() || undefined,
      impact: riskImpact.trim(),
      mitigation: riskMitigation.trim() || undefined,
      priority: riskPriority,
      status: 'Open',
      sourceLabel: 'Manual',
      createdAt: now,
      updatedAt: now,
    };

    updateAndPersist((prev) => ({
      ...prev,
      risks: [newRisk, ...prev.risks],
    }));
    setRiskTitle('');
    setRiskDesc('');
    setRiskCategory('');
    setRiskImpact('');
    setRiskMitigation('');
    setRiskPriority('Medium');
    setShowAddRisk(false);
  };

  const handleAddRiskFromSuggestion = (sugg: RiskSuggestion) => {
    const now = new Date().toISOString();
    const newRisk: ProjectRisk = {
      id: `risk-sugg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      analysisId: analysis.id,
      title: sugg.title,
      description: sugg.description,
      category: sugg.category,
      impact: sugg.impact,
      priority: sugg.suggestedPriority,
      status: 'Open',
      sourceLabel: 'Suggested from Scope Gap',
      sourceRefId: sugg.refId,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      risks: [newRisk, ...prev.risks],
    }));
  };

  const handleRiskPriorityChange = (id: string, priority: RiskPriority) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      risks: prev.risks.map((r) => (r.id === id ? { ...r, priority, updatedAt: now } : r)),
    }));
  };

  const handleRiskStatusChange = (id: string, status: RiskStatus) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      risks: prev.risks.map((r) => (r.id === id ? { ...r, status, updatedAt: now } : r)),
    }));
  };

  const startEditRisk = (r: ProjectRisk) => {
    setEditingRiskId(r.id);
    setEditRiskTitle(r.title);
    setEditRiskDesc(r.description);
    setEditRiskCategory(r.category || '');
    setEditRiskImpact(r.impact);
    setEditRiskMitigation(r.mitigation || '');
    setEditRiskError(null);
    setConfirmDeleteRiskId(null);
  };

  const saveEditRisk = (id: string) => {
    setEditRiskError(null);
    if (editRiskTitle.trim().length < 3 || editRiskDesc.trim().length < 5 || editRiskImpact.trim().length < 3) {
      setEditRiskError('Title, description, and potential impact are required.');
      return;
    }
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      risks: prev.risks.map((r) =>
        r.id === id
          ? {
              ...r,
              title: editRiskTitle.trim(),
              description: editRiskDesc.trim(),
              category: editRiskCategory.trim() || undefined,
              impact: editRiskImpact.trim(),
              mitigation: editRiskMitigation.trim() || undefined,
              updatedAt: now,
            }
          : r
      ),
    }));
    setEditingRiskId(null);
  };

  const deleteRisk = (id: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      risks: prev.risks.filter((r) => r.id !== id),
    }));
    setConfirmDeleteRiskId(null);
    if (editingRiskId === id) setEditingRiskId(null);
  };

  // --- Dependency Handlers ---
  const handleAddDepSubmit = (e: FormEvent) => {
    e.preventDefault();
    setDepError(null);
    if (depTitle.trim().length < 3) {
      setDepError('Please enter a dependency title (at least 3 characters).');
      return;
    }
    const now = new Date().toISOString();
    const newDep: ProjectDependency = {
      id: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId: analysis.id,
      title: depTitle.trim(),
      description: depDesc.trim() || undefined,
      responsibleParty: depParty,
      status: depStatus,
      dueDate: depDueDate || undefined,
      sourceLabel: 'Manual',
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: [newDep, ...prev.dependencies],
    }));
    setDepTitle('');
    setDepDesc('');
    setDepParty('Client');
    setDepStatus('Pending');
    setDepDueDate('');
    setShowAddDep(false);
  };

  const handleAddDepFromSuggestion = (sugg: DependencySuggestion) => {
    const now = new Date().toISOString();
    const newDep: ProjectDependency = {
      id: `dep-sugg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      analysisId: analysis.id,
      title: sugg.title,
      description: sugg.description || undefined,
      responsibleParty: sugg.responsibleParty,
      status: 'Pending',
      sourceLabel: 'Suggested from Project Data',
      sourceRefId: sugg.refId,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: [newDep, ...prev.dependencies],
    }));
  };

  const handleDepPartyChange = (id: string, responsibleParty: DependencyParty) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: prev.dependencies.map((d) =>
        d.id === id ? { ...d, responsibleParty, updatedAt: now } : d
      ),
    }));
  };

  const handleDepStatusChange = (id: string, status: DependencyStatus) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: prev.dependencies.map((d) =>
        d.id === id ? { ...d, status, updatedAt: now } : d
      ),
    }));
  };

  const startEditDep = (d: ProjectDependency) => {
    setEditingDepId(d.id);
    setEditDepTitle(d.title);
    setEditDepDesc(d.description || '');
    setEditDepParty(d.responsibleParty);
    setEditDepStatus(d.status);
    setEditDepDueDate(d.dueDate || '');
    setEditDepError(null);
    setConfirmDeleteDepId(null);
  };

  const saveEditDep = (id: string) => {
    setEditDepError(null);
    if (editDepTitle.trim().length < 3) {
      setEditDepError('Dependency title must be at least 3 characters.');
      return;
    }
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: prev.dependencies.map((d) =>
        d.id === id
          ? {
              ...d,
              title: editDepTitle.trim(),
              description: editDepDesc.trim() || undefined,
              responsibleParty: editDepParty,
              status: editDepStatus,
              dueDate: editDepDueDate || undefined,
              updatedAt: now,
            }
          : d
      ),
    }));
    setEditingDepId(null);
  };

  const deleteDep = (id: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      dependencies: prev.dependencies.filter((d) => d.id !== id),
    }));
    setConfirmDeleteDepId(null);
    if (editingDepId === id) setEditingDepId(null);
  };

  const isInteractiveDemo = analysis.id === 'interactive-demo-sample';

  return (
    <div className="space-y-6">
      {/* 09. PROJECT RISK TRACKER */}
      <section
        aria-label="Project Risk Tracker"
        className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#8C5A2B]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#343B38]">
                09. Project Risk Tracker
              </h2>
            </div>
            <p className="text-xs text-[#777A73] mt-0.5 leading-relaxed">
              Identify delivery, technical, or scope risks for{' '}
              <span className="font-medium text-[#343B38]">{analysis.title}</span>. Risks are
              tracked separately and never alter confirmed brief facts automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {riskSuggestions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRiskSuggestions((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors min-h-[36px]"
              >
                <span>
                  {showRiskSuggestions
                    ? 'Hide Gap Suggestions'
                    : `Gap Suggestions (${riskSuggestions.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowAddRisk((v) => !v);
                setRiskError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[36px] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAddRisk ? 'Close Form' : 'Add Risk'}</span>
            </button>
          </div>
        </div>

        <p className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/70 px-3.5 py-2 text-xs text-[#777A73]">
          {isInteractiveDemo
            ? 'Demo risks and dependencies stay in memory during this walkthrough.'
            : 'Risks and dependencies save per project in this browser only and do not automatically sync across devices.'}
        </p>

        {/* Risk Summary Bar */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#777A73]">Total Risks</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#343B38]">
              {riskSummary.total}
            </p>
          </div>
          <div className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#9B4E38]">High Priority</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#9B4E38]">
              {riskSummary.highPriority}
            </p>
          </div>
          <div className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8]/30 px-3 py-2">
            <p className="text-[11px] font-medium text-[#9B4E38]">Open</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#9B4E38]">
              {riskSummary.open}
            </p>
          </div>
          <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#8C5A2B]">Monitoring</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#8C5A2B]">
              {riskSummary.monitoring}
            </p>
          </div>
          <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/45 px-3 py-2 col-span-2 sm:col-span-1">
            <p className="text-[11px] font-medium text-[#365445]">Resolved</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#365445]">
              {riskSummary.resolved}
            </p>
          </div>
        </div>

        {/* Optional Gap Suggestions for Risks */}
        {showRiskSuggestions && riskSuggestions.length > 0 && (
          <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/45 p-3.5 space-y-2 text-xs">
            <p className="font-semibold text-[#343B38]">
              Optional Risk Suggestions from Unresolved Gaps (manual click required to add)
            </p>
            <div className="space-y-1.5">
              {riskSuggestions.map((s) => (
                <div
                  key={s.refId}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded border border-[#E5E2D9] bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#343B38]">{s.title}</span>
                      <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-1.5 py-0.5 text-[10px] text-[#777A73]">
                        {s.originTag}
                      </span>
                    </div>
                    <p className="text-[#777A73] mt-0.5 line-clamp-1">{s.impact}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddRiskFromSuggestion(s)}
                    className="inline-flex items-center gap-1 rounded border border-[#B9D1C2] bg-[#E8EEE8] px-2.5 py-1 text-xs font-medium text-[#365445] hover:bg-[#DCE8DF] self-start sm:self-auto whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Add Risk</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add Risk Form */}
        {showAddRisk && (
          <form
            onSubmit={handleAddRiskSubmit}
            className="rounded-lg border border-[#B9D1C2] bg-[#F7F5EF]/45 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#343B38]">
                Add Project Risk
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddRisk(false);
                  setRiskError(null);
                }}
                className="text-xs text-[#777A73] hover:text-[#343B38]"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="risk-title-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Risk Title <span className="text-[#9B4E38]">*</span>
                </label>
                <input
                  id="risk-title-input"
                  type="text"
                  value={riskTitle}
                  onChange={(e) => {
                    setRiskTitle(e.target.value);
                    if (riskError) setRiskError(null);
                  }}
                  placeholder="e.g., Delayed brand assets could compress build time"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:border-[#557665] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="risk-priority-select"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Priority
                </label>
                <select
                  id="risk-priority-select"
                  value={riskPriority}
                  onChange={(e) => setRiskPriority(e.target.value as RiskPriority)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:border-[#557665] focus:outline-none"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="risk-desc-input"
                className="block text-xs font-medium text-[#343B38] mb-1"
              >
                Short Description <span className="text-[#9B4E38]">*</span>
              </label>
              <textarea
                id="risk-desc-input"
                rows={2}
                value={riskDesc}
                onChange={(e) => {
                  setRiskDesc(e.target.value);
                  if (riskError) setRiskError(null);
                }}
                placeholder="Describe what could go wrong and why it matters..."
                className="w-full rounded-lg border border-[#E5E2D9] bg-white p-2.5 text-sm text-[#343B38] focus:border-[#557665] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="risk-cat-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Category <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="risk-cat-input"
                  type="text"
                  value={riskCategory}
                  onChange={(e) => setRiskCategory(e.target.value)}
                  placeholder="e.g., Timeline / Technical"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="risk-impact-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Potential Impact <span className="text-[#9B4E38]">*</span>
                </label>
                <input
                  id="risk-impact-input"
                  type="text"
                  value={riskImpact}
                  onChange={(e) => {
                    setRiskImpact(e.target.value);
                    if (riskError) setRiskError(null);
                  }}
                  placeholder="e.g., May push launch by 1–2 weeks"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="risk-mit-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Mitigation Action <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="risk-mit-input"
                  type="text"
                  value={riskMitigation}
                  onChange={(e) => setRiskMitigation(e.target.value)}
                  placeholder="e.g., Set placeholder copy milestone"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                />
              </div>
            </div>

            {riskError && <p className="text-xs text-[#9B4E38]">{riskError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save Risk</span>
              </button>
            </div>
          </form>
        )}

        {/* Risk List */}
        {state.risks.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-center text-xs text-[#777A73]">
            No project risks recorded yet. Click <strong className="text-[#343B38]">Add Risk</strong>{' '}
            to document potential scope, technical, or timeline risks.
          </div>
        ) : (
          <div className="space-y-3">
            {state.risks.map((r) => {
              const isEditing = editingRiskId === r.id;
              const isConfirmDelete = confirmDeleteRiskId === r.id;

              return (
                <div
                  key={r.id}
                  className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/30 p-4 space-y-2.5"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={editRiskTitle}
                        onChange={(e) => setEditRiskTitle(e.target.value)}
                        aria-label="Edit risk title"
                        className="w-full rounded-lg border border-[#557665] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={editRiskDesc}
                        onChange={(e) => setEditRiskDesc(e.target.value)}
                        aria-label="Edit risk description"
                        className="w-full rounded-lg border border-[#557665] bg-white p-2.5 text-sm text-[#343B38] focus:outline-none"
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <input
                          type="text"
                          value={editRiskCategory}
                          onChange={(e) => setEditRiskCategory(e.target.value)}
                          placeholder="Category (optional)"
                          aria-label="Edit risk category"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editRiskImpact}
                          onChange={(e) => setEditRiskImpact(e.target.value)}
                          placeholder="Potential impact"
                          aria-label="Edit risk impact"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editRiskMitigation}
                          onChange={(e) => setEditRiskMitigation(e.target.value)}
                          placeholder="Mitigation action (optional)"
                          aria-label="Edit risk mitigation"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                      </div>
                      {editRiskError && <p className="text-xs text-[#9B4E38]">{editRiskError}</p>}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEditRisk(r.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#557665] px-3 py-1 text-xs font-medium text-white hover:bg-[#466253]"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRiskId(null)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-3 py-1 text-xs text-[#777A73]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-semibold text-[#343B38]">
                              {r.title}
                            </h3>
                            {r.category && (
                              <span className="rounded border border-[#E5E2D9] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#777A73]">
                                {r.category}
                              </span>
                            )}
                            <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-1.5 py-0.5 text-[10px] font-medium text-[#777A73]">
                              {r.sourceLabel}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-[#343B38] leading-relaxed">
                            {r.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            value={r.priority}
                            onChange={(e) =>
                              handleRiskPriorityChange(r.id, e.target.value as RiskPriority)
                            }
                            aria-label={`Priority for ${r.title}`}
                            className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${PRIORITY_BADGE_CLASSES[r.priority]}`}
                          >
                            <option value="Low">Low Priority</option>
                            <option value="Medium">Medium Priority</option>
                            <option value="High">High Priority</option>
                          </select>

                          <select
                            value={r.status}
                            onChange={(e) =>
                              handleRiskStatusChange(r.id, e.target.value as RiskStatus)
                            }
                            aria-label={`Status for ${r.title}`}
                            className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${RISK_STATUS_BADGE_CLASSES[r.status]}`}
                          >
                            <option value="Open">Open</option>
                            <option value="Monitoring">Monitoring</option>
                            <option value="Resolved">Resolved</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-md border border-[#E5E2D9] bg-white px-3 py-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#343B38]">Potential Impact: </span>
                          <span className="text-[#777A73]">{r.impact}</span>
                        </div>
                        {r.mitigation && (
                          <div>
                            <span className="font-semibold text-[#343B38]">Mitigation: </span>
                            <span className="text-[#777A73]">{r.mitigation}</span>
                          </div>
                        )}
                      </div>

                      <div className="pt-1 flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E2D9]/80">
                        {isConfirmDelete ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-[#9B4E38]">Delete risk?</span>
                            <button
                              type="button"
                              onClick={() => deleteRisk(r.id)}
                              className="rounded bg-[#9B4E38] px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRiskId(null)}
                              className="rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs text-[#777A73]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditRisk(r)}
                              className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                            >
                              <Edit3 className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRiskId(r.id)}
                              className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#9B4E38] hover:bg-[#F9ECE8]"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 10. PROJECT DEPENDENCY TRACKER */}
      <section
        aria-label="Project Dependency Tracker"
        className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#557665]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#343B38]">
                10. Project Dependency Tracker
              </h2>
            </div>
            <p className="text-xs text-[#777A73] mt-0.5 leading-relaxed">
              Track prerequisites, assets, credentials, or approvals required before work can
              proceed.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {depSuggestions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDepSuggestions((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors min-h-[36px]"
              >
                <span>
                  {showDepSuggestions
                    ? 'Hide Suggestions'
                    : `Project Suggestions (${depSuggestions.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowAddDep((v) => !v);
                setDepError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[36px] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAddDep ? 'Close Form' : 'Add Dependency'}</span>
            </button>
          </div>
        </div>

        {/* Dependency Summary Bar */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#777A73]">Total Dependencies</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#343B38]">
              {depSummary.total}
            </p>
          </div>
          <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#8C5A2B]">Pending</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#8C5A2B]">
              {depSummary.pending}
            </p>
          </div>
          <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 px-3 py-2">
            <p className="text-[11px] font-medium text-[#343B38]">Received</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#343B38]">
              {depSummary.received}
            </p>
          </div>
          <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/45 px-3 py-2">
            <p className="text-[11px] font-medium text-[#365445]">Completed</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#365445]">
              {depSummary.completed}
            </p>
          </div>
        </div>

        {/* Optional Project Suggestions for Dependencies */}
        {showDepSuggestions && depSuggestions.length > 0 && (
          <div className="rounded-lg border border-[#B9D1C2] bg-[#E8EEE8]/45 p-3.5 space-y-2 text-xs">
            <p className="font-semibold text-[#343B38]">
              Optional Dependency Suggestions from Clarifications &amp; Deliverables (manual click
              required to add)
            </p>
            <div className="space-y-1.5">
              {depSuggestions.map((s) => (
                <div
                  key={s.refId}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded border border-[#E5E2D9] bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#343B38]">{s.title}</span>
                      <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-1.5 py-0.5 text-[10px] text-[#777A73]">
                        {s.responsibleParty} · {s.originTag}
                      </span>
                    </div>
                    {s.description && (
                      <p className="text-[#777A73] mt-0.5 line-clamp-1">{s.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddDepFromSuggestion(s)}
                    className="inline-flex items-center gap-1 rounded border border-[#B9D1C2] bg-[#E8EEE8] px-2.5 py-1 text-xs font-medium text-[#365445] hover:bg-[#DCE8DF] self-start sm:self-auto whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Add Dependency</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add Dependency Form */}
        {showAddDep && (
          <form
            onSubmit={handleAddDepSubmit}
            className="rounded-lg border border-[#B9D1C2] bg-[#F7F5EF]/45 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#343B38]">
                Add Project Dependency
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddDep(false);
                  setDepError(null);
                }}
                className="text-xs text-[#777A73] hover:text-[#343B38]"
              >
                Cancel
              </button>
            </div>

            <div>
              <label
                htmlFor="dep-title-input"
                className="block text-xs font-medium text-[#343B38] mb-1"
              >
                Dependency Title <span className="text-[#9B4E38]">*</span>
              </label>
              <input
                id="dep-title-input"
                type="text"
                value={depTitle}
                onChange={(e) => {
                  setDepTitle(e.target.value);
                  if (depError) setDepError(null);
                }}
                placeholder="e.g., Stripe API keys and product images from client"
                className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:border-[#557665] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="dep-desc-input"
                className="block text-xs font-medium text-[#343B38] mb-1"
              >
                Short Description <span className="font-normal text-[#777A73]">(optional)</span>
              </label>
              <input
                id="dep-desc-input"
                type="text"
                value={depDesc}
                onChange={(e) => setDepDesc(e.target.value)}
                placeholder="e.g., Needed before configuring checkout webhooks"
                className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="dep-party-select"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Responsible Party
                </label>
                <select
                  id="dep-party-select"
                  value={depParty}
                  onChange={(e) => setDepParty(e.target.value as DependencyParty)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                >
                  <option value="Client">Client</option>
                  <option value="Freelancer">Freelancer</option>
                  <option value="Third Party">Third Party</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="dep-status-select"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Status
                </label>
                <select
                  id="dep-status-select"
                  value={depStatus}
                  onChange={(e) => setDepStatus(e.target.value as DependencyStatus)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                >
                  <option value="Pending">Pending</option>
                  <option value="Received">Received</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="dep-due-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Due Date <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="dep-due-input"
                  type="date"
                  value={depDueDate}
                  onChange={(e) => setDepDueDate(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                />
              </div>
            </div>

            {depError && <p className="text-xs text-[#9B4E38]">{depError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save Dependency</span>
              </button>
            </div>
          </form>
        )}

        {/* Dependency List */}
        {state.dependencies.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-center text-xs text-[#777A73]">
            No dependencies logged yet. Add client assets, approvals, or third-party prerequisites
            needed before work starts.
          </div>
        ) : (
          <div className="space-y-2.5">
            {state.dependencies.map((d) => {
              const isEditing = editingDepId === d.id;
              const isConfirmDelete = confirmDeleteDepId === d.id;
              const formattedDue = formatDateLabel(d.dueDate);

              return (
                <div
                  key={d.id}
                  className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/30 p-4 space-y-2.5"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={editDepTitle}
                        onChange={(e) => setEditDepTitle(e.target.value)}
                        aria-label="Edit dependency title"
                        className="w-full rounded-lg border border-[#557665] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={editDepDesc}
                        onChange={(e) => setEditDepDesc(e.target.value)}
                        placeholder="Short description (optional)"
                        aria-label="Edit dependency description"
                        className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <select
                          value={editDepParty}
                          onChange={(e) => setEditDepParty(e.target.value as DependencyParty)}
                          aria-label="Edit responsible party"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:outline-none"
                        >
                          <option value="Client">Client</option>
                          <option value="Freelancer">Freelancer</option>
                          <option value="Third Party">Third Party</option>
                        </select>
                        <select
                          value={editDepStatus}
                          onChange={(e) => setEditDepStatus(e.target.value as DependencyStatus)}
                          aria-label="Edit dependency status"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:outline-none"
                        >
                          <option value="Pending">Pending</option>
                          <option value="Received">Received</option>
                          <option value="Completed">Completed</option>
                        </select>
                        <input
                          type="date"
                          value={editDepDueDate}
                          onChange={(e) => setEditDepDueDate(e.target.value)}
                          aria-label="Edit dependency due date"
                          className="rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:outline-none"
                        />
                      </div>
                      {editDepError && <p className="text-xs text-[#9B4E38]">{editDepError}</p>}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEditDep(d.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#557665] px-3 py-1 text-xs font-medium text-white hover:bg-[#466253]"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDepId(null)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-3 py-1 text-xs text-[#777A73]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-semibold text-[#343B38]">
                              {d.title}
                            </h3>
                            <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-1.5 py-0.5 text-[10px] font-medium text-[#777A73]">
                              {d.sourceLabel}
                            </span>
                            {formattedDue && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#777A73]">
                                <Calendar className="h-3 w-3" aria-hidden="true" />
                                <span>Due {formattedDue}</span>
                              </span>
                            )}
                          </div>
                          {d.description && (
                            <p className="text-xs text-[#777A73] leading-relaxed">
                              {d.description}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            value={d.responsibleParty}
                            onChange={(e) =>
                              handleDepPartyChange(d.id, e.target.value as DependencyParty)
                            }
                            aria-label={`Responsible party for ${d.title}`}
                            className="rounded-md border border-[#E5E2D9] bg-white px-2 py-1 text-xs font-medium text-[#343B38] focus:outline-none"
                          >
                            <option value="Client">Client</option>
                            <option value="Freelancer">Freelancer</option>
                            <option value="Third Party">Third Party</option>
                          </select>

                          <select
                            value={d.status}
                            onChange={(e) =>
                              handleDepStatusChange(d.id, e.target.value as DependencyStatus)
                            }
                            aria-label={`Status for ${d.title}`}
                            className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${DEP_STATUS_BADGE_CLASSES[d.status]}`}
                          >
                            <option value="Pending">Pending</option>
                            <option value="Received">Received</option>
                            <option value="Completed">Completed</option>
                          </select>
                        </div>
                      </div>

                      <div className="pt-1 flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E2D9]/80">
                        {isConfirmDelete ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-[#9B4E38]">
                              Delete dependency?
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteDep(d.id)}
                              className="rounded bg-[#9B4E38] px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDepId(null)}
                              className="rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs text-[#777A73]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditDep(d)}
                              className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                            >
                              <Edit3 className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDepId(d.id)}
                              className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#9B4E38] hover:bg-[#F9ECE8]"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
