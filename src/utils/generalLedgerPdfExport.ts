import { jsPDF } from 'jspdf';

export interface LedgerPdfTransactionRow {
  date: string;
  voucherNo: string;
  narration: string;
  campusName?: string;
  ref?: string;
  debit: number;
  credit: number;
  runningBalance: number;
  runningSide?: string;
}

export interface LedgerPdfAccountEntry {
  head: {
    id?: string;
    code: string;
    name: string;
    category: string;
    accountType?: string;
  };
  openingBalance: number;
  openingSide: string;
  totalDebit: number;
  totalCredit: number;
  netChange: number;
  closingBalance: number;
  closingSide: string;
  hasActivity?: boolean;
  rows: LedgerPdfTransactionRow[];
}

export interface GeneralLedgerPdfMeta {
  organizationName: string;
  campusName: string;
  campusCode?: string;
  fiscalYear?: string;
  startDate: string;
  endDate: string;
  preparedBy?: string;
  preparedDate?: string;
  logoUrl?: string | null;
  orientation?: 'portrait' | 'landscape';
}

export interface SingleAccountLedgerPdfPayload extends GeneralLedgerPdfMeta {
  ledger: LedgerPdfAccountEntry;
  fileName?: string;
}

export interface AllAccountsLedgerPdfPayload extends GeneralLedgerPdfMeta {
  ledgers: LedgerPdfAccountEntry[];
  viewMode: 'compact' | 'detailed';
  scopeLabel?: string;
  fileName?: string;
}

