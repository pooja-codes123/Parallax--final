import assert from 'node:assert/strict';
import { analyzeClientRequestDemo, buildBriefFromAnalysis } from '../src/services/demoAnalyzer.ts';
import {
  buildExportableBriefMarkdown,
  generateProjectBriefPdfBytes,
} from '../src/services/pdfExport.ts';
import {
  BRIEF_VERSIONS_STORAGE_KEY,
  buildSnapshotFromAnalysis,
  compareBriefSnapshots,
  deleteBriefVersion,
  hasUnsavedBriefChanges,
  loadBriefVersions,
  restoreBriefSnapshotToAnalysis,
  saveBriefVersion,
  validateBriefVersionRecord,
} from '../src/utils/briefVersionHistory.ts';
import { ProjectDependency, ProjectRisk } from '../src/utils/riskAndDependencies.ts';
import { ScopeChangeRequest } from '../src/utils/scopeChangeRequests.ts';
import { ProjectScopeRegister } from '../src/utils/scopeRegister.ts';
import { ScopeAnalysis } from '../src/types/parallax.ts';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public quotaLimitBytes = Number.POSITIVE_INFINITY;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (value.length > this.quotaLimitBytes) {
      const err = new Error('Storage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, value);
  }
}

function pdfBytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function makeRichAnalysis(): ScopeAnalysis {
  const analysis = analyzeClientRequestDemo(
    'We need a 5-page marketing website launched within 6 weeks using Figma mockups we already have. Include a contact form and mobile responsiveness. Make it super modern and scalable; we will figure out hosting and copywriting later.',
    'Northwind Launch Website',
    'Northwind Studio'
  );
  analysis.id = 'test-analysis-1';
  return analysis;
}

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. PDF generation, content accuracy, strict separation, risks/dependencies, and version label
await runTest('PDF contains required sections, version label, strict Confirmed-only separation, and Risks/Dependencies when provided', () => {
  const analysis = makeRichAnalysis();
  const sampleRisks: ProjectRisk[] = [
    {
      id: 'risk-1',
      analysisId: analysis.id,
      title: 'Delayed copywriting handoff',
      description: 'Copy owner is not yet assigned.',
      category: 'Content',
      impact: 'May push launch by 1-2 weeks',
      mitigation: 'Lock copy deadline prior to build',
      priority: 'High',
      status: 'Open',
      sourceLabel: 'Manual',
      createdAt: '2026-12-12T10:00:00.000Z',
    },
  ];
  const sampleDeps: ProjectDependency[] = [
    {
      id: 'dep-1',
      analysisId: analysis.id,
      title: 'Client Figma source access',
      description: 'Need editor link for visual handoff',
      responsibleParty: 'Client',
      status: 'Pending',
      dueDate: '2026-12-20',
      sourceLabel: 'Manual',
      createdAt: '2026-12-12T10:00:00.000Z',
    },
  ];

  const sampleRegister: ProjectScopeRegister = {
    inScope: [
      {
        id: 'in-1',
        analysisId: analysis.id,
        title: '5-page responsive marketing site ✓',
        description: 'Responsive breakpoints for mobile and desktop.',
        status: 'Included',
        sourceLabel: 'Confirmed Requirement',
        createdAt: '2026-12-12T10:00:00.000Z',
      },
    ],
    outOfScope: [
      {
        id: 'out-1',
        analysisId: analysis.id,
        title: 'Custom ERP inventory sync',
        reason: 'Requested after initial scope lock; deferred to Phase 2.',
        sourceLabel: 'Rejected Change Request',
        createdAt: '2026-12-12T10:05:00.000Z',
      },
    ],
  };
  const sampleChanges: ScopeChangeRequest[] = [
    {
      id: 'scr-1',
      analysisId: analysis.id,
      title: 'Add multilingual toggle™',
      description: 'Client asked about English + French switch.',
      reason: 'European launch readiness',
      impact: '+1 week QA & translation',
      status: 'Pending',
      createdAt: '2026-12-12T10:10:00.000Z',
    },
  ];

  analysis.brief.workingAssumptions.push('Assume standard SSL certificate included by host.');
  const pdfBytes = generateProjectBriefPdfBytes(analysis, {
    includeChecklist: true,
    briefVersionLabel: 'v2 (Client Review)',
    risks: sampleRisks,
    dependencies: sampleDeps,
    scopeRegister: sampleRegister,
    scopeChangeRequests: sampleChanges,
  });
  const pdfText = pdfBytesToLatin1(pdfBytes);

  assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4');
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'PDF must end with %%EOF');
  assert.ok(!pdfText.includes('NaN'), 'PDF must not contain NaN coordinates');
  assert.ok(!pdfText.includes('undefined'), 'PDF must not leak undefined strings');

  assert.ok(pdfText.includes('Northwind Launch Website'), 'Missing project title');
  assert.ok(pdfText.includes('Brief Version: v2 \\(Client Review\\)'), 'Missing brief version label');
  assert.ok(pdfText.includes('1. CONFIRMED SCOPE & VERIFIED REQUIREMENTS'));
  assert.ok(pdfText.includes('2. DELIVERABLES & SCOPE CHECKLIST'));
  assert.ok(pdfText.includes('3. OPEN ITEMS REQUIRING CONFIRMATION'));
  assert.ok(pdfText.includes('Unclear Requirements'));
  assert.ok(pdfText.includes('Missing Information'));
  assert.ok(pdfText.includes('Pending Clarification Questions'));
  assert.ok(pdfText.includes('4. ASSUMPTIONS & UNSUPPORTED INFERENCES'));
  assert.ok(pdfText.includes('Assume standard SSL certificate included by host.'));
  assert.ok(pdfText.includes('6. PROJECT RISKS & DEPENDENCIES'));
  assert.ok(pdfText.includes('Delayed copywriting handoff'));
  assert.ok(pdfText.includes('Client Figma source access'));
  assert.ok(pdfText.includes('7. IN-SCOPE & OUT-OF-SCOPE REGISTER'));
  assert.ok(pdfText.includes('5-page responsive marketing site [x]'));
  assert.ok(pdfText.includes('Custom ERP inventory sync'));
  assert.ok(pdfText.includes('8. SCOPE CHANGE REQUESTS'));
  assert.ok(pdfText.includes('Add multilingual toggle\\(TM\\)'));

  // Confirmed section must NOT present Missing or Working Assumption items as Confirmed
  const confirmedStart = pdfText.indexOf('1. CONFIRMED SCOPE & VERIFIED REQUIREMENTS');
  const deliverablesStart = pdfText.indexOf('2. DELIVERABLES & SCOPE CHECKLIST');
  const confirmedSection = pdfText.slice(confirmedStart, deliverablesStart);
  assert.ok(!confirmedSection.includes('Assume standard SSL certificate'));
  assert.ok(!confirmedSection.includes('[MISSING]'));

  const md = buildExportableBriefMarkdown(analysis, true, {
    briefVersionLabel: 'v2 (Client Review)',
    risks: sampleRisks,
    dependencies: sampleDeps,
    scopeRegister: sampleRegister,
    scopeChangeRequests: sampleChanges,
  });
  assert.ok(md.includes('Version: v2 (Client Review)'));
  assert.ok(md.includes('Delayed copywriting handoff'));
  assert.ok(md.includes('## SCOPE REGISTER (IN-SCOPE & OUT-OF-SCOPE)'));
  assert.ok(md.includes('Custom ERP inventory sync'));
  assert.ok(md.includes('## SCOPE CHANGE REQUESTS'));
  assert.ok(md.includes('Add multilingual toggle'));
});

