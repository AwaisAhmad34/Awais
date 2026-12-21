import { jsPDF } from 'jspdf';
import type {
  CampusPeriodLockRecord,
  MonthClosingReadinessReport,
} from './fiscalPeriodClosing';
import type { AccountantQuickNote } from './accountantQuickNotes';
import { formatAccountingNumber } from './accountingFormat';
import { formatPrintRequestTimestamp } from './voucherPrintUtils';

export interface ClosingAuditPackPdfInput {
  schoolName: string;
  campusLabel: string;
  report: MonthClosingReadinessReport;
  lockRecord?: CampusPeriodLockRecord | null;
  openNotes: AccountantQuickNote[];
  preparedBy: string;
}

export function buildClosingAuditPackFilename(campusCode: string, yearMonth: string): string {
  const safeCampus = String(campusCode || 'CAMPUS')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toUpperCase();
  const safeYm = String(yearMonth || '').replace(/[^0-9-]/g, '');
  return `MonthEnd_Closing_AuditPack_${safeCampus}_${safeYm}.pdf`;
}

export async function generateClosingAuditPackPdf(
  input: ClosingAuditPackPdfInput
): Promise<{ fileName: string }> {
  const { schoolName, campusLabel, report, lockRecord, openNotes, preparedBy } = input;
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

  // Top Band
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(String(schoolName || 'Institutional Ledger').toUpperCase(), margin + 5, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `MONTH-END CLOSING & AUDIT SIGN-OFF PACK  ·  ${report.monthLabel.toUpperCase()}`,
    margin + 5,
    y + 14
  );
  doc.setFontSize(8);
  doc.text(
    `Scope: ${campusLabel}  |  Generated: ${formatPrintRequestTimestamp(new Date())}`,
    margin + 5,
    y + 19
  );
  y += 27;

  // Lock & Governance Status Box
  const isLocked = lockRecord?.status === 'Locked';
  doc.setFillColor(isLocked ? 236 : 254, isLocked ? 253 : 243, isLocked ? 245 : 199);
  doc.setDrawColor(isLocked ? 16 : 245, isLocked ? 185 : 158, isLocked ? 129 : 11);
  doc.rect(margin, y, contentWidth, isLocked && lockRecord?.overrideUsed ? 22 : 16, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    isLocked
      ? `PERIOD STATUS: CLOSED & LOCKED (${lockRecord?.monthLabel || report.monthLabel})`
      : `PERIOD STATUS: OPEN — ${report.readyToClose ? 'READY TO CLOSE' : `${report.totalBlockers} BLOCKER(S) PENDING`}`,
    margin + 4,
    y + 6
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  if (isLocked && lockRecord) {
    doc.text(
      `Signed Off By: ${lockRecord.lockedBy || preparedBy} (${lockRecord.lockedByRole || 'Controller'}) on ${
        lockRecord.lockedAt ? lockRecord.lockedAt.slice(0, 16).replace('T', ' ') : 'N/A'
      }`,
      margin + 4,
      y + 11.5
    );
    if (lockRecord.overrideUsed && lockRecord.overrideReason) {
      doc.setTextColor(180, 83, 9);
      doc.text(
        `Controlled Override Applied (${lockRecord.unresolvedAtClose || 0} blocker(s)): ${lockRecord.overrideReason.slice(0, 95)}`,
        margin + 4,
        y + 17
      );
    }
    y += isLocked && lockRecord?.overrideUsed ? 26 : 20;
  } else {
    doc.text(
      `Window: ${report.startDate} to ${report.endDate}  ·  Prepared By: ${preparedBy}`,
      margin + 4,
      y + 11.5
    );
    y += 20;
  }

  // Summary Metrics Strip (4 Boxes)
  const boxW = (contentWidth - 9) / 4;
  const metrics = [
    {
      label: 'VOUCHERS IN MONTH',
      value: `${report.stats.totalVouchers} (${report.stats.approvedVouchers} App)`,
    },
    {
      label: 'TOTAL BOOK VOLUME',
      value: `PKR ${formatAccountingNumber(report.stats.totalDebit)}`,
    },
    {
      label: 'BANK CLEARANCE',
      value: `${report.stats.bankClearedCount}/${report.stats.bankVoucherCount} Cleared`,
    },
    {
      label: 'CASH SAFE CERT',
      value: report.stats.latestCashCertNo
        ? `${report.stats.latestCashCertNo} (${report.stats.latestCashStatus || 'Verified'})`
        : 'Pending Count',
    },
  ];

  metrics.forEach((m, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, y, boxW, 14, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(m.label, x + 2.5, y + 5);
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(String(m.value).slice(0, 24), x + 2.5, y + 10.8);
  });
  y += 19;

  // Section 1: Control Gate Readiness Checklist
  ensureSpace(40);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Month-End Control Gate Verification Checklist', margin, y);
  y += 4;

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.rect(margin, y, contentWidth, 7, 'FD');
  doc.setFontSize(8);
  doc.text('Control Gate', margin + 3, y + 4.8);
  doc.text('Status', margin + 82, y + 4.8);
  doc.text('Verification Details', margin + 108, y + 4.8);
  y += 7;

  report.blockerItems.forEach((item) => {
    const detailLines = doc.splitTextToSize(item.detail, contentWidth - 111);
    const rowH = Math.max(8, detailLines.length * 4.2 + 3.5);
    ensureSpace(rowH + 4);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, rowH, 'D');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(item.title, 76), margin + 3, y + 4.6);

    doc.setTextColor(item.passed ? 5 : 185, item.passed ? 150 : 28, item.passed ? 105 : 28);
    doc.text(item.passed ? 'PASSED' : 'BLOCKER', margin + 82, y + 4.6);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(detailLines, margin + 108, y + 4.6);
    y += rowH;
  });
  y += 6;

  // Section 2: Open Audit & Quick Notes Register
  ensureSpace(30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Active Audit Notes & Exception Follow-Ups (${openNotes.length})`, margin, y);
  y += 4;

  if (openNotes.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No open audit reminders or unresolved quick notes remain for this campus.', margin, y + 4);
    y += 10;
  } else {
    openNotes.slice(0, 12).forEach((note) => {
      const refStr = [note.voucherRef, note.cashCountCertNo].filter(Boolean).join(' / ');
      const lineText = `${String(note.priority || 'medium').toUpperCase()}${
        refStr ? ` [${refStr}]` : ''
      } — ${note.text}`;
      const wrapped = doc.splitTextToSize(lineText, contentWidth - 6);
      const rowH = Math.max(7, wrapped.length * 4 + 3);
      ensureSpace(rowH + 3);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, rowH, 'D');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 41, 59);
      doc.text(wrapped, margin + 3, y + 4.5);
      y += rowH;
    });
    y += 5;
  }

  // Section 3: Official Sign-off Signatures
  ensureSpace(32);
  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Official Month-End Certification & Authorizing Signatures', margin, y);
  y += 8;

  const sigW = (contentWidth - 12) / 3;
  const signers = [
    { role: 'Prepared By (Campus Accountant)', name: preparedBy },
    {
      role: 'Verified By (Finance Controller)',
      name: lockRecord?.lockedBy || '______________________',
    },
    { role: 'Reviewed By (Internal Audit / Principal)', name: '______________________' },
  ];

  signers.forEach((sig, i) => {
    const sx = margin + i * (sigW + 6);
    doc.setDrawColor(100, 116, 139);
    doc.line(sx, y + 12, sx + sigW, y + 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(sig.name.slice(0, 30), sx, y + 16.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(sig.role, sx, y + 20.5);
  });

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Accord Ledger Month-End Close Audit Pack  ·  ${campusLabel} (${report.yearMonth})`,
      margin,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin - 18, pageHeight - 8);
  }

  const fileName = buildClosingAuditPackFilename(
    report.campusId === 'all' ? 'CONSOLIDATED' : report.campusId,
    report.yearMonth
  );
  doc.save(fileName);
  return { fileName };
}