export interface LoadedPdfLogo {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
}

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatMoney(val: number): string {
  const num = Number(val) || 0;
  if (Object.is(num, -0) || Math.abs(num) < 0.005) return '-';
  return num.toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatBalanceWithSide(val: number, side?: string): string {
  const abs = Math.abs(Number(val) || 0);
  if (abs < 0.005) return '-';
  return `${formatMoney(abs)}${side ? ` ${side}` : ''}`;
}

function formatSlashDate(raw?: string): string {
  const s = String(raw || '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return s;
}

function formatPreparedDate(raw?: string): string {
  if (raw && raw.trim()) return raw.trim();
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[now.getMonth()] || 'Jan';
  return `${day} ${mon} ${now.getFullYear()}`;
}

function formatTimestamp(): string {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[now.getMonth()] || 'Jan';
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${day} ${mon} ${now.getFullYear()}, ${hh}:${mm}:${ss}`;
}

function cleanCampusDisplayName(campusName: string, orgName: string): string {
  const raw = String(campusName || 'Main Campus').trim();
  if (/all campuses/i.test(raw)) return raw;
  const escapedOrg = orgName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = escapedOrg
    ? raw.replace(new RegExp(escapedOrg, 'gi'), '').replace(/\(\s*\)/g, '').trim()
    : raw;
  return stripped || raw;
}

export async function loadPdfLogoDataUrl(logoUrl?: string | null): Promise<LoadedPdfLogo | null> {
  const src = String(logoUrl || '').trim();
  if (!src) return null;
  if (src.startsWith('data:image/')) {
    return {
      dataUrl: src,
      format: src.includes('jpeg') || src.includes('jpg') ? 'JPEG' : 'PNG',
    };
  }
  try {
    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith('data:image/')) return null;
    return {
      dataUrl,
      format: blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'JPEG' : 'PNG',
    };
  } catch {
    return null;
  }
}

function drawPageFrame(doc: jsPDF, pageW: number, pageH: number, outerMargin: number) {
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, pageH, 'F');
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.rect(outerMargin, outerMargin, pageW - outerMargin * 2, pageH - outerMargin * 2, 'S');
}

function drawTopOrgBar(
  doc: jsPDF,
  meta: GeneralLedgerPdfMeta,
  x: number,
  y: number,
  w: number
): number {
  const orgName = String(meta.organizationName || 'A+ School System').toUpperCase();
  const cleanCampus = cleanCampusDisplayName(meta.campusName, orgName);
  const campusCode = meta.campusCode ? ` (${String(meta.campusCode).toUpperCase()})` : '';
  const campusLine = /all campuses/i.test(cleanCampus)
    ? `Campus: ${cleanCampus}`
    : cleanCampus.includes('(')
      ? `Campus: ${cleanCampus}`
      : `Campus: ${cleanCampus}${campusCode}`;
  const periodText = `Period: ${formatSlashDate(meta.startDate)} to ${formatSlashDate(meta.endDate)}`;
  const fyText = meta.fiscalYear ? `FY ${String(meta.fiscalYear).replace(/^FY\s*/i, '')}` : 'FY 2026-2027';

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(orgName, x, y + 3.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(campusLine, x, y + 6.8);

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.text(fyText, x + w, y + 3.2, { align: 'right' });
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.0);
  doc.text(periodText, x + w, y + 6.8, { align: 'right' });

  const lineY = y + 9.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(x, lineY, x + w, lineY);
  return lineY + 3.2;
}

function drawTitleBand(
  doc: jsPDF,
  meta: GeneralLedgerPdfMeta,
  title: string,
  subtitle: string,
  x: number,
  y: number,
  w: number,
  logo?: LoadedPdfLogo | null
): number {
  const campusBoxW = Math.min(54, Math.max(44, w * 0.27));
  const campusBoxX = x + w - campusBoxW;
  const logoSize = 15;
  const hasLogo = Boolean(logo?.dataUrl);
  const textX = hasLogo ? x + logoSize + 4 : x;
  const titleMaxW = campusBoxX - textX - 4;

  // Compact circular-framed logo (never oversized!)
  if (hasLogo && logo?.dataUrl) {
    try {
      doc.setDrawColor(22, 101, 52);
      doc.setLineWidth(0.35);
      doc.setFillColor(255, 255, 255);
      doc.circle(x + logoSize / 2, y + logoSize / 2 + 1, logoSize / 2, 'FD');
      doc.addImage(logo.dataUrl, logo.format, x + 1, y + 2, logoSize - 2, logoSize - 2);
    } catch {
      // Fallback monogram if image bytes are unsupported
      doc.setFillColor(22, 101, 52);
      doc.circle(x + logoSize / 2, y + logoSize / 2 + 1, logoSize / 2, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('A+', x + logoSize / 2, y + logoSize / 2 + 2.2, { align: 'center' });
    }
  }

  doc.setTextColor(0, 0, 0);
  doc.setFont('times', 'bold');
  doc.setFontSize(14.5);
  const titleLines = doc.splitTextToSize(title.toUpperCase(), titleMaxW);
  let ty = y + 5.2;
  for (const line of titleLines) {
    doc.text(line, textX, ty);
    ty += 5.4;
  }

  const dateRange = `${formatSlashDate(meta.startDate)} to ${formatSlashDate(meta.endDate)}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(dateRange, textX, ty + 0.5);
  ty += 4.0;

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(55, 65, 81);
    const subLines = doc.splitTextToSize(subtitle, titleMaxW);
    for (const line of subLines) {
      doc.text(line, textX, ty);
      ty += 3.3;
    }
  }

  // Right CAMPUS NAME box (exact match to on-screen report)
  const campusLabel = String(meta.campusName || 'Main Campus').toUpperCase();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  const cLines = doc.splitTextToSize(campusLabel, campusBoxW - 4);
  const campusBoxH = Math.max(15, 7 + cLines.length * 3.4);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.setFillColor(255, 255, 255);
  doc.rect(campusBoxX, y + 0.5, campusBoxW, campusBoxH, 'FD');
  doc.line(campusBoxX, y + 6.0, campusBoxX + campusBoxW, y + 6.0);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.text('CAMPUS NAME', campusBoxX + campusBoxW / 2, y + 4.3, { align: 'center' });
  doc.setFontSize(7.2);
  let cy = y + 9.6;
  for (const line of cLines) {
    doc.text(line, campusBoxX + campusBoxW / 2, cy, { align: 'center' });
    cy += 3.4;
  }

  const nextY = Math.max(ty + 1.5, y + logoSize + 4.5, y + campusBoxH + 3.5);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(x, nextY, x + w, nextY);
  return nextY + 4;
}

/**
 * Draws the official 6-column signature block matching the user's rule:
 * - Prepared By: logged-in accountant name only
 * - Checked By, Verified By, Recommended By, Approved By: completely BLANK
 * - Date: prepared date
 * - NO stamp box
 */
function drawSignatureBlock(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  preparedBy: string,
  dateText: string
): number {
  const headers = [
    'Prepared By',
    'Checked By',
    'Verified By',
    'Recommended By',
    'Approved By',
    'Date',
  ];
  const colW = w / headers.length;
  const headerH = 6.5;
  const bodyH = 12.5;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, w, headerH + bodyH, 'FD');
  doc.line(x, y + headerH, x + w, y + headerH);

  for (let i = 0; i < headers.length; i++) {
    const cx = x + i * colW;
    if (i > 0) doc.line(cx, y, cx, y + headerH + bodyH);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.text(headers[i], cx + colW / 2, y + 4.3, { align: 'center' });
  }

  // Only Prepared By (index 0) and Date (index 5) are populated; all middle cells stay blank
  const cleanPrep = String(preparedBy || '').trim();
  if (cleanPrep) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(0, 0, 0);
    const prepLines = doc.splitTextToSize(cleanPrep, colW - 3);
    const startY = y + headerH + bodyH / 2 - ((prepLines.length - 1) * 1.4) + 1;
    prepLines.forEach((line: string, idx: number) => {
      doc.text(line, x + colW / 2, startY + idx * 2.9, { align: 'center' });
    });
  }

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(0, 0, 0);
  doc.text(formatPreparedDate(dateText), x + 5 * colW + colW / 2, y + headerH + bodyH / 2 + 1, {
    align: 'center',
  });

  return y + headerH + bodyH;
}

