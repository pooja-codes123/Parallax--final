import {
  Ban,
  Check,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { RequirementItem, ScopeAnalysis } from '../../types/parallax';
import { ScopeChangeRequest } from '../../utils/scopeChangeRequests';
import {
  getChangeRequestSuggestions,
  getConfirmedScopeSuggestions,
  InScopeItem,
  InScopeStatus,
  loadScopeRegister,
  OutOfScopeItem,
  ProjectScopeRegister,
  saveScopeRegister,
  ScopeRegisterSource,
  summarizeScopeRegister,
} from '../../utils/scopeRegister';

interface ScopeRegisterProps {
  analysis: ScopeAnalysis;
  changeRequests: ScopeChangeRequest[];
  onOutOfScopeChange?: (items: OutOfScopeItem[]) => void;
}

const SOURCE_BADGE_CLASSES: Record<ScopeRegisterSource, string> = {
  Manual: 'border-[#E5E2D9] bg-[#F7F5EF] text-[#777A73]',
  'Confirmed Requirement': 'border-[#B9D1C2] bg-[#E8EEE8] text-[#365445]',
  'Approved Change Request': 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
  'Rejected Change Request': 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
};

export function ScopeRegister({
  analysis,
  changeRequests,
  onOutOfScopeChange,
}: ScopeRegisterProps) {
  const [register, setRegister] = useState<ProjectScopeRegister>(() =>
    loadScopeRegister(analysis.id)
  );

  // Add forms
  const [showAddInForm, setShowAddInForm] = useState(false);
  const [inTitle, setInTitle] = useState('');
  const [inDesc, setInDesc] = useState('');
  const [inError, setInError] = useState<string | null>(null);

  const [showAddOutForm, setShowAddOutForm] = useState(false);
  const [outTitle, setOutTitle] = useState('');
  const [outExplanation, setOutExplanation] = useState('');
  const [outReason, setOutReason] = useState('');
  const [outError, setOutError] = useState<string | null>(null);

  // Edit state for In-Scope
  const [editingInId, setEditingInId] = useState<string | null>(null);
  const [editInTitle, setEditInTitle] = useState('');
  const [editInDesc, setEditInDesc] = useState('');
  const [editInStatus, setEditInStatus] = useState<InScopeStatus>('Included');
  const [editInError, setEditInError] = useState<string | null>(null);
  const [confirmDeleteInId, setConfirmDeleteInId] = useState<string | null>(null);

  // Edit state for Out-of-Scope
  const [editingOutId, setEditingOutId] = useState<string | null>(null);
  const [editOutTitle, setEditOutTitle] = useState('');
  const [editOutExplanation, setEditOutExplanation] = useState('');
  const [editOutReason, setEditOutReason] = useState('');
  const [editOutError, setEditOutError] = useState<string | null>(null);
  const [confirmDeleteOutId, setConfirmDeleteOutId] = useState<string | null>(null);

  // Optional manual suggestions toggle
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Reload isolated per-project register when project switches
  useEffect(() => {
    setRegister(loadScopeRegister(analysis.id));
    setShowAddInForm(false);
    setShowAddOutForm(false);
    setEditingInId(null);
    setEditingOutId(null);
    setConfirmDeleteInId(null);
    setConfirmDeleteOutId(null);
    setInError(null);
    setOutError(null);
    setEditInError(null);
    setEditOutError(null);
  }, [analysis.id]);

  const updateAndPersist = (
    updater: (prev: ProjectScopeRegister) => ProjectScopeRegister
  ) => {
    setRegister((prev) => {
      const next = updater(prev);
      saveScopeRegister(analysis.id, next);
      return next;
    });
  };

  useEffect(() => {
    onOutOfScopeChange?.(register.outOfScope);
  }, [register.outOfScope, onOutOfScopeChange]);

  const summary = useMemo(() => summarizeScopeRegister(register), [register]);

  const confirmedSuggestions = useMemo(
    () => getConfirmedScopeSuggestions(analysis, register.inScope),
    [analysis, register.inScope]
  );

  const changeSuggestions = useMemo(
    () => getChangeRequestSuggestions(changeRequests, register),
    [changeRequests, register]
  );

  const totalSuggestionsCount =
    confirmedSuggestions.length +
    changeSuggestions.approvedForInScope.length +
    changeSuggestions.rejectedForOutOfScope.length;

  // --- In-Scope Handlers ---
  const handleAddInSubmit = (e: FormEvent) => {
    e.preventDefault();
    setInError(null);
    const trimmed = inTitle.trim();
    if (trimmed.length < 3) {
      setInError('Please enter a requirement or task title (at least 3 characters).');
      return;
    }
    const now = new Date().toISOString();
    const newItem: InScopeItem = {
      id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId: analysis.id,
      title: trimmed,
      description: inDesc.trim() || undefined,
      status: 'Included',
      sourceLabel: 'Manual',
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      inScope: [newItem, ...prev.inScope],
    }));
    setInTitle('');
    setInDesc('');
    setShowAddInForm(false);
  };

  const handleToggleInCompleted = (id: string) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      inScope: prev.inScope.map((item) =>
        item.id === id
          ? {
              ...item,
              status: item.status === 'Completed' ? 'Included' : 'Completed',
              updatedAt: now,
            }
          : item
      ),
    }));
  };

  const startEditIn = (item: InScopeItem) => {
    setEditingInId(item.id);
    setEditInTitle(item.title);
    setEditInDesc(item.description || '');
    setEditInStatus(item.status);
    setEditInError(null);
    setConfirmDeleteInId(null);
  };

  const saveEditIn = (id: string) => {
    setEditInError(null);
    const trimmed = editInTitle.trim();
    if (trimmed.length < 3) {
      setEditInError('Title must be at least 3 characters.');
      return;
    }
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      inScope: prev.inScope.map((item) =>
        item.id === id
          ? {
              ...item,
              title: trimmed,
              description: editInDesc.trim() || undefined,
              status: editInStatus,
              updatedAt: now,
            }
          : item
      ),
    }));
    setEditingInId(null);
  };

  const deleteIn = (id: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      inScope: prev.inScope.filter((item) => item.id !== id),
    }));
    setConfirmDeleteInId(null);
    if (editingInId === id) setEditingInId(null);
  };

  // --- Out-of-Scope Handlers ---
  const handleAddOutSubmit = (e: FormEvent) => {
    e.preventDefault();
    setOutError(null);
    const trimmed = outTitle.trim();
    if (trimmed.length < 3) {
      setOutError('Please enter an excluded requirement or task title (at least 3 characters).');
      return;
    }
    const now = new Date().toISOString();
    const newItem: OutOfScopeItem = {
      id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId: analysis.id,
      title: trimmed,
      explanation: outExplanation.trim() || undefined,
      reason: outReason.trim() || undefined,
      sourceLabel: 'Manual',
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      outOfScope: [newItem, ...prev.outOfScope],
    }));
    setOutTitle('');
    setOutExplanation('');
    setOutReason('');
    setShowAddOutForm(false);
  };

  const startEditOut = (item: OutOfScopeItem) => {
    setEditingOutId(item.id);
    setEditOutTitle(item.title);
    setEditOutExplanation(item.explanation || '');
    setEditOutReason(item.reason || '');
    setEditOutError(null);
    setConfirmDeleteOutId(null);
  };

  const saveEditOut = (id: string) => {
    setEditOutError(null);
    const trimmed = editOutTitle.trim();
    if (trimmed.length < 3) {
      setEditOutError('Title must be at least 3 characters.');
      return;
    }
    const now = new Date().toISOString();
    updateAndPersist((prev) => ({
      ...prev,
      outOfScope: prev.outOfScope.map((item) =>
        item.id === id
          ? {
              ...item,
              title: trimmed,
              explanation: editOutExplanation.trim() || undefined,
              reason: editOutReason.trim() || undefined,
              updatedAt: now,
            }
          : item
      ),
    }));
    setEditingOutId(null);
  };

  const deleteOut = (id: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      outOfScope: prev.outOfScope.filter((item) => item.id !== id),
    }));
    setConfirmDeleteOutId(null);
    if (editingOutId === id) setEditingOutId(null);
  };

  // --- Explicit Manual Suggestion Additions ---
  const addConfirmedSuggestion = (req: RequirementItem) => {
    const now = new Date().toISOString();
    const newItem: InScopeItem = {
      id: `in-req-${req.id}-${Date.now()}`,
      analysisId: analysis.id,
      title: req.name,
      description: req.evidence ? `Verified evidence: "${req.evidence}"` : req.explanation,
      status: 'Included',
      sourceLabel: 'Confirmed Requirement',
      sourceRefId: `req:${req.id}`,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      inScope: [newItem, ...prev.inScope],
    }));
  };

  const addApprovedChangeSuggestion = (cr: ScopeChangeRequest) => {
    const now = new Date().toISOString();
    const newItem: InScopeItem = {
      id: `in-scr-${cr.id}-${Date.now()}`,
      analysisId: analysis.id,
      title: cr.title,
      description: cr.description || undefined,
      status: 'Included',
      sourceLabel: 'Approved Change Request',
      sourceRefId: `scr:${cr.id}`,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      inScope: [newItem, ...prev.inScope],
    }));
  };

  const addRejectedChangeSuggestion = (cr: ScopeChangeRequest) => {
    const now = new Date().toISOString();
    const newItem: OutOfScopeItem = {
      id: `out-scr-${cr.id}-${Date.now()}`,
      analysisId: analysis.id,
      title: cr.title,
      explanation: cr.description || undefined,
      reason: cr.reason || 'Rejected scope change request excluded from agreed scope.',
      sourceLabel: 'Rejected Change Request',
      sourceRefId: `scr:${cr.id}`,
      createdAt: now,
      updatedAt: now,
    };
    updateAndPersist((prev) => ({
      ...prev,
      outOfScope: [newItem, ...prev.outOfScope],
    }));
  };

  const isInteractiveDemo = analysis.id === 'interactive-demo-sample';

  return (
    <section
      aria-label="In-Scope and Out-of-Scope Register"
      className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-[#343B38]">
            08. In-Scope &amp; Out-of-Scope Register
          </h2>
          <p className="text-xs text-[#777A73] mt-0.5 leading-relaxed">
            Explicitly document what is included and what is excluded from agreed project
            boundaries for <span className="font-medium text-[#343B38]">{analysis.title}</span>.
          </p>
        </div>

        {totalSuggestionsCount > 0 && (
          <button
            type="button"
            onClick={() => setShowSuggestions((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9D1C2] bg-[#E8EEE8]/70 px-3 py-1.5 text-xs font-medium text-[#365445] hover:bg-[#DCE8DF] transition-colors self-start whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {showSuggestions
                ? 'Hide Verified Suggestions'
                : `Review Suggestions (${totalSuggestionsCount})`}
            </span>
          </button>
        )}
      </div>

      {/* Control & Isolation Notice */}
      <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/70 px-3.5 py-2.5 text-xs text-[#777A73] leading-relaxed">
        <span className="font-semibold text-[#343B38]">Manual Boundary Control:</span> Items are
        never added automatically from unclear, missing, or unverified assumptions.{' '}
        {isInteractiveDemo
          ? 'Demo register entries stay in memory during this walkthrough.'
          : 'Entries save per project in this browser only and do not automatically sync across devices.'}
      </div>

      {/* Optional Manual Suggestions Panel */}
      {showSuggestions && totalSuggestionsCount > 0 && (
        <div className="rounded-lg border border-[#B9D1C2] bg-[#F7F5EF]/50 p-4 space-y-3 text-xs">
          <p className="font-semibold text-[#343B38]">
            Optional Suggestions (requires your manual click to add — never auto-imports or alters
            source records)
          </p>

          {confirmedSuggestions.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-medium text-[#365445]">
                Verified Confirmed Requirements (add to In-Scope):
              </p>
              <div className="flex flex-wrap gap-2">
                {confirmedSuggestions.map((req) => (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => addConfirmedSuggestion(req)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#B9D1C2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#DCE8DF]"
                  >
                    <Plus className="h-3 w-3 text-[#557665]" aria-hidden="true" />
                    <span>{req.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {changeSuggestions.approvedForInScope.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-medium text-[#365445]">
                Approved Change Requests (add to In-Scope):
              </p>
              <div className="flex flex-wrap gap-2">
                {changeSuggestions.approvedForInScope.map((cr) => (
                  <button
                    key={cr.id}
                    type="button"
                    onClick={() => addApprovedChangeSuggestion(cr)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#B9D1C2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#DCE8DF]"
                  >
                    <Plus className="h-3 w-3 text-[#557665]" aria-hidden="true" />
                    <span>{cr.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {changeSuggestions.rejectedForOutOfScope.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-medium text-[#9B4E38]">
                Rejected Change Requests (record as Out-of-Scope):
              </p>
              <div className="flex flex-wrap gap-2">
                {changeSuggestions.rejectedForOutOfScope.map((cr) => (
                  <button
                    key={cr.id}
                    type="button"
                    onClick={() => addRejectedChangeSuggestion(cr)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E6C3B8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#F9ECE8]"
                  >
                    <Plus className="h-3 w-3 text-[#9B4E38]" aria-hidden="true" />
                    <span>{cr.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Scope Summary Bar */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#777A73]">Total In-Scope</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#343B38]">
            {summary.totalInScope}
          </p>
        </div>
        <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#365445]">Completed In-Scope</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#365445]">
            {summary.completedInScope}
          </p>
        </div>
        <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#8C5A2B]">Remaining In-Scope</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#8C5A2B]">
            {summary.remainingInScope}
          </p>
        </div>
        <div className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#9B4E38]">Total Out-of-Scope</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#9B4E38]">
            {summary.totalOutOfScope}
          </p>
        </div>
      </div>

      {/* Side-by-Side In-Scope & Out-of-Scope Columns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* A. IN-SCOPE COLUMN */}
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/25 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#557665]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#343B38]">
                In-Scope Items ({summary.totalInScope})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddInForm((v) => !v);
                setInError(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#557665] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#466253] transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showAddInForm ? 'Close' : 'Add In-Scope'}</span>
            </button>
          </div>

          {showAddInForm && (
            <form
              onSubmit={handleAddInSubmit}
              className="rounded-lg border border-[#B9D1C2] bg-white p-3.5 space-y-2.5"
            >
              <div>
                <label
                  htmlFor="in-scope-title-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Requirement or Task Title <span className="text-[#9B4E38]">*</span>
                </label>
                <input
                  id="in-scope-title-input"
                  type="text"
                  value={inTitle}
                  onChange={(e) => {
                    setInTitle(e.target.value);
                    if (inError) setInError(null);
                  }}
                  placeholder="e.g., Responsive product catalog & cart page"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-1.5 text-sm text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="in-scope-desc-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Short Description <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="in-scope-desc-input"
                  type="text"
                  value={inDesc}
                  onChange={(e) => setInDesc(e.target.value)}
                  placeholder="e.g., Up to 25 products with category filtering"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                />
              </div>
              {inError && <p className="text-xs text-[#9B4E38]">{inError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddInForm(false);
                    setInError(null);
                  }}
                  className="rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#557665] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#466253]"
                >
                  Add Item
                </button>
              </div>
            </form>
          )}

          {register.inScope.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-white p-4 text-center text-xs text-[#777A73]">
              No In-Scope items added yet. Add agreed deliverables manually or import verified
              suggestions above.
            </div>
          ) : (
            <div className="space-y-2.5">
              {register.inScope.map((item) => {
                const isEditing = editingInId === item.id;
                const isConfirmDelete = confirmDeleteInId === item.id;
                const isCompleted = item.status === 'Completed';

                return (
                  <div
                    key={item.id}
                    className="rounded-lg border border-[#E5E2D9] bg-white p-3.5 space-y-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={editInTitle}
                          onChange={(e) => setEditInTitle(e.target.value)}
                          aria-label="Edit In-Scope title"
                          className="w-full rounded-lg border border-[#557665] bg-white px-2.5 py-1.5 text-sm text-[#343B38] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editInDesc}
                          onChange={(e) => setEditInDesc(e.target.value)}
                          aria-label="Edit In-Scope description"
                          placeholder="Short description (optional)"
                          className="w-full rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <select
                            value={editInStatus}
                            onChange={(e) => setEditInStatus(e.target.value as InScopeStatus)}
                            aria-label="Edit In-Scope status"
                            className="rounded-md border border-[#E5E2D9] bg-[#F7F5EF] px-2 py-1 text-xs font-medium text-[#343B38] focus:outline-none"
                          >
                            <option value="Included">Included</option>
                            <option value="Completed">Completed</option>
                          </select>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveEditIn(item.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#557665] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#466253]"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>Save</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingInId(null)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                              <span>Cancel</span>
                            </button>
                          </div>
                        </div>
                        {editInError && <p className="text-xs text-[#9B4E38]">{editInError}</p>}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleToggleInCompleted(item.id)}
                              className="mt-0.5 text-[#557665] shrink-0"
                              aria-label={
                                isCompleted
                                  ? `Mark ${item.title} as Included`
                                  : `Mark ${item.title} as Completed`
                              }
                            >
                              {isCompleted ? (
                                <CheckSquare className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Square className="h-4 w-4 text-[#777A73]" aria-hidden="true" />
                              )}
                            </button>
                            <div className="min-w-0 space-y-1">
                              <p
                                className={`text-sm font-semibold leading-snug ${
                                  isCompleted
                                    ? 'line-through text-[#777A73]'
                                    : 'text-[#343B38]'
                                }`}
                              >
                                {item.title}
                              </p>
                              {item.description && (
                                <p className="text-xs text-[#777A73] leading-relaxed">
                                  {item.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <span
                            className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                              isCompleted
                                ? 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]'
                                : 'border-[#E5E2D9] bg-[#F7F5EF] text-[#343B38]'
                            }`}
                          >
                            {isCompleted && (
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{item.status}</span>
                          </span>
                        </div>

                        <div className="pt-1.5 border-t border-[#E5E2D9]/80 flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${SOURCE_BADGE_CLASSES[item.sourceLabel]}`}
                          >
                            {item.sourceLabel}
                          </span>

                          {isConfirmDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => deleteIn(item.id)}
                                className="rounded bg-[#9B4E38] px-2 py-0.5 text-[11px] font-medium text-white"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInId(null)}
                                className="rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] text-[#777A73]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEditIn(item)}
                                className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                              >
                                <Edit3 className="h-3 w-3" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInId(item.id)}
                                className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] font-medium text-[#9B4E38] hover:bg-[#F9ECE8]"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* B. OUT-OF-SCOPE COLUMN */}
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/25 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ban className="h-4 w-4 text-[#9B4E38]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#343B38]">
                Out-of-Scope Items ({summary.totalOutOfScope})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddOutForm((v) => !v);
                setOutError(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#F9ECE8] transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 text-[#9B4E38]" aria-hidden="true" />
              <span>{showAddOutForm ? 'Close' : 'Add Out-of-Scope'}</span>
            </button>
          </div>

          {showAddOutForm && (
            <form
              onSubmit={handleAddOutSubmit}
              className="rounded-lg border border-[#E6C3B8] bg-white p-3.5 space-y-2.5"
            >
              <div>
                <label
                  htmlFor="out-scope-title-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Excluded Requirement or Task Title <span className="text-[#9B4E38]">*</span>
                </label>
                <input
                  id="out-scope-title-input"
                  type="text"
                  value={outTitle}
                  onChange={(e) => {
                    setOutTitle(e.target.value);
                    if (outError) setOutError(null);
                  }}
                  placeholder="e.g., Native iOS / Android mobile app"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-1.5 text-sm text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="out-scope-expl-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Short Explanation <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="out-scope-expl-input"
                  type="text"
                  value={outExplanation}
                  onChange={(e) => setOutExplanation(e.target.value)}
                  placeholder="e.g., Phase 1 covers responsive web browser access only"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="out-scope-reason-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Reason for Exclusion <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="out-scope-reason-input"
                  type="text"
                  value={outReason}
                  onChange={(e) => setOutReason(e.target.value)}
                  placeholder="e.g., Deferred to Phase 2 due to 4-week launch timeline"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/40 px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
                />
              </div>
              {outError && <p className="text-xs text-[#9B4E38]">{outError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddOutForm(false);
                    setOutError(null);
                  }}
                  className="rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#9B4E38] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  Add Exclusion
                </button>
              </div>
            </form>
          )}

          {register.outOfScope.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-white p-4 text-center text-xs text-[#777A73]">
              No Out-of-Scope exclusions recorded yet. Log excluded work clearly to prevent scope
              creep.
            </div>
          ) : (
            <div className="space-y-2.5">
              {register.outOfScope.map((item) => {
                const isEditing = editingOutId === item.id;
                const isConfirmDelete = confirmDeleteOutId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-lg border border-[#E5E2D9] bg-white p-3.5 space-y-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={editOutTitle}
                          onChange={(e) => setEditOutTitle(e.target.value)}
                          aria-label="Edit Out-of-Scope title"
                          className="w-full rounded-lg border border-[#557665] bg-white px-2.5 py-1.5 text-sm text-[#343B38] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editOutExplanation}
                          onChange={(e) => setEditOutExplanation(e.target.value)}
                          aria-label="Edit Out-of-Scope explanation"
                          placeholder="Short explanation (optional)"
                          className="w-full rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editOutReason}
                          onChange={(e) => setEditOutReason(e.target.value)}
                          aria-label="Edit Out-of-Scope exclusion reason"
                          placeholder="Reason for exclusion (optional)"
                          className="w-full rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                        {editOutError && <p className="text-xs text-[#9B4E38]">{editOutError}</p>}
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => saveEditOut(item.id)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#557665] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#466253]"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingOutId(null)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-semibold text-[#343B38] leading-snug">
                              {item.title}
                            </p>
                            {item.explanation && (
                              <p className="text-xs text-[#777A73] leading-relaxed">
                                {item.explanation}
                              </p>
                            )}
                            {item.reason && (
                              <p className="text-xs text-[#9B4E38] leading-relaxed">
                                <span className="font-medium">Exclusion reason: </span>
                                {item.reason}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 inline-flex items-center rounded-md border border-[#E6C3B8] bg-[#F9ECE8] px-2 py-0.5 text-[11px] font-medium text-[#9B4E38]">
                            Excluded
                          </span>
                        </div>

                        <div className="pt-1.5 border-t border-[#E5E2D9]/80 flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${SOURCE_BADGE_CLASSES[item.sourceLabel]}`}
                          >
                            {item.sourceLabel}
                          </span>

                          {isConfirmDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => deleteOut(item.id)}
                                className="rounded bg-[#9B4E38] px-2 py-0.5 text-[11px] font-medium text-white"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOutId(null)}
                                className="rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] text-[#777A73]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEditOut(item)}
                                className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                              >
                                <Edit3 className="h-3 w-3" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOutId(item.id)}
                                className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2 py-0.5 text-[11px] font-medium text-[#9B4E38] hover:bg-[#F9ECE8]"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