// 2. Multi-page PDF layout, page numbering, and omitting empty optional sections
await runTest('Multi-page PDF emits accurate Page X of Y numbering and omits empty optional sections', () => {
  const analysis = makeRichAnalysis();
  // Remove assumptions & risks so empty optional sections are omitted cleanly
  analysis.brief.workingAssumptions = [];
  for (let i = 0; i < 18; i += 1) {
    analysis.brief.deliverables.push({
      id: `del-extra-${i}`,
      text: `Additional Scope Deliverable #${i + 1} with long description text to verify multi-page pagination and clean line wrapping across page boundaries.`,
      name: `Deliverable Module ${i + 1}`,
      description: `Detailed verifiable scope deliverable ${i + 1} covering layout, validation, responsive breakpoints, and QA.`,
      relatedRequirement: 'Confirmed Scope',
      status: i % 2 === 0 ? 'Pending' : 'In Progress',
      completed: false,
    });
  }

  const richLong = analysis;
  richLong.title =
    'Northwind Global Multi-Region Enterprise Launch & Marketing Portal Modernization Project 2026';
  richLong.clientName =
    'Northwind & Horizon Sustainable Architecture Holdings International Pvt. Ltd.';

  const pdfBytes = generateProjectBriefPdfBytes(richLong, {
    includeChecklist: true,
    briefVersionLabel: 'v1',
    risks: [],
    dependencies: [],
    scopeRegister: { inScope: [], outOfScope: [] },
    scopeChangeRequests: [],
  });
  const pdfText = pdfBytesToLatin1(pdfBytes);

  const countMatch = pdfText.match(/\/Count\s+(\d+)/);
  assert.ok(countMatch, 'Missing /Count in Pages object');
  const totalPages = Number(countMatch[1]);
  assert.ok(totalPages >= 2, `Expected multi-page PDF (>=2 pages), got ${totalPages}`);

  for (let p = 1; p <= totalPages; p += 1) {
    assert.ok(
      pdfText.includes(`(Page ${p} of ${totalPages})`),
      `Missing footer Page ${p} of ${totalPages}`
    );
  }
  assert.ok(
    !pdfText.includes('6. PROJECT RISKS & DEPENDENCIES'),
    'Empty Risks & Dependencies section must be omitted'
  );
  assert.ok(
    !pdfText.includes('7. IN-SCOPE & OUT-OF-SCOPE REGISTER'),
    'Empty Scope Register section must be omitted'
  );
  assert.ok(
    !pdfText.includes('8. SCOPE CHANGE REQUESTS'),
    'Empty Scope Change Requests section must be omitted'
  );
  assert.ok(
    !pdfText.includes('5. CONFLICTING INFORMATION'),
    'Empty Conflicting Information section must be omitted'
  );
});

