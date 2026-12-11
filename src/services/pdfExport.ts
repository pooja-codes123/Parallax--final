import { buildBriefFromAnalysis } from './demoAnalyzer';
import {
  BriefDeliverable,
  DeliverableStatus,
  ScopeAnalysis,
  StructuredProjectBrief,
} from '../types/parallax';

export interface PdfExportOptions {
  includeChecklist?: boolean;
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 48;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 52;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

type PdfFontKey = 'F1' | 'F2' | 'F3';

/**
 * Sanitize Unicode strings into clean ASCII/WinAnsi safe characters
 * for standard PDF Type1 Helvetica & Courier fonts.
 */
export function sanitizePdfText(input: string): string {
  return String(input || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/\u00A3/g, 'GBP ')
    .replace(/\u00A5/g, 'JPY ')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2248/g, '~')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00D7/g, 'x')
    .replace(/\u00F7/g, '/')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '');
}

function escapePdfLiteral(text: string): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function estimateCharWidth(ch: string, font: PdfFontKey, fontSize: number): number {
  if (font === 'F3') {
    return fontSize * 0.6;
  }
  const factor = font === 'F2' ? 1.05 : 1.0;
  if ('ilI.,;:|!\' '.includes(ch)) return fontSize * 0.28 * factor;
  if ('mwMW'.includes(ch)) return fontSize * 0.78 * factor;
  if (ch >= 'A' && ch <= 'Z') return fontSize * 0.64 * factor;
  return fontSize * 0.51 * factor;
}

function estimateTextWidth(text: string, font: PdfFontKey, fontSize: number): number {
  let w = 0;
  const clean = sanitizePdfText(text);
  for (let i = 0; i < clean.length; i += 1) {
    w += estimateCharWidth(clean[i], font, fontSize);
  }
  return w;
}

