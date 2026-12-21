import { jsPDF } from 'jspdf';
import type {
  FiscalYearClosingRecord,
  YearEndReadinessReport,
  YearEndRolloverPreview,
} from './fiscalYearClosing';
import { formatAccountingNumber } from './accountingFormat';
import { formatPrintRequestTimestamp } from './voucherPrintUtils';

export interface YearEndClosingPdfInput {
  schoolName: string;
  campusLabel: string;
  readiness: YearEndReadinessReport;
  preview: YearEndRolloverPreview;
  closingRecord?: FiscalYearClosingRecord | null;
  preparedBy: string;
}

export function buildYearEndClosingPackFilename(
  campusCode: string,
  periodName: string
): string {
  const safeCampus = String(campusCode || 'CAMPUS')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toUpperCase();
  const safePeriod = String(periodName || 'FY')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toUpperCase();
  return `YearEnd_Closing_Rollover_${safeCampus}_${safePeriod}.pdf`;
}

export async function generateYearEndClosingPdf(
  input: YearEndClosingPdfInput
): Promise<{ fileName: string }> {
  const { schoolName, campusLabel, readiness, preview, closingRecord, preparedBy } = input;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
  };

  // Header Band
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(String(schoolName || 'Institutional Ledger').toUpperCase(), margin + 5, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `FISCAL YEAR-END CLOSING & BALANCE ROLLOVER PACK  ·  ${preview.periodName.toUpperCase()}`,
    margin + 5,
    y + 14.5
  );
  doc.setFontSize(7.5);
  doc.text(
    `Scope: ${campusLabel}  |  Period: ${preview.startDate} to ${preview.endDate}  |  Generated: ${formatPrintRequestTimestamp(new Date())}`,
    margin + 5,
    y + 20
  );
  y += 29;

  // Governance / Status Summary
  const isClosed = closingRecord?.status === 'Closed';
  doc.setFillColor(isClosed ? 236 : 254, isClosed ? 253 : 243, isClosed ? 245 : 199);
  doc.setDrawColor(isClosed ? 16 : 245, isClosed ? 185 : 158, isClosed ? 129 : 11);
  doc.rect(margin, y, contentWidth, isClosed && closingRecord?.overrideUsed ? 22 : 16, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    isClosed
      ? `STATUS: CLOSED & ROLLED OVER${closingRecord?.closingVoucherNo ? `  ·  Closing JV: ${closingRecord.closingVoucherNo}` : ''}`
      : 'STATUS: PRE-CLOSE DRAFT PREVIEW (NOT YET EXECUTED)',
    margin + 4,
    y + 6.5
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    isClosed
      ? `Closed by ${closingRecord?.closedBy} on ${closingRecord?.closedAt?.slice(0, 10) || ''}${
          closingRecord?.nextPeriodName ? `  |  Next FY: ${closingRecord.nextPeriodName}` : ''
        }`
      : `Prepared by ${preparedBy}  |  Open Blockers: ${readiness.totalBlockers}`,
    margin + 4,
    y + 12
  );
  if (isClosed && closingRecord?.overrideUsed && closingRecord?.overrideReason) {
    doc.setTextColor(153, 27, 27);
    doc.text(
      `Controller Override Reason: ${closingRecord.overrideReason}`.slice(0, 105),
      margin + 4,
      y + 17.5
    );
    doc.setTextColor(15, 23, 42);
  }
  y += isClosed && closingRecord?.overrideUsed ? 27 : 21;

  // Income Statement Summary Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('1. Profit & Loss Close Summary (Transferred to Equity)', margin, y);
  y += 4;

  const boxW = (contentWidth - 6) / 3;
  const kpis = [
    { label: 'Total Operating Revenue', value: `PKR ${formatAccountingNumber(preview.totalRevenue)}` },
    { label: 'Total Operating Expense', value: `PKR ${formatAccountingNumber(preview.totalExpense)}` },
    {
      label: preview.netSurplus >= 0 ? 'Net Surplus Transferred' : 'Net Deficit Transferred',
      value: `PKR ${formatAccountingNumber(preview.netSurplus)}`,
    },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, y, boxW, 14, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, x + 3, y + 10.8);
  });
  y += 20;

  // Target Retained Earnings Line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Retained Earnings / Equity Target: ${
      preview.retainedEarningsHead
        ? `${preview.retainedEarningsHead.code} — ${preview.retainedEarningsHead.name}`
        : 'Not assigned'
    }`,
    margin,
    y
  );
  y += 7;

  // Closing Journal Voucher Table
  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Closing Journal Voucher Entries (JV)', margin, y);
  y += 4;

  const drawTableHeader = (cols: Array<{ label: string; x: number; align?: 'left' | 'right' }>) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    cols.forEach((c) => doc.text(c.label, c.x, y + 4.8, { align: c.align || 'left' }));
    y += 7;
  };

  drawTableHeader([
    { label: 'Code', x: margin + 2 },
    { label: 'Account Head', x: margin + 24 },
    { label: 'Debit (PKR)', x: margin + contentWidth - 36, align: 'right' },
    { label: 'Credit (PKR)', x: margin + contentWidth - 2, align: 'right' },
  ]);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const jvLines = preview.closingJournalEntries.slice(0, 60);
  for (const line of jvLines) {
    ensureSpace(6);
    doc.setTextColor(15, 23, 42);
    doc.text(String(line.accountCode || ''), margin + 2, y + 4);
    doc.text(String(line.accountName || '').slice(0, 56), margin + 24, y + 4);
    doc.text(line.debit > 0 ? formatAccountingNumber(line.debit) : '—', margin + contentWidth - 36, y + 4, { align: 'right' });
    doc.text(line.credit > 0 ? formatAccountingNumber(line.credit) : '—', margin + contentWidth - 2, y + 4, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 5.5, margin + contentWidth, y + 5.5);
    y += 5.5;
  }

  // JV Totals Row
  ensureSpace(8);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('Total Closing Journal', margin + 24, y + 4.5);
  doc.text(formatAccountingNumber(preview.closingJournalTotalDr), margin + contentWidth - 36, y + 4.5, { align: 'right' });
  doc.text(formatAccountingNumber(preview.closingJournalTotalCr), margin + contentWidth - 2, y + 4.5, { align: 'right' });
  y += 12;

  // Rolled-Forward Opening Balance Sheet Table
  ensureSpace(24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. Carried-Forward Opening Balances (Next Fiscal Year)', margin, y);
  y += 4;

  drawTableHeader([
    { label: 'Code', x: margin + 2 },
    { label: 'Permanent Account Head (Asset / Liability / Equity)', x: margin + 24 },
    { label: 'Next Open Dr', x: margin + contentWidth - 36, align: 'right' },
    { label: 'Next Open Cr', x: margin + contentWidth - 2, align: 'right' },
  ]);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  for (const row of preview.permanentAccounts.slice(0, 80)) {
    if (row.nextOpeningDr === 0 && row.nextOpeningCr === 0) continue;
    ensureSpace(6);
    doc.setTextColor(15, 23, 42);
    doc.text(String(row.head.code || ''), margin + 2, y + 4);
    doc.text(`${row.head.name} (${row.category})`.slice(0, 56), margin + 24, y + 4);
    doc.text(row.nextOpeningDr > 0 ? formatAccountingNumber(row.nextOpeningDr) : '—', margin + contentWidth - 36, y + 4, { align: 'right' });
    doc.text(row.nextOpeningCr > 0 ? formatAccountingNumber(row.nextOpeningCr) : '—', margin + contentWidth - 2, y + 4, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 5.5, margin + contentWidth, y + 5.5);
    y += 5.5;
  }

  ensureSpace(10);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.text('Total Rolled-Forward Opening Balance', margin + 24, y + 4.5);
  doc.text(formatAccountingNumber(preview.nextOpeningTotalDr), margin + contentWidth - 36, y + 4.5, { align: 'right' });
  doc.text(formatAccountingNumber(preview.nextOpeningTotalCr), margin + contentWidth - 2, y + 4.5, { align: 'right' });
  y += 18;

  // Signatures Section
  ensureSpace(26);
  const sigW = (contentWidth - 12) / 3;
  const sigLabels = ['Prepared By (Accountant)', 'Approved By (Finance Controller)', 'External Auditor Verification'];
  sigLabels.forEach((lbl, idx) => {
    const x = margin + idx * (sigW + 6);
    doc.setDrawColor(100, 116, 139);
    doc.line(x, y + 12, x + sigW, y + 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(lbl, x + sigW / 2, y + 16.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('Signature & Date', x + sigW / 2, y + 20.5, { align: 'center' });
  });

  const fileName = buildYearEndClosingPackFilename(
    closingRecord?.campusCode || campusLabel,
    preview.periodName
  );
  doc.save(fileName);
  return { fileName };
}
