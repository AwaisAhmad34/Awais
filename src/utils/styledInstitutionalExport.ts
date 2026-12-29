import { jsPDF } from 'jspdf';
import {
  columnIndexToExcelLetters,
  encodeZipStore,
  sanitizeXmlText,
} from './ledgerAuditExport';
import {
  buildAccountFilterSummaryLabel,
  formatReportAmount,
  formatReportDisplayDate,
  type PettyCashExpenseCategoryOption,
  type PettyCashExpenseReportSignatures,
} from './pettyCashExpenseReportExport';

const utf8Encoder = new TextEncoder();

export interface StyledTableCell {
  value: string | number;
  align?: 'left' | 'center' | 'right';
  isNumeric?: boolean;
}

export interface StyledTableRow {
  kind: 'group' | 'detail' | 'subtotal' | 'total';
  cells: StyledTableCell[];
}

export interface StyledInstitutionalReportPayload {
  organizationName: string;
  campusName?: string;
  campusCode?: string;
  subTitle?: string;
  logoUrl?: string;
  bannerTitle: string;
  periodLabel: string;
  summaryRightLabel?: string;
  selectedAccounts?: string[];
  columns: Array<{
    header: string;
    widthWeight: number;
    excelWidth: number;
    align?: 'left' | 'center' | 'right';
    isNumeric?: boolean;
  }>;
  rows: StyledTableRow[];
  signatures?: PettyCashExpenseReportSignatures;
  showSignatures?: boolean;
  filePrefix: string;
  orientation?: 'portrait' | 'landscape';
}

function slugPart(raw: string): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function buildStyledReportFileName(
  prefix: string,
  campusCode: string | undefined,
  selectedAccounts: string[] | undefined,
  ext: 'xlsx' | 'pdf'
): string {
  const parts = [slugPart(prefix) || 'Institutional_Report'];
  if (campusCode) parts.push(slugPart(campusCode));
  const cleanSel = (selectedAccounts || []).filter((c) => c && c !== '__ALL__');
  if (cleanSel.length === 1) parts.push(slugPart(cleanSel[0]));
  else if (cleanSel.length > 1) parts.push(`${cleanSel.length}_Accounts`);
  const stamp = new Date().toISOString().slice(0, 10);
  parts.push(stamp);
  return `${parts.join('_')}.${ext}`;
}

