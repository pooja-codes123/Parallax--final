import { buildBriefFromAnalysis } from './demoAnalyzer';
import {
  BriefDeliverable,
  DeliverableStatus,
  ScopeAnalysis,
  StructuredProjectBrief,
} from '../types/parallax';
import {
  loadRisksAndDependencies,
  ProjectDependency,
  ProjectRisk,
} from '../utils/riskAndDependencies';

import {
  loadScopeChangeRequests,
  ScopeChangeRequest,
} from '../utils/scopeChangeRequests';
import {
  loadScopeRegister,
  ProjectScopeRegister,
} from '../utils/scopeRegister';

export interface PdfExportOptions {
  includeChecklist?: boolean;
  briefVersionLabel?: string;
  generatedAt?: string;
  risks?: ProjectRisk[];
  dependencies?: ProjectDependency[];
  scopeChangeRequests?: ScopeChangeRequest[];
  scopeRegister?: ProjectScopeRegister;
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 48;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 54;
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
    .replace(/[\u2713\u2714]/g, '[x]')
    .replace(/[\u2717\u2718]/g, '[ ]')
    .replace(/\u2122/g, '(TM)')
    .replace(/\u00A9/g, '(c)')
    .replace(/\u00AE/g, '(R)')
    .replace(/\u00B0/g, ' deg')
    .replace(/[\u200B\uFEFF]/g, '')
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
  const factor = font === 'F2' ? 1.06 : 1.0;
  if ('ilI.,;:|!\' '.includes(ch)) return fontSize * 0.28 * factor;
  if ('mwMW'.includes(ch)) return fontSize * 0.78 * factor;
  if (ch >= 'A' && ch <= 'Z') return fontSize * 0.64 * factor;
  return fontSize * 0.52 * factor;
}

function estimateTextWidth(text: string, font: PdfFontKey, fontSize: number): number {
  let w = 0;
  const clean = sanitizePdfText(text);
  for (let i = 0; i < clean.length; i += 1) {
    w += estimateCharWidth(clean[i], font, fontSize);
  }
  return w;
}

