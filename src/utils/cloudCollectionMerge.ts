import { resolveCanonicalCampusId } from './campusBinding';

export function parseEpochMs(value: any): number {
  if (!value) return 0;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : 0;
}

export function shouldPreferIncomingRecord(existing: any, incoming: any): boolean {
  if (!existing) return true;
  if (!incoming) return false;
  const incRev = Number(incoming.revision) || 0;
  const extRev = Number(existing.revision) || 0;
  if (incRev !== extRev) return incRev > extRev;
  const incTime = parseEpochMs(incoming.updatedAt || incoming.approvedAt || incoming.createdAt);
  const extTime = parseEpochMs(existing.updatedAt || existing.approvedAt || existing.createdAt);
  if (incTime !== extTime) return incTime >= extTime;
  return true;
}

/**
 * Merges master snapshot records with subcollection documents without truncating
 * records that live in one store and not yet in the other, while honoring deleted IDs.
 */
export function mergeCloudCollections<T extends { id?: string }>(
  masterItems: T[] = [],
  subcollectionItems: T[] = [],
  trashIds: Set<string> = new Set(),
  removedIds: Set<string> = new Set()
): T[] {
  const byId = new Map<string, T>();

  for (const item of masterItems || []) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (trashIds.has(id) || removedIds.has(id) || (item as any).deletedAt) continue;
    byId.set(id, item);
  }

  for (const item of subcollectionItems || []) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (trashIds.has(id) || removedIds.has(id) || (item as any).deletedAt) {
      byId.delete(id);
      continue;
    }
    const existing = byId.get(id);
    if (!existing || shouldPreferIncomingRecord(existing, item)) {
      byId.set(id, { ...(existing || {}), ...item });
    } else {
      byId.set(id, { ...item, ...existing });
    }
  }

  return Array.from(byId.values());
}

export function sortRecordsByDateDesc<T extends { date?: string; createdAt?: string; id?: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const aTime = new Date(a?.date || 0).getTime() || 0;
    const bTime = new Date(b?.date || 0).getTime() || 0;
    if (bTime !== aTime) return bTime - aTime;
    const ca = String(a?.createdAt || '');
    const cb = String(b?.createdAt || '');
    if (cb !== ca) return cb.localeCompare(ca);
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
}

const MAX_LIVE_STATE_BYTES = 800_000;

export function estimateSerializedByteSize(value: any): number {
  try {
    const json = JSON.stringify(value ?? null);
    if (!json) return 0;
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).byteLength;
    }
    return json.length * 2;
  } catch {
    return MAX_LIVE_STATE_BYTES + 1;
  }
}

function hashSyncText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = '';
  if (typeof value === 'string') {
    str = value;
  } else {
    try {
      str = JSON.stringify(value);
    } catch {
      str = String(value);
    }
  }
  if (!str) return '';
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function computeRecordSyncSignature(record: any): string {
  if (!record || typeof record !== 'object') return '';
  const entriesSig = Array.isArray(record.entries)
    ? `${record.entries.length}:${hashSyncText(
        record.entries.map((e: any) => [
          e?.accountCode ?? e?.code ?? '',
          e?.accountName ?? '',
          e?.debit ?? 0,
          e?.credit ?? 0,
          e?.narration ?? e?.description ?? '',
        ])
      )}`
    : '';
  return [
    String(record.id ?? ''),
    String(record.clientId ?? ''),
    String(record.campusId ?? ''),
    String(record.voucherNo ?? ''),
    String(record.status ?? ''),
    String(record.date ?? ''),
    String(record.type ?? ''),
    String(record.totalDebit ?? record.amount ?? record.currentPettyCash ?? record.balance ?? ''),
    String(record.totalCredit ?? ''),
    String(record.pettyCashFloat ?? ''),
    String(record.openingBalance ?? ''),
    String(record.revision ?? 0),
    String(record.updatedAt ?? ''),
    String(record.name ?? record.code ?? ''),
    String(record.category ?? ''),
    String(record.accountCode ?? ''),
    String(record.accountId ?? ''),
    String(record.receiptNo ?? ''),
    String(record.trNo ?? ''),
    String(record.balanceAfter ?? ''),
    String(record.accountingPeriod ?? ''),
    String(record.approvedBy ?? ''),
    String(record.rejectedBy ?? ''),
    String(Array.isArray(record.auditLogs) ? record.auditLogs.length : 0),
    hashSyncText(record.narration ?? record.description ?? ''),
    hashSyncText([
      record.payee ?? '',
      record.chequeNo ?? '',
      record.paymentMode ?? '',
      record.bankName ?? '',
      record.reference ?? '',
      record.address ?? '',
      record.phone ?? '',
      record.email ?? '',
      record.principal ?? '',
    ]),
    entriesSig,
  ].join('|');
}

