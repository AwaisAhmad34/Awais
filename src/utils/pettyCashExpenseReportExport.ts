import { jsPDF } from 'jspdf';
import {
  columnIndexToExcelLetters,
  encodeZipStore,
  sanitizeXmlText,
} from './ledgerAuditExport';

const utf8Encoder = new TextEncoder();

export interface PettyCashExpenseReportItem {
  id?: string;
  date?: string;
  accountCode?: string;
  accountId?: string;
  receiptNo?: string;
  voucherNo?: string;
  category?: string;
  narration?: string;
  description?: string;
  amount: number;
  type?: string;
  campusId?: string;
}

export interface PettyCashExpenseReportGroup {
  category: string;
  srNo: string;
  accountCode?: string;
  items: Array<{
    id?: string;
    date: string;
    accountCode?: string;
    receiptNo: string;
    narration: string;
    amount: number;
  }>;
  subtotal: number;
}

export interface PettyCashExpenseCategoryOption {
  category: string;
  count: number;
  total: number;
}

export interface PettyCashExpenseReportSignatures {
  preparedBy?: string;
  preparedByTitle?: string;
  checkedBy?: string;
  checkedByTitle?: string;
  approvedBy?: string;
  approvedByTitle?: string;
}

export interface PettyCashExpenseReportPayload {
  organizationName: string;
  campusName?: string;
  campusCode?: string;
  subTitle?: string;
  tagline?: string;
  logoUrl?: string;
  dateFrom: string;
  dateTo: string;
  selectedCategories: string[];
  groups: PettyCashExpenseReportGroup[];
  grandTotal: number;
  signatures?: PettyCashExpenseReportSignatures;
  showSignatures?: boolean;
}

const PREFERRED_CATEGORY_ORDER: Array<{ name: string; srNo: string }> = [
  { name: 'Entertainment', srNo: '1' },
  { name: 'Electricity Exp', srNo: '2' },
  { name: 'Sui Gas Bills Exp', srNo: '3' },
  { name: 'Moblink Bills Exp.', srNo: '' },
  { name: 'R & M Building', srNo: '4' },
  { name: 'Internet/PTCL Bills', srNo: '' },
  { name: 'Printing & Stationery Exp.', srNo: '5' },
  { name: 'R & M Electric Exp.', srNo: '6' },
  { name: 'Sanitation Exp.', srNo: '7' },
  { name: 'Staff Salary & Wages', srNo: '8' },
];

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

export function normalizeExpenseIsoDate(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
  }
  return s;
}

export function formatReportDisplayDate(raw?: string | null): string {
  const iso = normalizeExpenseIsoDate(raw);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return String(raw || '');
  const monthIdx = Number(m[2]) - 1;
  const mon = MONTHS_SHORT[monthIdx] || m[2];
  return `${m[3]}-${mon}-${m[1]}`;
}

export function formatReportAmount(value: number): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getItemDescription(item: PettyCashExpenseReportItem): string {
  return String(item.narration ?? item.description ?? '').trim();
}

function getItemCode(item: PettyCashExpenseReportItem): string {
  return String(item.receiptNo || item.voucherNo || '').trim();
}

function getItemCategory(item: PettyCashExpenseReportItem): string {
  return String(item.category || 'Uncategorized Expense').trim() || 'Uncategorized Expense';
}

export function extractAvailableExpenseCategories(
  items: PettyCashExpenseReportItem[]
): PettyCashExpenseCategoryOption[] {
  const buckets = new Map<string, { count: number; total: number }>();
  for (const item of items || []) {
    const cat = getItemCategory(item);
    const prev = buckets.get(cat) || { count: 0, total: 0 };
    prev.count += 1;
    prev.total += Number(item.amount) || 0;
    buckets.set(cat, prev);
  }
  const preferredOrder = new Map<string, number>();
  PREFERRED_CATEGORY_ORDER.forEach((p, idx) => preferredOrder.set(p.name, idx));

  return Array.from(buckets.entries())
    .map(([category, info]) => ({ category, count: info.count, total: info.total }))
    .sort((a, b) => {
      const aIdx = preferredOrder.has(a.category) ? preferredOrder.get(a.category)! : 999;
      const bIdx = preferredOrder.has(b.category) ? preferredOrder.get(b.category)! : 999;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.category.localeCompare(b.category);
    });
}