function truncateToWidth(text: string, maxWidth: number, font: PdfFontKey, fontSize: number): string {
  const clean = sanitizePdfText(text).trim();
  if (!clean || estimateTextWidth(clean, font, fontSize) <= maxWidth) {
    return clean;
  }
  const ellipsis = '...';
  const targetWidth = Math.max(20, maxWidth - estimateTextWidth(ellipsis, font, fontSize));
  let out = '';
  for (let i = 0; i < clean.length; i += 1) {
    const candidate = out + clean[i];
    if (estimateTextWidth(candidate, font, fontSize) > targetWidth) {
      break;
    }
    out = candidate;
  }
  return `${out.trimEnd()}${ellipsis}`;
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

interface TableColumnSpec {
  title: string;
  width: number;
  font?: PdfFontKey;
  color?: [number, number, number];
}

class PdfDocumentBuilder {
  private pages: string[][] = [[]];
  private pageHasBody: boolean[] = [false];
  private cursorY = PAGE_HEIGHT - MARGIN_TOP;
  private titleHeader: string;
  private footerLeftLabel: string;

  constructor(titleHeader: string, footerLeftLabel = 'Confirmed-Only Scope Document') {
    this.titleHeader = sanitizePdfText(titleHeader);
    this.footerLeftLabel = sanitizePdfText(footerLeftLabel);
  }

  private currentPage(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private markBodyDrawn(): void {
    this.pageHasBody[this.pageHasBody.length - 1] = true;
  }

  private ensureSpace(neededHeight: number): void {
    if (this.cursorY - neededHeight < MARGIN_BOTTOM) {
      this.newPage();
    }
  }

  private newPage(): void {
    this.pages.push([]);
    this.pageHasBody.push(false);
    this.cursorY = PAGE_HEIGHT - MARGIN_TOP;
    const rightBrand = 'PARALLAX Brief';
    const rightBrandWidth = estimateTextWidth(rightBrand, 'F2', 8.3);
    const maxHeaderTitleWidth = CONTENT_WIDTH - rightBrandWidth - 18;
    const safeHeader = truncateToWidth(this.titleHeader, maxHeaderTitleWidth, 'F1', 8.3);
    this.drawText(MARGIN_X, PAGE_HEIGHT - 30, safeHeader, 'F1', 8.3, [0.46, 0.48, 0.45]);
    this.drawText(
      PAGE_WIDTH - MARGIN_X - rightBrandWidth,
      PAGE_HEIGHT - 30,
      rightBrand,
      'F2',
      8.3,
      [0.333, 0.463, 0.396]
    );
    this.drawLine(MARGIN_X, PAGE_HEIGHT - 36, PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 36, [0.89, 0.88, 0.85], 0.6);
  }

  private drawText(
    x: number,
    y: number,
    text: string,
    font: PdfFontKey,
    size: number,
    rgb: [number, number, number] = [0.204, 0.231, 0.22]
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

  addTitleBanner(
    projectTitle: string,
    clientName: string,
    generatedAt: string,
    versionLabel: string,
    metaLine: string
  ): void {
    const titleLines = wrapText(projectTitle, CONTENT_WIDTH - 28, 'F2', 17.5);
    const clientLineText = `Client: ${sanitizePdfText(clientName)}   |   Generated: ${sanitizePdfText(generatedAt)}`;
    const clientLines = wrapText(clientLineText, CONTENT_WIDTH - 28, 'F1', 9.4);
    const metaLines = wrapText(metaLine, CONTENT_WIDTH - 28, 'F2', 8.8);
    const boxHeight =
      46 +
      Math.max(1, titleLines.length) * 21 +
      Math.max(1, clientLines.length) * 14 +
      Math.max(1, metaLines.length) * 12.5 +
      10;
    this.ensureSpace(boxHeight + 10);
    this.markBodyDrawn();

    const boxBottom = this.cursorY - boxHeight;
    this.drawRectFill(MARGIN_X, boxBottom, CONTENT_WIDTH, boxHeight, [0.968, 0.961, 0.937], [0.89, 0.88, 0.85]);

    let y = this.cursorY - 20;
    this.drawText(MARGIN_X + 14, y, 'PARALLAX  |  CLIENT PROJECT BRIEF', 'F2', 8.5, [0.333, 0.463, 0.396]);
    const verText = `Brief Version: ${sanitizePdfText(versionLabel)}`;
    const verX = PAGE_WIDTH - MARGIN_X - 14 - estimateTextWidth(verText, 'F2', 8.5);
    this.drawText(verX, y, verText, 'F2', 8.5, [0.333, 0.463, 0.396]);

    y -= 22;
    for (const line of titleLines) {
      this.drawText(MARGIN_X + 14, y, line, 'F2', 17, [0.204, 0.231, 0.22]);
      y -= 21;
    }
    for (const cLine of clientLines) {
      this.drawText(MARGIN_X + 14, y - 2, cLine, 'F1', 9.4, [0.467, 0.478, 0.451]);
      y -= 14;
    }
    y -= 3;
    for (const mLine of metaLines) {
      this.drawText(MARGIN_X + 14, y, mLine, 'F2', 8.8, [0.333, 0.463, 0.396]);
      y -= 12.5;
    }
    this.cursorY = boxBottom - 14;
  }

  addCategoryDivider(label: string, accentRgb: [number, number, number]): void {
    // Keep divider paired with at least the first lines of content beneath it
    this.ensureSpace(64);
    this.markBodyDrawn();
    this.cursorY -= 6;
    this.drawRectFill(MARGIN_X, this.cursorY - 21, CONTENT_WIDTH, 22, accentRgb, [0.86, 0.85, 0.82]);
    this.drawText(MARGIN_X + 10, this.cursorY - 14, label, 'F2', 9.8, [0.204, 0.231, 0.22]);
    this.cursorY -= 30;
  }

  addSectionHeading(title: string): void {
    // Keep heading paired with content below to avoid orphaned headings at page bottoms
    this.ensureSpace(48);
    this.markBodyDrawn();
    this.cursorY -= 4;
    this.drawText(MARGIN_X, this.cursorY - 11, title, 'F2', 11.2, [0.204, 0.231, 0.22]);
    this.drawLine(MARGIN_X, this.cursorY - 16, PAGE_WIDTH - MARGIN_X, this.cursorY - 16, [0.89, 0.88, 0.85], 0.75);
    this.cursorY -= 24;
  }

  addParagraph(
    text: string,
    font: PdfFontKey = 'F1',
    size = 9.8,
    color: [number, number, number] = [0.204, 0.231, 0.22],
    indent = 0
  ): void {
    const lines = wrapText(text, CONTENT_WIDTH - indent, font, size);
    const lineHeight = size + 4.4;
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      this.markBodyDrawn();
      if (line) {
        this.drawText(MARGIN_X + indent, this.cursorY - size, line, font, size, color);
      }
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 4;
  }

  addBulletItem(title: string, detail?: string, badge?: string, quote?: string): void {
    const prefix = badge ? `[${badge}] ` : '- ';
    const fullHeader = `${prefix}${title}`;
    const titleLines = wrapText(fullHeader, CONTENT_WIDTH - 16, 'F2', 9.6);
    const quoteLines = quote ? wrapText(`Evidence quote: "${quote}"`, CONTENT_WIDTH - 24, 'F3', 8.4) : [];
    const detailLines = detail ? wrapText(detail, CONTENT_WIDTH - 24, 'F1', 9.1) : [];
    const needed = titleLines.length * 13 + quoteLines.length * 11.5 + detailLines.length * 12.5 + 8;
    this.ensureSpace(Math.min(needed, 95));
    this.markBodyDrawn();

    for (let i = 0; i < titleLines.length; i += 1) {
      this.ensureSpace(14);
      this.markBodyDrawn();
      this.drawText(MARGIN_X + (i === 0 ? 4 : 14), this.cursorY - 9.6, titleLines[i], 'F2', 9.6, [0.204, 0.231, 0.22]);
      this.cursorY -= 13.2;
    }
    for (const qLine of quoteLines) {
      this.ensureSpace(12);
      this.markBodyDrawn();
      this.drawText(MARGIN_X + 14, this.cursorY - 8.4, qLine, 'F3', 8.4, [0.25, 0.39, 0.32]);
      this.cursorY -= 11.8;
    }
    for (const dLine of detailLines) {
      this.ensureSpace(13);
      this.markBodyDrawn();
      this.drawText(MARGIN_X + 14, this.cursorY - 9.1, dLine, 'F1', 9.1, [0.4, 0.42, 0.39]);
      this.cursorY -= 12.4;
    }
    this.cursorY -= 4;
  }

  addGenericTable(
    columns: TableColumnSpec[],
    rows: string[][],
    headerBg: [number, number, number] = [0.91, 0.937, 0.91]
  ): void {
    if (rows.length === 0) return;

    const drawHeader = () => {
      this.ensureSpace(28);
      this.drawRectFill(MARGIN_X, this.cursorY - 20, CONTENT_WIDTH, 20, headerBg, [0.8, 0.82, 0.79]);
      let x = MARGIN_X;
      for (const col of columns) {
        this.drawText(x + 6, this.cursorY - 13, col.title, 'F2', 8.6, [0.204, 0.231, 0.22]);
        x += col.width;
      }
      this.cursorY -= 21;
    };

    drawHeader();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx];
      const wrappedCols = columns.map((col, cIdx) =>
        wrapText(row[cIdx] || '', Math.max(24, col.width - 12), col.font || 'F1', 8.4)
      );
      const maxLines = Math.max(1, ...wrappedCols.map((lines) => lines.length));
      const rowHeight = maxLines * 11.4 + 10;

      if (this.cursorY - rowHeight < MARGIN_BOTTOM) {
        this.newPage();
        drawHeader();
      }
      this.markBodyDrawn();

      const rowBottom = this.cursorY - rowHeight;
      const bg: [number, number, number] = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.975, 0.96];
      this.drawRectFill(MARGIN_X, rowBottom, CONTENT_WIDTH, rowHeight, bg, [0.89, 0.88, 0.85]);

      let x = MARGIN_X;
      for (let cIdx = 0; cIdx < columns.length; cIdx += 1) {
        const col = columns[cIdx];
        const lines = wrappedCols[cIdx];
        for (let lIdx = 0; lIdx < lines.length; lIdx += 1) {
          this.drawText(
            x + 6,
            this.cursorY - 12 - lIdx * 11.4,
            lines[lIdx],
            col.font || 'F1',
            8.4,
            col.color || [0.25, 0.28, 0.26]
          );
        }
        x += col.width;
      }

      this.cursorY = rowBottom;
    }

    this.cursorY -= 10;
  }

  addDeliverableTable(
    deliverables: Array<{
      name: string;
      description: string;
      related_requirement: string;
      status: DeliverableStatus;
    }>
  ): void {
    const colNameW = 144;
    const colReqW = 108;
    const colStatusW = 82;
    const colDescW = CONTENT_WIDTH - colNameW - colReqW - colStatusW;

    const drawHeader = () => {
      this.ensureSpace(28);
      this.drawRectFill(MARGIN_X, this.cursorY - 20, CONTENT_WIDTH, 20, [0.91, 0.937, 0.91], [0.725, 0.82, 0.76]);
      this.drawText(MARGIN_X + 6, this.cursorY - 13, 'Deliverable', 'F2', 8.8);
      this.drawText(MARGIN_X + colNameW + 6, this.cursorY - 13, 'Confirmed Req.', 'F2', 8.8);
      this.drawText(MARGIN_X + colNameW + colReqW + 6, this.cursorY - 13, 'Description / Scope', 'F2', 8.8);
      this.drawText(MARGIN_X + CONTENT_WIDTH - colStatusW + 4, this.cursorY - 13, 'Status', 'F2', 8.8);
      this.cursorY -= 21;
    };

    drawHeader();

    for (let idx = 0; idx < deliverables.length; idx += 1) {
      const item = deliverables[idx];
      const nameLines = wrapText(item.name, colNameW - 12, 'F2', 8.6);
      const reqLines = wrapText(item.related_requirement, colReqW - 12, 'F1', 8.4);
      const descLines = wrapText(item.description, colDescW - 12, 'F1', 8.4);
      const maxLines = Math.max(nameLines.length, reqLines.length, descLines.length, 1);
      const rowHeight = maxLines * 11.4 + 10;

      if (this.cursorY - rowHeight < MARGIN_BOTTOM) {
        this.newPage();
        drawHeader();
      }
      this.markBodyDrawn();

      const rowBottom = this.cursorY - rowHeight;
      const bg: [number, number, number] = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.975, 0.96];
      this.drawRectFill(MARGIN_X, rowBottom, CONTENT_WIDTH, rowHeight, bg, [0.89, 0.88, 0.85]);

      for (let i = 0; i < nameLines.length; i += 1) {
        this.drawText(MARGIN_X + 6, this.cursorY - 12 - i * 11.4, nameLines[i], 'F2', 8.6);
      }
      for (let i = 0; i < reqLines.length; i += 1) {
        this.drawText(MARGIN_X + colNameW + 6, this.cursorY - 12 - i * 11.4, reqLines[i], 'F1', 8.4, [0.35, 0.38, 0.36]);
      }
      for (let i = 0; i < descLines.length; i += 1) {
        this.drawText(MARGIN_X + colNameW + colReqW + 6, this.cursorY - 12 - i * 11.4, descLines[i], 'F1', 8.4, [0.35, 0.38, 0.36]);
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
        8.5,
        statusColor
      );

      this.cursorY = rowBottom;
    }

    this.cursorY -= 10;
  }

  buildPdfBytes(): Uint8Array {
    while (this.pages.length > 1 && !this.pageHasBody[this.pageHasBody.length - 1]) {
      this.pages.pop();
      this.pageHasBody.pop();
    }
    const totalPages = this.pages.length;

    for (let i = 0; i < totalPages; i += 1) {
      const pageStream = this.pages[i];
      const footerY = 28;
      pageStream.push(
        `q 0.890 0.880 0.850 RG 0.6 w ${MARGIN_X} 40 m ${PAGE_WIDTH - MARGIN_X} 40 l S Q`
      );
      const leftFooter = escapePdfLiteral(this.footerLeftLabel);
      const rightFooter = escapePdfLiteral(`Page ${i + 1} of ${totalPages}`);
      pageStream.push(
        `BT /F1 8.3 Tf 0.467 0.478 0.451 rg 1 0 0 1 ${MARGIN_X} ${footerY} Tm (${leftFooter}) Tj ET`
      );
      const rightX = PAGE_WIDTH - MARGIN_X - estimateTextWidth(`Page ${i + 1} of ${totalPages}`, 'F1', 8.3);
      pageStream.push(
        `BT /F1 8.3 Tf 0.467 0.478 0.451 rg 1 0 0 1 ${rightX.toFixed(2)} ${footerY} Tm (${rightFooter}) Tj ET`
      );
    }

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
  const versionLabel = options.briefVersionLabel?.trim() || 'Current Draft';
  const generatedTimestamp = options.generatedAt || structured.generated_at || analysis.brief.lastUpdated || Date.now();
  const generatedLabel = new Date(generatedTimestamp).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const storedRiskDeps = loadRisksAndDependencies(analysis.id);
  const risks = options.risks ?? storedRiskDeps.risks;
  const dependencies = options.dependencies ?? storedRiskDeps.dependencies;
  const storedRegister = loadScopeRegister(analysis.id);
  const scopeRegister = options.scopeRegister ?? storedRegister;
  const scopeChangeRequests = options.scopeChangeRequests ?? loadScopeChangeRequests(analysis.id);

  const unclearReqs = analysis.requirements.filter((r) => r.status === 'Unclear');
  const missingReqs = analysis.requirements.filter((r) => r.status === 'Missing');
  const pendingQuestions = analysis.clarifications.filter(
    (q) => q.status !== 'Answered' && q.status !== 'Deferred'
  );
  const workingAssumptions = analysis.brief.workingAssumptions.filter((a) => a.trim().length > 0);
  const unsupportedAssumptions = structured.unsupported_assumptions.filter(
    (u) => u.slot_id !== 'working_assumption'
  );

  const confirmedCount = structured.confirmed_requirements.length;
  const unclearCount = unclearReqs.length;
  const missingCount = missingReqs.length;
  const assumptionCount = workingAssumptions.length + unsupportedAssumptions.length;
  const conflictCount = structured.conflicting_requirements.length;

  const doc = new PdfDocumentBuilder(
    `${analysis.title} - Project Brief (${versionLabel})`,
    `Confirmed-Only Scope Document  |  ${versionLabel}`
  );

  doc.addTitleBanner(
    analysis.title,
    analysis.clientName,
    generatedLabel,
    versionLabel,
    `Confirmed: ${confirmedCount}   |   Unclear: ${unclearCount}   |   Missing: ${missingCount}   |   Assumptions: ${assumptionCount}   |   Conflicts: ${conflictCount}`
  );

  // 1. PROJECT OVERVIEW & CONFIRMED SCOPE
  doc.addCategoryDivider('1. CONFIRMED SCOPE & VERIFIED REQUIREMENTS', [0.863, 0.91, 0.875]);

  doc.addSectionHeading('Project Overview');
  doc.addParagraph(structured.project_overview);

  if (structured.project_objectives.length > 0) {
    doc.addSectionHeading('Project Objectives (Confirmed)');
    for (const obj of structured.project_objectives) {
      doc.addBulletItem(obj);
    }
  }

  doc.addSectionHeading('Confirmed Requirements & Supporting Client Evidence');
  if (structured.confirmed_requirements.length === 0) {
    doc.addParagraph(
      'No requirements are confirmed yet from verified client statements. All open items remain outside confirmed scope until clarified.'
    );
  } else {
    for (const req of structured.confirmed_requirements) {
      const supportingNote =
        req.supporting_context && req.supporting_context.length > 0
          ? `Context: ${req.supporting_context.slice(0, 2).join(' | ')}`
          : req.summary || undefined;
      doc.addBulletItem(
        `${req.requirement_name} [${req.category}]`,
        supportingNote,
        'CONFIRMED',
        req.exact_evidence
      );
    }
  }

  if (structured.functional_requirements.length > 0) {
    doc.addSectionHeading('Functional Requirements');
    for (const req of structured.functional_requirements) {
      doc.addBulletItem(req.requirement_name, req.details, undefined, req.evidence);
    }
  }

  if (structured.non_functional_requirements.length > 0) {
    doc.addSectionHeading('Non-Functional Requirements');
    for (const req of structured.non_functional_requirements) {
      doc.addBulletItem(req.requirement_name, req.details, undefined, req.evidence);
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

  // 2. DELIVERABLES & SCOPE CHECKLIST
  if (includeChecklist && structured.deliverables.length > 0) {
    doc.addCategoryDivider('2. DELIVERABLES & SCOPE CHECKLIST (CONFIRMED SCOPE ONLY)', [0.91, 0.937, 0.91]);
    const completedN = structured.deliverables.filter((d) => d.status === 'Completed').length;
    const inProgN = structured.deliverables.filter((d) => d.status === 'In Progress').length;
    const pendingN = structured.deliverables.filter((d) => d.status === 'Pending').length;
    doc.addParagraph(
      `Checklist Progress: ${completedN} Completed, ${inProgN} In Progress, ${pendingN} Pending (${structured.deliverables.length} total deliverables derived strictly from confirmed scope).`,
      'F2',
      9.2,
      [0.333, 0.463, 0.396]
    );
    doc.addDeliverableTable(structured.deliverables);
  }

  // 3. UNCLEAR REQUIREMENTS, MISSING INFORMATION & PENDING CLARIFICATIONS
  const hasClarificationBlock =
    unclearReqs.length > 0 || missingReqs.length > 0 || pendingQuestions.length > 0;

  if (hasClarificationBlock) {
    doc.addCategoryDivider(
      '3. OPEN ITEMS REQUIRING CONFIRMATION (EXCLUDED FROM CONFIRMED SCOPE)',
      [0.969, 0.937, 0.894]
    );

    if (unclearReqs.length > 0) {
      doc.addSectionHeading('Unclear Requirements');
      for (const req of unclearReqs) {
        const currentQuote = req.evidence || undefined;
        const details = req.missingInformation || req.explanation;
        doc.addBulletItem(
          `${req.name} [${req.category}]`,
          details,
          req.vagueTerm ? `UNCLEAR: "${req.vagueTerm}"` : 'UNCLEAR',
          currentQuote
        );
      }
    }

    if (missingReqs.length > 0) {
      doc.addSectionHeading('Missing Information');
      for (const req of missingReqs) {
        doc.addBulletItem(
          `${req.name} [${req.category}]`,
          req.missingInformation || req.explanation || 'No client statement found for this requirement.',
          'MISSING'
        );
      }
    }

    if (pendingQuestions.length > 0) {
      doc.addSectionHeading('Pending Clarification Questions');
      doc.addGenericTable(
        [
          { title: 'Requirement', width: 120, font: 'F2' },
          { title: 'Question for Client', width: 326, font: 'F1' },
          { title: 'Status', width: 70, font: 'F2', color: [0.55, 0.35, 0.17] },
        ],
        pendingQuestions.map((q) => [q.requirementName, q.question, q.status]),
        [0.969, 0.937, 0.894]
      );
    }
  }

  // 4. ASSUMPTIONS (STRICTLY SEPARATE SECTION)
  if (workingAssumptions.length > 0 || unsupportedAssumptions.length > 0) {
    doc.addCategoryDivider(
      '4. ASSUMPTIONS & UNSUPPORTED INFERENCES (NOT CONFIRMED SCOPE)',
      [0.969, 0.937, 0.894]
    );

    if (workingAssumptions.length > 0) {
      doc.addSectionHeading('Working Assumptions');
      for (const wa of workingAssumptions) {
        doc.addBulletItem(wa, 'Tracked separately until client explicitly confirms.', 'ASSUMPTION');
      }
    }

    if (unsupportedAssumptions.length > 0) {
      doc.addSectionHeading('Unsupported Inferences Flagged');
      for (const item of unsupportedAssumptions) {
        doc.addBulletItem(
          `${item.requirement_name}: ${item.inferred_requirement}`,
          item.reason_unsupported,
          'UNSUPPORTED'
        );
      }
    }
  }

  // 5. CONFLICTING INFORMATION (ONLY WHEN PRESENT)
  if (structured.conflicting_requirements.length > 0) {
    doc.addCategoryDivider('5. CONFLICTING INFORMATION (BLOCKED UNTIL RESOLVED)', [0.976, 0.925, 0.91]);
    for (const c of structured.conflicting_requirements) {
      doc.addBulletItem(
        c.requirement_name,
        `"${c.evidence_a}" vs "${c.evidence_b}" - ${c.explanation}`,
        'CONFLICT'
      );
    }
  }

  // 6. RISKS & DEPENDENCIES (WHEN AVAILABLE)
  if (risks.length > 0 || dependencies.length > 0) {
    doc.addCategoryDivider('6. PROJECT RISKS & DEPENDENCIES', [0.945, 0.941, 0.925]);

    if (risks.length > 0) {
      doc.addSectionHeading(`Recorded Project Risks (${risks.length})`);
      doc.addGenericTable(
        [
          { title: 'Risk & Mitigation', width: 226, font: 'F2' },
          { title: 'Impact', width: 170, font: 'F1' },
          { title: 'Priority', width: 60, font: 'F2', color: [0.608, 0.306, 0.22] },
          { title: 'Status', width: 60, font: 'F2' },
        ],
        risks.map((r) => [
          r.mitigation ? `${r.title} (Mitigation: ${r.mitigation})` : r.title,
          r.impact || r.description,
          r.priority,
          r.status,
        ]),
        [0.976, 0.925, 0.91]
      );
    }

    if (dependencies.length > 0) {
      doc.addSectionHeading(`Recorded Project Dependencies (${dependencies.length})`);
      doc.addGenericTable(
        [
          { title: 'Dependency', width: 256, font: 'F2' },
          { title: 'Owner', width: 95, font: 'F1' },
          { title: 'Due', width: 85, font: 'F1' },
          { title: 'Status', width: 80, font: 'F2', color: [0.21, 0.38, 0.28] },
        ],
        dependencies.map((d) => [
          d.description ? `${d.title} - ${d.description}` : d.title,
          d.responsibleParty,
          d.dueDate || 'Unscheduled',
          d.status,
        ]),
        [0.91, 0.937, 0.91]
      );
    }
  }

  // 7. IN-SCOPE & OUT-OF-SCOPE REGISTER (WHEN POPULATED)
  if (scopeRegister.inScope.length > 0 || scopeRegister.outOfScope.length > 0) {
    doc.addCategoryDivider('7. IN-SCOPE & OUT-OF-SCOPE REGISTER', [0.91, 0.937, 0.91]);

    if (scopeRegister.inScope.length > 0) {
      doc.addSectionHeading(`In-Scope Items (${scopeRegister.inScope.length})`);
      doc.addGenericTable(
        [
          { title: 'In-Scope Item & Notes', width: 306, font: 'F2' },
          { title: 'Source', width: 130, font: 'F1' },
          { title: 'Status', width: 80, font: 'F2', color: [0.21, 0.38, 0.28] },
        ],
        scopeRegister.inScope.map((item) => [
          item.description ? `${item.title} - ${item.description}` : item.title,
          item.sourceLabel,
          item.status,
        ]),
        [0.91, 0.937, 0.91]
      );
    }

    if (scopeRegister.outOfScope.length > 0) {
      doc.addSectionHeading(`Out-of-Scope Exclusions (${scopeRegister.outOfScope.length})`);
      doc.addGenericTable(
        [
          { title: 'Out-of-Scope Item', width: 186, font: 'F2' },
          { title: 'Exclusion Reason / Boundary', width: 210, font: 'F1' },
          { title: 'Source', width: 120, font: 'F2', color: [0.608, 0.306, 0.22] },
        ],
        scopeRegister.outOfScope.map((item) => [
          item.title,
          item.reason || item.explanation || 'Explicitly excluded from current delivery scope.',
          item.sourceLabel,
        ]),
        [0.976, 0.925, 0.91]
      );
    }
  }

  // 8. SCOPE CHANGE REQUESTS (STRICTLY SEPARATE FROM ORIGINAL CONFIRMED SCOPE)
  if (scopeChangeRequests.length > 0) {
    doc.addCategoryDivider(
      '8. SCOPE CHANGE REQUESTS (SEPARATE FROM ORIGINAL CONFIRMED SCOPE)',
      [0.969, 0.937, 0.894]
    );
    doc.addSectionHeading(`Tracked Scope Change Requests (${scopeChangeRequests.length})`);
    doc.addGenericTable(
      [
        { title: 'Change Request', width: 206, font: 'F2' },
        { title: 'Reason & Impact', width: 230, font: 'F1' },
        { title: 'Status', width: 80, font: 'F2', color: [0.55, 0.35, 0.17] },
      ],
      scopeChangeRequests.map((cr) => {
        const detailParts = [
          cr.description,
          cr.reason ? `Reason: ${cr.reason}` : '',
          cr.impact ? `Impact: ${cr.impact}` : '',
        ].filter(Boolean);
        return [cr.title, detailParts.join(' | ') || 'No impact details recorded.', cr.status];
      }),
      [0.969, 0.937, 0.894]
    );
  }

  // 9. LIMITATIONS, EXCLUSIONS & SCOPE NOTES
  if (
    structured.project_limitations_and_exclusions.length > 0 ||
    structured.important_notes.length > 0
  ) {
    doc.addSectionHeading('Limitations, Exclusions & Verification Notes');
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
  includeChecklist = true,
  options: PdfExportOptions = {}
): string {
  const structured = resolveStructuredBrief(analysis);
  const versionLabel = options.briefVersionLabel?.trim() || 'Current Draft';
  const storedRiskDeps = loadRisksAndDependencies(analysis.id);
  const risks = options.risks ?? storedRiskDeps.risks;
  const dependencies = options.dependencies ?? storedRiskDeps.dependencies;
  const storedRegister = loadScopeRegister(analysis.id);
  const scopeRegister = options.scopeRegister ?? storedRegister;
  const scopeChangeRequests = options.scopeChangeRequests ?? loadScopeChangeRequests(analysis.id);

  const lines: string[] = [
    `# Project Brief: ${analysis.title}`,
    `Client: ${analysis.clientName} | Version: ${versionLabel}`,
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

  if (includeChecklist && structured.deliverables.length > 0) {
    lines.push(
      '## DELIVERABLES CHECKLIST',
      ...structured.deliverables.map(
        (d) => `- [${d.status}] **${d.name}** (${d.related_requirement}): ${d.description}`
      ),
      ''
    );
  }

  if (structured.pending_clarification_points.length > 0) {
    lines.push(
      '## INFORMATION NEEDING CLARIFICATION',
      ...structured.pending_clarification_points.map(
        (q) => `- [${q.status}] **${q.requirement_name}**: ${q.question}`
      ),
      ''
    );
  }

  if (analysis.brief.workingAssumptions.length > 0 || structured.unsupported_assumptions.length > 0) {
    lines.push(
      '## ASSUMPTIONS & UNSUPPORTED INFERENCES',
      ...analysis.brief.workingAssumptions.map((wa) => `- [Working Assumption] ${wa}`),
      ...structured.unsupported_assumptions
        .filter((u) => u.slot_id !== 'working_assumption')
        .map((u) => `- **${u.requirement_name}**: ${u.inferred_requirement} — ${u.reason_unsupported}`),
      ''
    );
  }

  if (structured.conflicting_requirements.length > 0) {
    lines.push(
      '## CONFLICTING INFORMATION',
      ...structured.conflicting_requirements.map(
        (c) => `- **${c.requirement_name}**: "${c.evidence_a}" vs "${c.evidence_b}" — ${c.explanation}`
      ),
      ''
    );
  }

  if (risks.length > 0 || dependencies.length > 0) {
    lines.push('## RISKS & DEPENDENCIES');
    for (const r of risks) {
      lines.push(`- [Risk: ${r.priority} / ${r.status}] **${r.title}** — Impact: ${r.impact}`);
    }
    for (const d of dependencies) {
      lines.push(`- [Dependency: ${d.responsibleParty} / ${d.status}] **${d.title}**`);
    }
    lines.push('');
  }

  if (scopeRegister.inScope.length > 0 || scopeRegister.outOfScope.length > 0) {
    lines.push('## SCOPE REGISTER (IN-SCOPE & OUT-OF-SCOPE)');
    for (const item of scopeRegister.inScope) {
      lines.push(
        `- [In-Scope: ${item.status} | ${item.sourceLabel}] **${item.title}**${item.description ? ` — ${item.description}` : ''}`
      );
    }
    for (const item of scopeRegister.outOfScope) {
      lines.push(
        `- [Out-of-Scope | ${item.sourceLabel}] **${item.title}** — ${item.reason || item.explanation || 'Excluded from delivery scope.'}`
      );
    }
    lines.push('');
  }

  if (scopeChangeRequests.length > 0) {
    lines.push('## SCOPE CHANGE REQUESTS (SEPARATE FROM ORIGINAL CONFIRMED SCOPE)');
    for (const cr of scopeChangeRequests) {
      lines.push(
        `- [${cr.status}] **${cr.title}** — ${cr.description}${cr.impact ? ` (Impact: ${cr.impact})` : ''}`
      );
    }
    lines.push('');
  }

  if (structured.project_limitations_and_exclusions.length > 0 || structured.important_notes.length > 0) {
    lines.push(
      '## LIMITATIONS, EXCLUSIONS & IMPORTANT NOTES',
      ...structured.project_limitations_and_exclusions.map((l) => `- ${l}`),
      ...structured.important_notes.map((n) => `- ${n}`)
    );
  }

  return lines.join('\n');
}
