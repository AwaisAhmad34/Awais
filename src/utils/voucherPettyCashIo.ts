import type {
  AccountHead,
  Campus,
  PettyCashTransaction,
  Transaction,
  VoucherEntry,
} from '../core/aplusEngine';

export type VoucherType = Transaction['voucherType'];
export type VoucherStatus = Transaction['status'];
export type DuplicatePolicy = 'skip' | 'auto_renumber';

export interface VoucherExportScopeMeta {
  organizationName?: string;
  campusScopeLabel: string;
  exportedBy?: string;
}

export interface ParseImportOptions {
  accountHeads: AccountHead[];
  campuses: Campus[];
  allowedCampusIds: string[];
  defaultCampusId: string;
  duplicatePolicy?: DuplicatePolicy;
  existingVouchers?: Pick<Transaction, 'voucherNo' | 'campusId'>[];
  existingPettyCash?: Pick<PettyCashTransaction, 'voucherNo' | 'campusId'>[];
  createdByName?: string;
  isSuperAdmin?: boolean;
}

export interface ParsedVoucherImportResult {
  validItems: Array<Omit<Transaction, 'id' | 'createdAt'>>;
  skippedCount: number;
  skippedReasons: string[];
  errors: string[];
}

export interface ParsedPettyCashImportResult {
  validItems: Array<
    Omit<PettyCashTransaction, 'id' | 'createdAt' | 'balanceAfter'> & {
      balanceAfter?: number;
    }
  >;
  skippedCount: number;
  skippedReasons: string[];
  errors: string[];
}

export function parseNumericAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '')
    .replace(/,/g, '')
    .replace(/[^0-9.-]/g, '')
    .trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function parseCsvMatrix(rawCsv: string): string[][] {
  const clean = rawCsv.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(current.trim());
      current = '';
    } else if (ch === '\n' && !inQuotes) {
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  row.push(current.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0].startsWith('#')));
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType = 'text/csv;charset=utf-8;'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// VOUCHER EXPORT BUILDERS (CSV & JSON & SAMPLE)
// ---------------------------------------------------------------------------

export const VOUCHER_CSV_HEADERS = [
  'voucherNo',
  'voucherType',
  'campusId',
  'campusCode',
  'campusName',
  'date',
  'debitAccountCode',
  'debitAccountName',
  'creditAccountCode',
  'creditAccountName',
  'amount',
  'narration',
  'chequeNo',
  'status',
  'preparedBy',
  'entriesJson',
] as const;

export function buildVouchersCsv(
  transactions: Transaction[],
  campuses: Campus[]
): string {
  const campusMap = new Map(campuses.map((c) => [c.id, c]));
  const lines: string[] = [VOUCHER_CSV_HEADERS.join(',')];

  transactions.forEach((tx) => {
    const campus = campusMap.get(tx.campusId);
    const drEntry = (tx.entries || []).find((e) => (Number(e.debit) || 0) > 0) || tx.entries?.[0];
    const crEntry = (tx.entries || []).find((e) => (Number(e.credit) || 0) > 0) || tx.entries?.[1];
    const amount = Number(tx.totalDebit || tx.totalCredit || drEntry?.debit || 0);
    const row = [
      tx.voucherNo,
      tx.voucherType,
      tx.campusId,
      campus?.code || '',
      campus?.name || '',
      tx.date,
      drEntry?.accountCode || '',
      drEntry?.accountName || '',
      crEntry?.accountCode || '',
      crEntry?.accountName || '',
      amount,
      tx.narration || '',
      tx.chequeNo || '',
      tx.status || 'Approved',
      tx.preparedBy || '',
      tx.entries && tx.entries.length > 0 ? JSON.stringify(tx.entries) : '',
    ].map(escapeCsvCell);
    lines.push(row.join(','));
  });

  return '\uFEFF' + lines.join('\n') + '\n';
}

export function buildVouchersJson(
  transactions: Transaction[],
  meta: VoucherExportScopeMeta
): string {
  return JSON.stringify(
    {
      system: 'Accord Ledger',
      exportType: 'vouchers',
      version: '5.0.0',
      exportedAt: new Date().toISOString(),
      organizationName: meta.organizationName || 'Accord Ledger',
      campusScope: meta.campusScopeLabel,
      exportedBy: meta.exportedBy || 'Authorized User',
      count: transactions.length,
      transactions,
    },
    null,
    2
  );
}

