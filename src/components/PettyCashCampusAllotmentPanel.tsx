import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CheckSquare,
  RefreshCw,
  Search,
  Square,
  Wallet,
  X,
} from 'lucide-react';
import { useAccounting, type PettyCashTransaction } from '../core/aplusEngine';
import { syncAllRemainingSubCampusData } from '../services/firebaseSync';
import {
  doesRecordMatchCampus,
  resolveCanonicalCampusId,
  resolveEffectiveCampusScope,
} from '../utils/campusBinding';
import { formatAccountingNumber } from '../utils/accountingFormat';
import { openPettyCashReplenishmentModal } from '../utils/pettyCashReplenishment';

interface PettyCashCampusAllotmentPanelProps {
  activeCampusId?: string;
}

type FilterMode = 'all' | 'unassigned' | 'current_campus' | 'current_month';

export const PettyCashCampusAllotmentPanel: React.FC<
  PettyCashCampusAllotmentPanelProps
> = ({ activeCampusId }) => {
  const {
    campuses,
    pettyCashTransactions,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    updatePettyCashTransaction,
    logActivity,
  } = useAccounting();

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses,
        currentUser,
        isSuperAdmin: Boolean(isSuperAdmin),
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetCampusId, setTargetCampusId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning'; text: string } | null>(
    null
  );

  const effectiveCampusForDefault = useMemo(() => {
    const candidate =
      activeCampusId && activeCampusId !== 'all'
        ? activeCampusId
        : currentCampusId && currentCampusId !== 'all'
        ? currentCampusId
        : campusScope.authorizedCampuses[0]?.id || '';
    return candidate ? resolveCanonicalCampusId(candidate, campuses) : '';
  }, [activeCampusId, currentCampusId, campusScope.authorizedCampuses, campuses]);

  useEffect(() => {
    if (!targetCampusId && effectiveCampusForDefault) {
      setTargetCampusId(effectiveCampusForDefault);
    }
  }, [effectiveCampusForDefault, targetCampusId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const allSlips = useMemo(
    () => (Array.isArray(pettyCashTransactions) ? pettyCashTransactions : []),
    [pettyCashTransactions]
  );

  const unassignedSlips = useMemo(() => {
    if (!campuses || campuses.length === 0) return allSlips;
    return allSlips.filter((pc) => {
      const raw = String(pc.campusId || '').trim();
      if (!raw || raw.toLowerCase() === 'all') return true;
      const canon = resolveCanonicalCampusId(raw, campuses);
      return !canon || !campuses.some((c) => c.id === canon);
    });
  }, [allSlips, campuses]);

  const unassignedIdSet = useMemo(
    () => new Set(unassignedSlips.map((pc) => pc.id)),
    [unassignedSlips]
  );

  const aliasMismatchSlips = useMemo(() => {
    if (!campuses || campuses.length === 0) return [];
    return allSlips.filter((pc) => {
      const raw = String(pc.campusId || '').trim();
      if (!raw || raw.toLowerCase() === 'all') return false;
      const canon = resolveCanonicalCampusId(raw, campuses);
      return Boolean(canon && canon !== raw && campuses.some((c) => c.id === canon));
    });
  }, [allSlips, campuses]);

  const currentMonthPrefix = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const filteredSlips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSlips.filter((pc) => {
      if (filterMode === 'unassigned') {
        if (!unassignedIdSet.has(pc.id)) return false;
      } else if (filterMode === 'current_campus' && effectiveCampusForDefault) {
        if (!doesRecordMatchCampus(pc.campusId, effectiveCampusForDefault, campuses)) {
          return false;
        }
      } else if (filterMode === 'current_month') {
        if (!String(pc.date || '').startsWith(currentMonthPrefix)) return false;
      }
      if (q) {
        const hay = [
          pc.trNo ? `TR-${pc.trNo}` : '',
          pc.voucherNo || '',
          pc.payee || '',
          pc.category || '',
          pc.narration || '',
          pc.receiptNo || '',
          pc.campusId || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allSlips,
    filterMode,
    searchQuery,
    unassignedIdSet,
    effectiveCampusForDefault,
    campuses,
    currentMonthPrefix,
  ]);

  const selectedSlips = useMemo(
    () => allSlips.filter((pc) => selectedIds.includes(pc.id)),
    [allSlips, selectedIds]
  );

  const selectedTotal = useMemo(
    () => selectedSlips.reduce((sum, pc) => sum + (Number(pc.amount) || 0), 0),
    [selectedSlips]
  );

  const allFilteredSelected =
    filteredSlips.length > 0 && filteredSlips.every((pc) => selectedIds.includes(pc.id));

  const campusCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of campusScope.authorizedCampuses) {
      const count = allSlips.filter((pc) =>
        doesRecordMatchCampus(pc.campusId, c.id, campuses)
      ).length;
      map.set(c.id, count);
    }
    return map;
  }, [campusScope.authorizedCampuses, allSlips, campuses]);

  const getCampusLabel = (rawCampusId?: string): string => {
    const raw = String(rawCampusId || '').trim();
    if (!raw || raw.toLowerCase() === 'all') return 'Unassigned';
    const canon = resolveCanonicalCampusId(raw, campuses);
    const match = campuses.find((c) => c.id === canon);
    if (!match) return `Unlinked (${raw})`;
    return raw !== match.id ? `${match.name} (alias: ${raw})` : `${match.name} (${match.code})`;
  };

  if (!campusScope.canSwitchCampuses || allSlips.length === 0) {
    return null;
  }

  const handleToggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleAllFiltered = () => {
    if (allFilteredSelected) {
      const visible = new Set(filteredSlips.map((pc) => pc.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const pc of filteredSlips) next.add(pc.id);
      setSelectedIds(Array.from(next));
    }
  };

  const applyAllotment = async (records: PettyCashTransaction[]) => {
    const targetCampus = campuses.find((c) => c.id === targetCampusId);
    if (!targetCampus) {
      setNotice({ type: 'warning', text: 'Select a target campus before allotting entries.' });
      return;
    }
    if (records.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one petty cash entry to allot.' });
      return;
    }

    setIsSaving(true);
    setNotice(null);
    const updatedPayloads: PettyCashTransaction[] = [];

    try {
      const nowIso = new Date().toISOString();
      for (const pc of records) {
        const patch: Partial<PettyCashTransaction> & { clientId?: string; updatedAt?: string } = {
          campusId: targetCampus.id,
          updatedAt: nowIso,
          ...(targetCampus.clientId ? { clientId: targetCampus.clientId } : {}),
        };
        if (typeof updatePettyCashTransaction === 'function') {
          updatePettyCashTransaction(pc.id, patch);
        }
        updatedPayloads.push({ ...pc, ...patch });
      }

      const cloudSyncApi = (window as any).__APLUS_CLOUD_SYNC__;
      if (typeof cloudSyncApi?.syncPettyCashBatch === 'function') {
        await cloudSyncApi.syncPettyCashBatch(updatedPayloads);
      }

      if (typeof logActivity === 'function') {
        const totalAmt = records.reduce((s, pc) => s + (Number(pc.amount) || 0), 0);
        logActivity(
          'UPDATE',
          'PettyCash',
          `${records.length} slips`,
          `Allotted ${records.length} petty cash entries totaling PKR ${formatAccountingNumber(
            totalAmt
          )} to ${targetCampus.name} (${targetCampus.code}) by ${
            currentUser?.name || 'Administrator'
          }`,
          targetCampus.id,
          totalAmt,
          {
            bulkAction: 'ALLOT_PETTY_CASH_CAMPUS',
            targetCampusId: targetCampus.id,
            targetCampusName: targetCampus.name,
            entryCount: records.length,
          }
        );
      }

      setSelectedIds([]);
      setNotice({
        type: 'success',
        text: `Allotted ${records.length} petty cash ${
          records.length === 1 ? 'entry' : 'entries'
        } to ${targetCampus.name} (${targetCampus.code}) and synced for campus login.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'warning',
        text: err?.message || 'Entries updated locally; cloud sync will retry automatically.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncAllSubCampuses = async () => {
    setIsSyncingAll(true);
    setNotice(null);
    try {
      const summary = await syncAllRemainingSubCampusData();
      const unassignedTotal = summary.unassignedVouchers + summary.unassignedPettyCash;
      setNotice({
        type: unassignedTotal > 0 ? 'warning' : 'success',
        text: `Synced ${summary.orgsSynced} org${summary.orgsSynced === 1 ? '' : 's'}, ${
          summary.campusesSynced
        } campuses, ${summary.vouchersSynced} vouchers & ${
          summary.pettyCashSynced
        } petty cash slips (${summary.repairedCampusLinks} links repaired, ${
          summary.pushedBackToCloud
        } pushed to cloud${
          unassignedTotal > 0 ? `, ${unassignedTotal} still unassigned` : ''
        }).`,
      });
    } catch (err: any) {
      setNotice({
        type: 'warning',
        text: err?.message || 'Unable to complete full sub-campus sync right now.',
      });
    } finally {
      setIsSyncingAll(false);
    }
  };

  const activeCampusObj = campuses.find((c) => c.id === effectiveCampusForDefault);
  const currentCampusSlipCount = effectiveCampusForDefault
    ? campusCountMap.get(effectiveCampusForDefault) || 0
    : 0;
  const needsAttentionCount = unassignedSlips.length + aliasMismatchSlips.length;

  return (
    <div className="print:hidden">
      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 dark:text-slate-300">
          <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="font-bold text-slate-900 dark:text-white">
            Campus Allotment
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono tabular-nums">
            <strong className="text-slate-900 dark:text-white">{allSlips.length}</strong> total slips
          </span>
          {activeCampusObj && (
            <>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums">
                {activeCampusObj.code}:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {currentCampusSlipCount}
                </strong>
              </span>
            </>
          )}
          {needsAttentionCount > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono tabular-nums">{needsAttentionCount}</span>
              <span>need canonical campus link</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openPettyCashReplenishmentModal(effectiveCampusForDefault)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Replenish Float</span>
          </button>

          <button
            type="button"
            disabled={isSyncingAll}
            onClick={() => void handleSyncAllSubCampuses()}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
            <span>{isSyncingAll ? 'Syncing...' : 'Sync All Sub-Campuses'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setNotice(null);
              if (needsAttentionCount > 0 && unassignedSlips.length > 0) {
                setFilterMode('unassigned');
              }
              setIsOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Allot Entries to Campus</span>
          </button>
        </div>
      </div>

      {!isOpen && notice && (
        <div
          className={`mt-2 px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Allot Petty Cash Entries to Campus"
        >
          <div
            className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Allot Petty Cash Entries to Campus
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Assign slips to a campus&apos;s canonical ID and tenant organization so campus logins see every entry immediately.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSyncingAll}
                  onClick={() => void handleSyncAllSubCampuses()}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`} />
                  <span>{isSyncingAll ? 'Syncing...' : 'Sync All Sub-Campuses'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Notice banner */}
            {notice && (
              <div
                className={`mx-5 mt-4 px-3.5 py-2.5 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
                  notice.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                }`}
              >
                {notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
            )}

            {/* Filter & Action Toolbar */}
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'all', label: `All Slips (${allSlips.length})` },
                    { id: 'unassigned', label: `Unassigned (${unassignedSlips.length})` },
                    { id: 'current_month', label: `Current Month` },
                    ...(activeCampusObj
                      ? [
                          {
                            id: 'current_campus' as FilterMode,
                            label: `${activeCampusObj.code} (${currentCampusSlipCount})`,
                          },
                        ]
                      : []),
                  ] as Array<{ id: FilterMode; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      filterMode === tab.id
                        ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search TR#, payee, category, narration..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  <span>
                    Showing <strong>{filteredSlips.length}</strong> slips
                  </span>
                  <span className="text-slate-400">·</span>
                  <span>
                    Selected <strong>{selectedSlips.length}</strong> (PKR{' '}
                    {formatAccountingNumber(selectedTotal)})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Target campus for petty cash allotment"
                    value={targetCampusId}
                    onChange={(e) => setTargetCampusId(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 max-w-[240px]"
                  >
                    <option value="">Choose target campus...</option>
                    {campusScope.authorizedCampuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={isSaving || selectedSlips.length === 0 || !targetCampusId}
                    onClick={() => void applyAllotment(selectedSlips)}
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    {isSaving ? 'Allotting...' : `Allot Selected (${selectedSlips.length})`}
                  </button>

                  <button
                    type="button"
                    disabled={isSaving || filteredSlips.length === 0 || !targetCampusId}
                    onClick={() => void applyAllotment(filteredSlips)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Allot All Shown ({filteredSlips.length})
                  </button>
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700 uppercase text-[11px] font-bold">
                  <tr>
                    <th className="py-2.5 px-3 w-10">
                      <button
                        type="button"
                        onClick={handleToggleAllFiltered}
                        className="cursor-pointer text-slate-600 dark:text-slate-300"
                        aria-label="Toggle select all visible petty cash slips"
                      >
                        {allFilteredSelected ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">TR / Slip</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Description / Payee</th>
                    <th className="py-2.5 px-3">Current Campus</th>
                    <th className="py-2.5 px-3 text-right">Amount (PKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSlips.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-10 text-center text-slate-500 dark:text-slate-400"
                      >
                        No petty cash entries match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSlips.map((pc) => {
                      const isSelected = selectedIds.includes(pc.id);
                      const isUnassigned = unassignedIdSet.has(pc.id);
                      return (
                        <tr
                          key={pc.id}
                          onClick={() => handleToggleOne(pc.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400" />
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {pc.date || '-'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {pc.trNo ? `TR-${pc.trNo}` : pc.voucherNo || pc.id}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {pc.category || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] truncate">
                            {pc.narration || pc.payee || '-'}
                          </td>
                          <td
                            className={`py-2.5 px-3 whitespace-nowrap ${
                              isUnassigned
                                ? 'text-amber-700 dark:text-amber-300 font-bold'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {getCampusLabel(pc.campusId)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {formatAccountingNumber(Number(pc.amount) || 0)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