function drawFooters(doc: jsPDF, campusLabel: string, outerMargin: number) {
  const totalPages = doc.getNumberOfPages();
  const ts = formatTimestamp();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(90, 100, 115);
    doc.text(
      `${campusLabel} • Official Record • Page ${p} of ${totalPages} • Printed: ${ts}`,
      pageW / 2,
      pageH - outerMargin + 4.2,
      { align: 'center' }
    );
  }
}

interface ColDef {
  label: string;
  w: number;
  align: 'left' | 'center' | 'right';
}

function getTxColumns(contentW: number): ColDef[] {
  // Proportions match the on-screen Statement table exactly
  const base = [
    { label: 'S#', ratio: 0.045, align: 'center' as const },
    { label: 'Tr Date', ratio: 0.105, align: 'center' as const },
    { label: 'Voucher #', ratio: 0.135, align: 'center' as const },
    { label: 'Particulars / Narration', ratio: 0.275, align: 'left' as const },
    { label: 'Ref/Check', ratio: 0.115, align: 'center' as const },
    { label: 'Debit', ratio: 0.105, align: 'right' as const },
    { label: 'Credit', ratio: 0.105, align: 'right' as const },
    { label: 'Running Balance', ratio: 0.115, align: 'right' as const },
  ];
  return base.map((b) => ({ label: b.label, w: b.ratio * contentW, align: b.align }));
}

function getCompactColumns(contentW: number): ColDef[] {
  const base = [
    { label: 'Acc#', ratio: 0.095, align: 'center' as const },
    { label: 'Account Head Description', ratio: 0.295, align: 'left' as const },
    { label: 'Category', ratio: 0.09, align: 'center' as const },
    { label: 'Opening Bal', ratio: 0.105, align: 'right' as const },
    { label: 'Debit (PKR)', ratio: 0.10, align: 'right' as const },
    { label: 'Credit (PKR)', ratio: 0.10, align: 'right' as const },
    { label: 'Net Movement', ratio: 0.105, align: 'right' as const },
    { label: 'Closing Balance', ratio: 0.11, align: 'right' as const },
  ];
  return base.map((b) => ({ label: b.label, w: b.ratio * contentW, align: b.align }));
}

function drawTableHeader(
  doc: jsPDF,
  cols: ColDef[],
  x: number,
  y: number,
  contentW: number,
  rowH = 7.2
): number {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, contentW, rowH, 'FD');

  let cx = x;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(0, 0, 0);
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    if (i > 0) doc.line(cx, y, cx, y + rowH);
    const tx =
      col.align === 'right'
        ? cx + col.w - 1.5
        : col.align === 'center'
          ? cx + col.w / 2
          : cx + 1.6;
    doc.text(col.label, tx, y + 4.7, { align: col.align });
    cx += col.w;
  }
  return y + rowH;
}

