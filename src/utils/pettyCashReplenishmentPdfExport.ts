import { jsPDF } from 'jspdf';
import type { PettyCashTransaction, Transaction } from '../core/aplusEngine';
import type { CampusReplenishmentSnapshot, ReplenishmentAccountOption } from './pettyCashReplenishment';
import { formatAccountingNumber } from './accountingFormat';
import { formatPrintRequestTimestamp } from './voucherPrintUtils';

export interface PettyCashReplenishmentPdfInput {
  schoolName: string;
  snapshot: CampusReplenishmentSnapshot;
  selectedSlips: PettyCashTransaction[];
  fundingSource: 'CPV' | 'BPV';
  debitAccount: ReplenishmentAccountOption;
  creditAccount: ReplenishmentAccountOption;
  replenishmentAmount: number;
  voucherNoPreview?: string;
  voucherStatus?: string;
  preparedBy: string;
  chequeNo?: string;
  remarks?: string;
  linkedVoucher?: Transaction | null;
}

export function buildReplenishmentPdfFilename(campusCode: string, dateIso?: string): string {
  const safeCampus = String(campusCode || 'CAMPUS')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toUpperCase();
  const safeDate = String(dateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return `Petty_Cash_Replenishment_${safeCampus}_${safeDate}.pdf`;
}

export async function generatePettyCashReplenishmentPdf(
  input: PettyCashReplenishmentPdfInput
): Promise<{ fileName: string }> {
  const {
    schoolName,
    snapshot,
    selectedSlips,
    fundingSource,
    debitAccount,
    creditAccount,
    replenishmentAmount,
    voucherNoPreview,
    voucherStatus = 'Pending Controller Approval',
    preparedBy,
    chequeNo,
    remarks,
  } = input;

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
  let y = 14;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 20) {
      doc.addPage();
      y = 16;
    }
  };

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 25, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(String(schoolName || 'Accord Ledger').toUpperCase(), margin + 5, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `PETTY CASH IMPREST REPLENISHMENT REQUEST & HANDOFF SHEET`,
    margin + 5,
    y + 14.5
  );
  doc.setFontSize(7.5);
  doc.text(
    `Campus: ${snapshot.campusName} (${snapshot.campusCode})  |  Ref: ${
      voucherNoPreview || 'DRAFT'
    }  |  Generated: ${formatPrintRequestTimestamp(new Date())}`,
    margin + 5,
    y + 20.5
  );
  y += 30;

  // Governance banner
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(245, 158, 11);
  doc.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, 'FD');
  doc.setTextColor(146, 64, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`WORKFLOW STATUS: ${voucherStatus.toUpperCase()}`, margin + 4, y + 5.8);
  y += 14;

  // Imprest float reconciliation boxes
  const boxW = (contentWidth - 9) / 4;
  const kpis = [
    { label: 'IMPREST FLOAT', val: `PKR ${formatAccountingNumber(snapshot.floatAmount)}` },
    { label: 'CURRENT BALANCE', val: `PKR ${formatAccountingNumber(snapshot.currentBalance)}` },
    { label: 'SLIPS COVERED', val: `${selectedSlips.length} slips` },
    { label: 'REQUEST AMOUNT', val: `PKR ${formatAccountingNumber(replenishmentAmount)}` },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, boxW, 15, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, y + 5.2);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(k.val, x + 3, y + 11.4);
  });
  y += 17.5;
  const projectedBalance = (Number(snapshot.currentBalance) || 0) + (Number(replenishmentAmount) || 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Projected Balance After Controller Approval: PKR ${formatAccountingNumber(projectedBalance)} (vs Imprest Float PKR ${formatAccountingNumber(snapshot.floatAmount)})`,
    margin,
    y + 1.5
  );
  y += 6.5;

  // Journal entry preview
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`BALANCED DOUBLE-ENTRY PREVIEW (${fundingSource})`, margin, y);
  y += 4;

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 7, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text('ACCOUNT CODE & HEAD', margin + 2.5, y + 4.8);
  doc.text('DEBIT (PKR)', pageWidth - margin - 52, y + 4.8, { align: 'right' });
  doc.text('CREDIT (PKR)', pageWidth - margin - 4, y + 4.8, { align: 'right' });
  y += 7;

  const lines = [
    {
      label: `${debitAccount.code} — ${debitAccount.name}`,
      dr: formatAccountingNumber(replenishmentAmount),
      cr: '-',
    },
    {
      label: `${creditAccount.code} — ${creditAccount.name}${chequeNo ? ` (Ref: ${chequeNo})` : ''}`,
      dr: '-',
      cr: formatAccountingNumber(replenishmentAmount),
    },
  ];
  doc.setFont('helvetica', 'normal');
  for (const line of lines) {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 7, pageWidth - margin, y + 7);
    doc.setTextColor(15, 23, 42);
    doc.text(line.label, margin + 2.5, y + 4.8);
    doc.text(line.dr, pageWidth - margin - 52, y + 4.8, { align: 'right' });
    doc.text(line.cr, pageWidth - margin - 4, y + 4.8, { align: 'right' });
    y += 7;
  }
  y += 6;

  // Category breakdown
  const catMap = new Map<string, { count: number; amount: number }>();
  for (const s of selectedSlips) {
    const key = String(s.category || 'General Expense').trim() || 'General Expense';
    const prev = catMap.get(key) || { count: 0, amount: 0 };
    catMap.set(key, { count: prev.count + 1, amount: prev.amount + (Number(s.amount) || 0) });
  }
  const cats = Array.from(catMap.entries()).sort((a, b) => b[1].amount - a[1].amount);

  if (cats.length > 0) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('EXPENSE SUMMARY BY CATEGORY', margin, y);
    y += 4;
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text('CATEGORY', margin + 2.5, y + 4.5);
    doc.text('SLIPS', pageWidth - margin - 42, y + 4.5, { align: 'right' });
    doc.text('AMOUNT (PKR)', pageWidth - margin - 4, y + 4.5, { align: 'right' });
    y += 6.5;

    doc.setFont('helvetica', 'normal');
    for (const [cat, info] of cats) {
      ensureSpace(7);
      doc.setTextColor(30, 41, 59);
      doc.text(cat.slice(0, 58), margin + 2.5, y + 4.5);
      doc.text(String(info.count), pageWidth - margin - 42, y + 4.5, { align: 'right' });
      doc.text(formatAccountingNumber(info.amount), pageWidth - margin - 4, y + 4.5, {
        align: 'right',
      });
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y + 6.5, pageWidth - margin, y + 6.5);
      y += 6.5;
    }
    y += 6;
  }

  // Itemized slips table
  ensureSpace(20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`ITEMIZED PETTY CASH SLIPS (${selectedSlips.length})`, margin, y);
  y += 4;

  const drawSlipHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(255, 255, 255);
    doc.text('DATE', margin + 2, y + 4.4);
    doc.text('TR / SLIP', margin + 24, y + 4.4);
    doc.text('CATEGORY', margin + 48, y + 4.4);
    doc.text('DESCRIPTION / PAYEE', margin + 90, y + 4.4);
    doc.text('AMOUNT', pageWidth - margin - 2.5, y + 4.4, { align: 'right' });
    y += 6.5;
  };
  drawSlipHeader();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  selectedSlips.forEach((s, idx) => {
    if (y + 6.5 > pageHeight - 24) {
      doc.addPage();
      y = 16;
      drawSlipHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
    }
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, 6.2, 'F');
    }
    doc.setTextColor(30, 41, 59);
    doc.text(String(s.date || '-').slice(0, 10), margin + 2, y + 4.4);
    doc.text(
      String(s.trNo ? `TR-${s.trNo}` : s.voucherNo || s.id).slice(0, 14),
      margin + 24,
      y + 4.4
    );
    doc.text(String(s.category || '-').slice(0, 23), margin + 48, y + 4.4);
    doc.text(String(s.narration || s.payee || '-').slice(0, 40), margin + 90, y + 4.4);
    doc.text(formatAccountingNumber(Number(s.amount) || 0), pageWidth - margin - 2.5, y + 4.4, {
      align: 'right',
    });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 6.2, pageWidth - margin, y + 6.2);
    y += 6.2;
  });

  if (remarks?.trim()) {
    ensureSpace(14);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('REMARKS:', margin, y + 4);
    doc.setFont('helvetica', 'normal');
    doc.text(remarks.trim().slice(0, 140), margin + 18, y + 4);
    y += 8;
  }

  // Signature block
  ensureSpace(28);
  y += 12;
  const sigW = (contentWidth - 16) / 3;
  const sigLabels = [
    { role: 'Branch Accountant', sub: preparedBy || 'Prepared by' },
    { role: 'Campus Head / Principal', sub: 'Verified & Recommended' },
    { role: 'Finance Controller', sub: 'Approved for Posting' },
  ];
  sigLabels.forEach((sig, idx) => {
    const x = margin + idx * (sigW + 8);
    doc.setDrawColor(100, 116, 139);
    doc.line(x, y + 10, x + sigW, y + 10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sig.role, x, y + 14.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(sig.sub, x, y + 18.5);
  });

  const totalPages = doc.getNumberOfPages();
  const footStamp = `Accord Ledger • Petty Cash Replenishment • ${snapshot.campusCode}`;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(footStamp, margin, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  const fileName = buildReplenishmentPdfFilename(snapshot.campusCode);
  doc.save(fileName);
  return { fileName };
}
