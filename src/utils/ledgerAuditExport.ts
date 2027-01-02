import type {
  Campus,
  PettyCashTransaction,
  Transaction,
  VoucherEntry,
} from '../core/aplusEngine';

export interface LedgerAuditExportContext {
  transactions: Transaction[];
  campuses: Campus[];
  organizationName?: string;
  campusScopeLabel?: string;
  statusFilterLabel?: string;
  voucherTypeFilterLabel?: string;
  dateRangeLabel?: string;
  searchQuery?: string;
  exportedBy?: string;
  reportTitle?: string;
  filePrefix?: string;
  selectionModeLabel?: string;
}

export interface PettyCashAuditExportContext {
  items: PettyCashTransaction[];
  campuses: Campus[];
  organizationName?: string;
  campusScopeLabel?: string;
  categoryFilterLabel?: string;
  searchQuery?: string;
  exportedBy?: string;
  floatLimit?: number;
  currentBalance?: number;
  filePrefix?: string;
}

export interface AuditExportResult {
  filename: string;
  rowCount: number;
  lineItemCount: number;
  totalDebit: number;
  totalCredit: number;
}

// ---------------------------------------------------------------------------
// SANITIZATION & FORMATTING HELPERS
// ---------------------------------------------------------------------------

/**
 * Prevents spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * while leaving valid text untouched.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  if (!raw) return '';
  const trimmedStart = raw.replace(/^ +/, '');
  if (
    raw.startsWith('=') ||
    raw.startsWith('@') ||
    raw.startsWith('\t') ||
    raw.startsWith('\r') ||
    /^[+-](?![0-9]+(?:\.[0-9]+)?$)/.test(trimmedStart)
  ) {
    return `'${raw}`;
  }
  return raw;
}

export function sanitizeXmlText(value: unknown): string {
  const safe = sanitizeSpreadsheetText(value);
  // Strip invalid XML 1.0 control characters while preserving \t, \n, \r
  return safe
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeCsvAuditCell(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const safe = sanitizeSpreadsheetText(value);
  if (
    safe.includes(',') ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.includes('\r')
  ) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatExportDate(raw?: string | null): string {
  if (!raw) return '';
  const clean = String(raw).trim();
  const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return clean;
}

export function normalizeAuditVoucherStatus(status?: string): string {
  const s = String(status || '').trim();
  if (!s || s === 'Draft') return 'Pending';
  if (s === 'Posted') return 'Approved';
  if (s === 'Cancelled') return 'Rejected';
  return s;
}

export function buildExportTimestampSlug(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeFileSlug(raw: string): string {
  return String(raw || 'Export')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Export';
}

function summarizeVoucherAccounts(entries: VoucherEntry[] | undefined, side: 'debit' | 'credit'): string {
  if (!Array.isArray(entries) || entries.length === 0) return '';
  const matched = entries.filter((e) => (Number(e?.[side]) || 0) > 0);
  if (matched.length === 0) return '';
  return matched
    .map((e) => {
      const code = String(e.accountCode || '').trim();
      const name = String(e.accountName || '').trim() || 'Account';
      return code ? `${code} - ${name}` : name;
    })
    .join(' | ');
}

function resolveChequeOrRef(tx: Transaction): string {
  const top = String(tx.chequeNo || '').trim();
  const lineRefs = (tx.entries || [])
    .map((e) => String(e.refCheckNo || '').trim())
    .filter(Boolean);
  const all = Array.from(new Set([top, ...lineRefs].filter(Boolean)));
  return all.join(' / ');
}

// ---------------------------------------------------------------------------
// ZERO-DEPENDENCY OOXML (.XLSX) WORKBOOK GENERATOR (STORE ZIP + CRC32)
// ---------------------------------------------------------------------------

type XlsxStyleKey =
  | 'default'
  | 'title'
  | 'metaLabel'
  | 'metaValue'
  | 'header'
  | 'currency'
  | 'integer'
  | 'text'
  | 'code'
  | 'totalLabel'
  | 'totalCurrency'
  | 'totalInteger';

const STYLE_INDEX_MAP: Record<XlsxStyleKey, number> = {
  default: 0,
  title: 1,
  metaLabel: 2,
  metaValue: 3,
  header: 4,
  currency: 5,
  integer: 6,
  text: 7,
  code: 8,
  totalLabel: 9,
  totalCurrency: 10,
  totalInteger: 11,
};

export interface XlsxCellInput {
  value: string | number | null | undefined;
  style?: XlsxStyleKey;
}

export interface XlsxSheetSpec {
  name: string;
  rows: XlsxCellInput[][];
  colWidths?: number[];
  freezeTopRows?: number;
  autoFilterRowIndex?: number; // 1-based row index of table headers
  autoFilterColCount?: number;
}

const utf8Encoder = new TextEncoder();

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

export function encodeZipStore(entries: Array<{ path: string; data: Uint8Array }>): Uint8Array {
  const { dosTime, dosDate } = getDosDateTime();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(entry.path);
    const dataBytes = entry.data;
    const crc = computeCrc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true); // PK\x03\x04
    lfhView.setUint16(4, 20, true); // Version needed to extract (2.0)
    lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lfhView.setUint16(8, 0, true); // Compression method 0 (STORE)
    lfhView.setUint16(10, dosTime, true);
    lfhView.setUint16(12, dosDate, true);
    lfhView.setUint32(14, crc, true);
    lfhView.setUint32(18, size, true);
    lfhView.setUint32(22, size, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, 0, true); // extra field length
    lfh.set(nameBytes, 30);

    localChunks.push(lfh, dataBytes);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdhView = new DataView(cdh.buffer);
    cdhView.setUint32(0, 0x02014b50, true); // PK\x01\x02
    cdhView.setUint16(4, 20, true); // Version made by
    cdhView.setUint16(6, 20, true); // Version needed
    cdhView.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cdhView.setUint16(10, 0, true); // STORE
    cdhView.setUint16(12, dosTime, true);
    cdhView.setUint16(14, dosDate, true);
    cdhView.setUint32(16, crc, true);
    cdhView.setUint32(20, size, true);
    cdhView.setUint32(24, size, true);
    cdhView.setUint16(28, nameBytes.length, true);
    cdhView.setUint16(30, 0, true); // extra
    cdhView.setUint16(32, 0, true); // comment
    cdhView.setUint16(34, 0, true); // disk number
    cdhView.setUint16(36, 0, true); // internal attrs
    cdhView.setUint32(38, 0, true); // external attrs
    cdhView.setUint32(42, offset, true); // relative offset of LFH
    cdh.set(nameBytes, 46);

    centralChunks.push(cdh);
    offset += lfh.length + dataBytes.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // PK\x05\x06
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const archive = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of localChunks) {
    archive.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centralChunks) {
    archive.set(chunk, cursor);
    cursor += chunk.length;
  }
  archive.set(eocd, cursor);
  return archive;
}

export function columnIndexToExcelLetters(colIndexZeroBased: number): string {
  let n = colIndexZeroBased + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || 'A';
}

function sanitizeSheetTabName(raw: string, usedNames: Set<string>): string {
  let base = String(raw || 'Sheet')
    .replace(/[\[\]:*?/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  if (!base) base = 'Sheet';
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`;
    candidate = `${base.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function buildStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <numFmts count="2">',
    '    <numFmt numFmtId="164" formatCode="#,##0.00;(#,##0.00);&quot;-&quot;"/>',
    '    <numFmt numFmtId="165" formatCode="#,##0"/>',
    '  </numFmts>',
    '  <fonts count="4">',
    '    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    '  </fonts>',
    '  <fills count="5">',
    '    <fill><patternFill patternType="none"/></fill>',
    '    <fill><patternFill patternType="gray125"/></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>',
    '  </fills>',
    '  <borders count="3">',
    '    <border><left/><right/><top/><bottom/><diagonal/></border>',
    '    <border>',
    '      <left style="thin"><color rgb="FFE2E8F0"/></left>',
    '      <right style="thin"><color rgb="FFE2E8F0"/></right>',
    '      <top style="thin"><color rgb="FFE2E8F0"/></top>',
    '      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>',
    '      <diagonal/>',
    '    </border>',
    '    <border>',
    '      <left style="thin"><color rgb="FFCBD5E1"/></left>',
    '      <right style="thin"><color rgb="FFCBD5E1"/></right>',
    '      <top style="thin"><color rgb="FF1E293B"/></top>',
    '      <bottom style="double"><color rgb="FF1E293B"/></bottom>',
    '      <diagonal/>',
    '    </border>',
    '  </borders>',
    '  <cellStyleXfs count="1">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
    '  </cellStyleXfs>',
    '  <cellXfs count="12">',
    // 0: default
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    // 1: title
    '    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    // 2: metaLabel
    '    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    // 3: metaValue
    '    <xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    // 4: header
    '    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    // 5: currency
    '    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 6: integer
    '    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 7: text
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>',
    // 8: code
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    // 9: totalLabel
    '    <xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    // 10: totalCurrency
    '    <xf numFmtId="164" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
    // 11: totalInteger
    '    <xf numFmtId="165" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    '  </cellXfs>',
    '  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('\n');
}

function buildWorksheetXml(sheet: XlsxSheetSpec): string {
  const maxCols = Math.max(
    1,
    sheet.colWidths?.length || 0,
    ...sheet.rows.map((r) => r.length)
  );

  // Auto-calculate widths if omitted
  const computedWidths: number[] = Array.from({ length: maxCols }, (_, colIdx) => {
    if (sheet.colWidths && sheet.colWidths[colIdx]) {
      return sheet.colWidths[colIdx];
    }
    let maxLen = 10;
    for (let rowIdx = 0; rowIdx < sheet.rows.length; rowIdx++) {
      // Skip banner metadata rows when measuring column width if row is short banner
      const row = sheet.rows[rowIdx];
      if (rowIdx === 0 && row.length <= 2) continue;
      const cell = row[colIdx];
      if (!cell || cell.value === null || cell.value === undefined) continue;
      const len = String(cell.value).length + 3;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, Math.max(10, maxLen));
  });

  const colsXml = computedWidths
    .map(
      (width, idx) =>
        `    <col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`
    )
    .join('\n');

  const sheetViewsXml =
    sheet.freezeTopRows && sheet.freezeTopRows > 0
      ? [
          '  <sheetViews>',
          '    <sheetView workbookViewId="0">',
          `      <pane ySplit="${sheet.freezeTopRows}" topLeftCell="A${sheet.freezeTopRows + 1}" activePane="bottomLeft" state="frozen"/>`,
          '    </sheetView>',
          '  </sheetViews>',
        ].join('\n')
      : '  <sheetViews><sheetView workbookViewId="0"/></sheetViews>';

  const rowsXml = sheet.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const isHeader =
        sheet.autoFilterRowIndex !== undefined &&
        rowNum === sheet.autoFilterRowIndex;
      const isTitle = rIdx === 0;
      const htAttr = isTitle
        ? ' ht="24" customHeight="1"'
        : isHeader
        ? ' ht="22" customHeight="1"'
        : '';

      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${columnIndexToExcelLetters(cIdx)}${rowNum}`;
          const styleId = STYLE_INDEX_MAP[cell.style || 'default'] ?? 0;
          const val = cell.value;

          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
          }
          if (val === null || val === undefined || val === '') {
            return `<c r="${ref}" s="${styleId}"/>`;
          }
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${sanitizeXmlText(val)}</t></is></c>`;
        })
        .join('');

      return `    <row r="${rowNum}"${htAttr}>${cellsXml}</row>`;
    })
    .join('\n');

  const autoFilterXml =
    sheet.autoFilterRowIndex && sheet.autoFilterRowIndex > 0
      ? `  <autoFilter ref="A${sheet.autoFilterRowIndex}:${columnIndexToExcelLetters(
          Math.max(0, (sheet.autoFilterColCount || maxCols) - 1)
        )}${Math.max(sheet.autoFilterRowIndex, sheet.rows.length)}"/>`
      : '';

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    sheetViewsXml,
    '  <sheetFormatPr defaultRowHeight="18"/>',
    '  <cols>',
    colsXml,
    '  </cols>',
    '  <sheetData>',
    rowsXml,
    '  </sheetData>',
    autoFilterXml,
    '</worksheet>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildXlsxWorkbookUint8Array(sheets: XlsxSheetSpec[]): Uint8Array {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [[]] }];
  const usedNames = new Set<string>();
  const resolvedNames = safeSheets.map((s) => sanitizeSheetTabName(s.name, usedNames));

  const entries: Array<{ path: string; data: Uint8Array }> = [];

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ...safeSheets.map(
      (_, idx) =>
        `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ),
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
    ...resolvedNames.map(
      (name, idx) =>
        `    <sheet name="${sanitizeXmlText(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    ),
    '  </sheets>',
    '</workbook>',
  ].join('\n');

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...safeSheets.map(
      (_, idx) =>
        `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    ),
    `  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>',
  ].join('\n');

  entries.push({ path: '[Content_Types].xml', data: utf8Encoder.encode(contentTypesXml) });
  entries.push({ path: '_rels/.rels', data: utf8Encoder.encode(rootRelsXml) });
  entries.push({ path: 'xl/workbook.xml', data: utf8Encoder.encode(workbookXml) });
  entries.push({ path: 'xl/_rels/workbook.xml.rels', data: utf8Encoder.encode(workbookRelsXml) });
  entries.push({ path: 'xl/styles.xml', data: utf8Encoder.encode(buildStylesXml()) });

  safeSheets.forEach((sheet, idx) => {
    entries.push({
      path: `xl/worksheets/sheet${idx + 1}.xml`,
      data: utf8Encoder.encode(buildWorksheetXml(sheet)),
    });
  });

  return encodeZipStore(entries);
}

// ---------------------------------------------------------------------------
// TRANSACTION LEDGER & VOUCHER LIST AUDIT EXPORT BUILDERS
// ---------------------------------------------------------------------------

interface PreparedLedgerRows {
  orgName: string;
  title: string;
  campusScope: string;
  dateRange: string;
  voucherType: string;
  statusScope: string;
  searchFilter: string;
  exportedBy: string;
  exportedAt: string;
  selectionScope: string;
  totalDebit: number;
  totalCredit: number;
  totalLines: number;
  registerRows: Array<{
    srNo: number;
    date: string;
    voucherNo: string;
    voucherType: string;
    campusCode: string;
    campusName: string;
    narration: string;
    debitAccounts: string;
    creditAccounts: string;
    lineCount: number;
    debit: number;
    credit: number;
    variance: number;
    status: string;
    chequeRef: string;
    preparedBy: string;
    approvedBy: string;
  }>;
  lineRows: Array<{
    srNo: number;
    date: string;
    voucherNo: string;
    voucherType: string;
    campusCode: string;
    status: string;
    lineNo: number;
    accountCode: string;
    accountName: string;
    description: string;
    refCheckNo: string;
    debit: number;
    credit: number;
  }>;
  byTypeSummary: Array<{ type: string; count: number; debit: number; credit: number }>;
  byStatusSummary: Array<{ status: string; count: number; debit: number; credit: number }>;
}

function prepareLedgerAuditData(ctx: LedgerAuditExportContext): PreparedLedgerRows {
  const campusMap = new Map((ctx.campuses || []).map((c) => [c.id, c]));
  const orgName = String(ctx.organizationName || 'Accord Ledger').trim();
  const title = String(ctx.reportTitle || 'Transaction Ledger Audit Register').trim();
  const campusScope = String(ctx.campusScopeLabel || 'All Authorized Campuses').trim();
  const dateRange = String(ctx.dateRangeLabel || 'All Recorded Dates').trim();
  const voucherType = String(ctx.voucherTypeFilterLabel || 'ALL').trim();
  const statusScope = String(ctx.statusFilterLabel || 'ALL').trim();
  const searchFilter = String(ctx.searchQuery || '').trim() || 'None';
  const exportedBy = String(ctx.exportedBy || 'Authorized Finance User').trim();
  const selectionScope = String(ctx.selectionModeLabel || 'Current Filtered View').trim();
  const exportedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  let totalDebit = 0;
  let totalCredit = 0;

  const typeAgg = new Map<string, { count: number; debit: number; credit: number }>();
  const statusAgg = new Map<string, { count: number; debit: number; credit: number }>();

  const registerRows: PreparedLedgerRows['registerRows'] = [];
  const lineRows: PreparedLedgerRows['lineRows'] = [];
  let lineSr = 0;

  (ctx.transactions || []).forEach((tx, idx) => {
    const campus = campusMap.get(tx.campusId);
    const campusCode = campus?.code || tx.campusId || 'MAIN';
    const campusName = campus?.name || campusCode;
    const entries = Array.isArray(tx.entries) ? tx.entries : [];
    const dr = Number(tx.totalDebit) || entries.reduce((s, e) => s + (Number(e.debit) || 0), 0);
    const cr = Number(tx.totalCredit) || entries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
    const variance = Math.round((dr - cr) * 100) / 100;
    const normStatus = normalizeAuditVoucherStatus(tx.status);
    const formattedDate = formatExportDate(tx.date);

    totalDebit += dr;
    totalCredit += cr;

    const typeKey = tx.voucherType || 'OTHER';
    const prevType = typeAgg.get(typeKey) || { count: 0, debit: 0, credit: 0 };
    typeAgg.set(typeKey, {
      count: prevType.count + 1,
      debit: prevType.debit + dr,
      credit: prevType.credit + cr,
    });

    const prevStatus = statusAgg.get(normStatus) || { count: 0, debit: 0, credit: 0 };
    statusAgg.set(normStatus, {
      count: prevStatus.count + 1,
      debit: prevStatus.debit + dr,
      credit: prevStatus.credit + cr,
    });

    registerRows.push({
      srNo: idx + 1,
      date: formattedDate,
      voucherNo: String(tx.voucherNo || ''),
      voucherType: typeKey,
      campusCode,
      campusName,
      narration: String(tx.narration || ''),
      debitAccounts: summarizeVoucherAccounts(entries, 'debit'),
      creditAccounts: summarizeVoucherAccounts(entries, 'credit'),
      lineCount: entries.length,
      debit: dr,
      credit: cr,
      variance,
      status: normStatus,
      chequeRef: resolveChequeOrRef(tx),
      preparedBy: String(tx.preparedBy || ''),
      approvedBy: String(tx.approvedBy || tx.verifiedBy || tx.checkedBy || ''),
    });

    if (entries.length > 0) {
      entries.forEach((ent, lIdx) => {
        lineSr += 1;
        lineRows.push({
          srNo: lineSr,
          date: formattedDate,
          voucherNo: String(tx.voucherNo || ''),
          voucherType: typeKey,
          campusCode,
          status: normStatus,
          lineNo: lIdx + 1,
          accountCode: String(ent.accountCode || ''),
          accountName: String(ent.accountName || ''),
          description: String(ent.description || tx.narration || ''),
          refCheckNo: String(ent.refCheckNo || tx.chequeNo || ''),
          debit: Number(ent.debit) || 0,
          credit: Number(ent.credit) || 0,
        });
      });
    } else {
      lineSr += 1;
      lineRows.push({
        srNo: lineSr,
        date: formattedDate,
        voucherNo: String(tx.voucherNo || ''),
        voucherType: typeKey,
        campusCode,
        status: normStatus,
        lineNo: 1,
        accountCode: '',
        accountName: 'Summary Voucher Entry',
        description: String(tx.narration || ''),
        refCheckNo: String(tx.chequeNo || ''),
        debit: dr,
        credit: cr,
      });
    }
  });

  return {
    orgName,
    title,
    campusScope,
    dateRange,
    voucherType,
    statusScope,
    searchFilter,
    exportedBy,
    exportedAt,
    selectionScope,
    totalDebit,
    totalCredit,
    totalLines: lineRows.length,
    registerRows,
    lineRows,
    byTypeSummary: Array.from(typeAgg.entries()).map(([type, v]) => ({
      type,
      ...v,
    })),
    byStatusSummary: Array.from(statusAgg.entries()).map(([status, v]) => ({
      status,
      ...v,
    })),
  };
}

export const LEDGER_AUDIT_CSV_HEADERS = [
  'Sr#',
  'Date',
  'Voucher#',
  'Type',
  'Campus Code',
  'Campus Name',
  'Narration',
  'Debit Accounts',
  'Credit Accounts',
  'Line Items',
  'Debit (PKR)',
  'Credit (PKR)',
  'Variance (PKR)',
  'Status',
  'Cheque / Ref #',
  'Prepared By',
  'Approved / Verified By',
] as const;

export const LEDGER_LINE_ITEMS_CSV_HEADERS = [
  'Sr#',
  'Date',
  'Voucher#',
  'Type',
  'Campus Code',
  'Voucher Status',
  'Line#',
  'Account Code',
  'Account Title',
  'Line Description',
  'Cheque / Ref #',
  'Debit (PKR)',
  'Credit (PKR)',
] as const;

export function buildLedgerAuditCsv(ctx: LedgerAuditExportContext): {
  csv: string;
  meta: AuditExportResult;
} {
  const data = prepareLedgerAuditData(ctx);
  const lines: string[] = [
    `${escapeCsvAuditCell(`${data.orgName} — ${data.title}`)}`,
    `${escapeCsvAuditCell('Campus Scope')},${escapeCsvAuditCell(data.campusScope)},${escapeCsvAuditCell('Export Scope')},${escapeCsvAuditCell(data.selectionScope)}`,
    `${escapeCsvAuditCell('Date Range')},${escapeCsvAuditCell(data.dateRange)},${escapeCsvAuditCell('Voucher Type')},${escapeCsvAuditCell(data.voucherType)},${escapeCsvAuditCell('Status Queue')},${escapeCsvAuditCell(data.statusScope)}`,
    `${escapeCsvAuditCell('Search Query')},${escapeCsvAuditCell(data.searchFilter)},${escapeCsvAuditCell('Exported By')},${escapeCsvAuditCell(data.exportedBy)},${escapeCsvAuditCell('Generated At (UTC)')},${escapeCsvAuditCell(data.exportedAt)}`,
    '',
    LEDGER_AUDIT_CSV_HEADERS.map((h) => escapeCsvAuditCell(h)).join(','),
  ];

  data.registerRows.forEach((r) => {
    lines.push(
      [
        r.srNo,
        r.date,
        r.voucherNo,
        r.voucherType,
        r.campusCode,
        r.campusName,
        r.narration,
        r.debitAccounts,
        r.creditAccounts,
        r.lineCount,
        r.debit,
        r.credit,
        r.variance,
        r.status,
        r.chequeRef,
        r.preparedBy,
        r.approvedBy,
      ]
        .map((v) => escapeCsvAuditCell(v))
        .join(',')
    );
  });

  lines.push(
    [
      '',
      '',
      'TOTAL',
      '',
      '',
      '',
      `Consolidated Totals (${data.registerRows.length} voucher(s))`,
      '',
      '',
      data.totalLines,
      data.totalDebit,
      data.totalCredit,
      Math.round((data.totalDebit - data.totalCredit) * 100) / 100,
      '',
      '',
      '',
      '',
    ]
      .map((v) => escapeCsvAuditCell(v))
      .join(',')
  );

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Transaction_Ledger_Audit');
  const scopeSlug = sanitizeFileSlug(data.campusScope);
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.csv`;

  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    meta: {
      filename,
      rowCount: data.registerRows.length,
      lineItemCount: data.totalLines,
      totalDebit: data.totalDebit,
      totalCredit: data.totalCredit,
    },
  };
}

export function buildLedgerLineItemsCsv(ctx: LedgerAuditExportContext): {
  csv: string;
  meta: AuditExportResult;
} {
  const data = prepareLedgerAuditData(ctx);
  const lines: string[] = [
    `${escapeCsvAuditCell(`${data.orgName} — ${data.title} (Detailed Line Items)`)}`,
    `${escapeCsvAuditCell('Campus Scope')},${escapeCsvAuditCell(data.campusScope)},${escapeCsvAuditCell('Date Range')},${escapeCsvAuditCell(data.dateRange)},${escapeCsvAuditCell('Exported By')},${escapeCsvAuditCell(data.exportedBy)}`,
    '',
    LEDGER_LINE_ITEMS_CSV_HEADERS.map((h) => escapeCsvAuditCell(h)).join(','),
  ];

  let lineDrTotal = 0;
  let lineCrTotal = 0;
  data.lineRows.forEach((r) => {
    lineDrTotal += r.debit;
    lineCrTotal += r.credit;
    lines.push(
      [
        r.srNo,
        r.date,
        r.voucherNo,
        r.voucherType,
        r.campusCode,
        r.status,
        r.lineNo,
        r.accountCode,
        r.accountName,
        r.description,
        r.refCheckNo,
        r.debit,
        r.credit,
      ]
        .map((v) => escapeCsvAuditCell(v))
        .join(',')
    );
  });

  lines.push(
    [
      '',
      '',
      'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      `Consolidated Line-Item Totals (${data.lineRows.length} line(s))`,
      '',
      lineDrTotal,
      lineCrTotal,
    ]
      .map((v) => escapeCsvAuditCell(v))
      .join(',')
  );

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Transaction_Ledger_LineItems');
  const scopeSlug = sanitizeFileSlug(data.campusScope);
  const filename = `${prefix}_LineItems_${scopeSlug}_${buildExportTimestampSlug()}.csv`;

  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    meta: {
      filename,
      rowCount: data.registerRows.length,
      lineItemCount: data.lineRows.length,
      totalDebit: lineDrTotal,
      totalCredit: lineCrTotal,
    },
  };
}

export function buildLedgerAuditXlsx(ctx: LedgerAuditExportContext): {
  bytes: Uint8Array;
  meta: AuditExportResult;
} {
  const data = prepareLedgerAuditData(ctx);

  // Sheet 1: Voucher Register
  const registerSheetRows: XlsxCellInput[][] = [
    [{ value: `${data.orgName} — ${data.title}`, style: 'title' }],
    [
      { value: 'Campus Scope:', style: 'metaLabel' },
      { value: data.campusScope, style: 'metaValue' },
      { value: 'Export Scope:', style: 'metaLabel' },
      { value: data.selectionScope, style: 'metaValue' },
      { value: 'Date Range:', style: 'metaLabel' },
      { value: data.dateRange, style: 'metaValue' },
    ],
    [
      { value: 'Voucher Type:', style: 'metaLabel' },
      { value: data.voucherType, style: 'metaValue' },
      { value: 'Status Queue:', style: 'metaLabel' },
      { value: data.statusScope, style: 'metaValue' },
      { value: 'Search Filter:', style: 'metaLabel' },
      { value: data.searchFilter, style: 'metaValue' },
    ],
    [
      { value: 'Exported By:', style: 'metaLabel' },
      { value: data.exportedBy, style: 'metaValue' },
      { value: 'Generated (UTC):', style: 'metaLabel' },
      { value: data.exportedAt, style: 'metaValue' },
      { value: 'Voucher Count:', style: 'metaLabel' },
      { value: data.registerRows.length, style: 'metaValue' },
    ],
    [],
    LEDGER_AUDIT_CSV_HEADERS.map((h) => ({ value: h, style: 'header' })),
  ];

  data.registerRows.forEach((r) => {
    registerSheetRows.push([
      { value: r.srNo, style: 'integer' },
      { value: r.date, style: 'code' },
      { value: r.voucherNo, style: 'code' },
      { value: r.voucherType, style: 'code' },
      { value: r.campusCode, style: 'code' },
      { value: r.campusName, style: 'text' },
      { value: r.narration, style: 'text' },
      { value: r.debitAccounts, style: 'text' },
      { value: r.creditAccounts, style: 'text' },
      { value: r.lineCount, style: 'integer' },
      { value: r.debit, style: 'currency' },
      { value: r.credit, style: 'currency' },
      { value: r.variance, style: 'currency' },
      { value: r.status, style: 'code' },
      { value: r.chequeRef, style: 'code' },
      { value: r.preparedBy, style: 'text' },
      { value: r.approvedBy, style: 'text' },
    ]);
  });

  registerSheetRows.push([
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: 'TOTAL', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    {
      value: `Consolidated Totals (${data.registerRows.length} voucher(s))`,
      style: 'totalLabel',
    },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: data.totalLines, style: 'totalInteger' },
    { value: data.totalDebit, style: 'totalCurrency' },
    { value: data.totalCredit, style: 'totalCurrency' },
    {
      value: Math.round((data.totalDebit - data.totalCredit) * 100) / 100,
      style: 'totalCurrency',
    },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
  ]);

  // Sheet 2: Line Item Audit
  const lineSheetRows: XlsxCellInput[][] = [
    [{ value: `${data.orgName} — Detailed Journal Line-Item Audit`, style: 'title' }],
    [
      { value: 'Campus Scope:', style: 'metaLabel' },
      { value: data.campusScope, style: 'metaValue' },
      { value: 'Date Range:', style: 'metaLabel' },
      { value: data.dateRange, style: 'metaValue' },
      { value: 'Total Line Items:', style: 'metaLabel' },
      { value: data.lineRows.length, style: 'metaValue' },
    ],
    [],
    LEDGER_LINE_ITEMS_CSV_HEADERS.map((h) => ({ value: h, style: 'header' })),
  ];

  let lineDrTotal = 0;
  let lineCrTotal = 0;
  data.lineRows.forEach((r) => {
    lineDrTotal += r.debit;
    lineCrTotal += r.credit;
    lineSheetRows.push([
      { value: r.srNo, style: 'integer' },
      { value: r.date, style: 'code' },
      { value: r.voucherNo, style: 'code' },
      { value: r.voucherType, style: 'code' },
      { value: r.campusCode, style: 'code' },
      { value: r.status, style: 'code' },
      { value: r.lineNo, style: 'integer' },
      { value: r.accountCode, style: 'code' },
      { value: r.accountName, style: 'text' },
      { value: r.description, style: 'text' },
      { value: r.refCheckNo, style: 'code' },
      { value: r.debit, style: 'currency' },
      { value: r.credit, style: 'currency' },
    ]);
  });

  lineSheetRows.push([
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: 'TOTAL', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: `Line-Item Totals (${data.lineRows.length} entries)`, style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: lineDrTotal, style: 'totalCurrency' },
    { value: lineCrTotal, style: 'totalCurrency' },
  ]);

  // Sheet 3: Audit Summary
  const summarySheetRows: XlsxCellInput[][] = [
    [{ value: `${data.orgName} — Audit Summary & Control Totals`, style: 'title' }],
    [
      { value: 'Campus Scope:', style: 'metaLabel' },
      { value: data.campusScope, style: 'metaValue' },
      { value: 'Date Range:', style: 'metaLabel' },
      { value: data.dateRange, style: 'metaValue' },
    ],
    [],
    [
      { value: 'Breakdown By Voucher Type', style: 'header' },
      { value: 'Voucher Count', style: 'header' },
      { value: 'Total Debit (PKR)', style: 'header' },
      { value: 'Total Credit (PKR)', style: 'header' },
    ],
  ];

  data.byTypeSummary.forEach((row) => {
    summarySheetRows.push([
      { value: row.type, style: 'code' },
      { value: row.count, style: 'integer' },
      { value: row.debit, style: 'currency' },
      { value: row.credit, style: 'currency' },
    ]);
  });

  summarySheetRows.push([
    { value: 'ALL VOUCHERS', style: 'totalLabel' },
    { value: data.registerRows.length, style: 'totalInteger' },
    { value: data.totalDebit, style: 'totalCurrency' },
    { value: data.totalCredit, style: 'totalCurrency' },
  ]);

  summarySheetRows.push([]);
  summarySheetRows.push([
    { value: 'Breakdown By Approval Status', style: 'header' },
    { value: 'Voucher Count', style: 'header' },
    { value: 'Total Debit (PKR)', style: 'header' },
    { value: 'Total Credit (PKR)', style: 'header' },
  ]);

  data.byStatusSummary.forEach((row) => {
    summarySheetRows.push([
      { value: row.status, style: 'code' },
      { value: row.count, style: 'integer' },
      { value: row.debit, style: 'currency' },
      { value: row.credit, style: 'currency' },
    ]);
  });

  const bytes = buildXlsxWorkbookUint8Array([
    {
      name: 'Voucher Register',
      rows: registerSheetRows,
      colWidths: [7, 13, 16, 8, 12, 22, 34, 28, 28, 10, 16, 16, 14, 12, 16, 18, 20],
      freezeTopRows: 6,
      autoFilterRowIndex: 6,
      autoFilterColCount: LEDGER_AUDIT_CSV_HEADERS.length,
    },
    {
      name: 'Line Item Audit',
      rows: lineSheetRows,
      colWidths: [7, 13, 16, 8, 12, 13, 8, 14, 28, 36, 16, 16, 16],
      freezeTopRows: 4,
      autoFilterRowIndex: 4,
      autoFilterColCount: LEDGER_LINE_ITEMS_CSV_HEADERS.length,
    },
    {
      name: 'Audit Summary',
      rows: summarySheetRows,
      colWidths: [28, 16, 20, 20],
      freezeTopRows: 4,
    },
  ]);

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Transaction_Ledger_Audit');
  const scopeSlug = sanitizeFileSlug(data.campusScope);
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.xlsx`;

  return {
    bytes,
    meta: {
      filename,
      rowCount: data.registerRows.length,
      lineItemCount: data.lineRows.length,
      totalDebit: data.totalDebit,
      totalCredit: data.totalCredit,
    },
  };
}

// ---------------------------------------------------------------------------
// PETTY CASH REGISTER AUDIT EXPORT BUILDERS (CSV & XLSX)
// ---------------------------------------------------------------------------

export const PETTY_CASH_AUDIT_CSV_HEADERS = [
  'Sr#',
  'Date',
  'Voucher#',
  'Tr#',
  'Type',
  'Campus Code',
  'Account Code',
  'Account / Category',
  'Payee',
  'Narration',
  'Receipt / Ref #',
  'Amount (PKR)',
  'Balance After (PKR)',
  'Approved By',
] as const;

export function buildPettyCashAuditCsv(ctx: PettyCashAuditExportContext): {
  csv: string;
  meta: AuditExportResult;
} {
  const campusMap = new Map((ctx.campuses || []).map((c) => [c.id, c]));
  const orgName = String(ctx.organizationName || 'Accord Ledger').trim();
  const campusScope = String(ctx.campusScopeLabel || 'Campus Petty Cash').trim();
  const categoryLabel = String(ctx.categoryFilterLabel || 'ALL').trim();
  const searchQuery = String(ctx.searchQuery || '').trim() || 'None';
  const exportedBy = String(ctx.exportedBy || 'Custodian').trim();

  const lines: string[] = [
    `${escapeCsvAuditCell(`${orgName} — Petty Cash Register Audit`)}`,
    `${escapeCsvAuditCell('Campus Scope')},${escapeCsvAuditCell(campusScope)},${escapeCsvAuditCell('Category Filter')},${escapeCsvAuditCell(categoryLabel)},${escapeCsvAuditCell('Search Query')},${escapeCsvAuditCell(searchQuery)}`,
    `${escapeCsvAuditCell('Exported By')},${escapeCsvAuditCell(exportedBy)},${escapeCsvAuditCell('Current Balance (PKR)')},${escapeCsvAuditCell(Number(ctx.currentBalance) || 0)},${escapeCsvAuditCell('Float Limit (PKR)')},${escapeCsvAuditCell(Number(ctx.floatLimit) || 0)}`,
    '',
    PETTY_CASH_AUDIT_CSV_HEADERS.map((h) => escapeCsvAuditCell(h)).join(','),
  ];

  let totalAmount = 0;
  (ctx.items || []).forEach((pc, idx) => {
    const campus = campusMap.get(pc.campusId);
    const amt = Number(pc.amount) || 0;
    totalAmount += amt;
    lines.push(
      [
        idx + 1,
        formatExportDate(pc.date),
        pc.voucherNo || '',
        pc.trNo || '',
        pc.type || 'Disbursement',
        campus?.code || pc.campusId || '',
        pc.accountCode || '',
        pc.category || pc.payee || '',
        pc.payee || '',
        pc.narration || '',
        pc.receiptNo || '',
        amt,
        Number(pc.balanceAfter) || 0,
        pc.approvedBy || '',
      ]
        .map((v) => escapeCsvAuditCell(v))
        .join(',')
    );
  });

  lines.push(
    [
      '',
      '',
      'TOTAL',
      '',
      '',
      '',
      '',
      `Consolidated Totals (${(ctx.items || []).length} slip(s))`,
      '',
      '',
      '',
      totalAmount,
      '',
      '',
    ]
      .map((v) => escapeCsvAuditCell(v))
      .join(',')
  );

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Petty_Cash_Register');
  const scopeSlug = sanitizeFileSlug(campusScope);
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.csv`;

  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    meta: {
      filename,
      rowCount: (ctx.items || []).length,
      lineItemCount: (ctx.items || []).length,
      totalDebit: totalAmount,
      totalCredit: totalAmount,
    },
  };
}

export function buildPettyCashAuditXlsx(ctx: PettyCashAuditExportContext): {
  bytes: Uint8Array;
  meta: AuditExportResult;
} {
  const campusMap = new Map((ctx.campuses || []).map((c) => [c.id, c]));
  const orgName = String(ctx.organizationName || 'Accord Ledger').trim();
  const campusScope = String(ctx.campusScopeLabel || 'Campus Petty Cash').trim();
  const categoryLabel = String(ctx.categoryFilterLabel || 'ALL').trim();
  const searchQuery = String(ctx.searchQuery || '').trim() || 'None';
  const exportedBy = String(ctx.exportedBy || 'Custodian').trim();

  const rows: XlsxCellInput[][] = [
    [{ value: `${orgName} — Petty Cash Imprest Register Audit`, style: 'title' }],
    [
      { value: 'Campus Scope:', style: 'metaLabel' },
      { value: campusScope, style: 'metaValue' },
      { value: 'Category Filter:', style: 'metaLabel' },
      { value: categoryLabel, style: 'metaValue' },
      { value: 'Search Filter:', style: 'metaLabel' },
      { value: searchQuery, style: 'metaValue' },
    ],
    [
      { value: 'Exported By:', style: 'metaLabel' },
      { value: exportedBy, style: 'metaValue' },
      { value: 'Imprest Float:', style: 'metaLabel' },
      { value: Number(ctx.floatLimit) || 0, style: 'currency' },
      { value: 'Current Balance:', style: 'metaLabel' },
      { value: Number(ctx.currentBalance) || 0, style: 'currency' },
    ],
    [],
    PETTY_CASH_AUDIT_CSV_HEADERS.map((h) => ({ value: h, style: 'header' })),
  ];

  let totalAmount = 0;
  const byCategory = new Map<string, { count: number; amount: number }>();

  (ctx.items || []).forEach((pc, idx) => {
    const campus = campusMap.get(pc.campusId);
    const amt = Number(pc.amount) || 0;
    const cat = String(pc.category || pc.payee || 'Uncategorized').trim();
    totalAmount += amt;

    const prev = byCategory.get(cat) || { count: 0, amount: 0 };
    byCategory.set(cat, { count: prev.count + 1, amount: prev.amount + amt });

    rows.push([
      { value: idx + 1, style: 'integer' },
      { value: formatExportDate(pc.date), style: 'code' },
      { value: pc.voucherNo || '', style: 'code' },
      { value: pc.trNo ? String(pc.trNo) : '', style: 'code' },
      { value: pc.type || 'Disbursement', style: 'code' },
      { value: campus?.code || pc.campusId || '', style: 'code' },
      { value: pc.accountCode || '', style: 'code' },
      { value: cat, style: 'text' },
      { value: pc.payee || '', style: 'text' },
      { value: pc.narration || '', style: 'text' },
      { value: pc.receiptNo || '', style: 'code' },
      { value: amt, style: 'currency' },
      { value: Number(pc.balanceAfter) || 0, style: 'currency' },
      { value: pc.approvedBy || '', style: 'text' },
    ]);
  });

  rows.push([
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: 'TOTAL', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: `Consolidated (${(ctx.items || []).length} slip(s))`, style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: totalAmount, style: 'totalCurrency' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
  ]);

  const catRows: XlsxCellInput[][] = [
    [{ value: `${orgName} — Petty Cash Category Breakdown`, style: 'title' }],
    [
      { value: 'Campus Scope:', style: 'metaLabel' },
      { value: campusScope, style: 'metaValue' },
      { value: 'Slips Included:', style: 'metaLabel' },
      { value: (ctx.items || []).length, style: 'metaValue' },
    ],
    [],
    [
      { value: 'Expense Category / Head', style: 'header' },
      { value: 'Slip Count', style: 'header' },
      { value: 'Total Amount (PKR)', style: 'header' },
    ],
  ];

  Array.from(byCategory.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .forEach(([cat, stats]) => {
      catRows.push([
        { value: cat, style: 'text' },
        { value: stats.count, style: 'integer' },
        { value: stats.amount, style: 'currency' },
      ]);
    });

  catRows.push([
    { value: 'TOTAL', style: 'totalLabel' },
    { value: (ctx.items || []).length, style: 'totalInteger' },
    { value: totalAmount, style: 'totalCurrency' },
  ]);

  const bytes = buildXlsxWorkbookUint8Array([
    {
      name: 'Petty Cash Register',
      rows,
      colWidths: [7, 13, 16, 10, 14, 12, 14, 26, 22, 34, 16, 16, 16, 18],
      freezeTopRows: 5,
      autoFilterRowIndex: 5,
      autoFilterColCount: PETTY_CASH_AUDIT_CSV_HEADERS.length,
    },
    {
      name: 'Category Summary',
      rows: catRows,
      colWidths: [32, 14, 20],
      freezeTopRows: 4,
      autoFilterRowIndex: 4,
      autoFilterColCount: 3,
    },
  ]);

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Petty_Cash_Register');
  const scopeSlug = sanitizeFileSlug(campusScope);
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.xlsx`;

  return {
    bytes,
    meta: {
      filename,
      rowCount: (ctx.items || []).length,
      lineItemCount: (ctx.items || []).length,
      totalDebit: totalAmount,
      totalCredit: totalAmount,
    },
  };
}

// ---------------------------------------------------------------------------
// BROWSER DOWNLOAD TRIGGERS
// ---------------------------------------------------------------------------

export function triggerExportDownload(
  filename: string,
  content: string | Uint8Array,
  mimeType: string
): void {
  const blobPart: BlobPart =
    typeof content === 'string'
      ? content
      : new Uint8Array(content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer);
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportLedgerAuditCsv(ctx: LedgerAuditExportContext): AuditExportResult {
  const { csv, meta } = buildLedgerAuditCsv(ctx);
  triggerExportDownload(meta.filename, csv, 'text/csv;charset=utf-8;');
  return meta;
}

export function exportLedgerLineItemsCsv(ctx: LedgerAuditExportContext): AuditExportResult {
  const { csv, meta } = buildLedgerLineItemsCsv(ctx);
  triggerExportDownload(meta.filename, csv, 'text/csv;charset=utf-8;');
  return meta;
}

export function exportLedgerAuditXlsx(ctx: LedgerAuditExportContext): AuditExportResult {
  const { bytes, meta } = buildLedgerAuditXlsx(ctx);
  triggerExportDownload(
    meta.filename,
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  return meta;
}

export function exportPettyCashAuditCsv(ctx: PettyCashAuditExportContext): AuditExportResult {
  const { csv, meta } = buildPettyCashAuditCsv(ctx);
  triggerExportDownload(meta.filename, csv, 'text/csv;charset=utf-8;');
  return meta;
}

export function exportPettyCashAuditXlsx(ctx: PettyCashAuditExportContext): AuditExportResult {
  const { bytes, meta } = buildPettyCashAuditXlsx(ctx);
  triggerExportDownload(
    meta.filename,
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  return meta;
}