function drawSingleLedgerTable(
  doc: jsPDF,
  ledger: LedgerPdfAccountEntry,
  meta: GeneralLedgerPdfMeta,
  startY: number,
  x: number,
  contentW: number,
  pageW: number,
  pageH: number,
  outerMargin: number,
  padX: number,
  bottomLimit: number,
  showAccountBanner: boolean
): number {
  const cols = getTxColumns(contentW);
  let y = startY;

  const ensureSpace = (needed: number, repeatHeader = true) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      drawPageFrame(doc, pageW, pageH, outerMargin);
      y = drawTopOrgBar(doc, meta, x, outerMargin + 4, contentW);
      if (showAccountBanner) {
        y = drawAccountBanner(doc, ledger, x, y, contentW);
      }
      if (repeatHeader) {
        y = drawTableHeader(doc, cols, x, y, contentW);
      }
    }
  };

  if (showAccountBanner) {
    ensureSpace(24, false);
    y = drawAccountBanner(doc, ledger, x, y, contentW);
  } else {
    ensureSpace(16, false);
  }

  y = drawTableHeader(doc, cols, x, y, contentW);

  // Opening B/F Row (italic)
  const openAmt = Math.abs(Number(ledger.openingBalance) || 0);
  const openSide = ledger.openingSide || 'Dr';
  const openDr = openSide === 'Dr' && openAmt >= 0.005 ? formatMoney(openAmt) : '-';
  const openCr = openSide === 'Cr' && openAmt >= 0.005 ? formatMoney(openAmt) : '-';
  const openBal = formatBalanceWithSide(openAmt, openSide);

  ensureSpace(6.8, true);
  drawTxRow(
    doc,
    cols,
    x,
    y,
    contentW,
    ['0', formatSlashDate(meta.startDate), 'OPENING-B/F', 'Balance B/F', '-', openDr, openCr, openBal],
    '',
    true
  );
  y += 6.8;

  // Transaction rows
  if (!ledger.rows || ledger.rows.length === 0) {
    ensureSpace(8, true);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(x, y, contentW, 8, 'S');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No transaction entries posted for this account in the specified date range.',
      x + contentW / 2,
      y + 5.1,
      { align: 'center' }
    );
    y += 8;
  } else {
    for (let i = 0; i < ledger.rows.length; i++) {
      const row = ledger.rows[i];
      const narration = String(row.narration || '-');
      const subCampus = String(row.campusName || '').trim();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      const narLines = doc.splitTextToSize(narration, cols[3].w - 3);
      const rowH = Math.max(6.8, narLines.length * 2.9 + (subCampus ? 3.2 : 1.6) + 1.8);

      ensureSpace(rowH, true);
      const side = row.runningSide || (row.runningBalance >= 0 ? 'Dr' : 'Cr');
      drawTxRow(
        doc,
        cols,
        x,
        y,
        contentW,
        [
          String(i + 1),
          formatSlashDate(row.date),
          String(row.voucherNo || '-'),
          narration,
          String(row.ref || '-'),
          row.debit > 0 ? formatMoney(row.debit) : '-',
          row.credit > 0 ? formatMoney(row.credit) : '-',
          formatBalanceWithSide(row.runningBalance, side),
        ],
        subCampus,
        false,
        rowH
      );
      y += rowH;
    }
  }

  // Totals Footer Row
  const totH = 7.4;
  ensureSpace(totH, false);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.setFillColor(248, 250, 252);
  doc.rect(x, y, contentW, totH, 'FD');

  const spanW = cols[0].w + cols[1].w + cols[2].w + cols[3].w + cols[4].w;
  const drX = x + spanW;
  const crX = drX + cols[5].w;
  const balX = crX + cols[6].w;
  doc.line(drX, y, drX, y + totH);
  doc.line(crX, y, crX, y + totH);
  doc.line(balX, y, balX, y + totH);

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text('Ledger Totals (PKR):', x + 2.2, y + 4.9);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.7);
  doc.text(formatMoney(ledger.totalDebit), drX + cols[5].w - 1.5, y + 4.9, { align: 'right' });
  doc.text(formatMoney(ledger.totalCredit), crX + cols[6].w - 1.5, y + 4.9, { align: 'right' });
  doc.text(
    formatBalanceWithSide(ledger.closingBalance, ledger.closingSide || 'Dr'),
    balX + cols[7].w - 1.5,
    y + 4.9,
    { align: 'right' }
  );

  void padX;
  return y + totH;
}