export function filterAndGroupPettyCashExpenses(
  items: PettyCashExpenseReportItem[],
  selectedCategories: string[] = []
): {
  groups: PettyCashExpenseReportGroup[];
  grandTotal: number;
  filteredCount: number;
} {
  const cleanSelected = (selectedCategories || [])
    .map((c) => String(c || '').trim())
    .filter((c) => c && c !== '__ALL__');
  const filterSet = new Set(cleanSelected.map((c) => c.toLowerCase()));
  const isSelective = filterSet.size > 0;

  const filtered = (items || []).filter((it) => {
    if (!isSelective) return true;
    return filterSet.has(getItemCategory(it).toLowerCase());
  });

  const byDateAsc = (a: PettyCashExpenseReportItem, b: PettyCashExpenseReportItem) => {
    const ta = new Date(normalizeExpenseIsoDate(a.date)).getTime() || 0;
    const tb = new Date(normalizeExpenseIsoDate(b.date)).getTime() || 0;
    if (ta !== tb) return ta - tb;
    return getItemCode(a).localeCompare(getItemCode(b));
  };

  const groups: PettyCashExpenseReportGroup[] = [];
  const handled = new Set<string>();
  let seqSr = 1;

  for (const pref of PREFERRED_CATEGORY_ORDER) {
    const matched = filtered
      .filter((it) => getItemCategory(it) === pref.name)
      .sort(byDateAsc);
    if (matched.length === 0) continue;
    handled.add(pref.name);
    const mapped = matched.map((it) => ({
      id: it.id,
      date: normalizeExpenseIsoDate(it.date),
      accountCode: String(it.accountCode || '').trim(),
      receiptNo: getItemCode(it),
      narration: getItemDescription(it),
      amount: Number(it.amount) || 0,
    }));
    const subtotal = mapped.reduce((sum, r) => sum + r.amount, 0);
    const groupAccountCode = mapped.find((r) => r.accountCode)?.accountCode || '';
    groups.push({
      category: pref.name,
      srNo: isSelective ? String(seqSr++) : pref.srNo || String(seqSr++),
      accountCode: groupAccountCode,
      items: mapped,
      subtotal,
    });
  }

  const remainingMap = new Map<string, PettyCashExpenseReportItem[]>();
  for (const it of filtered) {
    const cat = getItemCategory(it);
    if (handled.has(cat)) continue;
    const arr = remainingMap.get(cat) || [];
    arr.push(it);
    remainingMap.set(cat, arr);
  }

  const remainingKeys = Array.from(remainingMap.keys()).sort((a, b) => a.localeCompare(b));
  for (const cat of remainingKeys) {
    const sorted = (remainingMap.get(cat) || []).sort(byDateAsc);
    const mapped = sorted.map((it) => ({
      id: it.id,
      date: normalizeExpenseIsoDate(it.date),
      accountCode: String(it.accountCode || '').trim(),
      receiptNo: getItemCode(it),
      narration: getItemDescription(it),
      amount: Number(it.amount) || 0,
    }));
    const subtotal = mapped.reduce((sum, r) => sum + r.amount, 0);
    const groupAccountCode = mapped.find((r) => r.accountCode)?.accountCode || '';
    groups.push({
      category: cat,
      srNo: isSelective ? String(seqSr++) : String(groups.length + 1),
      accountCode: groupAccountCode,
      items: mapped,
      subtotal,
    });
  }

  const grandTotal = groups.reduce((sum, g) => sum + g.subtotal, 0);
  return { groups, grandTotal, filteredCount: filtered.length };
}

