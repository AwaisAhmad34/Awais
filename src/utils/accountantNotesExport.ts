import { jsPDF } from 'jspdf';
import {
  type AccountantQuickNote,
  QUICK_NOTE_CATEGORY_META,
  QUICK_NOTE_PRIORITY_META,
  formatShortNoteTimestamp,
  normalizeQuickNotePriority,
  sortQuickNotes,
} from './accountantQuickNotes';
import { formatAccountingNumber } from './accountingFormat';
import { formatPrintRequestTimestamp } from './voucherPrintUtils';

export interface AccountantNotesExportContext {
  notes: AccountantQuickNote[];
  schoolName?: string;
  campusScopeLabel: string;
  statusFilterLabel?: string;
  priorityFilterLabel?: string;
  categoryFilterLabel?: string;
  searchQuery?: string;
  exportedBy?: string;
  generatedAt?: Date;
}

export interface AccountantNotesExportMeta {
  rows: AccountantQuickNote[];
  schoolName: string;
  campusScopeLabel: string;
  statusFilterLabel: string;
  priorityFilterLabel: string;
  categoryFilterLabel: string;
  searchQuery: string;
  exportedBy: string;
  generatedAtLabel: string;
  totalCount: number;
  openCount: number;
  completedCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  pinnedCount: number;
  totalFlaggedAmount: number;
}

export interface AccountantNotesPdfExportResult {
  filename: string;
  rowCount: number;
  totalPages: number;
  totalFlaggedAmount: number;
}

function sanitizePdfText(value: unknown): string {
  // Replace non-Latin-1 printable characters safely for standard Helvetica PDF fonts while preserving spaces/punctuation
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '-')
    .trim();
}

export function buildAccountantNotesExportFilename(
  campusScopeLabel: string,
  dateInput: Date = new Date()
): string {
  const safeDate = Number.isNaN(dateInput.getTime()) ? new Date() : dateInput;
  const slug = String(campusScopeLabel || 'all-campuses')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'campus';
  const y = safeDate.getFullYear();
  const m = String(safeDate.getMonth() + 1).padStart(2, '0');
  const d = String(safeDate.getDate()).padStart(2, '0');
  const hh = String(safeDate.getHours()).padStart(2, '0');
  const mm = String(safeDate.getMinutes()).padStart(2, '0');
  return `campus-reminders-summary-${slug}-${y}${m}${d}-${hh}${mm}.pdf`;
}

export function buildAccountantNotesSummaryMeta(
  context: AccountantNotesExportContext
): AccountantNotesExportMeta {
  const sortedRows = sortQuickNotes(context.notes || []);
  let openCount = 0;
  let completedCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let pinnedCount = 0;
  let totalFlaggedAmount = 0;

  for (const note of sortedRows) {
    if (!note) continue;
    if (note.completed) completedCount += 1;
    else openCount += 1;

    if (note.pinned && !note.completed) pinnedCount += 1;

    const p = normalizeQuickNotePriority(note.priority);
    if (p === 'high') highCount += 1;
    else if (p === 'medium') mediumCount += 1;
    else lowCount += 1;

    if (typeof note.amount === 'number' && Number.isFinite(note.amount) && note.amount > 0) {
      totalFlaggedAmount += note.amount;
    }
  }

  return {
    rows: sortedRows,
    schoolName: String(context.schoolName || 'A+ School System').trim() || 'A+ School System',
    campusScopeLabel: String(context.campusScopeLabel || 'All Campuses').trim() || 'All Campuses',
    statusFilterLabel: String(context.statusFilterLabel || 'Open').trim() || 'Open',
    priorityFilterLabel: String(context.priorityFilterLabel || 'All Priorities').trim() || 'All Priorities',
    categoryFilterLabel: String(context.categoryFilterLabel || 'All Types').trim() || 'All Types',
    searchQuery: String(context.searchQuery || '').trim(),
    exportedBy: String(context.exportedBy || 'Campus Accountant').trim() || 'Campus Accountant',
    generatedAtLabel: formatPrintRequestTimestamp(context.generatedAt || new Date()),
    totalCount: sortedRows.length,
    openCount,
    completedCount,
    highCount,
    mediumCount,
    lowCount,
    pinnedCount,
    totalFlaggedAmount: Math.round(totalFlaggedAmount * 100) / 100,
  };
}