// 3. Version creation, listing, duplicate prevention, comparison (added/modified/removed), and restore
await runTest('Version history saves, blocks duplicates, compares added/modified/removed reqs, and restores safely', () => {
  const storage = new MemoryStorage();
  const v1Analysis = makeRichAnalysis();

  const res1 = saveBriefVersion(v1Analysis, 'Initial scope draft', storage);
  assert.equal(res1.status, 'created');
  assert.equal(res1.versions.length, 1);
  assert.equal(res1.version.versionNumber, 1);
  assert.ok(res1.version.createdAt);
  assert.equal(hasUnsavedBriefChanges(v1Analysis, res1.versions), false);

  // Duplicate save prevention when nothing changed
  const dupRes = saveBriefVersion(v1Analysis, 'Duplicate click', storage);
  assert.equal(dupRes.status, 'duplicate');
  assert.equal(dupRes.versions.length, 1);

  // Modify analysis: confirm a requirement, add a new requirement, remove one, add deliverable & assumption
  const v2Analysis: ScopeAnalysis = structuredClone(v1Analysis);
  const removedReq = v2Analysis.requirements.pop()!;
  const targetReq = v2Analysis.requirements.find((r) => r.status !== 'Confirmed')!;
  const prevStatus = targetReq.status;
  targetReq.status = 'Confirmed';
  targetReq.evidence = 'Deploy on Vercel Pro account owned by client.';
  targetReq.evidenceClassification = 'CONFIRMED';
  targetReq.missingInformation = null;

  v2Analysis.requirements.push({
    id: 'accessibility_wcag',
    name: 'Accessibility standard',
    category: 'Quality',
    status: 'Confirmed',
    evidence: 'WCAG 2.1 AA compliance required.',
    vagueTerm: null,
    explanation: 'Confirmed from reply.',
    riskNote: 'Audit required.',
    ambiguity: 1,
    scopeImpact: 2,
    relativeEffort: 2,
    evidenceClassification: 'CONFIRMED',
  });
  v2Analysis.brief = buildBriefFromAnalysis(
    v2Analysis.title,
    v2Analysis.rawRequest,
    v2Analysis.requirements,
    v2Analysis.clarifications,
    {
      ...v2Analysis.brief,
      overview: 'Updated overview post client kickoff call.',
      workingAssumptions: [...v2Analysis.brief.workingAssumptions, 'Client provides staging DNS.'],
    },
    v2Analysis.clientName
  );

  assert.equal(hasUnsavedBriefChanges(v2Analysis, res1.versions), true);
  const res2 = saveBriefVersion(v2Analysis, 'After client call', storage);
  assert.equal(res2.status, 'created');
  assert.equal(res2.version.versionNumber, 2);
  assert.equal(res2.versions.length, 2);
  // Newest-first listing
  assert.equal(res2.versions[0].versionNumber, 2);
  assert.equal(res2.versions[1].versionNumber, 1);

  // Compare v1 vs v2
  const diff = compareBriefSnapshots(
    res1.version.snapshot,
    res2.version.snapshot,
    res1.version.label,
    res2.version.label
  );
  assert.equal(diff.overviewChanged, true);
  assert.equal(diff.addedRequirements.length, 1);
  assert.equal(diff.addedRequirements[0].id, 'accessibility_wcag');
  assert.equal(diff.removedRequirements.length, 1);
  assert.equal(diff.removedRequirements[0].id, removedReq.id);
  assert.ok(
    diff.modifiedRequirements.some(
      (m) => m.id === targetReq.id && m.oldStatus === prevStatus && m.newStatus === 'Confirmed'
    )
  );
  assert.deepEqual(diff.addedAssumptions, ['Client provides staging DNS.']);

  // Restore v1 safely from v2 state
  const restored = restoreBriefSnapshotToAnalysis(v2Analysis, res1.version);
  assert.equal(restored.brief.overview, v1Analysis.brief.overview);
  assert.equal(
    restored.requirements.some((r) => r.id === 'accessibility_wcag'),
    false
  );
  assert.equal(
    restored.requirements.find((r) => r.id === removedReq.id)?.name,
    removedReq.name
  );
  assert.equal(
    restored.requirements.find((r) => r.id === targetReq.id)?.status,
    v1Analysis.requirements.find((r) => r.id === targetReq.id)?.status
  );

  // Snapshot comparison against restored matches v1 cleanly
  const afterRestoreDiff = compareBriefSnapshots(
    res1.version.snapshot,
    buildSnapshotFromAnalysis(restored),
    'v1',
    'Restored'
  );
  assert.equal(afterRestoreDiff.addedRequirements.length, 0);
  assert.equal(afterRestoreDiff.removedRequirements.length, 0);
  assert.equal(afterRestoreDiff.modifiedRequirements.length, 0);

  // Delete v2 preserves v1
  const delRes = deleteBriefVersion(v2Analysis.id, res2.version.id, storage);
  assert.equal(delRes.versions.length, 1);
  assert.equal(delRes.versions[0].id, res1.version.id);
});