export function extractVoucherAccountOptions(
  transactions: any[]
): PettyCashExpenseCategoryOption[] {
  const buckets = new Map<string, { count: number; total: number }>();
  for (const tx of transactions || []) {
    const entries = Array.isArray(tx?.entries) ? tx.entries : [];
    const seenInTx = new Set<string>();
    for (const entry of entries) {
      const code = String(entry?.accountCode || entry?.code || '').trim();
      const name = String(entry?.accountName || entry?.name || entry?.accountTitle || '').trim();
      const label = [code, name].filter(Boolean).join(' - ') || 'Uncategorized Account';
      const amt = Math.max(Number(entry?.debit) || 0, Number(entry?.credit) || 0);
      const prev = buckets.get(label) || { count: 0, total: 0 };
      if (!seenInTx.has(label)) {
        prev.count += 1;
        seenInTx.add(label);
      }
      prev.total += amt;
      buckets.set(label, prev);
    }
  }
  return Array.from(buckets.entries())
    .map(([category, info]) => ({ category, count: info.count, total: info.total }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

export function getTransactionAccountLabels(tx: any): string[] {
  const entries = Array.isArray(tx?.entries) ? tx.entries : [];
  return entries.map((entry: any) => {
    const code = String(entry?.accountCode || entry?.code || '').trim();
    const name = String(entry?.accountName || entry?.name || entry?.accountTitle || '').trim();
    return [code, name].filter(Boolean).join(' - ') || 'Uncategorized Account';
  });
}

export function filterTransactionsBySelectedAccounts<T>(
  transactions: T[],
  selectedAccounts: string[]
): T[] {
  const clean = (selectedAccounts || [])
    .map((s) => String(s || '').trim().toLowerCase())
    .filter((s) => s && s !== '__all__');
  if (clean.length === 0) return transactions;
  const set = new Set(clean);
  return (transactions || []).filter((tx) => {
    const labels = getTransactionAccountLabels(tx);
    return labels.some((l) => set.has(l.toLowerCase()));
  });
}

export function buildVoucherLedgerStyledPayload(params: {
  transactions: any[];
  campuses: Array<{ id: string; name: string; code?: string }>;
  organizationName: string;
  campusName?: string;
  campusCode?: string;
  subTitle?: string;
  logoUrl?: string;
  periodLabel: string;
  selectedAccounts?: string[];
  signatures?: PettyCashExpenseReportSignatures;
  showSignatures?: boolean;
  bannerTitle?: string;
}): StyledInstitutionalReportPayload {
  const {
    transactions,
    campuses,
    organizationName,
    campusName,
    campusCode,
    subTitle,
    logoUrl,
    periodLabel,
    selectedAccounts = [],
    signatures,
    showSignatures = false,
    bannerTitle = 'VOUCHER LEDGER REGISTER',
  } = params;

  const selSet = new Set(
    selectedAccounts.map((s) => s.trim().toLowerCase()).filter((s) => s && s !== '__all__')
  );
  const isSelective = selSet.size > 0;

  let totalDr = 0;
  let totalCr = 0;
  const rows: StyledTableRow[] = [];

  (transactions || []).forEach((tx, idx) => {
    const cMeta = (campuses || []).find((c) => c.id === tx.campusId);
    const vNo = String(tx.voucherNo || tx.id || `#${idx + 1}`);
    const vDate = formatReportDisplayDate(tx.date);
    const vType = String(tx.voucherType || '').trim();
    const narration = String(tx.narration || tx.description || '').trim();
    const txStatus = String(tx.status || '').trim();
    const allEntries = Array.isArray(tx.entries) ? tx.entries : [];
    const matchingEntries = isSelective
      ? allEntries.filter((e: any) => {
          const code = String(e?.accountCode || e?.code || '').trim();
          const name = String(e?.accountName || e?.name || e?.accountTitle || '').trim();
          const label = [code, name].filter(Boolean).join(' - ') || 'Uncategorized Account';
          return selSet.has(label.toLowerCase());
        })
      : allEntries;

    rows.push({
      kind: 'group',
      cells: [
        { value: String(idx + 1), align: 'center' },
        { value: vDate, align: 'center' },
        { value: vNo, align: 'center' },
        { value: vType || '-', align: 'center' },
        {
          value: [narration || 'Voucher Entry', cMeta?.name ? `(${cMeta.name})` : '', txStatus ? `[${txStatus}]` : '']
            .filter(Boolean)
            .join(' '),
          align: 'left',
        },
        { value: '', align: 'right' },
        { value: '', align: 'right' },
      ],
    });

    let vDr = 0;
    let vCr = 0;
    for (const entry of matchingEntries) {
      const code = String(entry?.accountCode || entry?.code || '').trim();
      const name = String(entry?.accountName || entry?.name || entry?.accountTitle || '').trim();
      const desc = String(entry?.description || entry?.narration || '').trim();
      const label = [code, name].filter(Boolean).join(' - ') || 'Account';
      const dr = Number(entry?.debit) || 0;
      const cr = Number(entry?.credit) || 0;
      vDr += dr;
      vCr += cr;
      rows.push({
        kind: 'detail',
        cells: [
          { value: '', align: 'center' },
          { value: vDate, align: 'center' },
          { value: code || '', align: 'center' },
          { value: vType, align: 'center' },
          { value: desc ? `${label} — ${desc}` : label, align: 'left' },
          { value: dr > 0 ? dr : 0, align: 'right', isNumeric: true },
          { value: cr > 0 ? cr : 0, align: 'right', isNumeric: true },
        ],
      });
    }

    totalDr += vDr;
    totalCr += vCr;
    rows.push({
      kind: 'subtotal',
      cells: [
        { value: '', align: 'center' },
        { value: '', align: 'center' },
        { value: '', align: 'center' },
        { value: '', align: 'center' },
        { value: `Subtotal (${vNo}):`, align: 'right' },
        { value: vDr, align: 'right', isNumeric: true },
        { value: vCr, align: 'right', isNumeric: true },
      ],
    });
  });

  rows.push({
    kind: 'total',
    cells: [
      { value: 'TOTAL', align: 'center' },
      { value: '', align: 'center' },
      { value: '', align: 'center' },
      { value: '', align: 'center' },
      { value: `${transactions.length} Voucher(s)`, align: 'center' },
      { value: totalDr, align: 'right', isNumeric: true },
      { value: totalCr, align: 'right', isNumeric: true },
    ],
  });

  return {
    organizationName,
    campusName,
    campusCode,
    subTitle,
    logoUrl,
    bannerTitle,
    periodLabel,
    summaryRightLabel: `Total Debit: PKR ${formatReportAmount(totalDr)} | Credit: PKR ${formatReportAmount(totalCr)}`,
    selectedAccounts,
    columns: [
      { header: 'Sr#', widthWeight: 7, excelWidth: 8, align: 'center' },
      { header: 'Dated', widthWeight: 14, excelWidth: 14, align: 'center' },
      { header: 'Code / V#', widthWeight: 16, excelWidth: 18, align: 'center' },
      { header: 'Type', widthWeight: 8, excelWidth: 9, align: 'center' },
      { header: 'Account Head & Description', widthWeight: 33, excelWidth: 46, align: 'left' },
      { header: 'Debit', widthWeight: 11, excelWidth: 16, align: 'right', isNumeric: true },
      { header: 'Credit', widthWeight: 11, excelWidth: 16, align: 'right', isNumeric: true },
    ],
    rows,
    signatures,
    showSignatures,
    filePrefix: 'Voucher_Ledger_Report',
    orientation: 'landscape',
  };
}

export function extractStyledTableFromDom(
  container: HTMLElement | null,
  fallbackHeaders: string[] = ['Description', 'Amount']
): { headers: string[]; rows: StyledTableRow[]; numericCols: Set<number> } {
  if (!container) {
    return { headers: fallbackHeaders, rows: [], numericCols: new Set() };
  }
  const tables = Array.from(container.querySelectorAll('table'));
  if (tables.length === 0) {
    return { headers: fallbackHeaders, rows: [], numericCols: new Set() };
  }
  const primary = tables.reduce((best, cur) => {
    const curScore = cur.querySelectorAll('tr').length;
    const bestScore = best.querySelectorAll('tr').length;
    return curScore > bestScore ? cur : best;
  }, tables[0]);

  const headerRows = Array.from(primary.querySelectorAll('thead tr'));
  let headers: string[] = [];
  if (headerRows.length > 0) {
    const lastHr = headerRows[headerRows.length - 1];
    headers = Array.from(lastHr.querySelectorAll('th, td')).map((el) =>
      String(el.textContent || '').replace(/\s+/g, ' ').trim()
    );
  }
  const bodyRows = Array.from(primary.querySelectorAll('tbody tr, tfoot tr'));
  const colCount = Math.max(
    headers.length,
    ...bodyRows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).reduce(
        (sum, cell) => sum + (Number(cell.getAttribute('colspan')) || 1),
        0
      )
    ),
    2
  );
  if (headers.length < colCount) {
    while (headers.length < colCount) headers.push(`Col ${headers.length + 1}`);
  }

  const numericCols = new Set<number>();
  const rows: StyledTableRow[] = [];

  for (const tr of bodyRows) {
    const cellEls = Array.from(tr.querySelectorAll('th, td'));
    if (cellEls.length === 0) continue;
    const rawCells: StyledTableCell[] = [];
    for (const el of cellEls) {
      const span = Math.max(1, Number(el.getAttribute('colspan')) || 1);
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      const cleanedNum = txt.replace(/PKR|Rs\.?|,|\s/gi, '');
      const isParenNeg = /^\([0-9]+(?:\.[0-9]+)?\)$/.test(cleanedNum);
      const maybeNum = isParenNeg
        ? -Number(cleanedNum.slice(1, -1))
        : /^-?[0-9]+(?:\.[0-9]+)?$/.test(cleanedNum)
        ? Number(cleanedNum)
        : NaN;
      const isRight =
        el.className.includes('text-right') || el.className.includes('tabular-nums');
      if (isRight && Number.isFinite(maybeNum)) {
        rawCells.push({ value: maybeNum, align: 'right', isNumeric: true });
      } else {
        rawCells.push({ value: txt, align: isRight ? 'right' : 'left' });
      }
      for (let k = 1; k < span; k++) {
        rawCells.push({ value: '', align: 'left' });
      }
    }
    while (rawCells.length < colCount) rawCells.push({ value: '', align: 'left' });
    rawCells.forEach((c, idx) => {
      if (c.isNumeric) numericCols.add(idx);
    });

    const rowText = rawCells.map((c) => String(c.value)).join(' ').toLowerCase();
    const isTotal =
      tr.parentElement?.tagName === 'TFOOT' ||
      /\bgrand total\b|\btotal\b/i.test(rowText) && tr.className.includes('font-bold');
    const isSubtotal = !isTotal && /\bsubtotal\b|\bsub-total\b/i.test(rowText);
    const isGroup =
      !isTotal &&
      !isSubtotal &&
      cellEls.length === 1 &&
      (Number(cellEls[0].getAttribute('colspan')) || 1) >= Math.max(2, colCount - 1);

    rows.push({
      kind: isTotal ? 'total' : isSubtotal ? 'subtotal' : isGroup ? 'group' : 'detail',
      cells: rawCells.slice(0, colCount),
    });
  }

  return { headers: headers.slice(0, colCount), rows, numericCols };
}

function buildInstitutionalStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <numFmts count="1">',
    '    <numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00);&quot;-&quot;"/>',
    '  </numFmts>',
    '  <fonts count="7">',
    '    <font><sz val="10"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 0: normal
    '    <font><b/><sz val="16"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 1: org title
    '    <font><b/><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>', // 2: campus bold
    '    <font><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>', // 3: subtitle
    '    <font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>', // 4: olive banner white
    '    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 5: table bold
    '    <font><i/><sz val="9"/><color rgb="FF334155"/><name val="Calibri"/></font>', // 6: filter italic
    '  </fonts>',
    '  <fills count="5">',
    '    <fill><patternFill patternType="none"/></fill>',
    '    <fill><patternFill patternType="gray125"/></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FF94B83D"/><bgColor indexed="64"/></patternFill></fill>', // 2: olive banner
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFEDF6B6"/><bgColor indexed="64"/></patternFill></fill>', // 3: lime-yellow highlight
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>', // 4: subtle zebra stripe
    '  </fills>',
    '  <borders count="4">',
    '    <border><left/><right/><top/><bottom/><diagonal/></border>',
    '    <border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>',
    '    <border><left/><right/><top style="thin"><color rgb="FF000000"/></top><bottom/><diagonal/></border>',
    '    <border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="medium"><color rgb="FF000000"/></top><bottom style="medium"><color rgb="FF000000"/></bottom><diagonal/></border>',
    '  </borders>',
    '  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '  <cellXfs count="21">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', // 0: blank
    '    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 1: org title
    '    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 2: campus line
    '    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 3: subtitle
    '    <xf numFmtId="0" fontId="6" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 4: filter bar
    '    <xf numFmtId="0" fontId="5" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>', // 5: meta left
    '    <xf numFmtId="0" fontId="5" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 6: meta right
    '    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 7: olive banner
    '    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>', // 8: col header
    '    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>', // 9: group left
    '    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 10: group center
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>', // 11: detail left
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 12: detail center
    '    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 13: detail num
    '    <xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 14: subtotal label
    '    <xf numFmtId="164" fontId="5" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 15: subtotal num
    '    <xf numFmtId="0" fontId="5" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 16: total label
    '    <xf numFmtId="164" fontId="5" fillId="3" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 17: total num
    '    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>', // 18: zebra detail left
    '    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>', // 19: zebra detail center
    '    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>', // 20: zebra detail num
    '  </cellXfs>',
    '  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('\n');
}