/**
 * Builds the `organizations/{orgId}/snapshots/live_state` document safely under Firestore's 1 MiB limit.
 * If full arrays fit within MAX_LIVE_STATE_BYTES, they are included for instant cross-device loads;
 * otherwise a compact metadata heartbeat with `snapshotOverflow: true` is written so `updatedAt`
 * ALWAYS advances and notifies other devices to fetch the authoritative subcollections.
 */
export function buildBoundedLiveStateSnapshot(params: {
  orgId: string;
  updatedAt: string;
  updatedBy: string;
  transactions: any[];
  campuses: any[];
  pettyCashTransactions: any[];
  accountHeads: any[];
  orgSettings?: any;
  periods?: any[];
  reconciledBankTxIds?: Record<string, any>;
  maxBytes?: number;
}): Record<string, any> {
  const maxBytes = params.maxBytes ?? MAX_LIVE_STATE_BYTES;
  const compactSettings = (() => {
    const raw = params.orgSettings && typeof params.orgSettings === 'object' ? { ...params.orgSettings } : {};
    if (typeof raw.schoolLogo === 'string' && raw.schoolLogo.length > 100_000) {
      delete raw.schoolLogo;
    }
    return raw;
  })();

  const baseMeta = {
    clientId: params.orgId,
    updatedAt: params.updatedAt,
    updatedBy: params.updatedBy,
    voucherCount: params.transactions.length,
    campusCount: params.campuses.length,
    pettyCashCount: params.pettyCashTransactions.length,
    accountHeadCount: params.accountHeads.length,
    orgSettings: compactSettings,
    periods: params.periods || [],
    ...(params.reconciledBankTxIds && typeof params.reconciledBankTxIds === 'object'
      ? { reconciledBankTxIds: params.reconciledBankTxIds }
      : {}),
  };

  const fullPayload = {
    ...baseMeta,
    snapshotOverflow: false,
    transactions: params.transactions,
    campuses: params.campuses,
    pettyCashTransactions: params.pettyCashTransactions,
    accountHeads: params.accountHeads,
  };

  if (estimateSerializedByteSize(fullPayload) <= maxBytes) {
    return fullPayload;
  }

  return {
    ...baseMeta,
    snapshotOverflow: true,
    transactions: [],
    campuses: params.campuses,
    pettyCashTransactions: [],
    accountHeads: [],
  };
}

/**
 * Splits a multi-organization state snapshot into organization-scoped slices.
 * Non-super-admin sessions stay isolated to their own `primaryClientId`,
 * whereas Level 1 Super Admin syncs each organization to its own Firestore path.
 */
