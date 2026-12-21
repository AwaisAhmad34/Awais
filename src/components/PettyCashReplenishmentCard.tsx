import React, { useMemo } from 'react';
import { AlertTriangle, Clock, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { resolveEffectiveCampusScope } from '../utils/campusBinding';
import { formatAccountingNumber } from '../utils/accountingFormat';
import {
  canUserApproveReplenishment,
  computeNetworkReplenishmentSummary,
  openPettyCashReplenishmentModal,
} from '../utils/pettyCashReplenishment';

export const PettyCashReplenishmentCard: React.FC = () => {
  const {
    campuses,
    transactions,
    pettyCashTransactions,
    currentCampusId,
    currentUser,
    isSuperAdmin,
  } = useAccounting();

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses: campuses || [],
        currentUser,
        isSuperAdmin: Boolean(isSuperAdmin),
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const summary = useMemo(
    () =>
      computeNetworkReplenishmentSummary({
        campuses: campusScope.authorizedCampuses,
        pettyCashTransactions: pettyCashTransactions || [],
        transactions: transactions || [],
      }),
    [campusScope.authorizedCampuses, pettyCashTransactions, transactions]
  );

  const canApprove = useMemo(
    () => canUserApproveReplenishment(currentUser, Boolean(isSuperAdmin)),
    [currentUser, isSuperAdmin]
  );

  if (campusScope.authorizedCampuses.length === 0) return null;

  const focusedCampus =
    currentCampusId && currentCampusId !== 'all'
      ? summary.campusSnapshots.find((s) => s.campusId === currentCampusId)
      : summary.campusSnapshots.sort((a, b) => b.unreplenishedTotal - a.unreplenishedTotal)[0];

  const hasUrgent = summary.campusesCriticalCount > 0 || summary.totalPendingVouchers > 0;

  return (
    <div
      className={`rounded-xl border p-4 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 transition-colors ${
        summary.campusesCriticalCount > 0
          ? 'border-rose-200 dark:border-rose-800/70'
          : summary.totalPendingVouchers > 0
          ? 'border-amber-200 dark:border-amber-800/70'
          : 'border-[#E8ECF4] dark:border-slate-800'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
            summary.campusesCriticalCount > 0
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400'
              : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
          }`}
        >
          <Wallet className="w-5 h-5" />
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h5 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              Petty Cash Float Replenishment
            </h5>
            {summary.campusesCriticalCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                {summary.campusesCriticalCount} critical
              </span>
            )}
            {summary.totalPendingVouchers > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                {summary.totalPendingVouchers} awaiting controller approval
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            <span>
              Unreplenished:{' '}
              <strong className="text-slate-900 dark:text-white">
                {summary.totalUnreplenishedSlips}
              </strong>{' '}
              slips (PKR {formatAccountingNumber(summary.totalUnreplenishedAmount)})
            </span>
            {summary.totalPendingVouchers > 0 && (
              <>
                <span className="text-slate-400">·</span>
                <span>
                  Pending:{' '}
                  <strong className="text-amber-700 dark:text-amber-300">
                    PKR {formatAccountingNumber(summary.totalPendingAmount)}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {summary.totalPendingVouchers > 0 && canApprove && (
          <button
            type="button"
            onClick={() => openPettyCashReplenishmentModal(focusedCampus?.campusId, 'approvals')}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Review Approvals ({summary.totalPendingVouchers})</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => openPettyCashReplenishmentModal(focusedCampus?.campusId)}
          className={`px-3.5 py-1.5 rounded-lg text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
            hasUrgent
              ? 'bg-emerald-600 hover:bg-emerald-500'
              : 'bg-indigo-600 hover:bg-indigo-500'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Replenish Petty Cash</span>
        </button>
      </div>
    </div>
  );
};
