import type {
  AccountHead,
  AppUser,
  Campus,
  Transaction,
  VoucherEntry,
} from '../core/aplusEngine';
import { doesRecordMatchCampus, resolveCanonicalCampusId } from './campusBinding';
import { isLevel1SuperAdminUser, isUserReadOnlyRole } from '../services/rolePresets';

export const INTER_CAMPUS_TRANSFER_EVENT = 'aplus-open-inter-campus-transfer';

export type TransferMethod = 'Cash' | 'Bank';

export interface TransferAccountOption {
  id: string;
  code: string;
  name: string;
  category: string;
}

export interface PairedTransferVoucher
  extends Omit<Transaction, 'id'> {
  id: string;
  clientId?: string;
  payee?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  metadata: {
    source: 'inter_campus_transfer';
    isInterCampusTransfer: true;
    transferGroupId: string;
    transferRef: string;
    leg: 'sender_outflow' | 'receiver_inflow';
    fromCampusId: string;
    fromCampusCode: string;
    fromCampusName: string;
    toCampusId: string;
    toCampusCode: string;
    toCampusName: string;
    method: TransferMethod;
    amount: number;
    requiresControllerApproval: true;
    requestedBy: string;
    requestedAt: string;
    pairedVoucherId: string;
    pairedVoucherNo: string;
    [key: string]: any;
  };
}

export interface InterCampusTransferGroup {
  transferGroupId: string;
  transferRef: string;
  date: string;
  method: TransferMethod;
  amount: number;
  fromCampusId: string;
  fromCampusName: string;
  fromCampusCode: string;
  toCampusId: string;
  toCampusName: string;
  toCampusCode: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Partial';
  requestedBy: string;
  senderVoucher?: Transaction;
  receiverVoucher?: Transaction;
  referenceNo?: string;
  narration?: string;
}

export interface CampusInterBranchPosition {
  campusId: string;
  campusName: string;
  campusCode: string;
  dueFrom: number;
  dueTo: number;
  netPosition: number; // positive = net lender to network, negative = net borrower
  pendingCount: number;
}

export interface InterCampusReconciliationSummary {
  groups: InterCampusTransferGroup[];
  pendingGroups: InterCampusTransferGroup[];
  approvedGroups: InterCampusTransferGroup[];
  rejectedGroups: InterCampusTransferGroup[];
  totalApprovedDueFrom: number;
  totalApprovedDueTo: number;
  totalPendingAmount: number;
  imbalance: number;
  isBalanced: boolean;
  campusPositions: CampusInterBranchPosition[];
}

export function openInterCampusTransferModal(
  fromCampusId?: string,
  tab: 'new' | 'approvals' | 'reconciliation' = 'new'
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(INTER_CAMPUS_TRANSFER_EVENT, {
      detail: { fromCampusId: fromCampusId || '', tab },
    })
  );
}

export function canUserApproveInterCampusTransfer(
  currentUser: Partial<AppUser> | null | undefined,
  isSuperAdmin?: boolean
): boolean {
  if (isSuperAdmin) return true;
  if (!currentUser) return false;
  if (isUserReadOnlyRole(currentUser as any)) return false;
  if (isLevel1SuperAdminUser(currentUser as any)) return true;

  const perm = String((currentUser as any).permissionLevel || '').toLowerCase();
  const role = String(currentUser.role || '').toLowerCase();
  const designation = String((currentUser as any).designation || '').toLowerCase();
  const combined = `${perm} ${role} ${designation}`;

  return (
    perm === 'level_1_platform_super_admin' ||
    perm === 'level_2_client_super_admin' ||
    perm === 'level_3_main_campus_admin' ||
    combined.includes('super_admin') ||
    combined.includes('superadmin') ||
    combined.includes('controller') ||
    combined.includes('director') ||
    combined.includes('owner') ||
    combined.includes('principal') ||
    role === 'admin' ||
    role === 'manager'
  );
}

export function isInterCampusTransferVoucher(tx: Transaction | null | undefined): boolean {
  if (!tx) return false;
  const meta = (tx as any).metadata || {};
  if (meta.source === 'inter_campus_transfer' || meta.isInterCampusTransfer) return true;
  return String(tx.voucherNo || '').toUpperCase().startsWith('ICT-');
}