function getPriorityRgb(priority: 'high' | 'medium' | 'low'): [number, number, number] {
  if (priority === 'high') return [220, 38, 38]; // Crimson
  if (priority === 'medium') return [217, 119, 6]; // Amber
  return [22, 163, 74]; // Emerald
}

export function buildAccountantNotesPdfDocument(context: AccountantNotesExportContext): {
  doc: jsPDF;
  meta: AccountantNotesExportMeta;
  filename: string;
} {
  const meta = buildAccountantNotesSummaryMeta(context);
  const filename = buildAccountantNotesExportFilename(meta.campusScopeLabel, context.generatedAt);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const footerReservedHeight = 14;

  // Institutional Banner Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, margin, contentWidth, 23, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(sanitizePdfText(meta.schoolName), margin + 5, margin + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text('Campus Reminders & Accountant Audit Notes Summary', margin + 5, margin + 14.5);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    sanitizePdfText(`Scope: ${meta.campusScopeLabel}  |  Prepared by: ${meta.exportedBy}`),
    margin + 5,
    margin + 19.5
  );

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(7.5);
  doc.text(sanitizePdfText(`Generated: ${meta.generatedAtLabel}`), pageWidth - margin - 4, margin + 8.5, {
    align: 'right',
  });

  let y = margin + 27;

  // Active Filter Criteria Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, y, contentWidth, 10, 'FD');

  const filterParts = [
    `Status: ${meta.statusFilterLabel}`,
    `Priority: ${meta.priorityFilterLabel}`,
    `Type: ${meta.categoryFilterLabel}`,
    meta.searchQuery ? `Keyword: "${meta.searchQuery}"` : 'Keyword: None',
  ];
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('ACTIVE FILTERS:', margin + 3, y + 6.3);
  doc.setFont('helvetica', 'normal');
  doc.text(sanitizePdfText(filterParts.join('   |   ')), margin + 29, y + 6.3);

  y += 13;

  // Summary KPI Ribbon (5 cards)
  const kpiItems = [
    { label: 'Total Reminders', value: String(meta.totalCount), rgb: [15, 23, 42] as [number, number, number] },
    { label: 'Open Pending', value: String(meta.openCount), rgb: [79, 70, 229] as [number, number, number] },
    { label: 'High Priority', value: String(meta.highCount), rgb: [220, 38, 38] as [number, number, number] },
    { label: 'Medium / Low', value: `${meta.mediumCount} / ${meta.lowCount}`, rgb: [217, 119, 6] as [number, number, number] },
    {
      label: 'Flagged PKR',
      value: meta.totalFlaggedAmount > 0 ? formatAccountingNumber(meta.totalFlaggedAmount) : '0.00',
      rgb: [15, 23, 42] as [number, number, number],
    },
  ];
  const gap = 2.5;
  const kpiW = (contentWidth - gap * (kpiItems.length - 1)) / kpiItems.length;
  kpiItems.forEach((kpi, idx) => {
    const x = margin + idx * (kpiW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(x, y, kpiW, 13, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 2.5, y + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(kpi.rgb[0], kpi.rgb[1], kpi.rgb[2]);
    doc.text(sanitizePdfText(kpi.value), x + 2.5, y + 10.3);
  });

  y += 17;

  // Table Geometry (total width = 186mm on 210mm A4)
  const colWidths = {
    seq: 8,
    priority: 18,
    statusType: 29,
    note: 77,
    amount: 27,
    updated: 27,
  };

  const drawTableHeader = (startY: number): number => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, startY, contentWidth, 8, 'FD');
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);

    let cx = margin;
    doc.text('#', cx + 2, startY + 5.3);
    cx += colWidths.seq;
    doc.text('PRIORITY', cx + 2, startY + 5.3);
    cx += colWidths.priority;
    doc.text('STATUS / TYPE', cx + 2, startY + 5.3);
    cx += colWidths.statusType;
    doc.text('CAMPUS REMINDER & AUDIT NOTE', cx + 2, startY + 5.3);
    cx += colWidths.note;
    doc.text('AMOUNT (PKR)', cx + colWidths.amount - 2, startY + 5.3, { align: 'right' });
    cx += colWidths.amount;
    doc.text('UPDATED / BY', cx + 2, startY + 5.3);
    return startY + 8;
  };

  y = drawTableHeader(y);

  if (meta.rows.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 16, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No reminders or audit notes matched the active filter criteria.',
      margin + contentWidth / 2,
      y + 9.5,
      { align: 'center' }
    );
  } else {
    meta.rows.forEach((note, index) => {
      const normalizedPriority = normalizeQuickNotePriority(note.priority);
      const priorityMeta = QUICK_NOTE_PRIORITY_META[normalizedPriority];
      const catMeta = QUICK_NOTE_CATEGORY_META[note.category];

      const cashCertPart =
        note.cashCountCertNo && note.cashCountCertNo !== note.voucherRef
          ? `  |  Cash: ${note.cashCountCertNo}`
          : '';
      const headerLine = sanitizePdfText(
        `${note.campusName}${note.voucherRef ? `  |  Ref: ${note.voucherRef}` : ''}${cashCertPart}`
      );
      const noteTextLines = doc.splitTextToSize(
        sanitizePdfText(note.text),
        colWidths.note - 4
      ) as string[];
      const campusLines = doc.splitTextToSize(headerLine, colWidths.note - 4) as string[];

      const lineCount = Math.max(2, noteTextLines.length + campusLines.length);
      const rowHeight = Math.max(12, lineCount * 3.8 + 4.5);

      if (y + rowHeight > pageHeight - footerReservedHeight) {
        doc.addPage();
        y = margin;
        y = drawTableHeader(y);
      }

      if (index % 2 === 1) {
        doc.setFillColor(250, 251, 253);
      } else {
        doc.setFillColor(255, 255, 255);
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, rowHeight, 'FD');

      let cx = margin;

      // 1. Sequence
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(String(index + 1), cx + 2, y + 5.2);
      cx += colWidths.seq;

      // 2. Priority Color Tag
      const [pr, pg, pb] = getPriorityRgb(normalizedPriority);
      doc.setFillColor(pr, pg, pb);
      doc.rect(cx + 2, y + 3.2, 2.2, 2.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(pr, pg, pb);
      doc.text(priorityMeta.label.toUpperCase(), cx + 5.5, y + 5.2);
      cx += colWidths.priority;

      // 3. Status & Category
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(note.completed ? 100 : 15, note.completed ? 116 : 23, note.completed ? 139 : 42);
      doc.text(note.completed ? 'Completed' : note.pinned ? 'Open (Pinned)' : 'Open', cx + 2, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.setTextColor(71, 85, 105);
      doc.text(sanitizePdfText(catMeta?.shortLabel || note.category), cx + 2, y + 9);
      cx += colWidths.statusType;

      // 4. Campus / Ref + Note text
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(71, 85, 105);
      let textY = y + 4.8;
      campusLines.forEach((line) => {
        doc.text(line, cx + 2, textY);
        textY += 3.5;
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.7);
      doc.setTextColor(15, 23, 42);
      noteTextLines.forEach((line) => {
        doc.text(line, cx + 2, textY);
        textY += 3.7;
      });
      cx += colWidths.note;

      // 5. Flagged PKR Amount
      doc.setFont('helvetica', note.amount !== undefined ? 'bold' : 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      const amountDisplay =
        note.amount !== undefined ? formatAccountingNumber(note.amount) : '-';
      doc.text(amountDisplay, cx + colWidths.amount - 2, y + 5.2, { align: 'right' });
      cx += colWidths.amount;

      // 6. Updated & Author
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(71, 85, 105);
      doc.text(sanitizePdfText(formatShortNoteTimestamp(note.updatedAt)), cx + 2, y + 5);
      const authorShort = sanitizePdfText(note.authorName).slice(0, 18);
      doc.setFontSize(6.6);
      doc.setTextColor(100, 116, 139);
      doc.text(authorShort, cx + 2, y + 9);

      y += rowHeight;
    });
  }

  // Page Footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 10, pageWidth - margin, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(`${meta.schoolName} · Campus Accountant Audit Summary`),
      margin,
      pageHeight - 5.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 5.5, {
      align: 'right',
    });
  }

  return { doc, meta, filename };
}

export function exportAccountantNotesPdf(
  context: AccountantNotesExportContext
): AccountantNotesPdfExportResult {
  const { doc, meta, filename } = buildAccountantNotesPdfDocument(context);
  doc.save(filename);
  return {
    filename,
    rowCount: meta.totalCount,
    totalPages: doc.getNumberOfPages(),
    totalFlaggedAmount: meta.totalFlaggedAmount,
  };
}
