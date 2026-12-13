import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  GitCompare,
  History,
  MinusCircle,
  PlusCircle,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ScopeAnalysis } from '../../types/parallax';
import {
  BriefVersionRecord,
  buildSnapshotFromAnalysis,
  compareBriefSnapshots,
  deleteBriefVersion,
  hasUnsavedBriefChanges,
  loadBriefVersions,
  MAX_VERSION_NOTE_LENGTH,
  restoreBriefSnapshotToAnalysis,
  saveBriefVersion,
} from '../../utils/briefVersionHistory';

interface BriefVersionHistoryProps {
  analysis: ScopeAnalysis;
  onRestoreVersion: (restoredAnalysis: ScopeAnalysis, restoredLabel: string) => void;
  onVersionsChange?: (versions: BriefVersionRecord[], hasUnsavedChanges: boolean) => void;
}

function formatTimestamp(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function BriefVersionHistory({
  analysis,
  onRestoreVersion,
  onVersionsChange,
}: BriefVersionHistoryProps) {
  const isInteractiveDemo = analysis.id === 'interactive-demo-sample';

  const [versions, setVersions] = useState<BriefVersionRecord[]>(() =>
    loadBriefVersions(analysis.id)
  );
  const [noteInput, setNoteInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('current');

  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [backupBeforeRestore, setBackupBeforeRestore] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadBriefVersions(analysis.id);
    setVersions(loaded);
    setNoteInput('');
    setStatusNotice(null);
    setErrorMsg(null);
    setPreviewVersionId(null);
    setShowCompare(false);
    setCompareLeftId(loaded[0]?.id || '');
    setCompareRightId('current');
    setConfirmRestoreId(null);
    setConfirmDeleteId(null);
  }, [analysis.id]);

  const unsavedChanges = useMemo(
    () => hasUnsavedBriefChanges(analysis, versions),
    [analysis, versions]
  );

  useEffect(() => {
    onVersionsChange?.(versions, unsavedChanges);
  }, [versions, unsavedChanges, onVersionsChange]);

  useEffect(() => {
    if (versions.length > 0 && !versions.some((v) => v.id === compareLeftId)) {
      setCompareLeftId(versions.length >= 2 ? versions[1].id : versions[0].id);
    }
    if (
      compareRightId !== 'current' &&
      !versions.some((v) => v.id === compareRightId)
    ) {
      setCompareRightId('current');
    }
  }, [versions, compareLeftId, compareRightId]);

  const handleSaveVersion = (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const result = saveBriefVersion(
        analysis,
        noteInput,
        undefined,
        isInteractiveDemo ? versions : undefined
      );
      setVersions(result.versions);
      if (result.status === 'created') {
        setNoteInput('');
        setStatusNotice(`Saved ${result.version.label} to browser version history.`);
      } else if (result.status === 'duplicate') {
        setStatusNotice(result.message);
      } else {
        setErrorMsg(result.message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const previewVersion = useMemo(
    () => versions.find((v) => v.id === previewVersionId) || null,
    [versions, previewVersionId]
  );

  const restoreTargetVersion = useMemo(
    () => versions.find((v) => v.id === confirmRestoreId) || null,
    [versions, confirmRestoreId]
  );

  const comparison = useMemo(() => {
    if (!showCompare || !compareLeftId) return null;
    const leftVer = versions.find((v) => v.id === compareLeftId);
    if (!leftVer) return null;

    if (compareRightId === 'current') {
      return compareBriefSnapshots(
        leftVer.snapshot,
        buildSnapshotFromAnalysis(analysis),
        leftVer.label,
        'Current Working Brief'
      );
    }

    const rightVer = versions.find((v) => v.id === compareRightId);
    if (!rightVer) return null;

    return compareBriefSnapshots(
      leftVer.snapshot,
      rightVer.snapshot,
      leftVer.label,
      rightVer.label
    );
  }, [showCompare, compareLeftId, compareRightId, versions, analysis]);

  const handleOpenCompare = (versionId: string) => {
    setCompareLeftId(versionId);
    const newerNeighbor = versions.find((v) => v.id !== versionId && v.versionNumber > (versions.find((x) => x.id === versionId)?.versionNumber || 0));
    setCompareRightId(newerNeighbor ? newerNeighbor.id : 'current');
    setShowCompare(true);
  };

  const handleConfirmRestore = () => {
    if (!restoreTargetVersion) return;
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      let latestVersions = versions;
      if (backupBeforeRestore && unsavedChanges) {
        const backupRes = saveBriefVersion(
          analysis,
          'Auto-backup before restore',
          undefined,
          isInteractiveDemo ? versions : undefined
        );
        latestVersions = backupRes.versions;
        setVersions(latestVersions);
        if (backupRes.status === 'storage_error') {
          setErrorMsg(backupRes.message);
          return;
        }
      }

      const restoredAnalysis = restoreBriefSnapshotToAnalysis(analysis, restoreTargetVersion);
      onRestoreVersion(restoredAnalysis, restoreTargetVersion.label);
      setConfirmRestoreId(null);
      setPreviewVersionId(null);
      setStatusNotice(`Restored brief to ${restoreTargetVersion.label}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to restore selected brief version.'
      );
    }
  };

  const handleDeleteVersion = (versionId: string) => {
    setErrorMsg(null);
    const res = deleteBriefVersion(
      analysis.id,
      versionId,
      undefined,
      isInteractiveDemo ? versions : undefined
    );
    setVersions(res.versions);
    setConfirmDeleteId(null);
    if (previewVersionId === versionId) setPreviewVersionId(null);
    if (confirmRestoreId === versionId) setConfirmRestoreId(null);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setStatusNotice('Removed saved version snapshot.');
    }
  };

  return (
    <section
      aria-label="Brief Version History"
      className="rounded-xl border border-[#E5E2D9] bg-white p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <History className="h-4 w-4 text-[#557665]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-[#343B38]">
              12. Smart Brief Version History
            </h2>
            <span className="rounded border border-[#E5E2D9] bg-[#F7F5EF] px-2 py-0.5 font-mono text-[11px] font-medium text-[#343B38]">
              {versions.length} Saved {versions.length === 1 ? 'Version' : 'Versions'}
            </span>
            {unsavedChanges && (
              <span className="rounded border border-[#E4CEB4] bg-[#F7EFE4] px-2 py-0.5 text-[11px] font-medium text-[#8C5A2B]">
                Unsaved changes
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#777A73] leading-relaxed">
            Save snapshots of your brief, compare requirement changes across revisions, preview old
            snapshots, or restore safely with confirmation.
          </p>
        </div>

        {versions.length > 0 && (
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors shrink-0 min-h-[36px]"
          >
            <GitCompare className="h-3.5 w-3.5 text-[#557665]" aria-hidden="true" />
            <span>{showCompare ? 'Hide Version Compare' : 'Compare Versions'}</span>
          </button>
        )}
      </div>

      <p className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/70 px-3.5 py-2 text-xs text-[#777A73]">
        {isInteractiveDemo
          ? 'Demo version snapshots are kept in memory for this walkthrough only.'
          : 'Version history saves locally in this browser (localStorage) per project and does not sync across devices.'}
      </p>

      {/* Save Version Form */}
      <form onSubmit={handleSaveVersion} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={noteInput}
          maxLength={MAX_VERSION_NOTE_LENGTH}
          onChange={(e) => setNoteInput(e.target.value)}
          placeholder="Optional version note (e.g., After client kickoff call)..."
          aria-label="Version snapshot note"
          className="flex-1 min-w-0 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/45 px-3 py-2 text-xs text-[#343B38] focus:border-[#557665] focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#557665] px-4 py-2 text-xs font-medium text-white hover:bg-[#466253] disabled:opacity-60 transition-colors min-h-[38px] whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? 'Saving...' : 'Save Brief Version'}</span>
        </button>
      </form>

      {statusNotice && (
        <div
          role="status"
          className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/65 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#343B38]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#557665] shrink-0" aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-[#777A73] hover:text-[#343B38]"
            aria-label="Dismiss version status"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-[#E6C3B8] bg-[#F9ECE8] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#9B4E38]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#C9826B]" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#9B4E38]"
            aria-label="Dismiss version error"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Restore Confirmation Box */}
      {restoreTargetVersion && (
        <div
          role="dialog"
          aria-label="Confirm Brief Restore"
          className="rounded-lg border border-[#E4CEB4] bg-[#F7EFE4]/75 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#343B38]">
                Restore {restoreTargetVersion.label}?
              </h3>
              <p className="mt-1 text-xs text-[#343B38] leading-relaxed">
                Restoring replaces the current brief overview, deliverables checklist, working
                assumptions, and requirement snapshot with the state saved on{' '}
                <span className="font-medium">{formatTimestamp(restoreTargetVersion.createdAt)}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmRestoreId(null)}
              className="text-[#777A73] hover:text-[#343B38]"
              aria-label="Cancel restore"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {unsavedChanges && (
            <label className="flex items-center gap-2 text-xs text-[#343B38] cursor-pointer">
              <input
                type="checkbox"
                checked={backupBeforeRestore}
                onChange={(e) => setBackupBeforeRestore(e.target.checked)}
                className="accent-[#557665]"
              />
              <span>Auto-save current unsaved brief as a backup version before restoring</span>
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmRestore}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8C5A2B] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#734820]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Confirm Restore</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmRestoreId(null)}
              className="rounded-lg border border-[#E5E2D9] bg-white px-3.5 py-1.5 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Version Comparison Panel */}
      {showCompare && versions.length > 0 && (
        <div className="rounded-lg border border-[#B9D1C2] bg-[#F7F5EF]/55 p-4 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 flex-1">
              <div>
                <label
                  htmlFor="compare-base-select"
                  className="block text-[11px] font-medium text-[#777A73] mb-1"
                >
                  Base Version (Older)
                </label>
                <select
                  id="compare-base-select"
                  value={compareLeftId}
                  onChange={(e) => setCompareLeftId(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({formatTimestamp(v.createdAt)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="compare-target-select"
                  className="block text-[11px] font-medium text-[#777A73] mb-1"
                >
                  Target Version (Newer)
                </label>
                <select
                  id="compare-target-select"
                  value={compareRightId}
                  onChange={(e) => setCompareRightId(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E2D9] bg-white px-2.5 py-1.5 text-xs text-[#343B38] focus:border-[#557665] focus:outline-none"
                >
                  <option value="current">Current Working Brief</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} ({formatTimestamp(v.createdAt)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCompare(false)}
              className="text-xs text-[#777A73] hover:text-[#343B38] self-start sm:self-center"
            >
              Close
            </button>
          </div>

          {comparison && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2D9] pb-2">
                <span className="font-semibold text-[#343B38]">
                  Comparing {comparison.olderLabel} &rarr; {comparison.newerLabel}
                </span>
                <span className="font-mono text-[11px] text-[#557665]">
                  {comparison.totalChanges === 0
                    ? 'No differences'
                    : `${comparison.totalChanges} total change(s)`}
                </span>
              </div>

              {comparison.totalChanges === 0 ? (
                <p className="text-[#777A73]">
                  Both selected brief states have identical overview, requirements, deliverables, and
                  working assumptions.
                </p>
              ) : (
                <div className="space-y-3">
                  {/* Requirements Diff Summary */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded border border-[#B9D1C2] bg-[#DCE8DF]/50 px-2.5 py-1.5">
                      <span className="text-[11px] text-[#365445]">Added Reqs</span>
                      <p className="font-mono text-sm font-bold text-[#365445]">
                        +{comparison.addedRequirements.length}
                      </p>
                    </div>
                    <div className="rounded border border-[#E4CEB4] bg-[#F7EFE4]/60 px-2.5 py-1.5">
                      <span className="text-[11px] text-[#8C5A2B]">Modified Reqs</span>
                      <p className="font-mono text-sm font-bold text-[#8C5A2B]">
                        {comparison.modifiedRequirements.length}
                      </p>
                    </div>
                    <div className="rounded border border-[#E6C3B8] bg-[#F9ECE8]/60 px-2.5 py-1.5">
                      <span className="text-[11px] text-[#9B4E38]">Removed Reqs</span>
                      <p className="font-mono text-sm font-bold text-[#9B4E38]">
                        -{comparison.removedRequirements.length}
                      </p>
                    </div>
                  </div>

                  {comparison.addedRequirements.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-semibold text-[#365445] flex items-center gap-1">
                        <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Added Requirements</span>
                      </p>
                      <ul className="space-y-1 pl-4">
                        {comparison.addedRequirements.map((r) => (
                          <li key={r.id} className="text-[#343B38]">
                            <span className="font-medium">{r.name}</span> ({r.newStatus})
                            {r.newEvidence ? ` — "${r.newEvidence}"` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {comparison.modifiedRequirements.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-semibold text-[#8C5A2B]">Modified Requirements</p>
                      <ul className="space-y-1.5">
                        {comparison.modifiedRequirements.map((r) => (
                          <li
                            key={r.id}
                            className="rounded border border-[#E4CEB4] bg-white px-2.5 py-1.5 text-[#343B38]"
                          >
                            <span className="font-medium">{r.name}: </span>
                            <span className="text-[#8C5A2B]">{r.changes.join(' · ')}</span>
                            {r.newEvidence && r.newEvidence !== r.oldEvidence && (
                              <p className="mt-0.5 font-mono text-[11px] text-[#777A73]">
                                New evidence: &ldquo;{r.newEvidence}&rdquo;
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {comparison.removedRequirements.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-semibold text-[#9B4E38] flex items-center gap-1">
                        <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Removed Requirements</span>
                      </p>
                      <ul className="space-y-1 pl-4">
                        {comparison.removedRequirements.map((r) => (
                          <li key={r.id} className="text-[#9B4E38]">
                            <span className="font-medium">{r.name}</span> (was {r.oldStatus})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(comparison.addedDeliverables.length > 0 ||
                    comparison.modifiedDeliverables.length > 0 ||
                    comparison.removedDeliverables.length > 0) && (
                    <div className="rounded border border-[#E5E2D9] bg-white p-2.5 space-y-1">
                      <p className="font-semibold text-[#343B38]">Deliverables Changes</p>
                      {comparison.addedDeliverables.map((d) => (
                        <p key={d.id} className="text-[#365445]">
                          + Added deliverable: {d.name} [{d.newStatus}]
                        </p>
                      ))}
                      {comparison.modifiedDeliverables.map((d) => (
                        <p key={d.id} className="text-[#8C5A2B]">
                          ~ Updated {d.name}: {d.oldStatus} &rarr; {d.newStatus}
                        </p>
                      ))}
                      {comparison.removedDeliverables.map((d) => (
                        <p key={d.id} className="text-[#9B4E38]">
                          - Removed deliverable: {d.name}
                        </p>
                      ))}
                    </div>
                  )}

                  {(comparison.addedAssumptions.length > 0 ||
                    comparison.removedAssumptions.length > 0 ||
                    comparison.overviewChanged) && (
                    <div className="rounded border border-[#E5E2D9] bg-white p-2.5 space-y-1">
                      {comparison.overviewChanged && (
                        <p className="text-[#343B38]">
                          <span className="font-semibold">Overview modified:</span>{' '}
                          <span className="text-[#777A73]">{comparison.newOverview}</span>
                        </p>
                      )}
                      {comparison.addedAssumptions.map((a, i) => (
                        <p key={`aa-${i}`} className="text-[#365445]">
                          + Added assumption: {a}
                        </p>
                      ))}
                      {comparison.removedAssumptions.map((a, i) => (
                        <p key={`ra-${i}`} className="text-[#9B4E38]">
                          - Removed assumption: {a}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Version Preview Drawer */}
      {previewVersion && (
        <div className="rounded-lg border border-[#E5E2D9] bg-[#F7F5EF]/60 p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2 border-b border-[#E5E2D9] pb-2">
            <div>
              <p className="font-display text-sm font-semibold text-[#343B38]">
                Snapshot Preview: {previewVersion.label}
              </p>
              <p className="text-[#777A73]">Saved {formatTimestamp(previewVersion.createdAt)}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmRestoreId(previewVersion.id)}
                className="inline-flex items-center gap-1 rounded border border-[#E4CEB4] bg-[#F7EFE4] px-2.5 py-1 text-xs font-medium text-[#8C5A2B] hover:bg-[#EFE2CE]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Restore This Version</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewVersionId(null)}
                className="text-[#777A73] hover:text-[#343B38] p-1"
                aria-label="Close snapshot preview"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <p className="font-semibold text-[#343B38]">Overview</p>
            <p className="text-[#343B38] leading-relaxed bg-white rounded border border-[#E5E2D9] p-2.5">
              {previewVersion.snapshot.overview}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <p className="font-semibold text-[#343B38]">
                Confirmed Requirements (
                {previewVersion.snapshot.requirements.filter((r) => r.status === 'Confirmed').length})
              </p>
              <ul className="space-y-1 bg-white rounded border border-[#E5E2D9] p-2.5">
                {previewVersion.snapshot.requirements.filter((r) => r.status === 'Confirmed').length === 0 ? (
                  <li className="text-[#777A73]">None confirmed in this snapshot.</li>
                ) : (
                  previewVersion.snapshot.requirements
                    .filter((r) => r.status === 'Confirmed')
                    .map((r) => (
                      <li key={r.id} className="text-[#343B38]">
                        <span className="font-medium">{r.name}</span>
                        {r.evidence ? ` — "${r.evidence}"` : ''}
                      </li>
                    ))
                )}
              </ul>
            </div>

            <div className="space-y-1">
              <p className="font-semibold text-[#343B38]">
                Deliverables ({previewVersion.snapshot.deliverables.length}) &amp; Assumptions (
                {previewVersion.snapshot.workingAssumptions.length})
              </p>
              <div className="space-y-1.5 bg-white rounded border border-[#E5E2D9] p-2.5">
                {previewVersion.snapshot.deliverables.length === 0 ? (
                  <p className="text-[#777A73]">No deliverables in this snapshot.</p>
                ) : (
                  <ul className="space-y-0.5">
                    {previewVersion.snapshot.deliverables.map((d) => (
                      <li key={d.id} className="text-[#343B38]">
                        [{d.status || (d.completed ? 'Completed' : 'Pending')}] {d.name || d.text}
                      </li>
                    ))}
                  </ul>
                )}
                {previewVersion.snapshot.workingAssumptions.length > 0 && (
                  <div className="border-t border-[#E5E2D9] pt-1.5">
                    <p className="font-medium text-[#8C5A2B]">Working Assumptions:</p>
                    <ul className="list-disc pl-4 text-[#777A73]">
                      {previewVersion.snapshot.workingAssumptions.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Version List */}
      {versions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#E5E2D9] bg-[#F7F5EF]/45 p-5 text-center text-xs text-[#777A73]">
          No saved brief versions yet. Click{' '}
          <strong className="text-[#343B38]">Save Brief Version</strong> to create an immutable
          snapshot you can preview, compare, or restore later.
        </div>
      ) : (
        <div className="divide-y divide-[#E5E2D9] border border-[#E5E2D9] rounded-lg overflow-hidden">
          {versions.map((v, idx) => {
            const confirmedN = v.snapshot.requirements.filter((r) => r.status === 'Confirmed').length;
            const unresolvedN = v.snapshot.requirements.length - confirmedN;
            const isPreviewing = previewVersionId === v.id;
            const isDeleting = confirmDeleteId === v.id;

            return (
              <div
                key={v.id}
                className="p-3.5 sm:px-4 bg-[#F7F5EF]/25 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#B9D1C2] bg-[#DCE8DF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#365445]">
                      v{v.versionNumber}
                    </span>
                    <span className="text-sm font-medium text-[#343B38] truncate">
                      {v.note || `Snapshot v${v.versionNumber}`}
                    </span>
                    {idx === 0 && (
                      <span className="rounded border border-[#E5E2D9] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#557665]">
                        Latest
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#777A73]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatTimestamp(v.createdAt)}
                    </span>
                    <span>&middot;</span>
                    <span className="font-mono">{confirmedN} Confirmed</span>
                    <span>&middot;</span>
                    <span className="font-mono">{unresolvedN} Open</span>
                    <span>&middot;</span>
                    <span className="font-mono">{v.snapshot.deliverables.length} Deliverables</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isDeleting ? (
                    <>
                      <span className="text-xs font-medium text-[#9B4E38] mr-1">Delete?</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteVersion(v.id)}
                        className="rounded bg-[#9B4E38] px-2.5 py-1 text-xs font-medium text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs text-[#777A73]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewVersionId(isPreviewing ? null : v.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                          isPreviewing
                            ? 'border-[#557665] bg-[#DCE8DF] text-[#365445]'
                            : 'border-[#E5E2D9] bg-white text-[#343B38] hover:bg-[#F7F5EF]'
                        }`}
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>{isPreviewing ? 'Hide' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCompare(v.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#E5E2D9] bg-white px-2.5 py-1 text-xs font-medium text-[#343B38] hover:bg-[#F7F5EF]"
                      >
                        <GitCompare className="h-3 w-3" aria-hidden="true" />
                        <span>Compare</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmRestoreId(v.id);
                          setConfirmDeleteId(null);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#E4CEB4] bg-[#F7EFE4] px-2.5 py-1 text-xs font-medium text-[#8C5A2B] hover:bg-[#EFE2CE]"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(v.id);
                          setConfirmRestoreId(null);
                        }}
                        aria-label={`Delete version v${v.versionNumber}`}
                        className="inline-flex items-center rounded border border-[#E5E2D9] bg-white p-1.5 text-[#777A73] hover:text-[#9B4E38] hover:bg-[#F9ECE8]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