export function buildStyledInstitutionalXlsx(payload: StyledInstitutionalReportPayload): Uint8Array {
  const colCount = Math.max(2, payload.columns.length);
  const lastCol = columnIndexToExcelLetters(colCount - 1);
  const merges: string[] = [];
  const rows: Array<{ height?: number; cells: Array<{ value: string | number | null; style: number }> }> = [];

  const pushMerged = (text: string, style: number, height: number) => {
    const rNum = rows.length + 1;
    const cells: Array<{ value: string | number | null; style: number }> = [{ value: text, style }];
    for (let i = 1; i < colCount; i++) cells.push({ value: null, style });
    rows.push({ height, cells });
    merges.push(`A${rNum}:${lastCol}${rNum}`);
  };

  pushMerged(String(payload.organizationName || 'Accord Ledger').toUpperCase(), 1, 26);
  const campusLine = [payload.campusName, payload.campusCode].filter(Boolean).join(' • ');
  if (campusLine) pushMerged(campusLine, 2, 17);
  pushMerged(payload.subTitle || 'Accounts & Finance Department', 3, 15);

  const filterLabel = buildAccountFilterSummaryLabel(payload.selectedAccounts || []);
  if (filterLabel) {
    pushMerged(`Filtered Account(s): ${filterLabel}`, 4, 16);
  }

  // Date range & right summary row (with crisp top rule replacing old tagline)
  const splitCol = Math.max(1, Math.floor(colCount / 2));
  const metaRow = rows.length + 1;
  const metaCells: Array<{ value: string | number | null; style: number }> = [];
  for (let i = 0; i < colCount; i++) {
    if (i === 0) metaCells.push({ value: payload.periodLabel, style: 5 });
    else if (i < splitCol) metaCells.push({ value: null, style: 5 });
    else if (i === splitCol) metaCells.push({ value: payload.summaryRightLabel || '', style: 6 });
    else metaCells.push({ value: null, style: 6 });
  }
  rows.push({ height: 19, cells: metaCells });
  if (splitCol > 1) merges.push(`A${metaRow}:${columnIndexToExcelLetters(splitCol - 1)}${metaRow}`);
  if (colCount - splitCol > 1) merges.push(`${columnIndexToExcelLetters(splitCol)}${metaRow}:${lastCol}${metaRow}`);

  // Olive green banner
  const bannerRowNum = rows.length + 1;
  pushMerged(payload.bannerTitle.toUpperCase(), 7, 24);

  // Table header row
  const headerRowNum = rows.length + 1;
  rows.push({
    height: 22,
    cells: payload.columns.map((c) => ({ value: c.header, style: 8 })),
  });

  // Table data rows (with alternating subtle striping on detail rows)
  let detailStripeIdx = 0;
  for (const row of payload.rows) {
    const useZebra = row.kind === 'detail' && detailStripeIdx++ % 2 === 1;
    const cells = payload.columns.map((col, idx) => {
      const c = row.cells[idx] || { value: '' };
      if (row.kind === 'group') {
        detailStripeIdx = 0;
        return { value: c.value, style: c.align === 'center' ? 10 : 9 };
      }
      if (row.kind === 'subtotal') {
        if (c.isNumeric && typeof c.value === 'number') return { value: c.value, style: 15 };
        return { value: c.value, style: 14 };
      }
      if (row.kind === 'total') {
        if (c.isNumeric && typeof c.value === 'number') return { value: c.value, style: 17 };
        return { value: c.value, style: 16 };
      }
      if (c.isNumeric && typeof c.value === 'number') return { value: c.value, style: useZebra ? 20 : 13 };
      return { value: c.value, style: c.align === 'center' ? (useZebra ? 19 : 12) : (useZebra ? 18 : 11) };
    });
    rows.push({
      height: row.kind === 'total' ? 21 : row.kind === 'group' ? 18 : 17,
      cells,
    });
  }

  // Optional 3-column signature block (hidden by default unless showSignatures === true)
  if (payload.showSignatures === true) {
    rows.push({ height: 18, cells: [{ value: null, style: 0 }] });
    rows.push({ height: 18, cells: [{ value: null, style: 0 }] });
    const sig = payload.signatures || {};
    const slotW = Math.max(1, Math.floor(colCount / 3));
    const slots = [
      { start: 0, end: slotW - 1, name: sig.preparedBy || 'Campus Accountant', title: sig.preparedByTitle || 'Accountant / Cash Custodian' },
      { start: slotW, end: slotW * 2 - 1, name: sig.checkedBy || 'Internal Auditor', title: sig.checkedByTitle || 'Internal Auditor / Compliance Officer' },
      { start: slotW * 2, end: colCount - 1, name: sig.approvedBy || 'Director / Authorized Signatory', title: sig.approvedByTitle || 'Director / Authorized Signatory' },
    ];
    const nameRowNum = rows.length + 1;
    const nameCells = Array.from({ length: colCount }, () => ({ value: null as string | number | null, style: 2 }));
    const titleCells = Array.from({ length: colCount }, () => ({ value: null as string | number | null, style: 3 }));
    slots.forEach((slot) => {
      if (slot.start >= colCount) return;
      nameCells[slot.start] = { value: slot.name, style: 2 };
      titleCells[slot.start] = { value: slot.title, style: 3 };
      if (slot.end > slot.start) {
        merges.push(`${columnIndexToExcelLetters(slot.start)}${nameRowNum}:${columnIndexToExcelLetters(slot.end)}${nameRowNum}`);
        merges.push(`${columnIndexToExcelLetters(slot.start)}${nameRowNum + 1}:${columnIndexToExcelLetters(slot.end)}${nameRowNum + 1}`);
      }
    });
    rows.push({ height: 16, cells: nameCells });
    rows.push({ height: 15, cells: titleCells });
  }

  const colsXml = payload.columns
    .map((c, i) => {
      let maxLen = String(c.header || '').length + 4;
      for (const r of payload.rows) {
        if (r.kind === 'group') continue;
        const val = r.cells[i]?.value;
        const len =
          typeof val === 'number'
            ? formatReportAmount(val).length + 3
            : Math.min(58, String(val ?? '').length + 2);
        if (len > maxLen) maxLen = len;
      }
      const computedWidth = Math.max(c.excelWidth, Math.min(62, maxLen));
      return `    <col min="${i + 1}" max="${i + 1}" width="${computedWidth}" customWidth="1"/>`;
    })
    .join('\n');

  const rowsXml = rows
    .map((r, rIdx) => {
      const rNum = rIdx + 1;
      const ht = r.height ? ` ht="${r.height}" customHeight="1"` : '';
      const cellsXml = r.cells
        .map((cell, cIdx) => {
          const ref = `${columnIndexToExcelLetters(cIdx)}${rNum}`;
          if (cell.value === null || cell.value === undefined || cell.value === '') {
            return `      <c r="${ref}" s="${cell.style}"/>`;
          }
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `      <c r="${ref}" s="${cell.style}"><v>${cell.value}</v></c>`;
          }
          return `      <c r="${ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${sanitizeXmlText(String(cell.value))}</t></is></c>`;
        })
        .join('\n');
      return `    <row r="${rNum}"${ht}>\n${cellsXml}\n    </row>`;
    })
    .join('\n');

  const mergesXml =
    merges.length > 0
      ? `  <mergeCells count="${merges.length}">\n${merges.map((m) => `    <mergeCell ref="${m}"/>`).join('\n')}\n  </mergeCells>`
      : '';

  const orient = payload.orientation === 'landscape' ? 'landscape' : 'portrait';
  const freezeTopCell = `A${headerRowNum + 1}`;
  const sheetXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`,
    `  <sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRowNum}" topLeftCell="${freezeTopCell}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
    `  <cols>\n${colsXml}\n  </cols>`,
    `  <sheetData>\n${rowsXml}\n  </sheetData>`,
    mergesXml,
    `  <pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>`,
    `  <pageSetup orientation="${orient}" paperSize="9" fitToWidth="1" fitToHeight="0"/>`,
    '</worksheet>',
  ].join('\n');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('\n');

  const relsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('\n');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '  <sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets>',
    `  <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'Report'!$${bannerRowNum}:$${headerRowNum}</definedName></definedNames>`,
    '</workbook>',
  ].join('\n');

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('\n');

  return encodeZipStore([
    { path: '[Content_Types].xml', data: utf8Encoder.encode(contentTypesXml) },
    { path: '_rels/.rels', data: utf8Encoder.encode(relsXml) },
    { path: 'xl/workbook.xml', data: utf8Encoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: utf8Encoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', data: utf8Encoder.encode(buildInstitutionalStylesXml()) },
    { path: 'xl/worksheets/sheet1.xml', data: utf8Encoder.encode(sheetXml) },
  ]);
}