export function buildVouchersSampleCsv(defaultCampusId: string): string {
  const cid = defaultCampusId || 'campus-khiali';
  const today = new Date().toISOString().slice(0, 10);
  const headers = [
    'voucherNo',
    'voucherType',
    'campusId',
    'date',
    'debitAccountCode',
    'creditAccountCode',
    'amount',
    'narration',
    'chequeNo',
    'status',
  ].join(',');
  const sampleRows = [
    `CPV-IMP-001,CPV,${cid},${today},500-3-01,100-4-01,4500,"Office stationery and examination registers",CASH-101,Approved`,
    `BPV-IMP-002,BPV,${cid},${today},500-2-01,100-4-02,35000,"Monthly electricity utility bill payment",CHQ-99201,Approved`,
    `CRV-IMP-003,CRV,${cid},${today},100-4-01,400-1-01,60000,"Student tuition fee collection batch",RCPT-401,Approved`,
  ];
  return '\uFEFF' + [headers, ...sampleRows].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// PETTY CASH EXPORT BUILDERS (CSV & JSON & SAMPLE)
// ---------------------------------------------------------------------------

export const PETTY_CASH_CSV_HEADERS = [
  'voucherNo',
  'campusId',
  'campusCode',
  'campusName',
  'date',
  'type',
  'payee',
  'category',
  'accountCode',
  'amount',
  'narration',
  'receiptNo',
  'approvedBy',
] as const;

export function buildPettyCashCsv(
  pettyCashTransactions: PettyCashTransaction[],
  campuses: Campus[]
): string {
  const campusMap = new Map(campuses.map((c) => [c.id, c]));
  const lines: string[] = [PETTY_CASH_CSV_HEADERS.join(',')];

  pettyCashTransactions.forEach((pc) => {
    const campus = campusMap.get(pc.campusId);
    const row = [
      pc.voucherNo,
      pc.campusId,
      campus?.code || '',
      campus?.name || '',
      pc.date,
      pc.type || 'Disbursement',
      pc.payee || '',
      pc.category || '',
      pc.accountCode || '',
      Number(pc.amount || 0),
      pc.narration || '',
      pc.receiptNo || '',
      pc.approvedBy || '',
    ].map(escapeCsvCell);
    lines.push(row.join(','));
  });

  return '\uFEFF' + lines.join('\n') + '\n';
}

export function buildPettyCashJson(
  pettyCashTransactions: PettyCashTransaction[],
  meta: VoucherExportScopeMeta
): string {
  return JSON.stringify(
    {
      system: 'Accord Ledger',
      exportType: 'pettycash',
      version: '5.0.0',
      exportedAt: new Date().toISOString(),
      organizationName: meta.organizationName || 'Accord Ledger',
      campusScope: meta.campusScopeLabel,
      exportedBy: meta.exportedBy || 'Authorized User',
      count: pettyCashTransactions.length,
      pettyCashTransactions,
    },
    null,
    2
  );
}

export function buildPettyCashSampleCsv(defaultCampusId: string): string {
  const cid = defaultCampusId || 'campus-khiali';
  const today = new Date().toISOString().slice(0, 10);
  const headers = [
    'voucherNo',
    'campusId',
    'date',
    'type',
    'payee',
    'category',
    'accountCode',
    'amount',
    'narration',
    'receiptNo',
  ].join(',');
  const sampleRows = [
    `PCV-IMP-001,${cid},${today},Disbursement,"Al-Karam Book Depot",Stationery,500-3-01,2500,"Office stationery and board markers",BILL-101`,
    `PCV-IMP-002,${cid},${today},Disbursement,"Campus Tea & Refreshments",Refreshments,500-3-03,1800,"Staff meeting hospitality expenses",BILL-102`,
  ];
  return '\uFEFF' + [headers, ...sampleRows].join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// IMPORT PARSERS (CSV & JSON) WITH CAMPUS & LEDGER VALIDATION
// ---------------------------------------------------------------------------

function resolveAuthorizedCampusId(
  rawCampusRef: string | undefined,
  options: ParseImportOptions
): { campusId: string; rejectedCrossTenant: boolean } {
  const allowedSet = new Set(options.allowedCampusIds);
  const raw = String(rawCampusRef || '').trim();
  if (!raw) {
    return { campusId: options.defaultCampusId, rejectedCrossTenant: false };
  }

  // Direct ID match
  if (allowedSet.has(raw)) {
    return { campusId: raw, rejectedCrossTenant: false };
  }

  // Code or name match among authorized campuses
  const lower = raw.toLowerCase();
  const byCodeOrName = options.campuses.find(
    (c) =>
      allowedSet.has(c.id) &&
      (c.code.toLowerCase() === lower || c.name.toLowerCase() === lower)
  );
  if (byCodeOrName) {
    return { campusId: byCodeOrName.id, rejectedCrossTenant: false };
  }

  // Check if raw refers to a different tenant campus
  const matchedExternal = options.campuses.find(
    (c) =>
      c.id === raw ||
      c.code.toLowerCase() === lower ||
      c.name.toLowerCase() === lower
  );
  if (matchedExternal && !options.isSuperAdmin) {
    return { campusId: options.defaultCampusId, rejectedCrossTenant: true };
  }

  if (options.isSuperAdmin && matchedExternal) {
    return { campusId: matchedExternal.id, rejectedCrossTenant: false };
  }

  return { campusId: options.defaultCampusId, rejectedCrossTenant: false };
}

function makeUniqueVoucherNo(
  baseNo: string,
  campusId: string,
  usedKeys: Set<string>,
  prefix: string
): string {
  const key = (v: string) => `${campusId}::${v.trim().toLowerCase()}`;
  if (!usedKeys.has(key(baseNo))) {
    usedKeys.add(key(baseNo));
    return baseNo;
  }
  let counter = 1;
  while (counter < 10000) {
    const candidate = `${baseNo || prefix}-IMP-${counter}`;
    if (!usedKeys.has(key(candidate))) {
      usedKeys.add(key(candidate));
      return candidate;
    }
    counter++;
  }
  const fallback = `${prefix}-${Date.now()}`;
  usedKeys.add(key(fallback));
  return fallback;
}

export function parseVouchersImport(
  rawText: string,
  options: ParseImportOptions
): ParsedVoucherImportResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { validItems: [], skippedCount: 0, skippedReasons: [], errors: ['Input is empty.'] };
  }

  const validItems: Array<Omit<Transaction, 'id' | 'createdAt'>> = [];
  const skippedReasons: string[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  const duplicatePolicy: DuplicatePolicy = options.duplicatePolicy || 'skip';
  const usedVoucherKeys = new Set<string>(
    (options.existingVouchers || []).map(
      (v) => `${v.campusId}::${String(v.voucherNo || '').trim().toLowerCase()}`
    )
  );

  let objects: any[] = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      objects = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.transactions)
        ? parsed.transactions
        : Array.isArray(parsed.vouchers)
        ? parsed.vouchers
        : [];
    } catch (err: any) {
      return {
        validItems: [],
        skippedCount: 0,
        skippedReasons: [],
        errors: [`Invalid JSON format: ${err?.message || 'Parse failure'}`],
      };
    }
  } else {
    const matrix = parseCsvMatrix(trimmed);
    if (matrix.length === 0) {
      return {
        validItems: [],
        skippedCount: 0,
        skippedReasons: [],
        errors: ['No valid CSV rows detected.'],
      };
    }

    const headerLower = matrix[0].map((c) => c.toLowerCase().replace(/\s+/g, ''));
    const hasHeader =
      headerLower.includes('voucherno') ||
      headerLower.includes('vouchertype') ||
      headerLower.includes('amount') ||
      headerLower.includes('debitaccountcode');

    const colIdx = (aliases: string[], fallbackIdx: number) => {
      if (!hasHeader) return fallbackIdx;
      for (const a of aliases) {
        const idx = headerLower.indexOf(a.toLowerCase());
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const dataRows = hasHeader ? matrix.slice(1) : matrix;
    objects = dataRows.map((r) => {
      const getVal = (aliases: string[], fallbackIdx: number) => {
        const i = colIdx(aliases, fallbackIdx);
        return i >= 0 && i < r.length ? r[i] : '';
      };

      const rawEntriesJson = hasHeader ? getVal(['entriesjson'], -1) : '';
      let parsedEntries: VoucherEntry[] | undefined;
      if (rawEntriesJson && rawEntriesJson.startsWith('[')) {
        try {
          const arr = JSON.parse(rawEntriesJson);
          if (Array.isArray(arr) && arr.length > 0) parsedEntries = arr;
        } catch {
          // ignore invalid inline JSON and fall back to debit/credit columns
        }
      }

      return {
        voucherNo: getVal(['voucherno', 'voucher#'], 0),
        voucherType: getVal(['vouchertype', 'type'], 1),
        campusId: getVal(['campusid', 'campuscode', 'campus'], 2),
        date: getVal(['date', 'trdate'], 3),
        debitAccountCode: getVal(['debitaccountcode', 'drcode'], 4),
        creditAccountCode: getVal(['creditaccountcode', 'crcode'], 5),
        amount: getVal(['amount', 'totaldebit', 'total'], 6),
        narration: getVal(['narration', 'description', 'particulars'], 7),
        chequeNo: getVal(['chequeno', 'refno', 'ref'], 8),
        status: getVal(['status'], 9) || 'Approved',
        preparedBy: getVal(['preparedby', 'createdby'], -1),
        entries: parsedEntries,
      };
    });
  }

  if (objects.length === 0) {
    return {
      validItems: [],
      skippedCount: 0,
      skippedReasons: [],
      errors: ['No voucher records found in the provided input.'],
    };
  }

  objects.forEach((item, idx) => {
    const rowLabel = `Row ${idx + 1}`;
    const rawType = String(item.voucherType || item.type || 'CPV').toUpperCase().trim();
    const voucherType: VoucherType = (['BPV', 'BRV', 'CPV', 'CRV', 'JV'].includes(rawType)
      ? rawType
      : 'CPV') as VoucherType;

    const { campusId, rejectedCrossTenant } = resolveAuthorizedCampusId(
      item.campusId || item.campusCode || item.campus,
      options
    );
    if (rejectedCrossTenant) {
      skippedCount++;
      skippedReasons.push(`${rowLabel}: Campus outside your authorized organization.`);
      return;
    }

    const rawVoucherNo = String(item.voucherNo || item['Voucher No'] || '').trim();
    const baseVoucherNo = rawVoucherNo || `${voucherType}-IMP-${Date.now()}-${idx + 1}`;
    const vKey = `${campusId}::${baseVoucherNo.toLowerCase()}`;

    let finalVoucherNo = baseVoucherNo;
    if (usedVoucherKeys.has(vKey)) {
      if (duplicatePolicy === 'skip') {
        skippedCount++;
        skippedReasons.push(`${rowLabel}: Duplicate voucher number "${baseVoucherNo}" in campus.`);
        return;
      }
      finalVoucherNo = makeUniqueVoucherNo(baseVoucherNo, campusId, usedVoucherKeys, voucherType);
    } else {
      usedVoucherKeys.add(vKey);
    }

    const dateStr = String(item.date || new Date().toISOString().slice(0, 10)).trim();
    const narration = String(item.narration || item.description || `Imported ${voucherType} Voucher`).trim();
    const statusRaw = String(item.status || 'Approved').trim();
    const status: VoucherStatus = (['Approved', 'Pending', 'Posted', 'Rejected'].includes(statusRaw)
      ? statusRaw
      : 'Approved') as VoucherStatus;

    // Multi-line entries from JSON / entriesJson
    if (Array.isArray(item.entries) && item.entries.length >= 2) {
      const normalizedEntries: VoucherEntry[] = item.entries.map((ent: any, eIdx: number) => {
        const matchedAcc =
          options.accountHeads.find(
            (a) =>
              a.id === ent.accountId ||
              a.code.toLowerCase() === String(ent.accountCode || '').toLowerCase()
          ) || options.accountHeads[0];
        return {
          id: ent.id || `imp-e-${Date.now()}-${idx}-${eIdx}`,
          accountId: matchedAcc?.id || ent.accountId || '',
          accountCode: matchedAcc?.code || ent.accountCode || '',
          accountName: matchedAcc?.name || ent.accountName || '',
          description: String(ent.description || narration),
          debit: Math.max(0, parseNumericAmount(ent.debit)),
          credit: Math.max(0, parseNumericAmount(ent.credit)),
          refCheckNo: ent.refCheckNo || '',
        };
      });

      const totalDebit = normalizedEntries.reduce((s, e) => s + e.debit, 0);
      const totalCredit = normalizedEntries.reduce((s, e) => s + e.credit, 0);
      if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
        skippedCount++;
        skippedReasons.push(
          `${rowLabel} (${finalVoucherNo}): Unbalanced or zero voucher lines (Dr ${totalDebit} / Cr ${totalCredit}).`
        );
        return;
      }

      validItems.push({
        voucherNo: finalVoucherNo,
        voucherType,
        campusId,
        date: dateStr,
        narration,
        chequeNo: String(item.chequeNo || ''),
        status,
        preparedBy: String(item.preparedBy || options.createdByName || 'Import Utility'),
        approvedBy: status === 'Approved' ? item.approvedBy || options.createdByName || 'Authorized' : item.approvedBy,
        totalDebit,
        totalCredit,
        entries: normalizedEntries,
      });
      return;
    }

    // Flat single-row format -> Double-entry pair
    const amount = Math.abs(parseNumericAmount(item.amount ?? item.totalDebit ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      skippedCount++;
      skippedReasons.push(`${rowLabel} (${finalVoucherNo}): Amount must be greater than 0.`);
      return;
    }

    const drCode = String(item.debitAccountCode || item.drCode || '500-3-01').trim();
    const crCode = String(item.creditAccountCode || item.crCode || '100-4-01').trim();
    const drAcc =
      options.accountHeads.find((a) => a.code.toLowerCase() === drCode.toLowerCase()) ||
      options.accountHeads.find((a) => a.name.toLowerCase() === drCode.toLowerCase()) ||
      options.accountHeads.find((a) => a.category === 'Expense') ||
      options.accountHeads[0];
    const crAcc =
      options.accountHeads.find((a) => a.code.toLowerCase() === crCode.toLowerCase()) ||
      options.accountHeads.find((a) => a.name.toLowerCase() === crCode.toLowerCase()) ||
      options.accountHeads.find((a) => a.category === 'Asset') ||
      options.accountHeads[0];

    if (!drAcc || !crAcc) {
      skippedCount++;
      skippedReasons.push(`${rowLabel}: Chart of Accounts missing.`);
      return;
    }

    validItems.push({
      voucherNo: finalVoucherNo,
      voucherType,
      campusId,
      date: dateStr,
      narration,
      chequeNo: String(item.chequeNo || ''),
      status,
      preparedBy: String(item.preparedBy || options.createdByName || 'Import Utility'),
      approvedBy: status === 'Approved' ? options.createdByName || 'Authorized' : undefined,
      totalDebit: amount,
      totalCredit: amount,
      entries: [
        {
          id: `imp-dr-${Date.now()}-${idx}`,
          accountId: drAcc.id,
          accountCode: drAcc.code,
          accountName: drAcc.name,
          description: narration,
          debit: amount,
          credit: 0,
          refCheckNo: String(item.chequeNo || ''),
        },
        {
          id: `imp-cr-${Date.now()}-${idx}`,
          accountId: crAcc.id,
          accountCode: crAcc.code,
          accountName: crAcc.name,
          description: narration,
          debit: 0,
          credit: amount,
          refCheckNo: String(item.chequeNo || ''),
        },
      ],
    });
  });

  return { validItems, skippedCount, skippedReasons, errors };
}

export function parsePettyCashImport(
  rawText: string,
  options: ParseImportOptions
): ParsedPettyCashImportResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { validItems: [], skippedCount: 0, skippedReasons: [], errors: ['Input is empty.'] };
  }

  const validItems: ParsedPettyCashImportResult['validItems'] = [];
  const skippedReasons: string[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  const duplicatePolicy: DuplicatePolicy = options.duplicatePolicy || 'skip';
  const usedPcKeys = new Set<string>(
    (options.existingPettyCash || []).map(
      (p) => `${p.campusId}::${String(p.voucherNo || '').trim().toLowerCase()}`
    )
  );

  let objects: any[] = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      objects = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.pettyCashTransactions)
        ? parsed.pettyCashTransactions
        : Array.isArray(parsed.entries)
        ? parsed.entries
        : [];
    } catch (err: any) {
      return {
        validItems: [],
        skippedCount: 0,
        skippedReasons: [],
        errors: [`Invalid JSON format: ${err?.message || 'Parse failure'}`],
      };
    }
  } else {
    const matrix = parseCsvMatrix(trimmed);
    if (matrix.length === 0) {
      return {
        validItems: [],
        skippedCount: 0,
        skippedReasons: [],
        errors: ['No valid CSV rows detected.'],
      };
    }

    const headerLower = matrix[0].map((c) => c.toLowerCase().replace(/\s+/g, ''));
    const hasHeader =
      headerLower.includes('voucherno') ||
      headerLower.includes('payee') ||
      headerLower.includes('amount') ||
      headerLower.includes('accountcode');

    const colIdx = (aliases: string[], fallbackIdx: number) => {
      if (!hasHeader) return fallbackIdx;
      for (const a of aliases) {
        const idx = headerLower.indexOf(a.toLowerCase());
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const dataRows = hasHeader ? matrix.slice(1) : matrix;
    objects = dataRows.map((r) => {
      const getVal = (aliases: string[], fallbackIdx: number) => {
        const i = colIdx(aliases, fallbackIdx);
        return i >= 0 && i < r.length ? r[i] : '';
      };

      return {
        voucherNo: getVal(['voucherno', 'slipno', 'tr#'], 0),
        campusId: getVal(['campusid', 'campuscode', 'campus'], 1),
        date: getVal(['date', 'trdate'], 2),
        type: getVal(['type'], 3) || 'Disbursement',
        payee: getVal(['payee', 'receivedby', 'supplier'], 4),
        category: getVal(['category', 'accountname'], 5),
        accountCode: getVal(['accountcode', 'accountid', 'code'], 6),
        amount: getVal(['amount', 'debit', 'debitamount'], 7),
        narration: getVal(['narration', 'description', 'particulars'], 8),
        receiptNo: getVal(['receiptno', 'billno'], 9),
        approvedBy: getVal(['approvedby'], -1),
      };
    });
  }

  if (objects.length === 0) {
    return {
      validItems: [],
      skippedCount: 0,
      skippedReasons: [],
      errors: ['No petty cash records found in the provided input.'],
    };
  }

  objects.forEach((item, idx) => {
    const rowLabel = `Row ${idx + 1}`;
    const amount = Math.abs(parseNumericAmount(item.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      skippedCount++;
      skippedReasons.push(`${rowLabel}: Amount must be greater than 0.`);
      return;
    }

    const { campusId, rejectedCrossTenant } = resolveAuthorizedCampusId(
      item.campusId || item.campusCode || item.campus,
      options
    );
    if (rejectedCrossTenant) {
      skippedCount++;
      skippedReasons.push(`${rowLabel}: Campus outside your authorized organization.`);
      return;
    }

    const rawVoucherNo = String(item.voucherNo || '').trim();
    const baseVoucherNo = rawVoucherNo || `PCV-IMP-${Date.now()}-${idx + 1}`;
    const pcKey = `${campusId}::${baseVoucherNo.toLowerCase()}`;

    let finalVoucherNo = baseVoucherNo;
    if (usedPcKeys.has(pcKey)) {
      if (duplicatePolicy === 'skip') {
        skippedCount++;
        skippedReasons.push(`${rowLabel}: Duplicate slip number "${baseVoucherNo}" in campus.`);
        return;
      }
      finalVoucherNo = makeUniqueVoucherNo(baseVoucherNo, campusId, usedPcKeys, 'PCV');
    } else {
      usedPcKeys.add(pcKey);
    }

    const accCode = String(item.accountCode || '').trim();
    const acc =
      (accCode
        ? options.accountHeads.find(
            (a) =>
              a.code.toLowerCase() === accCode.toLowerCase() ||
              a.id === item.accountId
          )
        : undefined) ||
      options.accountHeads.find((a) => a.category === 'Expense') ||
      options.accountHeads[0];

    const typeNormalized: 'Disbursement' | 'Replenishment' =
      String(item.type || '').toLowerCase().includes('replenish')
        ? 'Replenishment'
        : 'Disbursement';

    validItems.push({
      voucherNo: finalVoucherNo,
      campusId,
      date: String(item.date || new Date().toISOString().slice(0, 10)).trim(),
      type: typeNormalized,
      payee: String(item.payee || 'Staff / Vendor').trim(),
      category: String(item.category || acc?.name || 'Stationery').trim(),
      accountId: acc?.id,
      accountCode: acc?.code || accCode || '500-3-01',
      amount,
      narration: String(item.narration || item.description || 'Imported petty cash entry').trim(),
      receiptNo: String(item.receiptNo || '').trim(),
      approvedBy: String(item.approvedBy || options.createdByName || 'Authorized').trim(),
    });
  });

  return { validItems, skippedCount, skippedReasons, errors };
}