export function buildAccountFilterSummaryLabel(selectedCategories: string[]): string {
  const clean = (selectedCategories || []).map((c) => String(c || '').trim()).filter((c) => c && c !== '__ALL__');
  if (clean.length === 0) return '';
  if (clean.length <= 3) return clean.join(', ');
  return `${clean.slice(0, 2).join(', ')} +${clean.length - 2} more`;
}

function slugPart(raw: string): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

export function buildPettyCashReportFileName(
  campusCode: string | undefined,
  dateFrom: string,
  dateTo: string,
  selectedCategories: string[],
  ext: 'xlsx' | 'pdf' | 'csv'
): string {
  const campus = slugPart(campusCode || 'Campus') || 'Campus';
  const clean = (selectedCategories || []).map((c) => String(c || '').trim()).filter((c) => c && c !== '__ALL__');
  const filterSlug =
    clean.length === 1
      ? `_${slugPart(clean[0])}`
      : clean.length > 1
      ? `_${clean.length}_Accounts`
      : '';
  const from = normalizeExpenseIsoDate(dateFrom) || 'Start';
  const to = normalizeExpenseIsoDate(dateTo) || 'End';
  return `Petty_Cash_Expenses_${campus}${filterSlug}_${from}_to_${to}.${ext}`;
}

// ---------------------------------------------------------------------------
// STYLED NATIVE .XLSX EXPORTER (MATCHES SCREENSHOT DESIGN EXACTLY)
// ---------------------------------------------------------------------------

function buildPettyCashStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <numFmts count="1">',
    '    <numFmt numFmtId="164" formatCode="#,##0.00"/>',
    '  </numFmts>',
    '  <fonts count="8">',
    '    <font><sz val="10"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 0: normal
    '    <font><b/><sz val="16"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 1: org title
    '    <font><b/><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>', // 2: campus bold
    '    <font><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>', // 3: subtitle muted
    '    <font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 4: tagline / total bold
    '    <font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>', // 5: EXPENSES banner white
    '    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Calibri"/></font>', // 6: bold black
    '    <font><i/><sz val="9"/><color rgb="FF334155"/><name val="Calibri"/></font>', // 7: filter italic
    '  </fonts>',
    '  <fills count="4">',
    '    <fill><patternFill patternType="none"/></fill>', // 0: none
    '    <fill><patternFill patternType="gray125"/></fill>', // 1: gray125
    '    <fill><patternFill patternType="solid"><fgColor rgb="FF94B83D"/></patternFill></fill>', // 2: olive green banner (#94b83d)
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFEDF6B6"/></patternFill></fill>', // 3: lime-yellow highlight (#edf6b6)
    '  </fills>',
    '  <borders count="5">',
    '    <border><left/><right/><top/><bottom/><diagonal/></border>', // 0: none
    '    <border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>', // 1: grid thin black
    '    <border><left/><right/><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>', // 2: tagline top/bottom black
    '    <border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="medium"><color rgb="FF000000"/></top><bottom style="medium"><color rgb="FF000000"/></bottom><diagonal/></border>', // 3: grand total thick top/bottom
    '    <border><left/><right/><top style="thin"><color rgb="FF000000"/></top><bottom/><diagonal/></border>', // 4: signature top rule
    '  </borders>',
    '  <cellStyleXfs count="1">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
    '  </cellStyleXfs>',
    '  <cellXfs count="22">',
    // 0: default
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    // 1: orgTitle
    '    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 2: campusSub
    '    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 3: deptSub
    '    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 4: taglineBar
    '    <xf numFmtId="0" fontId="4" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 5: filterMeta
    '    <xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    // 6: metaLeft
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    // 7: metaRight
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 8: expensesBanner (#94b83d white bold centered)
    '    <xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 9: colHeaderCenter
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 10: colHeaderLeft
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
    // 11: colHeaderRight
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 12: groupSr
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 13: groupTitle
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1" wrapText="1"/></xf>',
    // 14: cellCenter
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 15: cellLeftWrap
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1" wrapText="1"/></xf>',
    // 16: cellAmount
    '    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 17: subtotalAmount (#edf6b6 bold)
    '    <xf numFmtId="164" fontId="6" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 18: totalDate
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 19: totalLabel (#edf6b6 bold centered)
    '    <xf numFmtId="0" fontId="4" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 20: totalAmount (#edf6b6 bold right)
    '    <xf numFmtId="164" fontId="4" fillId="3" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 21: sigLine
    '    <xf numFmtId="0" fontId="6" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    '  </cellXfs>',
    '  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('\n');
}

interface StyledCell {
  value: string | number | null;
  style: number;
}

export function buildStyledPettyCashExpenseXlsx(
  payload: PettyCashExpenseReportPayload
): Uint8Array {
  const rows: Array<{ height?: number; cells: StyledCell[] }> = [];
  const merges: string[] = [];

  const pushMergedRow = (text: string | number, style: number, height = 18) => {
    const r = rows.length + 1;
    rows.push({
      height,
      cells: [
        { value: text, style },
        { value: null, style },
        { value: null, style },
        { value: null, style },
        { value: null, style },
      ],
    });
    merges.push(`A${r}:E${r}`);
    return r;
  };

  // Header block matching screenshot
  pushMergedRow(String(payload.organizationName || 'Accord Ledger').toUpperCase(), 1, 26);
  const campusLine = [payload.campusName, payload.campusCode].filter(Boolean).join(' • ');
  if (campusLine) {
    pushMergedRow(campusLine, 2, 17);
  }
  pushMergedRow(payload.subTitle || 'Accounts & Finance Department', 3, 15);

  const filterLabel = buildAccountFilterSummaryLabel(payload.selectedCategories);
  if (filterLabel) {
    pushMergedRow(`Filtered Account(s): ${filterLabel}`, 5, 16);
  }

  // Date range & total summary row
  const metaRowNum = rows.length + 1;
  rows.push({
    height: 19,
    cells: [
      {
        value: `Dated: ${formatReportDisplayDate(payload.dateFrom)} to ${formatReportDisplayDate(payload.dateTo)}`,
        style: 6,
      },
      { value: null, style: 6 },
      { value: null, style: 6 },
      { value: `Total Expenses: PKR ${formatReportAmount(payload.grandTotal)}`, style: 7 },
      { value: null, style: 7 },
    ],
  });
  merges.push(`A${metaRowNum}:C${metaRowNum}`, `D${metaRowNum}:E${metaRowNum}`);

  // Olive-green EXPENSES banner
  const bannerRowNum = pushMergedRow('DETAILS OF EXPENSES', 8, 22);

  // Column header row
  const colHeaderRowNum = rows.length + 1;
  rows.push({
    height: 20,
    cells: [
      { value: 'Sr#', style: 9 },
      { value: 'Dated', style: 9 },
      { value: 'Code', style: 9 },
      { value: 'Description', style: 10 },
      { value: 'Amount', style: 11 },
    ],
  });

  // Body rows grouped by Account Head
  if (payload.groups.length === 0) {
    const emptyR = rows.length + 1;
    rows.push({
      height: 28,
      cells: [
        { value: 'No petty cash expenses found for the selected filter and period.', style: 14 },
        { value: null, style: 14 },
        { value: null, style: 14 },
        { value: null, style: 14 },
        { value: null, style: 14 },
      ],
    });
    merges.push(`A${emptyR}:E${emptyR}`);
  } else {
    for (const grp of payload.groups) {
      // Group header row
      const grpCode = grp.accountCode || grp.items.find((x) => x.accountCode)?.accountCode || '';
      rows.push({
        height: 19,
        cells: [
          { value: grp.srNo || '', style: 12 },
          { value: null, style: 14 },
          { value: grpCode || null, style: 12 },
          { value: grp.category, style: 13 },
          { value: null, style: 16 },
        ],
      });

      // Detail line rows (TR / receipt code in Code column; Account Code stays on head row)
      for (const item of grp.items) {
        rows.push({
          height: 18,
          cells: [
            { value: null, style: 14 },
            { value: formatReportDisplayDate(item.date), style: 14 },
            { value: item.receiptNo || null, style: 14 },
            { value: item.narration || '', style: 15 },
            { value: Number(item.amount) || 0, style: 16 },
          ],
        });
      }

      // Subtotal row with #edf6b6 highlighted cell
      rows.push({
        height: 19,
        cells: [
          { value: null, style: 14 },
          { value: null, style: 14 },
          { value: null, style: 14 },
          { value: null, style: 14 },
          { value: Number(grp.subtotal) || 0, style: 17 },
        ],
      });
    }
  }

  // Grand TOTAL row
  const totalRowNum = rows.length + 1;
  rows.push({
    height: 22,
    cells: [
      { value: `Dated: ${formatReportDisplayDate(payload.dateTo)}`, style: 18 },
      { value: 'TOTAL', style: 19 },
      { value: null, style: 19 },
      { value: null, style: 19 },
      { value: Number(payload.grandTotal) || 0, style: 20 },
    ],
  });
  merges.push(`B${totalRowNum}:D${totalRowNum}`);

  // Optional 3-column signature block (hidden by default unless user enables Show Signatures)
  if (payload.showSignatures === true) {
    rows.push({ height: 18, cells: [{ value: null, style: 0 }] });
    rows.push({ height: 18, cells: [{ value: null, style: 0 }] });

    const sig = payload.signatures || {};
    const sigNameRow = rows.length + 1;
    rows.push({
      height: 16,
      cells: [
        { value: sig.preparedBy || 'Campus Accountant', style: 2 },
        { value: sig.checkedBy || 'Internal Auditor', style: 2 },
        { value: null, style: 2 },
        { value: sig.approvedBy || 'Director / Authorized Signatory', style: 2 },
        { value: null, style: 2 },
      ],
    });
    merges.push(`B${sigNameRow}:C${sigNameRow}`, `D${sigNameRow}:E${sigNameRow}`);

    const sigTitleRow = rows.length + 1;
    rows.push({
      height: 16,
      cells: [
        { value: sig.preparedByTitle || 'Accountant / Cash Custodian', style: 21 },
        { value: sig.checkedByTitle || 'Internal Auditor / Compliance Officer', style: 21 },
        { value: null, style: 21 },
        { value: sig.approvedByTitle || 'Director / Authorized Signatory', style: 21 },
        { value: null, style: 21 },
      ],
    });
    merges.push(`B${sigTitleRow}:C${sigTitleRow}`, `D${sigTitleRow}:E${sigTitleRow}`);
  }

  const colWidths = [16, 15, 13, 46, 18];
  const colsXml = colWidths
    .map((w, i) => `    <col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('\n');

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const ht = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      const cellsXml = row.cells
        .map((cell, cIdx) => {
          const ref = `${columnIndexToExcelLetters(cIdx)}${rNum}`;
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}" s="${cell.style}"><v>${cell.value}</v></c>`;
          }
          if (cell.value === null || cell.value === undefined || cell.value === '') {
            return `<c r="${ref}" s="${cell.style}"/>`;
          }
          return `<c r="${ref}" t="inlineStr" s="${cell.style}"><is><t xml:space="preserve">${sanitizeXmlText(cell.value)}</t></is></c>`;
        })
        .join('');
      return `    <row r="${rNum}"${ht}>${cellsXml}</row>`;
    })
    .join('\n');

  const mergesXml = [
    `  <mergeCells count="${merges.length}">`,
    ...merges.map((ref) => `    <mergeCell ref="${ref}"/>`),
    '  </mergeCells>',
  ].join('\n');

  const worksheetXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
    '  <sheetViews>',
    '    <sheetView workbookViewId="0" showGridLines="0">',
    `      <pane ySplit="${colHeaderRowNum}" topLeftCell="A${colHeaderRowNum + 1}" activePane="bottomLeft" state="frozen"/>`,
    '    </sheetView>',
    '  </sheetViews>',
    '  <sheetFormatPr defaultRowHeight="18"/>',
    '  <cols>',
    colsXml,
    '  </cols>',
    '  <sheetData>',
    rowsXml,
    '  </sheetData>',
    mergesXml,
    '  <pageMargins left="0.35" right="0.35" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>',
    '  <pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>',
    '</worksheet>',
  ].join('\n');

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '</Types>',
  ].join('\n');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('\n');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '  <sheets>',
    '    <sheet name="Petty Cash Expenses" sheetId="1" r:id="rId1"/>',
    '  </sheets>',
    '  <definedNames>',
    `    <definedName name="_xlnm.Print_Titles" localSheetId="0">'Petty Cash Expenses'!$${bannerRowNum}:$${colHeaderRowNum}</definedName>`,
    '  </definedNames>',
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
    { path: '_rels/.rels', data: utf8Encoder.encode(rootRelsXml) },
    { path: 'xl/workbook.xml', data: utf8Encoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: utf8Encoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', data: utf8Encoder.encode(buildPettyCashStylesXml()) },
    { path: 'xl/worksheets/sheet1.xml', data: utf8Encoder.encode(worksheetXml) },
  ]);
}

