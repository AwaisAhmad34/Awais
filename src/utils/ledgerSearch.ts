export interface SearchableLedgerEntry {
  accountName?: string;
  accountCode?: string;
  description?: string;
  refCheckNo?: string;
  debit?: number;
  credit?: number;
}

export interface SearchableLedgerTransaction {
  voucherNo?: string;
  voucherType?: string;
  narration?: string;
  chequeNo?: string;
  preparedBy?: string;
  campusId?: string;
  totalDebit?: number;
  totalCredit?: number;
  entries?: readonly SearchableLedgerEntry[];
}

export interface SearchableCampusMeta {
  code?: string;
  name?: string;
}

function collectTransactionSearchFields(
  tx: SearchableLedgerTransaction,
  campus?: SearchableCampusMeta | null
): string[] {
  const fields: string[] = [];

  if (tx.voucherNo) fields.push(String(tx.voucherNo));
  if (tx.voucherType) fields.push(String(tx.voucherType));
  if (tx.narration) fields.push(String(tx.narration));
  if (tx.chequeNo) fields.push(String(tx.chequeNo));
  if (tx.preparedBy) fields.push(String(tx.preparedBy));
  if (campus?.code) fields.push(String(campus.code));
  if (campus?.name) fields.push(String(campus.name));

  const debitNum = Number(tx.totalDebit) || 0;
  const creditNum = Number(tx.totalCredit) || 0;
  if (debitNum > 0) {
    fields.push(String(debitNum), debitNum.toLocaleString('en-PK'));
  }
  if (creditNum > 0) {
    fields.push(String(creditNum), creditNum.toLocaleString('en-PK'));
  }

  for (const entry of tx.entries || []) {
    if (entry.accountName) fields.push(String(entry.accountName));
    if (entry.accountCode) fields.push(String(entry.accountCode));
    if (entry.description) fields.push(String(entry.description));
    if (entry.refCheckNo) fields.push(String(entry.refCheckNo));
    if (entry.debit) fields.push(String(entry.debit));
    if (entry.credit) fields.push(String(entry.credit));
  }

  return fields.map((f) => f.toLowerCase());
}

/**
 * Real-time search predicate for the transaction ledger.
 * Instantly matches rows by narration, voucher number, or account title,
 * as well as account codes, cheque/reference numbers, line descriptions, campus, and amounts.
 */
export function matchesLedgerSearch(
  tx: SearchableLedgerTransaction,
  rawQuery: string,
  campus?: SearchableCampusMeta | null
): boolean {
  const q = String(rawQuery || '').toLowerCase().trim();
  if (!q) return true;

  const fields = collectTransactionSearchFields(tx, campus);
  if (fields.some((field) => field.includes(q))) {
    return true;
  }

  // Support comma-less matching when users paste formatted numbers like "15,000"
  const compactQuery = q.replace(/,/g, '');
  if (compactQuery !== q && fields.some((field) => field.replace(/,/g, '').includes(compactQuery))) {
    return true;
  }

  // Support multi-word cross-field queries (e.g. "BPV tuition" or "KHL electricity")
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    const combined = fields.join(' ');
    return tokens.every((token) => combined.includes(token));
  }

  return false;
}

export function filterLedgerTransactionsBySearch<T extends SearchableLedgerTransaction>(
  transactions: readonly T[],
  rawQuery: string,
  campuses?: readonly (SearchableCampusMeta & { id: string })[]
): T[] {
  if (!Array.isArray(transactions)) return [];
  if (!String(rawQuery || '').trim()) return [...transactions];

  const campusById = new Map<string, SearchableCampusMeta>();
  for (const c of campuses || []) {
    if (c?.id) campusById.set(c.id, c);
  }

  return transactions.filter((tx) =>
    matchesLedgerSearch(tx, rawQuery, tx.campusId ? campusById.get(tx.campusId) : undefined)
  );
}
