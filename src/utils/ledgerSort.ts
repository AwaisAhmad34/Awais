export type LedgerSortKey = 'date' | 'voucherNo' | 'amount';
export type LedgerSortDirection = 'asc' | 'desc';

export interface LedgerSortState {
  key: LedgerSortKey | null;
  direction: LedgerSortDirection;
}

export interface SortableLedgerTransaction {
  id?: string;
  date?: string;
  voucherNo?: string;
  totalDebit?: number;
  totalCredit?: number;
  createdAt?: string;
}

/**
 * Transitions the current column sort state using a 3-step cycle:
 * 1) Clicking a new column activates it (ascending for voucher numbers, descending for date/amount).
 * 2) Clicking the active column flips its direction.
 * 3) Clicking again clears sorting back to default ledger order.
 */
export function nextLedgerSortState(
  current: LedgerSortState,
  column: LedgerSortKey
): LedgerSortState {
  if (current.key !== column) {
    return {
      key: column,
      direction: column === 'voucherNo' ? 'asc' : 'desc',
    };
  }
  const initialDir: LedgerSortDirection = column === 'voucherNo' ? 'asc' : 'desc';
  if (current.direction === initialDir) {
    return {
      key: column,
      direction: initialDir === 'asc' ? 'desc' : 'asc',
    };
  }
  return { key: null, direction: 'desc' };
}

function resolveNumericAmount(tx: SortableLedgerTransaction): number {
  const debit = Number(tx.totalDebit) || 0;
  const credit = Number(tx.totalCredit) || 0;
  return Math.max(debit, credit);
}

/**
 * Pure comparator & sorter for ledger transactions by Date, Voucher Number, or Amount.
 * Preserves relative order for ties using stable fallback comparisons.
 */
export function sortLedgerTransactions<T extends SortableLedgerTransaction>(
  rows: readonly T[],
  key: LedgerSortKey | null,
  direction: LedgerSortDirection = 'desc'
): T[] {
  if (!Array.isArray(rows) || !key) {
    return Array.isArray(rows) ? [...rows] : [];
  }

  const multiplier = direction === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    let cmp = 0;

    if (key === 'date') {
      const dateA = String(a.date || '').slice(0, 10);
      const dateB = String(b.date || '').slice(0, 10);
      cmp = dateA.localeCompare(dateB);
      if (cmp === 0) {
        cmp = String(a.voucherNo || '').localeCompare(String(b.voucherNo || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      }
    } else if (key === 'voucherNo') {
      cmp = String(a.voucherNo || '').localeCompare(String(b.voucherNo || ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    } else if (key === 'amount') {
      cmp = resolveNumericAmount(a) - resolveNumericAmount(b);
      if (cmp === 0) {
        cmp = String(a.date || '')
          .slice(0, 10)
          .localeCompare(String(b.date || '').slice(0, 10));
      }
    }

    if (cmp !== 0) return cmp * multiplier;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}