export function downloadStyledInstitutionalExcel(
  payload: StyledInstitutionalReportPayload
): string {
  const bytes = buildStyledInstitutionalXlsx(payload);
  const filename = buildStyledReportFileName(
    payload.filePrefix,
    payload.campusCode,
    payload.selectedAccounts,
    'xlsx'
  );
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

async function loadLogoSafe(url?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!url || typeof window === 'undefined') return null;
  if (url.startsWith('data:image/')) {
    return { dataUrl: url, format: url.includes('jpeg') || url.includes('jpg') ? 'JPEG' : 'PNG' };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 1500);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 96;
        c.height = img.naturalHeight || 96;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve({ dataUrl: c.toDataURL('image/png'), format: 'PNG' });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export function buildStyledInstitutionalPdfDoc(
  payload: StyledInstitutionalReportPayload,
  logo: { dataUrl: string; format: 'PNG' | 'JPEG' } | null = null
): jsPDF {
  const orientation = payload.orientation === 'landscape' ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 10;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 14;
  let y = 10;

  const orgName = String(payload.organizationName || 'Accord Ledger').toUpperCase();
  const campusLine = [payload.campusName, payload.campusCode].filter(Boolean).join(' • ');
  const subTitle = payload.subTitle || 'Accounts & Finance Department';

  if (logo?.dataUrl) {
    try {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      const titleW = Math.min(contentW - 22, doc.getTextWidth(orgName));
      const logoSize = 13;
      const groupW = logoSize + 4 + Math.max(titleW, 65);
      const startX = (pageW - groupW) / 2;
      doc.addImage(logo.dataUrl, logo.format, startX, y, logoSize, logoSize);
      const textLeft = startX + logoSize + 4;
      doc.setTextColor(0, 0, 0);
      doc.text(orgName, textLeft, y + 5.5);
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      if (campusLine) doc.text(campusLine, textLeft, y + 9.4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      doc.text(subTitle, textLeft, y + 12.8);
      y += 16.5;
    } catch {
      logo = null;
    }
  }
  if (!logo?.dataUrl) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(0, 0, 0);
    doc.text(orgName, pageW / 2, y + 5, { align: 'center' });
    y += 8.5;
    if (campusLine) {
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(campusLine, pageW / 2, y, { align: 'center' });
      y += 3.8;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text(subTitle, pageW / 2, y, { align: 'center' });
    y += 4.5;
  }

  // Clean single black divider below header
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, marginX + contentW, y);
  y += 4;

  const filterLabel = buildAccountFilterSummaryLabel(payload.selectedAccounts || []);
  if (filterLabel) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(`Filtered Account(s): ${filterLabel}`, marginX, y);
    y += 4;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(0, 0, 0);
  doc.text(payload.periodLabel, marginX, y);
  if (payload.summaryRightLabel) {
    doc.text(payload.summaryRightLabel, marginX + contentW, y, { align: 'right' });
  }
  y += 3.2;

  const totalWeight = payload.columns.reduce((s, c) => s + (c.widthWeight || 10), 0) || 1;
  const colWidths = payload.columns.map((c) => ((c.widthWeight || 10) / totalWeight) * contentW);
  const colX: number[] = [];
  let runX = marginX;
  for (const w of colWidths) {
    colX.push(runX);
    runX += w;
  }

  const drawTableHeader = () => {
    doc.setFillColor(148, 184, 61);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, 6.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(payload.bannerTitle.toUpperCase(), pageW / 2, y + 4.7, { align: 'center' });
    y += 6.8;

    doc.setFillColor(255, 255, 255);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    payload.columns.forEach((col, i) => {
      doc.rect(colX[i], y, colWidths[i], 6, 'D');
      doc.text(col.header, colX[i] + colWidths[i] / 2, y + 4, { align: 'center' });
    });
    y += 6;
  };

  drawTableHeader();

  let pdfDetailStripe = 0;
  for (const row of payload.rows) {
    const isTotal = row.kind === 'total';
    const isSub = row.kind === 'subtotal';
    const isGroup = row.kind === 'group';
    if (isGroup) pdfDetailStripe = 0;
    const isZebra = row.kind === 'detail' && pdfDetailStripe++ % 2 === 1;
    const fontSize = isTotal ? 7.6 : isGroup ? 7.2 : 6.9;
    doc.setFont('helvetica', isTotal || isSub || isGroup ? 'bold' : 'normal');
    doc.setFontSize(fontSize);

    const wrappedPerCol = payload.columns.map((col, i) => {
      const c = row.cells[i] || { value: '' };
      const txt =
        c.isNumeric && typeof c.value === 'number'
          ? c.value === 0 && row.kind === 'detail'
            ? ''
            : formatReportAmount(c.value)
          : String(c.value ?? '');
      return doc.splitTextToSize(txt, Math.max(4, colWidths[i] - 2.4)) as string[];
    });
    const maxLines = Math.max(1, ...wrappedPerCol.map((w) => w.length));
    const rowH = Math.max(isTotal ? 6.2 : 5, maxLines * 3.1 + 2);

    if (y + rowH > bottomLimit) {
      doc.addPage();
      y = 9;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text(`${orgName} — ${payload.bannerTitle}`, marginX, y);
      doc.setFont('helvetica', 'normal');
      doc.text(payload.periodLabel, marginX + contentW, y, { align: 'right' });
      y += 2.5;
      drawTableHeader();
      doc.setFont('helvetica', isTotal || isSub || isGroup ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
    }

    payload.columns.forEach((col, i) => {
      const c = row.cells[i] || { value: '' };
      if (isTotal || isSub) {
        doc.setFillColor(237, 246, 182);
        doc.rect(colX[i], y, colWidths[i], rowH, 'FD');
      } else if (isZebra) {
        doc.setFillColor(248, 250, 252);
        doc.rect(colX[i], y, colWidths[i], rowH, 'FD');
      } else {
        doc.rect(colX[i], y, colWidths[i], rowH, 'D');
      }
      doc.setTextColor(0, 0, 0);
      const lines = wrappedPerCol[i];
      const align = c.align || col.align || 'left';
      lines.forEach((ln, lIdx) => {
        const ly = y + 3.4 + lIdx * 3.1;
        if (align === 'right') {
          doc.text(ln, colX[i] + colWidths[i] - 1.3, ly, { align: 'right' });
        } else if (align === 'center') {
          doc.text(ln, colX[i] + colWidths[i] / 2, ly, { align: 'center' });
        } else {
          doc.text(ln, colX[i] + 1.3, ly);
        }
      });
    });
    y += rowH;
  }

  // Optional 3-column signature block (hidden by default)
  if (payload.showSignatures === true) {
    if (y + 24 > bottomLimit) {
      doc.addPage();
      y = 20;
    } else {
      y += 16;
    }
    const sig = payload.signatures || {};
    const sigCols = [
      { name: sig.preparedBy || 'Campus Accountant', title: sig.preparedByTitle || 'Accountant / Cash Custodian' },
      { name: sig.checkedBy || 'Internal Auditor', title: sig.checkedByTitle || 'Internal Auditor / Compliance Officer' },
      { name: sig.approvedBy || 'Director / Authorized Signatory', title: sig.approvedByTitle || 'Director / Authorized Signatory' },
    ];
    const sigGap = 8;
    const sigW = (contentW - sigGap * 2) / 3;
    sigCols.forEach((sc, i) => {
      const sx = marginX + i * (sigW + sigGap);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 0, 0);
      doc.text(sc.name, sx + sigW / 2, y, { align: 'center' });
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.line(sx + 4, y + 1.6, sx + sigW - 4, y + 1.6);
      doc.setFontSize(7.2);
      doc.text(sc.title, sx + sigW / 2, y + 4.9, { align: 'center' });
    });
  }

  const totalPages = doc.getNumberOfPages();
  const generatedLabel = `Accord Ledger • Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageH - 10, pageW - marginX, pageH - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(generatedLabel, marginX, pageH - 6.5);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 6.5, { align: 'right' });
  }

  return doc;
}

export async function downloadStyledInstitutionalPdf(
  payload: StyledInstitutionalReportPayload
): Promise<string> {
  const logo = await loadLogoSafe(payload.logoUrl);
  const doc = buildStyledInstitutionalPdfDoc(payload, logo);
  const filename = buildStyledReportFileName(
    payload.filePrefix,
    payload.campusCode,
    payload.selectedAccounts,
    'pdf'
  );
  doc.save(filename);
  return filename;
}