// 4. Corrupted storage handling, invalid snapshot guard, and storage quota limit resilience
await runTest('Corrupted storage data, invalid restore payloads, and quota errors are handled gracefully', () => {
  const storage = new MemoryStorage();
  storage.setItem(BRIEF_VERSIONS_STORAGE_KEY, '{not-valid-json');
  assert.deepEqual(loadBriefVersions('test-analysis-1', storage), []);

  // Mixed valid & corrupted entries in storage
  const analysis = makeRichAnalysis();
  const validSave = saveBriefVersion(analysis, 'Valid entry', storage);
  assert.equal(validSave.status, 'created');
  const rawMap = JSON.parse(storage.getItem(BRIEF_VERSIONS_STORAGE_KEY)!);
  rawMap['test-analysis-1'].push({ bad: true }, { id: 'broken', versionNumber: -5, snapshot: null });
  storage.setItem(BRIEF_VERSIONS_STORAGE_KEY, JSON.stringify(rawMap));

  const loaded = loadBriefVersions('test-analysis-1', storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, validSave.version.id);

  // Corrupted version record cannot be restored
  assert.equal(validateBriefVersionRecord({ id: 'x' }), null);
  assert.throws(() =>
    restoreBriefSnapshotToAnalysis(analysis, { invalid: true } as never)
  );

  // QuotaExceededError leaves existing versions untouched and reports storage_error
  storage.quotaLimitBytes = 50;
  const mutated: ScopeAnalysis = structuredClone(analysis);
  mutated.brief.overview = 'Changed overview when quota is full.';
  const quotaRes = saveBriefVersion(mutated, 'Should fail gracefully', storage);
  assert.equal(quotaRes.status, 'storage_error');
  assert.equal(quotaRes.versions.length, 1, 'Existing valid versions must be preserved');
});