function wrapText(text: string, maxWidth: number, font: PdfFontKey, fontSize: number): string[] {
  const clean = sanitizePdfText(text).trim();
  if (!clean) return [];

  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (estimateTextWidth(candidate, font, fontSize) <= maxWidth) {
        current = candidate;
      } else if (current) {
        lines.push(current);
        if (estimateTextWidth(word, font, fontSize) <= maxWidth) {
          current = word;
        } else {
          // Break exceptionally long unbroken tokens (e.g., long URLs) safely within bounds
          let chunk = '';
          for (const ch of word) {
            if (estimateTextWidth(chunk + ch, font, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      } else {
        let chunk = '';
        for (const ch of word) {
          if (estimateTextWidth(chunk + ch, font, fontSize) > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function resolveDeliverableStatus(d: BriefDeliverable): DeliverableStatus {
  if (d.completed || d.status === 'Completed') return 'Completed';
  if (d.status === 'In Progress') return 'In Progress';
  return 'Pending';
}

export function resolveStructuredBrief(analysis: ScopeAnalysis): StructuredProjectBrief {
  const existing = analysis.brief.structuredBrief;
  const fresh = buildBriefFromAnalysis(
    analysis.title,
    analysis.rawRequest,
    analysis.requirements,
    analysis.clarifications,
    analysis.brief,
    analysis.clientName
  );
  if (!existing) {
    return fresh.structuredBrief!;
  }
  // Always synchronize live overview, working assumptions, and deliverable checklist progress
  return {
    ...existing,
    project_title: analysis.title,
    client_name: analysis.clientName,
    project_overview: analysis.brief.overview,
    deliverables: analysis.brief.deliverables.map((d) => ({
      deliverable_id: d.id,
      name: d.name || d.text,
      description: d.description || d.text,
      related_requirement: d.relatedRequirement || 'Confirmed Requirement',
      linked_slot_id: d.linkedRequirementId,
      status: resolveDeliverableStatus(d),
      completed: d.completed || d.status === 'Completed',
      verified_evidence: d.verifiedEvidence,
      text: d.text,
    })),
    unsupported_assumptions:
      fresh.structuredBrief?.unsupported_assumptions || existing.unsupported_assumptions,
    conflicting_requirements:
      fresh.structuredBrief?.conflicting_requirements || existing.conflicting_requirements,
    pending_clarification_points:
      fresh.structuredBrief?.pending_clarification_points || existing.pending_clarification_points,
  };
}

class PdfDocumentBuilder {
  private pages: string[][] = [[]];
  private cursorY = PAGE_HEIGHT - MARGIN_TOP;
  private titleHeader: string;

  constructor(titleHeader: string) {
    this.titleHeader = sanitizePdfText(titleHeader);
  }

  private currentPage(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private ensureSpace(neededHeight: number): void {
    if (this.cursorY - neededHeight < MARGIN_BOTTOM) {
      this.newPage();
    }
  }

  private newPage(): void {
    this.pages.push([]);
    this.cursorY = PAGE_HEIGHT - MARGIN_TOP;
    // Subtle running header on continuation pages
    this.drawText(MARGIN_X, PAGE_HEIGHT - 30, this.titleHeader, 'F1', 8.5, [0.46, 0.48, 0.45]);
    this.drawLine(MARGIN_X, PAGE_HEIGHT - 36, PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 36, [0.89, 0.88, 0.85], 0.6);
  }

  private drawText(
    x: number,
    y: number,
    text: string,
    font: PdfFontKey,
    size: number,
    rgb: [number, number, number] = [0.2, 0.23, 0.22]
  ): void {
    const escaped = escapePdfLiteral(text);
    this.currentPage().push(
      `BT /${font} ${size} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escaped}) Tj ET`
    );
  }

  private drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.85, 0.84, 0.8],
    width = 0.75
  ): void {
    this.currentPage().push(
      `q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${width.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`
    );
  }

  private drawRectFill(
    x: number,
    yBottom: number,
    width: number,
    height: number,
    fillRgb: [number, number, number],
    strokeRgb?: [number, number, number]
  ): void {
    const ops = [
      `q ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`,
    ];
    if (strokeRgb) {
      ops.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG 0.6 w`);
      ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re B Q`);
    } else {
      ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f Q`);
    }
    this.currentPage().push(ops.join(' '));
  }

  addTitleBanner(projectTitle: string, clientName: string, generatedAt: string, metaLine: string): void {
    const titleLines = wrapText(projectTitle, CONTENT_WIDTH - 24, 'F2', 18);
    const boxHeight = 56 + titleLines.length * 22;
    this.ensureSpace(boxHeight + 10);

    const boxBottom = this.cursorY - boxHeight;
    this.drawRectFill(MARGIN_X, boxBottom, CONTENT_WIDTH, boxHeight, [0.968, 0.961, 0.937], [0.89, 0.88, 0.85]);

    let y = this.cursorY - 22;
    this.drawText(MARGIN_X + 14, y, 'PROJECT SCOPE BRIEF', 'F2', 8.5, [0.333, 0.463, 0.396]);
    y -= 20;
    for (const line of titleLines) {
      this.drawText(MARGIN_X + 14, y, line, 'F2', 17, [0.204, 0.231, 0.22]);
      y -= 21;
    }
    this.drawText(
      MARGIN_X + 14,
      y - 2,
      `Client: ${sanitizePdfText(clientName)}   |   Generated: ${sanitizePdfText(generatedAt)}`,
      'F1',
      9.5,
      [0.467, 0.478, 0.451]
    );
    this.drawText(MARGIN_X + 14, y - 16, metaLine, 'F2', 9, [0.333, 0.463, 0.396]);
    this.cursorY = boxBottom - 16;
  }

  addCategoryDivider(label: string, accentRgb: [number, number, number]): void {
    this.ensureSpace(34);
    this.cursorY -= 6;
    this.drawRectFill(MARGIN_X, this.cursorY - 20, CONTENT_WIDTH, 22, accentRgb);
    this.drawText(MARGIN_X + 10, this.cursorY - 13, label, 'F2', 10, [0.204, 0.231, 0.22]);
    this.cursorY -= 30;
  }

  addSectionHeading(title: string): void {
    this.ensureSpace(26);
    this.cursorY -= 4;
    this.drawText(MARGIN_X, this.cursorY - 11, title, 'F2', 11.5, [0.204, 0.231, 0.22]);
    this.drawLine(MARGIN_X, this.cursorY - 16, PAGE_WIDTH - MARGIN_X, this.cursorY - 16, [0.89, 0.88, 0.85], 0.75);
    this.cursorY -= 24;
  }

  addParagraph(text: string, font: PdfFontKey = 'F1', size = 10, color: [number, number, number] = [0.204, 0.231, 0.22], indent = 0): void {
    const lines = wrapText(text, CONTENT_WIDTH - indent, font, size);
    const lineHeight = size + 4.5;
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      if (line) {
        this.drawText(MARGIN_X + indent, this.cursorY - size, line, font, size, color);
      }
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 4;
  }

  addBulletItem(title: string, detail?: string, badge?: string): void {
    const prefix = badge ? `[${badge}] ` : '- ';
    const fullHeader = `${prefix}${title}`;
    const titleLines = wrapText(fullHeader, CONTENT_WIDTH - 14, 'F2', 9.8);
    const detailLines = detail ? wrapText(detail, CONTENT_WIDTH - 22, 'F1', 9.3) : [];
    const needed = titleLines.length * 13.5 + detailLines.length * 13 + 6;
    this.ensureSpace(Math.min(needed, 80));

    for (let i = 0; i < titleLines.length; i += 1) {
      this.ensureSpace(14);
      this.drawText(MARGIN_X + (i === 0 ? 4 : 14), this.cursorY - 9.8, titleLines[i], 'F2', 9.8, [0.204, 0.231, 0.22]);
      this.cursorY -= 13.5;
    }
    for (const dLine of detailLines) {
      this.ensureSpace(13);
      this.drawText(MARGIN_X + 14, this.cursorY - 9.3, dLine, 'F1', 9.3, [0.4, 0.42, 0.39]);
      this.cursorY -= 12.8;
    }
    this.cursorY -= 3.5;
  }

  addDeliverableTable(
    deliverables: Array<{
      name: string;
      description: string;
      related_requirement: string;
      status: DeliverableStatus;
    }>
  ): void {
    const colNameW = 148;
    const colReqW = 112;
    const colStatusW = 74;
    const colDescW = CONTENT_WIDTH - colNameW - colReqW - colStatusW - 24;

    const drawHeader = () => {
      this.ensureSpace(26);
      this.drawRectFill(MARGIN_X, this.cursorY - 20, CONTENT_WIDTH, 20, [0.91, 0.937, 0.91], [0.725, 0.82, 0.76]);
      this.drawText(MARGIN_X + 6, this.cursorY - 13, 'Deliverable', 'F2', 8.8);
      this.drawText(MARGIN_X + colNameW + 6, this.cursorY - 13, 'Confirmed Req.', 'F2', 8.8);
      this.drawText(MARGIN_X + colNameW + colReqW + 6, this.cursorY - 13, 'Description / Scope', 'F2', 8.8);
      this.drawText(MARGIN_X + CONTENT_WIDTH - colStatusW + 4, this.cursorY - 13, 'Status', 'F2', 8.8);
      this.cursorY -= 22;
    };

    drawHeader();

    for (let idx = 0; idx < deliverables.length; idx += 1) {
      const item = deliverables[idx];
      const nameLines = wrapText(item.name, colNameW - 10, 'F2', 8.8);
      const reqLines = wrapText(item.related_requirement, colReqW - 10, 'F1', 8.5);
      const descLines = wrapText(item.description, colDescW - 6, 'F1', 8.5);
      const maxLines = Math.max(nameLines.length, reqLines.length, descLines.length, 1);
      const rowHeight = maxLines * 11.5 + 10;

      if (this.cursorY - rowHeight < MARGIN_BOTTOM) {
        this.newPage();
        drawHeader();
      }

      const rowBottom = this.cursorY - rowHeight;
      const bg: [number, number, number] = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.975, 0.96];
      this.drawRectFill(MARGIN_X, rowBottom, CONTENT_WIDTH, rowHeight, bg, [0.89, 0.88, 0.85]);

      for (let i = 0; i < nameLines.length; i += 1) {
        this.drawText(MARGIN_X + 6, this.cursorY - 12 - i * 11.5, nameLines[i], 'F2', 8.8);
      }
      for (let i = 0; i < reqLines.length; i += 1) {
        this.drawText(MARGIN_X + colNameW + 6, this.cursorY - 12 - i * 11.5, reqLines[i], 'F1', 8.5, [0.35, 0.38, 0.36]);
      }
      for (let i = 0; i < descLines.length; i += 1) {
        this.drawText(MARGIN_X + colNameW + colReqW + 6, this.cursorY - 12 - i * 11.5, descLines[i], 'F1', 8.5, [0.35, 0.38, 0.36]);
      }

      const statusColor: [number, number, number] =
        item.status === 'Completed'
          ? [0.21, 0.38, 0.28]
          : item.status === 'In Progress'
            ? [0.55, 0.35, 0.17]
            : [0.46, 0.48, 0.45];
      this.drawText(
        MARGIN_X + CONTENT_WIDTH - colStatusW + 4,
        this.cursorY - 12,
        `[${item.status}]`,
        'F2',
        8.6,
        statusColor
      );

      this.cursorY = rowBottom;
    }

    this.cursorY -= 10;
  }

  buildPdfBytes(): Uint8Array {
    const totalPages = this.pages.length;

    // Add consistent footer with Page X of Y on every page
    for (let i = 0; i < totalPages; i += 1) {
      const pageStream = this.pages[i];
      const footerY = 28;
      pageStream.push(
        `q 0.890 0.880 0.850 RG 0.6 w ${MARGIN_X} 40 m ${PAGE_WIDTH - MARGIN_X} 40 l S Q`
      );
      const leftFooter = escapePdfLiteral('Confirmed-Only Scope Document');
      const rightFooter = escapePdfLiteral(`Page ${i + 1} of ${totalPages}`);
      pageStream.push(
        `BT /F1 8.5 Tf 0.467 0.478 0.451 rg 1 0 0 1 ${MARGIN_X} ${footerY} Tm (${leftFooter}) Tj ET`
      );
      const rightX = PAGE_WIDTH - MARGIN_X - estimateTextWidth(`Page ${i + 1} of ${totalPages}`, 'F1', 8.5);
      pageStream.push(
        `BT /F1 8.5 Tf 0.467 0.478 0.451 rg 1 0 0 1 ${rightX.toFixed(2)} ${footerY} Tm (${rightFooter}) Tj ET`
      );
    }

    // Object numbering:
    // 1: Catalog
    // 2: Pages
    // 3: Font F1 (Helvetica)
    // 4: Font F2 (Helvetica-Bold)
    // 5: Font F3 (Courier)
    // For each page i (0..totalPages-1):
    //   pageObjId = 6 + i * 2
    //   contentObjId = 7 + i * 2
    const objects: string[] = [];
    const pageObjectIds: number[] = [];

    for (let i = 0; i < totalPages; i += 1) {
      pageObjectIds.push(6 + i * 2);
    }

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
    );
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n');

    for (let i = 0; i < totalPages; i += 1) {
      const pageObjId = 6 + i * 2;
      const contentObjId = 7 + i * 2;
      const streamBody = `${this.pages[i].join('\n')}\n`;
      objects.push(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentObjId} 0 obj\n<< /Length ${streamBody.length} >>\nstream\n${streamBody}endstream\nendobj\n`
      );
    }

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(pdf.length);
      pdf += obj;
    }

    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i += 1) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i += 1) {
      bytes[i] = pdf.charCodeAt(i) & 0xff;
    }
    return bytes;
  }
}

export function generateProjectBriefPdfBytes(
  analysis: ScopeAnalysis,
  options: PdfExportOptions = {}
): Uint8Array {
  const includeChecklist = options.includeChecklist ?? true;
  const structured = resolveStructuredBrief(analysis);
  const generatedLabel = new Date(
    structured.generated_at || analysis.brief.lastUpdated || Date.now()
  ).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const confirmedCount = structured.confirmed_requirements.length;
  const clarifyCount =
    structured.unclear_statements.length +
    analysis.requirements.filter((r) => r.status === 'Missing').length;
  const conflictCount = structured.conflicting_requirements.length;
  const assumptionCount = structured.unsupported_assumptions.length;

  const doc = new PdfDocumentBuilder(`${analysis.title} - Project Brief`);

  doc.addTitleBanner(
    analysis.title,
    analysis.clientName,
    generatedLabel,
    `Confirmed: ${confirmedCount}   |   Needs Clarification: ${clarifyCount}   |   Unsupported Assumptions: ${assumptionCount}   |   Conflicts: ${conflictCount}`
  );

  // PART A: CONFIRMED INFORMATION
  doc.addCategoryDivider('1. CONFIRMED INFORMATION (EVIDENCE-BACKED SCOPE ONLY)', [0.863, 0.91, 0.875]);

  doc.addSectionHeading('Project Overview');
  doc.addParagraph(structured.project_overview);

  if (structured.project_objectives.length > 0) {
    doc.addSectionHeading('Project Objectives');
    for (const obj of structured.project_objectives) {
      doc.addBulletItem(obj);
    }
  }

  doc.addSectionHeading('Confirmed Requirements & Verified Scope');
  if (structured.confirmed_requirements.length === 0) {
    doc.addParagraph('No requirements confirmed yet from verified client statements.');
  } else {
    for (const req of structured.confirmed_requirements) {
      doc.addBulletItem(
        `${req.requirement_name} [${req.category}]`,
        `Verified evidence: ${req.exact_evidence}${req.summary ? ` - ${req.summary}` : ''}`
      );
    }
  }

  if (structured.functional_requirements.length > 0) {
    doc.addSectionHeading('Functional Requirements');
    for (const req of structured.functional_requirements) {
      doc.addBulletItem(req.requirement_name, `Evidence: ${req.evidence} - ${req.details}`);
    }
  }

  if (structured.non_functional_requirements.length > 0) {
    doc.addSectionHeading('Non-Functional Requirements');
    for (const req of structured.non_functional_requirements) {
      doc.addBulletItem(req.requirement_name, `Evidence: ${req.evidence} - ${req.details}`);
    }
  }

  if (structured.expected_features.length > 0) {
    doc.addSectionHeading('Expected Features');
    for (const feat of structured.expected_features) {
      doc.addBulletItem(feat);
    }
  }

  if (structured.technology_requirements.length > 0) {
    doc.addSectionHeading('Technology Requirements');
    for (const tech of structured.technology_requirements) {
      doc.addBulletItem(tech);
    }
  }

  if (structured.client_responsibilities.length > 0) {
    doc.addSectionHeading('Client Responsibilities');
    for (const resp of structured.client_responsibilities) {
      doc.addBulletItem(resp);
    }
  }

  // PART B: DELIVERABLES CHECKLIST
  if (includeChecklist) {
    doc.addCategoryDivider('2. DELIVERABLES CHECKLIST (CONFIRMED SCOPE ONLY)', [0.91, 0.937, 0.91]);
    const completedN = structured.deliverables.filter((d) => d.status === 'Completed').length;
    const inProgN = structured.deliverables.filter((d) => d.status === 'In Progress').length;
    const pendingN = structured.deliverables.filter((d) => d.status === 'Pending').length;
    doc.addParagraph(
      `Completion Summary: ${completedN} Completed, ${inProgN} In Progress, ${pendingN} Pending (${structured.deliverables.length} total deliverables derived strictly from confirmed scope).`,
      'F2',
      9.3,
      [0.333, 0.463, 0.396]
    );
    if (structured.deliverables.length === 0) {
      doc.addParagraph('No confirmed deliverables generated yet.');
    } else {
      doc.addDeliverableTable(structured.deliverables);
    }
  }

  // PART C: INFORMATION NEEDING CLARIFICATION
  doc.addCategoryDivider('3. INFORMATION NEEDING CLARIFICATION (NOT IN CONFIRMED SCOPE)', [0.969, 0.937, 0.894]);
  if (structured.pending_clarification_points.length === 0 && structured.unclear_statements.length === 0) {
    doc.addParagraph('All clarification points have been addressed.');
  } else {
    for (const q of structured.pending_clarification_points) {
      doc.addBulletItem(
        `${q.requirement_name}`,
        `Question: ${q.question}${q.evaluation_summary ? ` | Status note: ${q.evaluation_summary}` : ''}`,
        q.status
      );
    }
    for (const u of structured.unclear_statements) {
      if (!structured.pending_clarification_points.some((p) => p.slot_id === u.slot_id)) {
        doc.addBulletItem(
          u.requirement_name,
          `Current wording: ${u.original_statement} | Missing: ${u.missing_information}`,
          'UNCLEAR'
        );
      }
    }
  }

  // PART D: UNSUPPORTED ASSUMPTIONS
  doc.addCategoryDivider('4. UNSUPPORTED ASSUMPTIONS (EXCLUDED FROM FIXED DELIVERABLES)', [0.969, 0.937, 0.894]);
  if (structured.unsupported_assumptions.length === 0) {
    doc.addParagraph('No unsupported assumptions logged.');
  } else {
    for (const item of structured.unsupported_assumptions) {
      doc.addBulletItem(
        `${item.requirement_name}: ${item.inferred_requirement}`,
        item.reason_unsupported,
        'UNSUPPORTED'
      );
    }
  }

  // PART E: CONFLICTING INFORMATION
  doc.addCategoryDivider('5. CONFLICTING INFORMATION (BLOCKED UNTIL RESOLVED)', [0.976, 0.925, 0.91]);
  if (structured.conflicting_requirements.length === 0) {
    doc.addParagraph('No conflicting client statements detected.');
  } else {
    for (const c of structured.conflicting_requirements) {
      doc.addBulletItem(
        c.requirement_name,
        `"${c.evidence_a}" vs "${c.evidence_b}" - ${c.explanation}`,
        'CONFLICT'
      );
    }
  }

  // PART F: LIMITATIONS, EXCLUSIONS & IMPORTANT NOTES
  if (
    structured.project_limitations_and_exclusions.length > 0 ||
    structured.important_notes.length > 0
  ) {
    doc.addSectionHeading('Limitations, Exclusions & Important Notes');
    for (const lim of structured.project_limitations_and_exclusions) {
      doc.addBulletItem(lim);
    }
    for (const note of structured.important_notes) {
      doc.addBulletItem(note);
    }
  }

  return doc.buildPdfBytes();
}

export function generateProjectBriefPdfBlob(
  analysis: ScopeAnalysis,
  options: PdfExportOptions = {}
): Blob {
  const bytes = generateProjectBriefPdfBytes(analysis, options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

export function downloadProjectBriefPdf(
  analysis: ScopeAnalysis,
  options: PdfExportOptions = {}
): string {
  const blob = generateProjectBriefPdfBlob(analysis, options);
  const slug =
    analysis.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project-brief';
  const filename = `${slug}-project-brief.pdf`;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function buildExportableBriefMarkdown(
  analysis: ScopeAnalysis,
  includeChecklist = true
): string {
  const structured = resolveStructuredBrief(analysis);
  const lines: string[] = [
    `# Project Brief: ${analysis.title}`,
    `Client: ${analysis.clientName}`,
    '',
    '## CONFIRMED INFORMATION',
    '### 1. Project Overview',
    structured.project_overview,
    '',
  ];

  if (structured.project_objectives.length > 0) {
    lines.push('### 2. Project Objectives', ...structured.project_objectives.map((o) => `- ${o}`), '');
  }

  lines.push(
    '### Confirmed Requirements (Evidence-Backed Only)',
    ...(structured.confirmed_requirements.length > 0
      ? structured.confirmed_requirements.map((r) => `- **${r.requirement_name}** — Verified evidence: ${r.exact_evidence}`)
      : ['- No requirements confirmed yet.']),
    ''
  );

  if (structured.functional_requirements.length > 0) {
    lines.push(
      '### Functional Requirements',
      ...structured.functional_requirements.map((r) => `- ${r.requirement_name} (${r.evidence}): ${r.details}`),
      ''
    );
  }

  if (structured.non_functional_requirements.length > 0) {
    lines.push(
      '### Non-Functional Requirements',
      ...structured.non_functional_requirements.map((r) => `- ${r.requirement_name} (${r.evidence}): ${r.details}`),
      ''
    );
  }

  if (structured.expected_features.length > 0) {
    lines.push('### Expected Features', ...structured.expected_features.map((f) => `- ${f}`), '');
  }

  if (structured.technology_requirements.length > 0) {
    lines.push('### Technology Requirements', ...structured.technology_requirements.map((t) => `- ${t}`), '');
  }

  if (structured.client_responsibilities.length > 0) {
    lines.push('### Client Responsibilities', ...structured.client_responsibilities.map((c) => `- ${c}`), '');
  }

  if (includeChecklist) {
    lines.push(
      '## DELIVERABLES CHECKLIST',
      ...(structured.deliverables.length > 0
        ? structured.deliverables.map(
            (d) => `- [${d.status}] **${d.name}** (${d.related_requirement}): ${d.description}`
          )
        : ['- No deliverables confirmed yet.']),
      ''
    );
  }

  lines.push(
    '## INFORMATION NEEDING CLARIFICATION',
    ...(structured.pending_clarification_points.length > 0
      ? structured.pending_clarification_points.map(
          (q) => `- [${q.status}] **${q.requirement_name}**: ${q.question}`
        )
      : ['- No pending clarification points.']),
    '',
    '## UNSUPPORTED ASSUMPTIONS',
    ...(structured.unsupported_assumptions.length > 0
      ? structured.unsupported_assumptions.map(
          (u) => `- **${u.requirement_name}**: ${u.inferred_requirement} — ${u.reason_unsupported}`
        )
      : ['- No unsupported assumptions logged.']),
    '',
    '## CONFLICTING INFORMATION',
    ...(structured.conflicting_requirements.length > 0
      ? structured.conflicting_requirements.map(
          (c) => `- **${c.requirement_name}**: "${c.evidence_a}" vs "${c.evidence_b}" — ${c.explanation}`
        )
      : ['- No conflicting statements detected.']),
    ''
  );

  if (structured.project_limitations_and_exclusions.length > 0 || structured.important_notes.length > 0) {
    lines.push(
      '## LIMITATIONS, EXCLUSIONS & IMPORTANT NOTES',
      ...structured.project_limitations_and_exclusions.map((l) => `- ${l}`),
      ...structured.important_notes.map((n) => `- ${n}`)
    );
  }

  return lines.join('\n');
}
