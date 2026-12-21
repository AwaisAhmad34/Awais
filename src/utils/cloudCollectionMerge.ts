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
    if (trashIds.has(id) || removedIds.has(id) || (item as any).deletedAt) continue;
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
      clientId: rec?.clientId || orgId,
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
    result.set(primaryClientId, {
      ...state,
      campuses: orgCampuses.map((c: any) => ({ ...c, clientId: c.clientId || primaryClientId })),
      transactions: allTransactions
        .filter((t: any) => (!t?.clientId || t.clientId === primaryClientId) && matchesOrgCampus(t))
        .map((t: any) => canonicalizeRec(t, primaryClientId, orgCampuses)),
      pettyCashTransactions: allPettyCash
        .filter((p: any) => (!p?.clientId || p.clientId === primaryClientId) && matchesOrgCampus(p))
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

  for (const orgId of orgIds) {
    const orgCampuses =
      orgId === primaryClientId
        ? allCampuses.filter((c: any) => !c?.clientId || c.clientId === primaryClientId)
        : allCampuses.filter((c: any) => c?.clientId === orgId);
    const orgCampusIds = new Set(orgCampuses.map((c: any) => String(c.id)));

    const orgTx = allTransactions.filter((tx: any) => {
      const canonCid = tx?.campusId ? resolveCanonicalCampusId(String(tx.campusId), allCampuses) : '';
      const txOrg = tx?.clientId || campusClientMap.get(String(canonCid)) || primaryClientId;
      return txOrg === orgId || (orgId === primaryClientId && orgCampusIds.has(String(canonCid)));
    });

    const orgPetty = allPettyCash.filter((pc: any) => {
      const canonCid = pc?.campusId ? resolveCanonicalCampusId(String(pc.campusId), allCampuses) : '';
      const pcOrg = pc?.clientId || campusClientMap.get(String(canonCid)) || primaryClientId;
      return pcOrg === orgId || (orgId === primaryClientId && orgCampusIds.has(String(canonCid)));
    });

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