export function buildOrgScopedStateSlices(
  state: any,
  primaryClientId: string,
  isSuperAdminSession: boolean,
  registeredClients: Array<{ id?: string }> = []
): Map<string, any> {
  const result = new Map<string, any>();
  const allCampuses = Array.isArray(state?.campuses) ? state.campuses : [];
  const allTransactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const allPettyCash = Array.isArray(state?.pettyCashTransactions) ? state.pettyCashTransactions : [];

  const canonicalizeRec = <T extends Record<string, any>>(rec: T, orgId: string, campusPool: any[]): T => {
    const rawCid = rec?.campusId ? String(rec.campusId).trim() : '';
    const canonCid = rawCid && campusPool.length > 0 ? resolveCanonicalCampusId(rawCid, campusPool) : rawCid;
    return {
      ...rec,
      ...(canonCid ? { campusId: canonCid } : {}),
      clientId: orgId,
    };
  };

  if (!isSuperAdminSession) {
    const orgCampuses = allCampuses.filter(
      (c: any) => !c?.clientId || c.clientId === primaryClientId
    );
    const orgCampusIds = new Set(orgCampuses.map((c: any) => String(c.id)));
    const matchesOrgCampus = (rec: any): boolean => {
      if (!rec?.campusId || orgCampusIds.size === 0) return true;
      const canon = resolveCanonicalCampusId(String(rec.campusId), orgCampuses);
      return orgCampusIds.has(String(canon));
    };
    const belongsToOrgOrCampus = (rec: any): boolean => {
      if (!rec?.clientId || rec.clientId === primaryClientId) {
        return matchesOrgCampus(rec);
      }
      // Rescue records tagged with stale default 'client-aplus' when their campus belongs to primaryClientId
      if (
        rec.clientId === 'client-aplus' &&
        primaryClientId !== 'client-aplus' &&
        rec?.campusId &&
        orgCampusIds.size > 0
      ) {
        const canon = resolveCanonicalCampusId(String(rec.campusId), orgCampuses);
        return orgCampusIds.has(String(canon));
      }
      return false;
    };
    result.set(primaryClientId, {
      ...state,
      campuses: orgCampuses.map((c: any) => ({ ...c, clientId: c.clientId || primaryClientId })),
      transactions: allTransactions
        .filter(belongsToOrgOrCampus)
        .map((t: any) => canonicalizeRec(t, primaryClientId, orgCampuses)),
      pettyCashTransactions: allPettyCash
        .filter(belongsToOrgOrCampus)
        .map((p: any) => canonicalizeRec(p, primaryClientId, orgCampuses)),
    });
    return result;
  }

  const campusClientMap = new Map<string, string>();
  const orgIds = new Set<string>([primaryClientId]);

  for (const c of allCampuses) {
    if (c?.id) {
      const cOrg = String(c.clientId || primaryClientId);
      campusClientMap.set(String(c.id), cOrg);
      orgIds.add(cOrg);
    }
  }
  for (const cl of registeredClients || []) {
    if (cl?.id) orgIds.add(String(cl.id));
  }

  const resolveRecordOwningOrg = (rec: any): string => {
    const canonCid = rec?.campusId ? resolveCanonicalCampusId(String(rec.campusId), allCampuses) : '';
    const campusOwner = canonCid ? campusClientMap.get(String(canonCid)) : undefined;
    const explicitOrg = rec?.clientId ? String(rec.clientId).trim() : '';
    // If a campus belongs to a specific organization, prevent stale 'client-aplus' defaults from misrouting entries
    if (campusOwner && (!explicitOrg || (explicitOrg === 'client-aplus' && campusOwner !== 'client-aplus'))) {
      return campusOwner;
    }
    if (explicitOrg) return explicitOrg;
    if (campusOwner) return campusOwner;
    return primaryClientId;
  };

  for (const orgId of orgIds) {
    const orgCampuses =
      orgId === primaryClientId
        ? allCampuses.filter((c: any) => !c?.clientId || c.clientId === primaryClientId)
        : allCampuses.filter((c: any) => c?.clientId === orgId);

    const orgTx = allTransactions.filter((tx: any) => resolveRecordOwningOrg(tx) === orgId);
    const orgPetty = allPettyCash.filter((pc: any) => resolveRecordOwningOrg(pc) === orgId);

    if (orgId === primaryClientId || orgCampuses.length > 0 || orgTx.length > 0 || orgPetty.length > 0) {
      result.set(orgId, {
        ...state,
        campuses: orgCampuses.map((c: any) => ({ ...c, clientId: c.clientId || orgId })),
        transactions: orgTx.map((t: any) => canonicalizeRec(t, orgId, allCampuses)),
        pettyCashTransactions: orgPetty.map((p: any) => canonicalizeRec(p, orgId, allCampuses)),
      });
    }
  }

  return result;
}
