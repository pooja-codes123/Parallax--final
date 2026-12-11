import { Check, Edit3, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  loadScopeChangeRequests,
  saveScopeChangeRequests,
  ScopeChangeRequest,
  ScopeChangeStatus,
  summarizeScopeChangeRequests,
} from '../../utils/scopeChangeRequests';

interface ScopeChangeTrackerProps {
  analysisId: string;
  projectTitle: string;
  onRequestsChange?: (items: ScopeChangeRequest[]) => void;
}

const STATUS_BADGE_CLASSES: Record<ScopeChangeStatus, string> = {
  Pending: 'border-[#E4CEB4] bg-[#F7EFE4] text-[#8C5A2B]',
  Approved: 'border-[#B9D1C2] bg-[#DCE8DF] text-[#365445]',
  Rejected: 'border-[#E6C3B8] bg-[#F9ECE8] text-[#9B4E38]',
};

type StatusFilter = 'All' | ScopeChangeStatus;

function formatDisplayDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function ScopeChangeTracker({
  analysisId,
  projectTitle,
  onRequestsChange,
}: ScopeChangeTrackerProps) {
  const [requests, setRequests] = useState<ScopeChangeRequest[]>(() =>
    loadScopeChangeRequests(analysisId)
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  const [impact, setImpact] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editImpact, setEditImpact] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Reload isolated records whenever the user switches projects
  useEffect(() => {
    const loaded = loadScopeChangeRequests(analysisId);
    setRequests(loaded);
    onRequestsChange?.(loaded);
    setStatusFilter('All');
    setShowAddForm(false);
    setEditingId(null);
    setConfirmDeleteId(null);
    setFormError(null);
    setEditError(null);
  }, [analysisId, onRequestsChange]);

  const updateAndPersist = (
    updater: (prev: ScopeChangeRequest[]) => ScopeChangeRequest[]
  ) => {
    setRequests((prev) => {
      const next = updater(prev);
      saveScopeChangeRequests(analysisId, next);
      onRequestsChange?.(next);
      return next;
    });
  };

  const summary = useMemo(() => summarizeScopeChangeRequests(requests), [requests]);

  const filteredRequests = useMemo(
    () =>
      statusFilter === 'All'
        ? requests
        : requests.filter((item) => item.status === statusFilter),
    [requests, statusFilter]
  );

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (trimmedTitle.length < 3) {
      setFormError('Please enter a change request title (at least 3 characters).');
      return;
    }
    if (trimmedDescription.length < 5) {
      setFormError('Please provide a short description of the requested change.');
      return;
    }

    const now = new Date().toISOString();
    const newItem: ScopeChangeRequest = {
      id: `scr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      analysisId,
      title: trimmedTitle,
      description: trimmedDescription,
      reason: reason.trim() || undefined,
      impact: impact.trim() || undefined,
      status: 'Pending',
      createdAt: now,
      updatedAt: now,
    };

    updateAndPersist((prev) => [newItem, ...prev]);
    setTitle('');
    setDescription('');
    setReason('');
    setImpact('');
    setShowAddForm(false);
  };

  const handleStatusChange = (id: string, nextStatus: ScopeChangeStatus) => {
    const now = new Date().toISOString();
    updateAndPersist((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: nextStatus, updatedAt: now } : item
      )
    );
  };

  const startEditing = (item: ScopeChangeRequest) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditReason(item.reason || '');
    setEditImpact(item.impact || '');
    setEditError(null);
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = (id: string) => {
    setEditError(null);
    const trimmedTitle = editTitle.trim();
    const trimmedDescription = editDescription.trim();

    if (trimmedTitle.length < 3) {
      setEditError('Title must be at least 3 characters.');
      return;
    }
    if (trimmedDescription.length < 5) {
      setEditError('Please include a short description.');
      return;
    }

    const now = new Date().toISOString();
    updateAndPersist((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              title: trimmedTitle,
              description: trimmedDescription,
              reason: editReason.trim() || undefined,
              impact: editImpact.trim() || undefined,
              updatedAt: now,
            }
          : item
      )
    );
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    updateAndPersist((prev) => prev.filter((item) => item.id !== id));
    setConfirmDeleteId(null);
    if (editingId === id) {
      setEditingId(null);
    }
  };

  const isInteractiveDemo = analysisId === 'interactive-demo-sample';

  return (
    <section
      aria-label="Scope Change Request Tracker"
      className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-[#343B38]">
            07. Scope Change Request Tracker
          </h2>
          <p className="text-xs text-[#777A73] mt-0.5 leading-relaxed">
            Log post-scope client requests for{' '}
            <span className="font-medium text-[#343B38]">{projectTitle}</span> separately from
            original confirmed scope.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddForm((prev) => !prev);
            setFormError(null);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[38px] whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{showAddForm ? 'Close Form' : 'Add Change Request'}</span>
        </button>
      </div>

      {/* Original Scope Isolation & Local Storage Notice */}
      <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#343B38]">
        <ShieldAlert className="h-4 w-4 text-[#557665] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed text-[#777A73]">
          <span className="font-semibold text-[#343B38]">Original Scope Protected:</span>{' '}
          Change requests (even when marked Approved) stay strictly separate and never modify your
          original Confirmed Requirements or Project Brief automatically.{' '}
          {isInteractiveDemo
            ? 'Demo change requests stay in memory only during this walkthrough.'
            : 'Records are saved per project in this browser only and do not sync across devices.'}
        </p>
      </div>

      {/* Compact Summary Counts */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#777A73]">Total Requests</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#343B38]">
            {summary.total}
          </p>
        </div>
        <div className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#8C5A2B]">Pending</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#8C5A2B]">
            {summary.pending}
          </p>
        </div>
        <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#365445]">Approved</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#365445]">
            {summary.approved}
          </p>
        </div>
        <div className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8]/45 px-3 py-2.5">
          <p className="text-[11px] font-medium text-[#9B4E38]">Rejected</p>
          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#9B4E38]">
            {summary.rejected}
          </p>
        </div>
      </div>

      {/* Add New Change Request Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-lg border border-[#B9D1C2] bg-[#F7F5EF]/40 p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#343B38]">
              New Scope Change Request
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
              }}
              className="text-xs text-[#777A73] hover:text-[#343B38]"
            >
              Cancel
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="scr-title-input"
                className="block text-xs font-medium text-[#343B38] mb-1"
              >
                Change Request Title <span className="text-[#9B4E38]">*</span>
              </label>
              <input
                id="scr-title-input"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="e.g., Add multi-currency checkout support"
                className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-sm text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="scr-desc-input"
                className="block text-xs font-medium text-[#343B38] mb-1"
              >
                Short Description <span className="text-[#9B4E38]">*</span>
              </label>
              <textarea
                id="scr-desc-input"
                rows={2}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Describe what the client requested beyond the original scope..."
                className="w-full rounded-lg border border-[#E5E2D9] bg-white p-2.5 text-sm text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="scr-reason-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Reason for Change <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="scr-reason-input"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Client expanding launch to UK & EU"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="scr-impact-input"
                  className="block text-xs font-medium text-[#343B38] mb-1"
                >
                  Impact / Additional Work{' '}
                  <span className="font-normal text-[#777A73]">(optional)</span>
                </label>
                <input
                  id="scr-impact-input"
                  type="text"
                  value={impact}
                  onChange={(e) => setImpact(e.target.value)}
                  placeholder="e.g., +4 days for currency switcher & tax rules"
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs text-[#343B38] placeholder:text-[#777A73]/70 focus:border-[#557665] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {formError && <p className="text-xs text-[#9B4E38]">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253] transition-colors min-h-[36px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Change Request</span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      {requests.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', 'Pending', 'Approved', 'Rejected'] as const).map((tab) => {
            const count =
              tab === 'All'
                ? summary.total
                : tab === 'Pending'
                  ? summary.pending
                  : tab === 'Approved'
                    ? summary.approved
                    : summary.rejected;
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[32px] ${
                  active
                    ? 'bg-[#557665] text-white'
                    : 'border border-[#E5E2D9] bg-[#F7F5EF]/60 text-[#777A73] hover:text-[#343B38]'
                }`}
              >
                <span>{tab}</span>
                <span className="font-mono tabular-nums opacity-85">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* List of Recorded Change Requests */}
      {requests.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-center text-xs text-[#777A73]">
          No additional change requests logged for this project yet. Use{' '}
          <strong className="text-[#343B38]">Add Change Request</strong> when a client asks for
          features outside the original scope.
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 p-4 text-center text-xs text-[#777A73]">
          No change requests match the <strong className="text-[#343B38]">{statusFilter}</strong>{' '}
          filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((item) => {
            const isEditing = editingId === item.id;
            const isConfirmingDelete = confirmDeleteId === item.id;

            return (
              <div
                key={item.id}
                className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/30 p-4 space-y-3"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor={`scr-edit-title-${item.id}`}
                        className="block text-xs font-medium text-[#343B38] mb-1"
                      >
                        Change Request Title
                      </label>
                      <input
                        id={`scr-edit-title-${item.id}`}
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded-lg border border-[#557665] bg-white px-3 py-1.5 text-sm text-[#343B38] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`scr-edit-desc-${item.id}`}
                        className="block text-xs font-medium text-[#343B38] mb-1"
                      >
                        Short Description
                      </label>
                      <textarea
                        id={`scr-edit-desc-${item.id}`}
                        rows={2}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full rounded-lg border border-[#557665] bg-white p-2.5 text-sm text-[#343B38] focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`scr-edit-reason-${item.id}`}
                          className="block text-xs font-medium text-[#343B38] mb-1"
                        >
                          Reason (optional)
                        </label>
                        <input
                          id={`scr-edit-reason-${item.id}`}
                          type="text"
                          value={editReason}
                          onChange={(e) => setEditReason(e.target.value)}
                          className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`scr-edit-impact-${item.id}`}
                          className="block text-xs font-medium text-[#343B38] mb-1"
                        >
                          Impact / Additional Work (optional)
                        </label>
                        <input
                          id={`scr-edit-impact-${item.id}`}
                          type="text"
                          value={editImpact}
                          onChange={(e) => setEditImpact(e.target.value)}
                          className="w-full rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                        />
                      </div>
                    </div>
                    {editError && <p className="text-xs text-[#9B4E38]">{editError}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#557665] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#466253]"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Save Changes</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2D9] bg-white px-3 py-1.5 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-[#343B38]">
                            {item.title}
                          </h3>
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASSES[item.status]}`}
                          >
                            {item.status}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#777A73]">
                            Added {formatDisplayDate(item.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#343B38] leading-relaxed">
                          {item.description}
                        </p>
                      </div>

                      {/* Manual Status Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <label htmlFor={`scr-status-${item.id}`} className="sr-only">
                          Status for {item.title}
                        </label>
                        <select
                          id={`scr-status-${item.id}`}
                          value={item.status}
                          onChange={(e) =>
                            handleStatusChange(item.id, e.target.value as ScopeChangeStatus)
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium focus:outline-none ${STATUS_BADGE_CLASSES[item.status]}`}
                        >
                          <option value="Pending">Pending</option>
                          <option value="Approved">Approved</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                      </div>
                    </div>

                    {(item.reason || item.impact) && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-md border border-[#E5E2D9] bg-white px-3 py-2 text-xs">
                        {item.reason && (
                          <div>
                            <span className="font-semibold text-[#343B38]">Reason: </span>
                            <span className="text-[#777A73]">{item.reason}</span>
                          </div>
                        )}
                        {item.impact && (
                          <div>
                            <span className="font-semibold text-[#343B38]">Impact: </span>
                            <span className="text-[#777A73]">{item.impact}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Item Actions */}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2D9]/80">
                      <span className="text-[11px] text-[#777A73]">
                        Tracked separately from confirmed brief deliverables
                      </span>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[#9B4E38]">
                            Delete this request?
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="rounded-md bg-[#9B4E38] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#777A73] hover:text-[#343B38]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEditing(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                          >
                            <Edit3 className="h-3 w-3" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#9B4E38] hover:bg-[#F9ECE8]"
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
    </section>
  );
}
