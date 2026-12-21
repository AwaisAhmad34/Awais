import { jsPDF } from 'jspdf';
import { formatAccountingInteger } from './accountingFormat';
import { formatPrintRequestTimestamp } from './voucherPrintUtils';
import type { AccountantQuickNote } from './accountantQuickNotes';

export interface BudgetVariancePdfDeptRow {
  deptCode: string;
  groupCode: string;
  departmentName: string;
  budgetedExpense: number;
  actualExpense: number;
  varianceAmount: number;
  utilizationPct: number;
  status: 'OVER_BUDGET' | 'NEAR_LIMIT' | 'FAVORABLE';
}

export interface BudgetVariancePdfInput {
  schoolName: string;
  campusLabel: string;
  horizon: 'annual' | 'quarterly' | 'monthly';
  departmentRows: BudgetVariancePdfDeptRow[];
  totals: {
    totalBudget: number;
    totalActual: number;
    totalVariance: number;
    overallUtilization: number;
    overBudgetCount: number;
    nearLimitCount: number;
  };
  exceptionNotes: AccountantQuickNote[];
  preparedBy: string;
}

export function buildBudgetVariancePdfFilename(
  campusCode: string,
  horizon: string
): string {
  const safeCampus = String(campusCode || 'ALL')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toUpperCase();
  const safeHorizon = String(horizon || 'annual').toUpperCase();
  return `Budget_Variance_Exceptions_${safeCampus}_${safeHorizon}_${new Date().toISOString().slice(0, 10)}.pdf`;
}

export async function generateBudgetVariancePdf(
  input: BudgetVariancePdfInput
): Promise<{ fileName: string }> {
  const { schoolName, campusLabel, horizon, departmentRows, totals, exceptionNotes, preparedBy } = input;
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
  doc.rect(margin, y, contentWidth, 23, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(String(schoolName || 'Institutional Ledger').toUpperCase(), margin + 5, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `DEPARTMENTAL BUDGET VARIANCE & EXCEPTION SUMMARY  ·  ${horizon.toUpperCase()} VIEW`,
    margin + 5,
    y + 14
  );
  doc.setFontSize(7.5);
  doc.text(
    `Scope: ${campusLabel}  |  Prepared by: ${preparedBy}  |  Generated: ${formatPrintRequestTimestamp(new Date())}`,
    margin + 5,
    y + 19.5
  );
  y += 28;

  // Executive KPI Strip
  const boxW = (contentWidth - 9) / 4;
  const kpis = [
    { label: 'Allocated Budget', value: `PKR ${formatAccountingInteger(totals.totalBudget)}` },
    { label: 'Actual Expense', value: `PKR ${formatAccountingInteger(totals.totalActual)}` },
    { label: 'Net Variance', value: `PKR ${formatAccountingInteger(totals.totalVariance)}` },
    { label: 'Utilization', value: `${totals.overallUtilization}% (${totals.overBudgetCount} Over)` },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, y, boxW, 14, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 2.5, y + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, x + 2.5, y + 10.5);
  });
  y += 20;

  // Departmental Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Institutional Expense Departments (500-1 to 500-9)', margin, y);
  y += 4;

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 7, 'F');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text('Group', margin + 2, y + 4.7);
  doc.text('Department', margin + 17, y + 4.7);
  doc.text('Budget', margin + 104, y + 4.7, { align: 'right' });
  doc.text('Actual', margin + 128, y + 4.7, { align: 'right' });
  doc.text('Variance', margin + 152, y + 4.7, { align: 'right' });
  doc.text('Status', margin + contentWidth - 2, y + 4.7, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  for (const row of departmentRows) {
    ensureSpace(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(row.groupCode, margin + 2, y + 4.3);
    doc.text(row.departmentName.slice(0, 39), margin + 17, y + 4.3);
    doc.text(formatAccountingInteger(row.budgetedExpense), margin + 104, y + 4.3, { align: 'right' });
    doc.text(formatAccountingInteger(row.actualExpense), margin + 128, y + 4.3, { align: 'right' });
    doc.text(formatAccountingInteger(row.varianceAmount), margin + 152, y + 4.3, { align: 'right' });

    const statusText =
      row.status === 'OVER_BUDGET'
        ? `Over (${row.utilizationPct}%)`
        : row.status === 'NEAR_LIMIT'
        ? `Near (${row.utilizationPct}%)`
        : `OK (${row.utilizationPct}%)`;
    if (row.status === 'OVER_BUDGET') doc.setTextColor(185, 28, 28);
    else if (row.status === 'NEAR_LIMIT') doc.setTextColor(180, 83, 9);
    else doc.setTextColor(21, 128, 61);
    doc.text(statusText, margin + contentWidth - 2, y + 4.3, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 6, margin + contentWidth, y + 6);
    y += 6;
  }
  y += 8;

  // Logged Budget Exception Quick Notes
  ensureSpace(18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Logged Budget Exception & Threshold Quick Notes', margin, y);
  y += 5;

  if (exceptionNotes.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No open budget overrun or threshold exception notes recorded for this campus.', margin, y + 3);
    y += 10;
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    for (const note of exceptionNotes.slice(0, 25)) {
      const wrapped = doc.splitTextToSize(
        `${note.voucherRef ? `[${note.voucherRef}] ` : ''}${note.text}`,
        contentWidth - 6
      );
      const blockH = wrapped.length * 4 + 4;
      ensureSpace(blockH + 2);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, contentWidth, blockH, 'FD');
      doc.setTextColor(15, 23, 42);
      doc.text(wrapped, margin + 3, y + 4.5);
      y += blockH + 2;
    }
  }

  y += 12;
  ensureSpace(24);
  const sigW = (contentWidth - 12) / 3;
  ['Prepared By (Accountant)', 'Reviewed By (Campus Head)', 'Finance Controller'].forEach(
    (label, idx) => {
      const x = margin + idx * (sigW + 6);
      doc.setDrawColor(100, 116, 139);
      doc.line(x, y + 10, x + sigW, y + 10);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      doc.text(label, x + sigW / 2, y + 14.5, { align: 'center' });
    }
  );

  const fileName = buildBudgetVariancePdfFilename(campusLabel, horizon);
  doc.save(fileName);
  return { fileName };
}