// 5. Version restore synchronizes backendSession (both embedded and legacy snapshots)
await runTest('Restoring an older brief version synchronizes backendSession for Sync from Evidence', async () => {
  const { buildSyncedSessionPayload } = await import('../src/services/api.ts');
  const storage = new MemoryStorage();

  const v1 = makeRichAnalysis();
  const targetReq =
    v1.requirements.find((r) => r.id === 'hosting_deployment') ||
    v1.requirements.find((r) => r.name.toLowerCase().includes('hosting')) ||
    v1.requirements[0];
  targetReq.id = 'hosting_deployment';
  targetReq.status = 'Missing';
  targetReq.evidence = null;
  targetReq.missingInformation = 'Hosting platform missing.';

  // Simulate populated backendSession matching v1
  v1.backendSession = {
    session_id: v1.id,
    title: v1.title,
    client_name: v1.clientName,
    original_request: v1.rawRequest,
    working_assumptions: [],
    verified_spans: [],
    vague_terms: [],
    client_replies: [],
    slots: v1.requirements.map((r) => ({
      slot_id: r.id,
      requirement_name: r.name,
      category: r.category,
      status: r.status,
      exact_evidence: r.evidence ?? 'No evidence',
      evidence_span_ids: [],
      candidate_interpretations:
        r.status === 'Confirmed'
          ? [
              {
                candidate_id: `cand-${r.id}`,
                interpretation: `${r.name} confirmed`,
                pass1_entailed: true,
                pass2_entailed: true,
                surviving: true,
                supporting_span_ids: [],
                is_assumption: false,
              },
            ]
          : [],
      has_conflicting_evidence: false,
      reason_for_classification: r.explanation,
      ambiguity_score: r.ambiguity,
      scope_impact_score: r.scopeImpact,
      relative_effort_score: r.relativeEffort,
      priority_score: r.ambiguity * (r.scopeImpact + r.relativeEffort),
    })),
    clarifications: v1.clarifications.map((q) => ({
      question_id: q.id,
      slot_id: q.requirementId,
      requirement_name: q.requirementName,
      question: q.question,
      workflow_status: q.status === 'Answered' ? 'Answered' : 'Open',
      priority_score: 6,
    })),
  };

  // Save v1 (strip backendSessionSnapshot on a copy to test legacy snapshot restore path too!)
  const saveV1 = saveBriefVersion(v1, 'Initial v1', storage);
  assert.equal(saveV1.status, 'created');
  const legacyV1Record = structuredClone(saveV1.version);
  delete legacyV1Record.snapshot.backendSessionSnapshot;

  // Advance to v2 where hosting_deployment became Confirmed in both frontend & backendSession
  const v2: ScopeAnalysis = structuredClone(v1);
  const v2HostReq = v2.requirements.find((r) => r.id === 'hosting_deployment')!;
  v2HostReq.status = 'Confirmed';
  v2HostReq.evidence = 'Deploy to Vercel Pro';
  v2HostReq.evidenceClassification = 'CONFIRMED';
  v2HostReq.missingInformation = null;

  const v2Slots = v2.backendSession!.slots as Array<Record<string, unknown>>;
  const v2HostSlot = v2Slots.find((s) => s.slot_id === 'hosting_deployment')!;
  v2HostSlot.status = 'Confirmed';
  v2HostSlot.exact_evidence = 'Deploy to Vercel Pro';
  v2HostSlot.candidate_interpretations = [
    {
      candidate_id: 'cand-host-reply',
      interpretation: 'Deploy to Vercel Pro',
      pass1_entailed: true,
      pass2_entailed: true,
      surviving: true,
      supporting_span_ids: ['sp-host'],
      is_assumption: false,
    },
  ];
  (v2.backendSession!.verified_spans as Array<Record<string, unknown>>).push({
    span_id: 'sp-host',
    text: 'Deploy to Vercel Pro',
    start_offset: 0,
    end_offset: 20,
    slot_id: 'hosting_deployment',
    source_type: 'client_reply',
  });
  (v2.backendSession!.client_replies as Array<Record<string, unknown>>).push({
    slot_id: 'hosting_deployment',
    client_reply: 'Deploy to Vercel Pro',
  });

  // Restore using embedded snapshot AND legacy snapshot without embedded backendSession
  for (const recordToRestore of [saveV1.version, legacyV1Record]) {
    const restored = restoreBriefSnapshotToAnalysis(v2, recordToRestore);
    const restoredHostReq = restored.requirements.find((r) => r.id === 'hosting_deployment')!;
    assert.equal(restoredHostReq.status, 'Missing');

    const syncedPayload = buildSyncedSessionPayload(restored);
    const syncedSlots = syncedPayload.slots as Array<Record<string, unknown>>;
    const syncedHostSlot = syncedSlots.find((s) => s.slot_id === 'hosting_deployment')!;
    assert.equal(syncedHostSlot.status, 'Missing');
    assert.equal(syncedHostSlot.exact_evidence, 'No evidence');
    assert.deepEqual(syncedHostSlot.candidate_interpretations, []);
    assert.equal((syncedPayload.client_replies as unknown[]).length, 0);
  }
});