export function resolveInterCampusControlAccounts(accountHeads: AccountHead[] = []): {
  dueFrom: TransferAccountOption;
  dueTo: TransferAccountOption;
} {
  const dueFromHead =
    accountHeads.find((h) => {
      const n = String(h?.name || '').toLowerCase();
      return n.includes('due from') || n.includes('inter-campus receivable') || n.includes('intercampus receivable');
    }) || accountHeads.find((h) => h?.code === '100-5-01');

  const dueToHead =
    accountHeads.find((h) => {
      const n = String(h?.name || '').toLowerCase();
      return n.includes('due to') || n.includes('inter-campus payable') || n.includes('intercampus payable');
    }) || accountHeads.find((h) => h?.code === '200-5-01');

  return {
    dueFrom: dueFromHead
      ? {
          id: dueFromHead.id,
          code: dueFromHead.code,
          name: dueFromHead.name,
          category: dueFromHead.category || 'Asset',
        }
      : {
          id: 'acc-100-5-01',
          code: '100-5-01',
          name: 'Inter-Campus Receivable (Due From Branches)',
          category: 'Asset',
        },
    dueTo: dueToHead
      ? {
          id: dueToHead.id,
          code: dueToHead.code,
          name: dueToHead.name,
          category: dueToHead.category || 'Liability',
        }
      : {
          id: 'acc-200-5-01',
          code: '200-5-01',
          name: 'Inter-Campus Payable (Due To Branches)',
          category: 'Liability',
        },
  };
}