function drawAccountBanner(
  doc: jsPDF,
  ledger: LedgerPdfAccountEntry,
  x: number,
  y: number,
  contentW: number
): number {
  const bannerH = 8.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.setFillColor(248, 250, 252);
  doc.rect(x, y, contentW, bannerH, 'FD');

  doc.setTextColor(0, 0, 0);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.8);
  const codeTag = `Acc# ${ledger.head.code}`;
  doc.text(codeTag, x + 2, y + 5.2);
  const afterCode = x + Math.max(20, doc.getTextWidth(codeTag) + 4.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  const titleTxt = `${ledger.head.name} [${ledger.head.category}]`;
  const closingTxt = `Closing: ${formatBalanceWithSide(ledger.closingBalance, ledger.closingSide || 'Dr')}`;
  const openingTxt = `Opening: ${formatBalanceWithSide(ledger.openingBalance, ledger.openingSide || 'Dr')}`;
  const maxTitleW = contentW - (afterCode - x) - 62;
  const truncatedTitle = doc.splitTextToSize(titleTxt, Math.max(24, maxTitleW))[0] || titleTxt;
  doc.text(truncatedTitle, afterCode, y + 5.2);

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.5);
  doc.text(openingTxt, x + contentW - 34, y + 5.2, { align: 'right' });
  doc.setFont('courier', 'bold');
  doc.text(closingTxt, x + contentW - 2, y + 5.2, { align: 'right' });

  return y + bannerH;
}

function drawTxRow(
  doc: jsPDF,
  cols: ColDef[],
  x: number,
  y: number,
  contentW: number,
  values: string[],
  subCampus: string,
  italic: boolean,
  explicitRowH?: number
) {
  const rowH = explicitRowH ?? 6.8;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.26);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, contentW, rowH, 'FD');

  let cx = x;
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    if (i > 0) doc.line(cx, y, cx, y + rowH);

    doc.setTextColor(0, 0, 0);
    if (i === 3) {
      // Particulars / Narration (wrapped + optional gray campus subtitle)
      doc.setFont('helvetica', italic ? 'italic' : 'normal');
      doc.setFontSize(6.3);
      const lines = doc.splitTextToSize(values[i], col.w - 3);
      let ly = y + 3.4;
      for (const line of lines) {
        doc.text(line, cx + 1.5, ly);
        ly += 2.85;
      }
      if (subCampus) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.5);
        doc.setTextColor(107, 114, 128);
        doc.text(subCampus, cx + 1.5, Math.min(y + rowH - 1.3, ly + 0.3));
      }
    } else {
      const isMono = i === 0 || i === 1 || i === 2 || i >= 4;
      const isBold = i === 2 || i === 7;
      doc.setFont(
        isMono ? 'courier' : 'helvetica',
        italic ? (isBold ? 'bolditalic' : 'italic') : isBold ? 'bold' : 'normal'
      );
      doc.setFontSize(i === 4 ? 5.8 : 6.2);
      const tx =
        col.align === 'right'
          ? cx + col.w - 1.5
          : col.align === 'center'
            ? cx + col.w / 2
            : cx + 1.5;
      const clipped = doc.splitTextToSize(values[i], col.w - 2.4)[0] || values[i];
      doc.text(clipped, tx, y + rowH / 2 + 1.0, { align: col.align });
    }
    cx += col.w;
  }
}