// 6. Newly created analyses and their brief versions persist cleanly across simulated browser reload
await runTest('Workspace analyses, active ID, and brief versions survive reload while preserving seeded demos and ignoring corrupt storage', async () => {
  const {
    WORKSPACE_ANALYSES_STORAGE_KEY,
    loadActiveAnalysisId,
    loadWorkspaceAnalyses,
    saveActiveAnalysisId,
    saveWorkspaceAnalyses,
  } = await import('../src/utils/analysisStorage.ts');
  const { INITIAL_DEMO_ANALYSES } = await import('../src/data/demoData.ts');

  const storage = new MemoryStorage();
  const created = makeRichAnalysis();
  created.id = 'an-user-reload-test';
  created.title = 'Reload Persistent Website';

  const savedVer = saveBriefVersion(created, 'Saved before reload', storage);
  assert.equal(savedVer.status, 'created');

  // Inject an interactive demo item to prove it is never persisted
  const demoSample = structuredClone(created);
  demoSample.id = 'interactive-demo-sample';

  assert.equal(
    saveWorkspaceAnalyses([created, demoSample, ...INITIAL_DEMO_ANALYSES], storage),
    true
  );
  saveActiveAnalysisId(created.id, storage);

  // Inject malformed record into stored array to verify resilience
  const storedRaw = JSON.parse(storage.getItem(WORKSPACE_ANALYSES_STORAGE_KEY)!) as unknown[];
  storedRaw.push({ id: 'broken-entry', title: 123 });
  storage.setItem(WORKSPACE_ANALYSES_STORAGE_KEY, JSON.stringify(storedRaw));

  // Simulate full browser reload into fresh state
  const reloaded = loadWorkspaceAnalyses(INITIAL_DEMO_ANALYSES, storage);
  const reloadedActiveId = loadActiveAnalysisId(reloaded, storage);

  assert.equal(reloadedActiveId, created.id);
  assert.equal(reloaded.some((a) => a.id === 'interactive-demo-sample'), false);
  assert.equal(reloaded.filter((a) => a.id === created.id).length, 1);
  for (const seed of INITIAL_DEMO_ANALYSES) {
    assert.ok(reloaded.some((a) => a.id === seed.id), `Missing seeded analysis ${seed.id}`);
  }

  // Saved version history remains accessible for reloaded new analysis
  const reloadedVersions = loadBriefVersions(created.id, storage);
  assert.equal(reloadedVersions.length, 1);
  assert.equal(reloadedVersions[0].note, 'Saved before reload');

  // Completely corrupted JSON falls back cleanly to INITIAL_DEMO_ANALYSES
  storage.setItem(WORKSPACE_ANALYSES_STORAGE_KEY, '{corrupt-json');
  const corruptFallback = loadWorkspaceAnalyses(INITIAL_DEMO_ANALYSES, storage);
  assert.equal(corruptFallback.length, INITIAL_DEMO_ANALYSES.length);
});

