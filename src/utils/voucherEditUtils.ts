import type { AccountHead, Transaction, VoucherEntry } from '../core/aplusEngine';

export interface EditableVoucherLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  description: string;
  refCheckNo: string;
  debit: number;
  credit: number;
}

export interface VoucherEditDraft {
  voucherNo: string;
  voucherType: 'BPV' | 'BRV' | 'CPV' | 'CRV' | 'JV';
  campusId: string;
  date: string;
  chequeNo: string;
  narration: string;
  status: Transaction['status'];
  entries: EditableVoucherLine[];
}

export interface ValidateVoucherEditOptions {
  originalVoucher: Transaction;
  draft: VoucherEditDraft;
  existingTransactions: Transaction[];
  accountHeads: AccountHead[];
  resubmitRejectedToPending?: boolean;
  editedBy?: string;
}

export interface ValidateVoucherEditResult {
  ok: boolean;
  error?: string;
  patch?: Partial<Transaction> & {
    updatedAt: string;
    revision: number;
  };
}

export function normalizeEditableLines(entries: VoucherEntry[] = []): EditableVoucherLine[] {
  const mapped = (entries || []).map((e, idx) => ({
    id: String(e.id || `line-${idx + 1}`),
    accountId: String(e.accountId || ''),
    accountCode: String(e.accountCode || ''),
    accountName: String(e.accountName || ''),
    description: String(e.description || ''),
    refCheckNo: String(e.refCheckNo || ''),
    debit: Number(e.debit) || 0,
    credit: Number(e.credit) || 0,
  }));
  while (mapped.length < 2) {
    mapped.push({
      id: `line-${mapped.length + 1}-${Date.now()}`,
      accountId: '',
      accountCode: '',
      accountName: '',
      description: '',
      refCheckNo: '',
      debit: 0,
      credit: 0,
    });
  }
  return mapped;
}

export function validateAndBuildUpdatedVoucher(
  opts: ValidateVoucherEditOptions
): ValidateVoucherEditResult {
  const {
    originalVoucher,
    draft,
    existingTransactions,
    accountHeads,
    resubmitRejectedToPending = false,
    editedBy,
  } = opts;

  const cleanNo = String(draft.voucherNo || '').trim();
  if (!cleanNo) {
    return { ok: false, error: 'Voucher number is required.' };
  }

  const cleanCampusId = String(draft.campusId || originalVoucher.campusId || '').trim();
  if (!cleanCampusId) {
    return { ok: false, error: 'Campus assignment is required.' };
  }

  const duplicate = (existingTransactions || []).find(
    (tx) =>
      tx.id !== originalVoucher.id &&
      (tx.campusId ? tx.campusId === cleanCampusId : true) &&
      String(tx.voucherNo || '').trim().toLowerCase() === cleanNo.toLowerCase()
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Voucher number "${cleanNo}" already exists on another transaction.`,
    };
  }

  const cleanDate = String(draft.date || '').trim();
  if (!cleanDate) {
    return { ok: false, error: 'Transaction date is required.' };
  }

  const normalizedEntries: VoucherEntry[] = [];
  for (let i = 0; i < (draft.entries || []).length; i++) {
    const row = draft.entries[i];
    const dr = Math.max(0, Number(row.debit) || 0);
    const cr = Math.max(0, Number(row.credit) || 0);
    if (dr === 0 && cr === 0 && !row.accountId && !row.accountCode && !row.accountName) {
      continue;
    }
    if (dr > 0 && cr > 0) {
      return {
        ok: false,
        error: `Line #${i + 1} cannot have both Debit and Credit amounts.`,
      };
    }

    const head = (accountHeads || []).find(
      (h) =>
        (row.accountId && h.id === row.accountId) ||
        (row.accountCode && h.code.toLowerCase() === row.accountCode.trim().toLowerCase()) ||
        (row.accountName && h.name.toLowerCase() === row.accountName.trim().toLowerCase())
    );

    const accountId = head?.id || row.accountId;
    const accountCode = head?.code || row.accountCode;
    const accountName = head?.name || row.accountName;

    if (!accountCode && !accountName) {
      return {
        ok: false,
        error: `Please select a valid Account Head on line #${i + 1}.`,
      };
    }

    if (dr === 0 && cr === 0) {
      return {
        ok: false,
        error: `Enter a non-zero Debit or Credit amount for "${accountCode || accountName}" (line #${i + 1}).`,
      };
    }

    normalizedEntries.push({
      id: row.id || `entry-${Date.now()}-${i + 1}`,
      accountId: accountId || accountCode,
      accountCode,
      accountName,
      description: String(row.description || '').trim(),
      refCheckNo: String(row.refCheckNo || draft.chequeNo || '').trim(),
      debit: Number(dr.toFixed(2)),
      credit: Number(cr.toFixed(2)),
    });
  }

  if (normalizedEntries.length < 2) {
    return {
      ok: false,
      error: 'At least two non-zero line entries (Debit and Credit) are required.',
    };
  }

  const totalDebit = Number(
    normalizedEntries.reduce((sum, e) => sum + (Number(e.debit) || 0), 0).toFixed(2)
  );
  const totalCredit = Number(
    normalizedEntries.reduce((sum, e) => sum + (Number(e.credit) || 0), 0).toFixed(2)
  );

  if (totalDebit <= 0) {
    return { ok: false, error: 'Total voucher amount must be greater than zero.' };
  }

  if (Math.abs(totalDebit - totalCredit) >= 0.01) {
    return {
      ok: false,
      error: `Voucher is out of balance by PKR ${Math.abs(totalDebit - totalCredit).toLocaleString('en-PK', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}. Total Debit must equal Total Credit.`,
    };
  }

  let nextStatus = draft.status || originalVoucher.status;
  if (
    resubmitRejectedToPending &&
    (originalVoucher.status === 'Rejected' || originalVoucher.status === 'Cancelled')
  ) {
    nextStatus = 'Pending';
  }

  const nowIso = new Date().toISOString();
  const prevRevision = Number((originalVoucher as any)?.revision) || 0;

  return {
    ok: true,
    patch: {
      voucherNo: cleanNo,
      voucherType: draft.voucherType,
      campusId: cleanCampusId,
      date: cleanDate,
      chequeNo: String(draft.chequeNo || '').trim(),
      narration: String(draft.narration || '').trim() || `${draft.voucherType} Voucher #${cleanNo}`,
      entries: normalizedEntries,
      totalDebit,
      totalCredit,
      status: nextStatus,
      ...(nextStatus === 'Pending' ? { rejectionReason: undefined } : {}),
      ...(editedBy ? { lastModifiedBy: editedBy } : {}),
      updatedAt: nowIso,
      revision: prevRevision + 1,
    } as Partial<Transaction> & { updatedAt: string; revision: number },
  };
}