export function resolveTransferMethodAccounts(
  accountHeads: AccountHead[] = [],
  method: TransferMethod
): TransferAccountOption[] {
  const matched = accountHeads.filter((h) => {
    if (!h) return false;
    const name = String(h.name || '').toLowerCase();
    const code = String(h.code || '');
    if (name.includes('petty cash') || name.includes('imprest')) return false;
    if (method === 'Cash') {
      return name.includes('cash in hand') || code === '100-4-01' || code === '1031';
    }
    return (
      name.includes('bank') ||
      code.startsWith('100-3') ||
      code.startsWith('102') ||
      code.startsWith('104')
    );
  });

  if (matched.length > 0) {
    return matched.map((h) => ({
      id: h.id,
      code: h.code,
      name: h.name,
      category: h.category || 'Asset',
    }));
  }

  return method === 'Cash'
    ? [{ id: 'acc-100-4-01', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' }]
    : [{ id: 'acc-100-3-01', code: '100-3-01', name: 'Main Bank Account', category: 'Asset' }];
}

export function generateTransferRefCode(
  dateIso: string,
  existingTransactions: Transaction[] = []
): string {
  const compactDate = String(dateIso || new Date().toISOString().slice(0, 10))
    .slice(0, 10)
    .replace(/-/g, '');
  const prefix = `ICT-${compactDate}-`;
  let maxSeq = 0;
  for (const tx of existingTransactions) {
    const vno = String(tx?.voucherNo || '');
    const metaRef = String((tx as any)?.metadata?.transferRef || '');
    for (const candidate of [vno, metaRef]) {
      if (candidate.startsWith(prefix)) {
        const seqPart = candidate.slice(prefix.length).split('-')[0];
        const seq = Number(seqPart);
        if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export interface BuildPairedTransferParams {
  fromCampus: Campus;
  toCampus: Campus;
  allCampuses: Campus[];
  method: TransferMethod;
  fromAccount: TransferAccountOption;
  toAccount: TransferAccountOption;
  dueFromAccount: TransferAccountOption;
  dueToAccount: TransferAccountOption;
  amount: number;
  date: string;
  referenceNo?: string;
  remarks?: string;
  requestedBy: string;
  existingTransactions: Transaction[];
}

/**
 * Builds a strictly paired, balanced double-entry inter-campus transfer:
 *  - Sender Leg (CPV/BPV): Dr Due From Receiver  /  Cr Sender Cash or Bank
 *  - Receiver Leg (CRV/BRV): Dr Receiver Cash or Bank  /  Cr Due To Sender
 * Both legs are created strictly in Pending status so a finance controller must approve posting.
 */
export function buildPairedInterCampusTransferVouchers(
  params: BuildPairedTransferParams
): {
  transferGroupId: string;
  transferRef: string;
  senderVoucher: PairedTransferVoucher;
  receiverVoucher: PairedTransferVoucher;
} {
  const {
    fromCampus,
    toCampus,
    allCampuses,
    method,
    fromAccount,
    toAccount,
    dueFromAccount,
    dueToAccount,
    date,
    referenceNo,
    remarks,
    requestedBy,
    existingTransactions,
  } = params;

  const cleanAmount = Math.round(Number(params.amount) || 0);
  if (cleanAmount <= 0) {
    throw new Error('Transfer amount must be greater than zero.');
  }

  const fromCanonId = resolveCanonicalCampusId(fromCampus.id, allCampuses) || fromCampus.id;
  const toCanonId = resolveCanonicalCampusId(toCampus.id, allCampuses) || toCampus.id;
  if (fromCanonId === toCanonId) {
    throw new Error('Source and destination campuses must be different.');
  }

  // Enforce tenant isolation: never pair inter-campus transfers across separate organizations
  if (
    fromCampus.clientId &&
    toCampus.clientId &&
    String(fromCampus.clientId) !== String(toCampus.clientId)
  ) {
    throw new Error('Inter-campus transfers can only connect campuses within the same organization.');
  }

  const dateIso = String(date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const transferRef = generateTransferRefCode(dateIso, existingTransactions);
  const transferGroupId = `ict-grp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const senderId = `tx-${transferGroupId}-out`;
  const receiverId = `tx-${transferGroupId}-in`;
  const senderVoucherNo = `${transferRef}-OUT`;
  const receiverVoucherNo = `${transferRef}-IN`;
  const nowIso = new Date().toISOString();
  const refNote = referenceNo?.trim() ? ` (Ref: ${referenceNo.trim()})` : '';
  const remarkNote = remarks?.trim() ? ` — ${remarks.trim()}` : '';
  const tenantId = fromCampus.clientId || toCampus.clientId;

  const senderEntries: VoucherEntry[] = [
    {
      id: `${senderId}-dr`,
      accountId: dueFromAccount.id,
      accountCode: dueFromAccount.code,
      accountName: dueFromAccount.name,
      debit: cleanAmount,
      credit: 0,
      description: `Due from ${toCampus.name} (${toCampus.code})${refNote}`,
    },
    {
      id: `${senderId}-cr`,
      accountId: fromAccount.id,
      accountCode: fromAccount.code,
      accountName: fromAccount.name,
      debit: 0,
      credit: cleanAmount,
      description: `Inter-campus ${method.toLowerCase()} transfer out to ${toCampus.code}${refNote}`,
    },
  ];

  const receiverEntries: VoucherEntry[] = [
    {
      id: `${receiverId}-dr`,
      accountId: toAccount.id,
      accountCode: toAccount.code,
      accountName: toAccount.name,
      debit: cleanAmount,
      credit: 0,
      description: `Inter-campus ${method.toLowerCase()} transfer in from ${fromCampus.code}${refNote}`,
    },
    {
      id: `${receiverId}-cr`,
      accountId: dueToAccount.id,
      accountCode: dueToAccount.code,
      accountName: dueToAccount.name,
      debit: 0,
      credit: cleanAmount,
      description: `Due to ${fromCampus.name} (${fromCampus.code})${refNote}`,
    },
  ];

  const commonMeta = {
    source: 'inter_campus_transfer' as const,
    isInterCampusTransfer: true as const,
    transferGroupId,
    transferRef,
    fromCampusId: fromCanonId,
    fromCampusCode: fromCampus.code,
    fromCampusName: fromCampus.name,
    toCampusId: toCanonId,
    toCampusCode: toCampus.code,
    toCampusName: toCampus.name,
    method,
    amount: cleanAmount,
    requiresControllerApproval: true as const,
    requestedBy: requestedBy || 'Finance Controller',
    requestedAt: nowIso,
  };

  const senderVoucher: PairedTransferVoucher = {
    id: senderId,
    voucherNo: senderVoucherNo,
    voucherType: method === 'Bank' ? 'BPV' : 'CPV',
    date: dateIso,
    campusId: fromCanonId,
    ...(tenantId ? { clientId: tenantId } : {}),
    narration: `Inter-Campus Transfer OUT to ${toCampus.name} (${toCampus.code})${refNote}${remarkNote}`,
    chequeNo: method === 'Bank' ? referenceNo?.trim() || '' : '',
    payee: `${toCampus.name} (${toCampus.code})`,
    entries: senderEntries,
    totalDebit: cleanAmount,
    totalCredit: cleanAmount,
    status: 'Pending',
    preparedBy: requestedBy || 'Finance Controller',
    createdBy: requestedBy || 'Finance Controller',
    createdAt: nowIso,
    updatedAt: nowIso,
    metadata: {
      ...commonMeta,
      leg: 'sender_outflow',
      pairedVoucherId: receiverId,
      pairedVoucherNo: receiverVoucherNo,
    },
  };

  const receiverVoucher: PairedTransferVoucher = {
    id: receiverId,
    voucherNo: receiverVoucherNo,
    voucherType: method === 'Bank' ? 'BRV' : 'CRV',
    date: dateIso,
    campusId: toCanonId,
    ...(tenantId ? { clientId: tenantId } : {}),
    narration: `Inter-Campus Transfer IN from ${fromCampus.name} (${fromCampus.code})${refNote}${remarkNote}`,
    chequeNo: method === 'Bank' ? referenceNo?.trim() || '' : '',
    payee: `${fromCampus.name} (${fromCampus.code})`,
    entries: receiverEntries,
    totalDebit: cleanAmount,
    totalCredit: cleanAmount,
    status: 'Pending',
    preparedBy: requestedBy || 'Finance Controller',
    createdBy: requestedBy || 'Finance Controller',
    createdAt: nowIso,
    updatedAt: nowIso,
    metadata: {
      ...commonMeta,
      leg: 'receiver_inflow',
      pairedVoucherId: senderId,
      pairedVoucherNo: senderVoucherNo,
    },
  };

  return { transferGroupId, transferRef, senderVoucher, receiverVoucher };
}

function normalizeStatus(status?: string): 'Pending' | 'Approved' | 'Rejected' {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'posted' || s === 'paid') return 'Approved';
  if (s === 'rejected' || s === 'cancelled') return 'Rejected';
  return 'Pending';
}

export function computeInterCampusReconciliation(params: {
  campuses: Campus[];
  transactions: Transaction[];
}): InterCampusReconciliationSummary {
  const { campuses = [], transactions = [] } = params;
  const authorizedIds = new Set(campuses.map((c) => c.id));
  const groupMap = new Map<string, InterCampusTransferGroup>();

  for (const tx of transactions || []) {
    if (!isInterCampusTransferVoucher(tx)) continue;
    const meta = (tx as any).metadata || {};
    const groupId =
      String(meta.transferGroupId || '').trim() ||
      String(tx.voucherNo || '').replace(/-(OUT|IN)$/i, '');
    if (!groupId) continue;

    // Only include groups touching at least one authorized campus
    const touchesAuthorized =
      authorizedIds.size === 0 ||
      campuses.some(
        (c) =>
          doesRecordMatchCampus(tx.campusId, c.id, campuses) ||
          doesRecordMatchCampus(meta.fromCampusId, c.id, campuses) ||
          doesRecordMatchCampus(meta.toCampusId, c.id, campuses)
      );
    if (!touchesAuthorized) continue;

    const existing = groupMap.get(groupId);
    const isOut =
      meta.leg === 'sender_outflow' ||
      String(tx.voucherNo || '').toUpperCase().endsWith('-OUT') ||
      tx.voucherType === 'CPV' ||
      tx.voucherType === 'BPV';
    const amt = Math.round(Number(meta.amount || tx.totalDebit || tx.totalCredit) || 0);

    const group: InterCampusTransferGroup = existing || {
      transferGroupId: groupId,
      transferRef: meta.transferRef || String(tx.voucherNo || '').replace(/-(OUT|IN)$/i, ''),
      date: String(tx.date || '').slice(0, 10),
      method: meta.method === 'Bank' ? 'Bank' : 'Cash',
      amount: amt,
      fromCampusId: meta.fromCampusId || (isOut ? tx.campusId : ''),
      fromCampusName: meta.fromCampusName || '',
      fromCampusCode: meta.fromCampusCode || '',
      toCampusId: meta.toCampusId || (!isOut ? tx.campusId : ''),
      toCampusName: meta.toCampusName || '',
      toCampusCode: meta.toCampusCode || '',
      status: 'Pending',
      requestedBy: meta.requestedBy || tx.preparedBy || 'Finance Controller',
      referenceNo: tx.chequeNo || '',
      narration: tx.narration || '',
    };

    if (isOut) {
      group.senderVoucher = tx;
      if (!group.fromCampusId) group.fromCampusId = tx.campusId;
    } else {
      group.receiverVoucher = tx;
      if (!group.toCampusId) group.toCampusId = tx.campusId;
    }
    if (!group.amount && amt > 0) group.amount = amt;
    groupMap.set(groupId, group);
  }

  let totalApprovedDueFrom = 0;
  let totalApprovedDueTo = 0;
  let totalPendingAmount = 0;

  const posMap = new Map<string, CampusInterBranchPosition>();
  for (const c of campuses) {
    posMap.set(c.id, {
      campusId: c.id,
      campusName: c.name || c.code || 'Campus',
      campusCode: c.code || 'CMP',
      dueFrom: 0,
      dueTo: 0,
      netPosition: 0,
      pendingCount: 0,
    });
  }

  const groups = Array.from(groupMap.values()).map((g) => {
    const sStatus = g.senderVoucher ? normalizeStatus(g.senderVoucher.status) : null;
    const rStatus = g.receiverVoucher ? normalizeStatus(g.receiverVoucher.status) : null;

    if (sStatus === 'Approved' && rStatus === 'Approved') {
      g.status = 'Approved';
    } else if (sStatus === 'Rejected' && rStatus === 'Rejected') {
      g.status = 'Rejected';
    } else if (sStatus && rStatus && sStatus !== rStatus) {
      g.status = 'Partial';
    } else if (sStatus === 'Approved' || rStatus === 'Approved') {
      g.status = 'Partial';
    } else if (sStatus === 'Rejected' || rStatus === 'Rejected') {
      g.status = 'Rejected';
    } else {
      g.status = 'Pending';
    }

    const fromCanon = resolveCanonicalCampusId(g.fromCampusId, campuses);
    const toCanon = resolveCanonicalCampusId(g.toCampusId, campuses);
    const fromObj = campuses.find((c) => c.id === fromCanon);
    const toObj = campuses.find((c) => c.id === toCanon);
    if (fromObj) {
      g.fromCampusName = g.fromCampusName || fromObj.name;
      g.fromCampusCode = g.fromCampusCode || fromObj.code;
    }
    if (toObj) {
      g.toCampusName = g.toCampusName || toObj.name;
      g.toCampusCode = g.toCampusCode || toObj.code;
    }

    const sAmt = g.senderVoucher ? Math.round(Number(g.senderVoucher.totalDebit) || g.amount) : 0;
    const rAmt = g.receiverVoucher ? Math.round(Number(g.receiverVoucher.totalCredit) || g.amount) : 0;

    if (sStatus === 'Approved') {
      totalApprovedDueFrom += sAmt;
      const p = posMap.get(fromCanon);
      if (p) p.dueFrom += sAmt;
    }
    if (rStatus === 'Approved') {
      totalApprovedDueTo += rAmt;
      const p = posMap.get(toCanon);
      if (p) p.dueTo += rAmt;
    }
    if (g.status === 'Pending' || g.status === 'Partial') {
      totalPendingAmount += g.amount;
      const pf = posMap.get(fromCanon);
      const pt = posMap.get(toCanon);
      if (pf) pf.pendingCount += 1;
      if (pt) pt.pendingCount += 1;
    }

    return g;
  });

  groups.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const campusPositions = Array.from(posMap.values()).map((p) => ({
    ...p,
    netPosition: p.dueFrom - p.dueTo,
  }));

  const imbalance = totalApprovedDueFrom - totalApprovedDueTo;

  return {
    groups,
    pendingGroups: groups.filter((g) => g.status === 'Pending' || g.status === 'Partial'),
    approvedGroups: groups.filter((g) => g.status === 'Approved'),
    rejectedGroups: groups.filter((g) => g.status === 'Rejected'),
    totalApprovedDueFrom,
    totalApprovedDueTo,
    totalPendingAmount,
    imbalance,
    isBalanced: imbalance === 0,
    campusPositions,
  };
}