// 7. Authenticated Demo Account mode completely isolates all 6 localStorage paths from real user data
await runTest('Authenticated Demo Account never reads, overwrites, or mixes real localStorage across all 6 stores', async () => {
  const {
    ACTIVE_ANALYSIS_STORAGE_KEY,
    WORKSPACE_ANALYSES_STORAGE_KEY,
    loadActiveAnalysisId,
    loadWorkspaceAnalyses,
    saveActiveAnalysisId,
    saveWorkspaceAnalyses,
  } = await import('../src/utils/analysisStorage.ts');
  const { loadScopeRegister, saveScopeRegister, SCOPE_REGISTER_STORAGE_KEY } = await import(
    '../src/utils/scopeRegister.ts'
  );
  const { loadScopeChangeRequests, saveScopeChangeRequests, SCOPE_CHANGE_STORAGE_KEY } =
    await import('../src/utils/scopeChangeRequests.ts');
  const { loadRisksAndDependencies, saveRisksAndDependencies, RISK_DEPENDENCY_STORAGE_KEY } =
    await import('../src/utils/riskAndDependencies.ts');
  const { loadScopeDriftSnapshot, saveScopeDriftSnapshot, SCOPE_DRIFT_STORAGE_KEY } =
    await import('../src/utils/scopeDriftDetector.ts');
  const { demoSandboxStorage, isDemoAuthSessionActive, setDemoAuthSessionActive } = await import(
    '../src/utils/storageIsolation.ts'
  );
  const { INITIAL_DEMO_ANALYSES } = await import('../src/data/demoData.ts');

  const realLocalStorage = new MemoryStorage();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: { localStorage: Storage } }).window = {
    localStorage: realLocalStorage,
  };

  try {
    // 1. Populate real user workspace data across all 6 storage keys
    const realAnalysis = makeRichAnalysis();
    realAnalysis.id = 'an-real-customer-99';
    realAnalysis.title = 'Real Production Client Workspace';
    assert.equal(saveWorkspaceAnalyses([realAnalysis, ...INITIAL_DEMO_ANALYSES]), true);
    saveActiveAnalysisId(realAnalysis.id);
    assert.equal(saveBriefVersion(realAnalysis, 'Real v1').status, 'created');
    saveScopeRegister(realAnalysis.id, {
      inScope: [
        {
          id: 'real-in-1',
          analysisId: realAnalysis.id,
          title: 'Real Confirmed Deliverable',
          status: 'Included',
          sourceLabel: 'Manual',
          createdAt: '2026-12-10T10:00:00.000Z',
        },
      ],
      outOfScope: [],
    });
    saveScopeChangeRequests(realAnalysis.id, [
      {
        id: 'real-scr-1',
        analysisId: realAnalysis.id,
        title: 'Real Change Request',
        description: 'Client asked for custom invoice export.',
        status: 'Pending',
        createdAt: '2026-12-10T10:05:00.000Z',
      },
    ]);
    saveRisksAndDependencies(realAnalysis.id, {
      risks: [
        {
          id: 'real-risk-1',
          analysisId: realAnalysis.id,
          title: 'Real Client Delay Risk',
          description: 'Asset delivery schedule open.',
          impact: 'Launch delay',
          priority: 'High',
          status: 'Open',
          sourceLabel: 'Manual',
          createdAt: '2026-12-10T10:06:00.000Z',
        },
      ],
      dependencies: [],
    });
    saveScopeDriftSnapshot(realAnalysis.id, {
      lastMessage: 'Keep real scope unchanged',
      comparedAt: '2026-12-10T10:07:00.000Z',
      confirmedCountAtRun: 1,
      items: [],
    });

    const snapshotBeforeDemo = new Map<string, string>();
    for (let i = 0; i < realLocalStorage.length; i += 1) {
      const k = realLocalStorage.key(i)!;
      snapshotBeforeDemo.set(k, realLocalStorage.getItem(k)!);
    }
    assert.equal(snapshotBeforeDemo.size, 7);

    // 2. Activate Authenticated Demo Account session
    setDemoAuthSessionActive(true);
    assert.equal(isDemoAuthSessionActive(), true);

    // Even if callers explicitly try reading/writing with realLocalStorage, demo mode blocks/redirects safely!
    const demoAnalysis = makeRichAnalysis();
    demoAnalysis.id = 'demo-acct-northstar';
    demoAnalysis.title = '[DEMO ACCOUNT] Northstar E-Commerce Storefront';

    assert.equal(saveWorkspaceAnalyses([demoAnalysis], realLocalStorage), false);
    saveActiveAnalysisId(demoAnalysis.id, realLocalStorage);

    // Default storage calls route transparently into demoSandboxStorage
    assert.equal(saveWorkspaceAnalyses([demoAnalysis]), true);
    saveActiveAnalysisId(demoAnalysis.id);
    assert.equal(saveBriefVersion(demoAnalysis, 'Demo judge snapshot').status, 'created');
    saveScopeRegister(demoAnalysis.id, {
      inScope: [
        {
          id: 'demo-in-1',
          analysisId: demoAnalysis.id,
          title: 'Demo Sandbox Item',
          status: 'Included',
          sourceLabel: 'Manual',
          createdAt: '2026-12-13T10:00:00.000Z',
        },
      ],
      outOfScope: [],
    });
    saveScopeChangeRequests(demoAnalysis.id, [
      {
        id: 'demo-scr-1',
        analysisId: demoAnalysis.id,
        title: 'Demo Judge Test Change',
        description: 'Isolated sandbox change request.',
        status: 'Approved',
        createdAt: '2026-12-13T10:01:00.000Z',
      },
    ]);
    saveRisksAndDependencies(demoAnalysis.id, {
      risks: [
        {
          id: 'demo-risk-1',
          analysisId: demoAnalysis.id,
          title: 'Demo Sandbox Risk',
          description: 'Temporary judge risk.',
          impact: 'None',
          priority: 'Low',
          status: 'Open',
          sourceLabel: 'Manual',
          createdAt: '2026-12-13T10:02:00.000Z',
        },
      ],
      dependencies: [],
    });
    saveScopeDriftSnapshot(demoAnalysis.id, {
      lastMessage: 'Switch hosting to Cloudflare',
      comparedAt: '2026-12-13T10:03:00.000Z',
      confirmedCountAtRun: 1,
      items: [],
    });

    // Verify demo data lives strictly in ephemeral demoSandboxStorage
    assert.ok(demoSandboxStorage.getItem(WORKSPACE_ANALYSES_STORAGE_KEY)?.includes('demo-acct-northstar'));
    assert.ok(demoSandboxStorage.getItem(BRIEF_VERSIONS_STORAGE_KEY)?.includes('demo-acct-northstar'));
    assert.ok(demoSandboxStorage.getItem(SCOPE_REGISTER_STORAGE_KEY)?.includes('demo-acct-northstar'));
    assert.ok(demoSandboxStorage.getItem(SCOPE_CHANGE_STORAGE_KEY)?.includes('demo-acct-northstar'));
    assert.ok(demoSandboxStorage.getItem(RISK_DEPENDENCY_STORAGE_KEY)?.includes('demo-acct-northstar'));
    assert.ok(demoSandboxStorage.getItem(SCOPE_DRIFT_STORAGE_KEY)?.includes('demo-acct-northstar'));

    // Verify real user localStorage is 100% byte-for-byte unchanged!
    assert.equal(realLocalStorage.length, snapshotBeforeDemo.size);
    for (const [key, originalValue] of snapshotBeforeDemo.entries()) {
      assert.equal(
        realLocalStorage.getItem(key),
        originalValue,
        `Real localStorage key ${key} was mutated during Demo Account session!`
      );
    }

    // 3. Sign out of Demo Account -> sandbox clears completely, real workspace reloads intact
    setDemoAuthSessionActive(false);
    assert.equal(demoSandboxStorage.length, 0);

    const restoredAnalyses = loadWorkspaceAnalyses(INITIAL_DEMO_ANALYSES);
    assert.equal(loadActiveAnalysisId(restoredAnalyses), realAnalysis.id);
    assert.equal(restoredAnalyses.some((a) => a.id === 'demo-acct-northstar'), false);
    assert.equal(loadBriefVersions(realAnalysis.id).length, 1);
    assert.equal(loadScopeRegister(realAnalysis.id).inScope[0].id, 'real-in-1');
    assert.equal(loadScopeChangeRequests(realAnalysis.id)[0].id, 'real-scr-1');
    assert.equal(loadRisksAndDependencies(realAnalysis.id).risks[0].id, 'real-risk-1');
    assert.equal(loadScopeDriftSnapshot(realAnalysis.id).lastMessage, 'Keep real scope unchanged');
    assert.equal(realLocalStorage.getItem(ACTIVE_ANALYSIS_STORAGE_KEY), realAnalysis.id);
  } finally {
    setDemoAuthSessionActive(false);
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

console.log(`ALL_PDF_AND_VERSION_TESTS_OK (${passed} suites passed)`);