export function downloadPettyCashExpenseExcel(
  payload: PettyCashExpenseReportPayload
): string {
  const bytes = buildStyledPettyCashExpenseXlsx(payload);
  const filename = buildPettyCashReportFileName(
    payload.campusCode,
    payload.dateFrom,
    payload.dateTo,
    payload.selectedCategories,
    'xlsx'
  );
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

// ---------------------------------------------------------------------------
// CRISP VECTOR A4 PDF EXPORTER (MATCHES SCREENSHOT DESIGN EXACTLY)
// ---------------------------------------------------------------------------

async function loadLogoDataUrl(url?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!url || typeof window === 'undefined') return null;
  if (url.startsWith('data:image/')) {
    return {
      dataUrl: url,
      format: url.includes('image/jpeg') || url.includes('image/jpg') ? 'JPEG' : 'PNG',
    };
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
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

export function buildPettyCashExpensePdfDoc(
  payload: PettyCashExpenseReportPayload,
  logo?: { dataUrl: string; format: 'PNG' | 'JPEG' } | null
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const marginX = 12;
  const contentW = pageW - marginX * 2; // 186mm
  const bottomLimit = pageH - 18;

  // 5 columns matching screenshot proportions (sum = 186mm)
  const cols = [
    { label: 'Sr#', w: 22, align: 'center' as const },
    { label: 'Dated', w: 26, align: 'center' as const },
    { label: 'Code', w: 20, align: 'center' as const },
    { label: 'Description', w: 88, align: 'left' as const },
    { label: 'Amount', w: 30, align: 'right' as const },
  ];
  const colX: number[] = [];
  let cx = marginX;
  for (const col of cols) {
    colX.push(cx);
    cx += col.w;
  }

  let y = 12;

  // Header block (page 1)
  const orgName = String(payload.organizationName || 'Accord Ledger').toUpperCase();
  const campusLine = [payload.campusName, payload.campusCode].filter(Boolean).join(' • ');
  const subTitle = payload.subTitle || 'Accounts & Finance Department';

  if (logo?.dataUrl) {
    try {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      const titleW = Math.min(contentW - 22, doc.getTextWidth(orgName));
      const logoSize = 14;
      const groupW = logoSize + 4 + Math.max(titleW, 65);
      const startX = (pageW - groupW) / 2;
      doc.addImage(logo.dataUrl, logo.format, startX, y, logoSize, logoSize);
      const textLeft = startX + logoSize + 4;
      doc.setTextColor(0, 0, 0);
      doc.text(orgName, textLeft, y + 6);
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      if (campusLine) doc.text(campusLine, textLeft, y + 10.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(subTitle, textLeft, y + 13.8);
      y += 18;
    } catch {
      logo = null;
    }
  }

  if (!logo?.dataUrl) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.text(orgName, pageW / 2, y + 5, { align: 'center' });
    y += 9;
    if (campusLine) {
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(campusLine, pageW / 2, y, { align: 'center' });
      y += 4;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(subTitle, pageW / 2, y, { align: 'center' });
    y += 5;
  }

  // Clean single black divider below header
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, marginX + contentW, y);
  y += 4.5;

  const filterLabel = buildAccountFilterSummaryLabel(payload.selectedCategories);
  if (filterLabel) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(`Filtered Account(s): ${filterLabel}`, marginX, y);
    y += 4.5;
  }

  // Dated & Total row
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text(
    `Dated: ${formatReportDisplayDate(payload.dateFrom)} to ${formatReportDisplayDate(payload.dateTo)}`,
    marginX,
    y
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Total Expenses: PKR ${formatReportAmount(payload.grandTotal)}`,
    marginX + contentW,
    y,
    { align: 'right' }
  );
  y += 3.5;

  const drawTableHeader = () => {
    // Olive-green EXPENSES banner (#94b83d)
    doc.setFillColor(148, 184, 61);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, 7.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text('DETAILS OF EXPENSES', pageW / 2, y + 4.9, { align: 'center' });
    y += 7.2;

    // Column headers
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(0, 0, 0);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    cols.forEach((col, i) => {
      doc.rect(colX[i], y, col.w, 6.5, 'FD');
      const tx =
        col.align === 'center'
          ? colX[i] + col.w / 2
          : col.align === 'right'
          ? colX[i] + col.w - 2
          : colX[i] + 2;
      doc.text(col.label, tx, y + 4.4, { align: col.align });
    });
    y += 6.5;
  };

  const ensureSpace = (neededH: number) => {
    if (y + neededH > bottomLimit) {
      doc.addPage();
      y = 12;
      drawTableHeader();
    }
  };

  drawTableHeader();

  if (payload.groups.length === 0) {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, 14, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No petty cash expenses found for the selected filter and period.',
      pageW / 2,
      y + 8.5,
      { align: 'center' }
    );
    y += 14;
  } else {
    for (const grp of payload.groups) {
      // Group title row
      ensureSpace(6.2);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(0, 0, 0);
      cols.forEach((col, i) => {
        doc.rect(colX[i], y, col.w, 6.0, 'S');
      });
      if (grp.srNo) {
        doc.text(String(grp.srNo), colX[0] + cols[0].w / 2, y + 4.1, { align: 'center' });
      }
      const grpCode = grp.accountCode || grp.items.find((x) => x.accountCode)?.accountCode || '';
      if (grpCode) {
        doc.text(String(grpCode), colX[2] + cols[2].w / 2, y + 4.1, { align: 'center' });
      }
      doc.text(String(grp.category), colX[3] + 2, y + 4.1);
      y += 6.0;

      // Line items
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      for (const item of grp.items) {
        const descLines = doc.splitTextToSize(String(item.narration || ''), cols[3].w - 4) as string[];
        const rowH = Math.max(5.5, descLines.length * 3.8 + 1.8);
        ensureSpace(rowH);

        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.2);
        cols.forEach((col, i) => {
          doc.rect(colX[i], y, col.w, rowH, 'S');
        });
        doc.setTextColor(0, 0, 0);
        doc.text(formatReportDisplayDate(item.date), colX[1] + cols[1].w / 2, y + 3.9, {
          align: 'center',
        });
        if (item.receiptNo) {
          doc.text(String(item.receiptNo), colX[2] + cols[2].w / 2, y + 3.9, {
            align: 'center',
          });
        }
        descLines.forEach((line, li) => {
          doc.text(line, colX[3] + 2, y + 3.9 + li * 3.8);
        });
        doc.text(formatReportAmount(item.amount), colX[4] + cols[4].w - 2, y + 3.9, {
          align: 'right',
        });
        y += rowH;
      }

      // Group subtotal row with #edf6b6 highlight in Amount cell
      ensureSpace(6.2);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      for (let i = 0; i < 4; i++) {
        doc.rect(colX[i], y, cols[i].w, 6.0, 'S');
      }
      doc.setFillColor(237, 246, 182);
      doc.rect(colX[4], y, cols[4].w, 6.0, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.1);
      doc.setTextColor(0, 0, 0);
      doc.text(formatReportAmount(grp.subtotal), colX[4] + cols[4].w - 2, y + 4.1, {
        align: 'right',
      });
      y += 6.0;
    }
  }

  // Grand TOTAL row
  ensureSpace(8.5);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.setFillColor(255, 255, 255);
  doc.rect(colX[0], y, cols[0].w, 7.5, 'FD');
  doc.setFillColor(237, 246, 182);
  doc.rect(colX[1], y, cols[1].w + cols[2].w + cols[3].w, 7.5, 'FD');
  doc.rect(colX[4], y, cols[4].w, 7.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(0, 0, 0);
  doc.text(`Dated: ${formatReportDisplayDate(payload.dateTo)}`, colX[0] + cols[0].w / 2, y + 4.9, {
    align: 'center',
  });
  doc.setFontSize(9.2);
  doc.text('TOTAL', colX[1] + (cols[1].w + cols[2].w + cols[3].w) / 2, y + 5.0, {
    align: 'center',
  });
  doc.setFontSize(9.5);
  doc.text(formatReportAmount(payload.grandTotal), colX[4] + cols[4].w - 2, y + 5.0, {
    align: 'right',
  });
  y += 7.5;

  // Optional 3-column Signature Block (hidden by default unless user enables Show Signatures)
  if (payload.showSignatures === true) {
    if (y + 26 > bottomLimit) {
      doc.addPage();
      y = 20;
    } else {
      y += 18;
    }
    const sig = payload.signatures || {};
    const sigCols = [
      { name: sig.preparedBy || 'Campus Accountant', title: sig.preparedByTitle || 'Accountant / Cash Custodian' },
      { name: sig.checkedBy || 'Internal Auditor', title: sig.checkedByTitle || 'Internal Auditor / Compliance Officer' },
      { name: sig.approvedBy || 'Director / Authorized Signatory', title: sig.approvedByTitle || 'Director / Authorized Signatory' },
    ];
    const sigGap = 8;
    const sigW = (contentW - sigGap * 2) / 3;
    sigCols.forEach((sCol, i) => {
      const sx = marginX + i * (sigW + sigGap);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(0, 0, 0);
      doc.text(sCol.name, sx + sigW / 2, y, { align: 'center' });
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.line(sx + 4, y + 1.8, sx + sigW - 4, y + 1.8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.text(sCol.title, sx + sigW / 2, y + 5.2, { align: 'center' });
    });
  }

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 8, { align: 'right' });
  }

  return doc;
}

export async function downloadPettyCashExpensePdf(
  payload: PettyCashExpenseReportPayload
): Promise<string> {
  const logo = await loadLogoDataUrl(payload.logoUrl);
  const doc = buildPettyCashExpensePdfDoc(payload, logo);
  const filename = buildPettyCashReportFileName(
    payload.campusCode,
    payload.dateFrom,
    payload.dateTo,
    payload.selectedCategories,
    'pdf'
  );
  doc.save(filename);
  return filename;
}