export function buildSingleAccountLedgerPdfDoc(
  payload: SingleAccountLedgerPdfPayload,
  logo?: LoadedPdfLogo | null
): jsPDF {
  const orientation = payload.orientation || 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const outerMargin = 8;
  const padX = 5;
  const x = outerMargin + padX;
  const contentW = pageW - (outerMargin + padX) * 2;
  const bottomLimit = pageH - outerMargin - 8;

  drawPageFrame(doc, pageW, pageH, outerMargin);
  let y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);
  const accSubtitle = `Account Title: [${payload.ledger.head.code}] ${payload.ledger.head.name} (${payload.ledger.head.category})`;
  y = drawTitleBand(
    doc,
    payload,
    'General Ledger Account Statement',
    accSubtitle,
    x,
    y,
    contentW,
    logo
  );

  y = drawSingleLedgerTable(
    doc,
    payload.ledger,
    payload,
    y,
    x,
    contentW,
    pageW,
    pageH,
    outerMargin,
    padX,
    bottomLimit,
    false
  );

  // Signature block (Prepared By accountant name + Date only, others blank, no stamp box)
  const sigH = 22;
  if (y + 8 + sigH > bottomLimit) {
    doc.addPage();
    drawPageFrame(doc, pageW, pageH, outerMargin);
    y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);
  }
  drawSignatureBlock(
    doc,
    x,
    y + 8,
    contentW,
    payload.preparedBy || '',
    payload.preparedDate || ''
  );

  drawFooters(doc, payload.campusName || 'Campus', outerMargin);
  return doc;
}

export function buildAllAccountsLedgerPdfDoc(
  payload: AllAccountsLedgerPdfPayload,
  logo?: LoadedPdfLogo | null
): jsPDF {
  const orientation = payload.orientation || 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const outerMargin = 8;
  const padX = 5;
  const x = outerMargin + padX;
  const contentW = pageW - (outerMargin + padX) * 2;
  const bottomLimit = pageH - outerMargin - 8;

  drawPageFrame(doc, pageW, pageH, outerMargin);
  let y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);

  const viewLabel =
    payload.viewMode === 'compact' ? 'Compact Balances Summary' : 'Detailed Account Statements';
  const scopeDesc = payload.scopeLabel ? `${payload.scopeLabel} · ${viewLabel}` : viewLabel;
  y = drawTitleBand(
    doc,
    payload,
    'All Accounts General Ledger Register',
    scopeDesc,
    x,
    y,
    contentW,
    logo
  );

  const list = payload.ledgers || [];
  if (payload.viewMode === 'compact') {
    const cols = getCompactColumns(contentW);
    y = drawTableHeader(doc, cols, x, y, contentW);

    let totalDr = 0;
    let totalCr = 0;

    if (list.length === 0) {
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(x, y, contentW, 10, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('No account ledger matches the specified filter criteria.', x + contentW / 2, y + 6.2, {
        align: 'center',
      });
      y += 10;
    } else {
      for (const item of list) {
        totalDr += Number(item.totalDebit) || 0;
        totalCr += Number(item.totalCredit) || 0;

        const nameTxt = String(item.head.name || '');
        const subType = String(item.head.accountType || '').trim();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.3);
        const nameLines = doc.splitTextToSize(nameTxt, cols[1].w - 3);
        const rowH = Math.max(6.8, nameLines.length * 2.8 + (subType ? 3.2 : 1.4) + 1.8);

        if (y + rowH > bottomLimit) {
          doc.addPage();
          drawPageFrame(doc, pageW, pageH, outerMargin);
          y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);
          y = drawTableHeader(doc, cols, x, y, contentW);
        }

        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.25);
        doc.setFillColor(255, 255, 255);
        doc.rect(x, y, contentW, rowH, 'FD');

        const values = [
          String(item.head.code || ''),
          nameTxt,
          String(item.head.category || ''),
          formatBalanceWithSide(item.openingBalance, item.openingSide || 'Dr'),
          item.totalDebit > 0 ? formatMoney(item.totalDebit) : '-',
          item.totalCredit > 0 ? formatMoney(item.totalCredit) : '-',
          formatBalanceWithSide(item.netChange, item.closingSide || ''),
          formatBalanceWithSide(item.closingBalance, item.closingSide || 'Dr'),
        ];

        let cx = x;
        for (let i = 0; i < cols.length; i++) {
          const col = cols[i];
          if (i > 0) doc.line(cx, y, cx, y + rowH);
          doc.setTextColor(0, 0, 0);
          if (i === 1) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.2);
            let ly = y + 3.4;
            for (const line of nameLines) {
              doc.text(line, cx + 1.5, ly);
              ly += 2.8;
            }
            if (subType) {
              doc.setFont('courier', 'normal');
              doc.setFontSize(5.3);
              doc.setTextColor(100, 116, 139);
              doc.text(subType, cx + 1.5, Math.min(y + rowH - 1.2, ly + 0.3));
            }
          } else {
            const isMono = i === 0 || i >= 3;
            const isBold = i === 0 || i === 4 || i === 5 || i === 7;
            doc.setFont(isMono ? 'courier' : 'helvetica', isBold ? 'bold' : 'normal');
            doc.setFontSize(i === 2 ? 5.9 : 6.0);
            const tx =
              col.align === 'right'
                ? cx + col.w - 1.4
                : col.align === 'center'
                  ? cx + col.w / 2
                  : cx + 1.5;
            doc.text(values[i], tx, y + rowH / 2 + 1.0, { align: col.align });
          }
          cx += col.w;
        }
        y += rowH;
      }
    }

    // Totals row
    const totH = 7.4;
    if (y + totH > bottomLimit) {
      doc.addPage();
      drawPageFrame(doc, pageW, pageH, outerMargin);
      y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);
    }
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.45);
    doc.setFillColor(248, 250, 252);
    doc.rect(x, y, contentW, totH, 'FD');
    const spanW = cols[0].w + cols[1].w + cols[2].w + cols[3].w;
    const drX = x + spanW;
    const crX = drX + cols[4].w;
    const rightX = crX + cols[5].w;
    doc.line(drX, y, drX, y + totH);
    doc.line(crX, y, crX, y + totH);
    doc.line(rightX, y, rightX, y + totH);

    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text('TOTAL (PKR):', x + 2.2, y + 4.9);
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.text(formatMoney(totalDr), drX + cols[4].w - 1.4, y + 4.9, { align: 'right' });
    doc.text(formatMoney(totalCr), crX + cols[5].w - 1.4, y + 4.9, { align: 'right' });
    doc.text(`${list.length} Accounts Scheduled`, x + contentW - 1.8, y + 4.9, { align: 'right' });
    y += totH;
  } else {
    if (list.length === 0) {
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(x, y, contentW, 10, 'S');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('No account ledger matches the specified filter criteria.', x + contentW / 2, y + 6.2, {
        align: 'center',
      });
      y += 10;
    } else {
      for (let idx = 0; idx < list.length; idx++) {
        if (idx > 0) y += 6;
        y = drawSingleLedgerTable(
          doc,
          list[idx],
          payload,
          y,
          x,
          contentW,
          pageW,
          pageH,
          outerMargin,
          padX,
          bottomLimit,
          true
        );
      }
    }
  }

  // Signature block (Prepared By accountant name + Date only, others blank, no stamp box)
  const sigH = 22;
  if (y + 8 + sigH > bottomLimit) {
    doc.addPage();
    drawPageFrame(doc, pageW, pageH, outerMargin);
    y = drawTopOrgBar(doc, payload, x, outerMargin + 4, contentW);
  }
  drawSignatureBlock(
    doc,
    x,
    y + 8,
    contentW,
    payload.preparedBy || '',
    payload.preparedDate || ''
  );

  drawFooters(doc, payload.campusName || 'Campus', outerMargin);
  return doc;
}

export async function downloadSingleAccountLedgerPdf(
  payload: SingleAccountLedgerPdfPayload
): Promise<string> {
  const logo = await loadPdfLogoDataUrl(payload.logoUrl);
  const doc = buildSingleAccountLedgerPdfDoc(payload, logo);
  const safeName = (
    payload.fileName ||
    `Single_Ledger_${payload.ledger.head.code}_${payload.startDate}_to_${payload.endDate}.pdf`
  ).replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`;
  doc.save(finalName);
  return finalName;
}

export async function downloadAllAccountsLedgerPdf(
  payload: AllAccountsLedgerPdfPayload
): Promise<string> {
  const logo = await loadPdfLogoDataUrl(payload.logoUrl);
  const doc = buildAllAccountsLedgerPdfDoc(payload, logo);
  const safeName = (
    payload.fileName ||
    `All_Accounts_General_Ledger_Register_${payload.campusCode || 'Campus'}_${payload.startDate}_to_${payload.endDate}.pdf`
  ).replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`;
  doc.save(finalName);
  return finalName;
}
