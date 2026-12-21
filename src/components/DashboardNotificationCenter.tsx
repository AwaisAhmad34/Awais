import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Landmark,
  Lock,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import {
  computeScopedDashboardNotifications,
  formatShortPkr,
  type ProactiveAlertCategory,
  type ProactiveDashboardAlert,
} from '../utils/campusNotifications';
import { safeLocalStorageSet } from '../utils/safeStorage';
import { getStoredCashReconciliations } from './PhysicalCashReconciliation';
import {
  PERIOD_LOCKS_UPDATED_EVENT,
  readStoredPeriodLocks,
} from '../utils/fiscalPeriodClosing';

const READ_NOTIF_KEY = 'ams_read_notifications_v5';
const DISMISSED_NOTIF_KEY = 'ams_dismissed_notifications_v5';

type FilterTab = 'all' | 'petty_cash' | 'approvals' | 'bank' | 'cash_close';

function readJsonMap(key: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export interface DashboardNotificationCenterProps {
  currentCampusId?: string;
  onNavigate?: (tab: string, payload?: any) => void;
  onOpenNotifications?: () => void;
  onSwitchCampus?: (campusId: string) => void;
}

export const DashboardNotificationCenter: React.FC<DashboardNotificationCenterProps> = ({
  currentCampusId: propCampusId,
  onNavigate,
  onOpenNotifications,
  onSwitchCampus,
}) => {
  const accounting = useAccounting() as any;
  const {
    campuses = [],
    transactions = [],
    pettyCashTransactions = [],
    currentUser = null,
    isSuperAdmin = false,
    currentCampusId: ctxCampusId = 'all',
    setCurrentCampusId,
    reconciledBankTxIds = {},
    markNotificationRead,
    markAllNotificationsRead,
    dismissNotification,
  } = accounting;

  const effectiveCampusId = propCampusId ?? ctxCampusId ?? 'all';

  const [readMap, setReadMap] = useState<Record<string, boolean>>(() =>
    readJsonMap(READ_NOTIF_KEY)
  );
  const [dismissedMap, setDismissedMap] = useState<Record<string, boolean>>(() =>
    readJsonMap(DISMISSED_NOTIF_KEY)
  );
  const [cashRecords, setCashRecords] = useState(() => getStoredCashReconciliations());
  const [periodLocks, setPeriodLocks] = useState(() => readStoredPeriodLocks());
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  // Synchronize read/dismissed/lock/cash changes
  useEffect(() => {
    const syncStorage = () => {
      setReadMap(readJsonMap(READ_NOTIF_KEY));
      setDismissedMap(readJsonMap(DISMISSED_NOTIF_KEY));
      setCashRecords(getStoredCashReconciliations());
      setPeriodLocks(readStoredPeriodLocks());
    };
    window.addEventListener('storage', syncStorage);
    window.addEventListener('aplus-notifications-updated', syncStorage);
    window.addEventListener(PERIOD_LOCKS_UPDATED_EVENT, syncStorage);
    return () => {
      window.removeEventListener('storage', syncStorage);
      window.removeEventListener('aplus-notifications-updated', syncStorage);
      window.removeEventListener(PERIOD_LOCKS_UPDATED_EVENT, syncStorage);
    };
  }, []);

  const summary = useMemo(
    () =>
      computeScopedDashboardNotifications({
        campuses,
        transactions,
        pettyCashTransactions,
        currentUser,
        isSuperAdmin,
        currentCampusId: effectiveCampusId,
        reconciledBankTxIds,
        cashReconciliationRecords: cashRecords,
        periodLocks,
        readMap,
        dismissedMap,
      }),
    [
      campuses,
      transactions,
      pettyCashTransactions,
      currentUser,
      isSuperAdmin,
      effectiveCampusId,
      reconciledBankTxIds,
      cashRecords,
      periodLocks,
      readMap,
      dismissedMap,
    ]
  );

  // Keep active filter valid when switching to a campus that doesn't have alerts in that tab
  useEffect(() => {
    if (
      activeFilter === 'petty_cash' &&
      summary.lowPettyCashAlertCount === 0 &&
      summary.alerts.length > 0
    ) {
      setActiveFilter('all');
    } else if (
      activeFilter === 'approvals' &&
      summary.pendingApprovalAlertCount === 0 &&
      summary.alerts.length > 0
    ) {
      setActiveFilter('all');
    } else if (
      activeFilter === 'bank' &&
      summary.unreconciledBankAlertCount === 0 &&
      summary.alerts.length > 0
    ) {
      setActiveFilter('all');
    } else if (
      activeFilter === 'cash_close' &&
      summary.cashAndCloseAlertCount === 0 &&
      summary.alerts.length > 0
    ) {
      setActiveFilter('all');
    }
  }, [activeFilter, summary]);

  const visibleAlerts = useMemo(() => {
    if (activeFilter === 'all') return summary.alerts;
    return summary.alerts.filter((a) => a.category === activeFilter);
  }, [summary.alerts, activeFilter]);

  const handleMarkRead = (alertId: string) => {
    setReadMap((prev) => {
      const next = { ...prev, [alertId]: true };
      safeLocalStorageSet(READ_NOTIF_KEY, JSON.stringify(next));
      return next;
    });
    if (typeof markNotificationRead === 'function') {
      markNotificationRead(alertId);
    }
    window.dispatchEvent(new Event('aplus-notifications-updated'));
  };

  const handleMarkAllRead = () => {
    const next = { ...readMap };
    for (const a of summary.alerts) {
      next[a.id] = true;
    }
    setReadMap(next);
    safeLocalStorageSet(READ_NOTIF_KEY, JSON.stringify(next));
    if (typeof markAllNotificationsRead === 'function') {
      markAllNotificationsRead();
    }
    window.dispatchEvent(new Event('aplus-notifications-updated'));
  };

  const handleDismiss = (alertId: string) => {
    setDismissedMap((prev) => {
      const next = { ...prev, [alertId]: true };
      safeLocalStorageSet(DISMISSED_NOTIF_KEY, JSON.stringify(next));
      return next;
    });
    if (typeof dismissNotification === 'function') {
      dismissNotification(alertId);
    }
    window.dispatchEvent(new Event('aplus-notifications-updated'));
  };

  const handleRestoreDismissedInScope = () => {
    setDismissedMap((prev) => {
      const next = { ...prev };
      for (const a of summary.allActiveAlertsBeforeDismiss) {
        delete next[a.id];
      }
      safeLocalStorageSet(DISMISSED_NOTIF_KEY, JSON.stringify(next));
      return next;
    });
    window.dispatchEvent(new Event('aplus-notifications-updated'));
  };

  const handleActionClick = (alert: ProactiveDashboardAlert) => {
    handleMarkRead(alert.id);
    if (summary.scope.canSwitchCampuses && alert.actionPayload?.campusId) {
      if (onSwitchCampus) onSwitchCampus(alert.actionPayload.campusId);
      else if (setCurrentCampusId) setCurrentCampusId(alert.actionPayload.campusId);
    }
    if (onNavigate && alert.actionTab) {
      onNavigate(alert.actionTab, alert.actionPayload);
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aplus-navigate-tab', { detail: { tab: alert.actionTab } })
      );
    }
  };

  const getCategoryIcon = (category: ProactiveAlertCategory) => {
    if (category === 'petty_cash') return Wallet;
    if (category === 'approvals') return ClipboardCheck;
    if (category === 'cash_close') return Lock;
    return Landmark;
  };

  // All-clear compact state for the current campus scope
  if (summary.alerts.length === 0) {
    return (
      <section
        aria-label="Campus notification status"
        data-testid="dashboard-notification-center"
        className="aurora-card px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-3 aurora-panel-enter"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
              All clear for {summary.scopeLabel}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Petty cash floats are healthy and zero vouchers await approval in this campus scope.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs">
          {summary.dismissedInScopeCount > 0 && (
            <button
              type="button"
              onClick={handleRestoreDismissedInScope}
              className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer min-h-[36px] px-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore dismissed ({summary.dismissedInScopeCount})</span>
            </button>
          )}
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold transition-colors cursor-pointer min-h-[36px]"
            >
              <Bell className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Alert Center</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="dashboard-proactive-alerts-heading"
      data-testid="dashboard-notification-center"
      className="aurora-card overflow-hidden aurora-panel-enter"
    >
      {/* Header Bar */}
      <div className="px-4 py-3.5 sm:px-5 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              summary.criticalCount > 0
                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400'
                : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2
                id="dashboard-proactive-alerts-heading"
                className="text-sm font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                Proactive Campus Alerts
              </h2>
              <span className="text-xs font-mono tabular-nums font-bold text-slate-500 dark:text-slate-400">
                · {summary.alerts.length} active
                {summary.criticalCount > 0 ? ` (${summary.criticalCount} critical)` : ''}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Scope: <span className="font-semibold text-slate-700 dark:text-slate-200">{summary.scopeLabel}</span>
              {summary.lowPettyCashAlertCount > 0 && (
                <>
                  {' · '}
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300 font-semibold">
                    {summary.lowPettyCashAlertCount} low petty cash
                  </span>
                </>
              )}
              {summary.totalPendingVoucherCount > 0 && (
                <>
                  {' · '}
                  <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300 font-semibold">
                    {summary.totalPendingVoucherCount} pending approval ({formatShortPkr(summary.totalPendingVoucherAmount)})
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Filter Controls + Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Filter dashboard alerts"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'all'}
              onClick={() => setActiveFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({summary.alerts.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'petty_cash'}
              onClick={() => setActiveFilter('petty_cash')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeFilter === 'petty_cash'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Low Petty Cash ({summary.lowPettyCashAlertCount})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeFilter === 'approvals'}
              onClick={() => setActiveFilter('approvals')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeFilter === 'approvals'
                  ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Pending Approvals ({summary.pendingApprovalAlertCount})
            </button>

            {summary.unreconciledBankAlertCount > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'bank'}
                onClick={() => setActiveFilter('bank')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeFilter === 'bank'
                    ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Bank ({summary.unreconciledBankAlertCount})
              </button>
            )}

            {summary.cashAndCloseAlertCount > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'cash_close'}
                onClick={() => setActiveFilter('cash_close')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeFilter === 'cash_close'
                    ? 'bg-white dark:bg-slate-900 text-violet-700 dark:text-violet-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Cash & Close ({summary.cashAndCloseAlertCount})
              </button>
            )}
          </div>

          {summary.unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              title="Mark all visible alerts as read"
            >
              <CheckCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Acknowledge</span>
            </button>
          )}

          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Alert Drawer</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Expand proactive alerts' : 'Collapse proactive alerts'}
            className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronUp className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Alert List */}
      {!isCollapsed && (
        <div className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
          {visibleAlerts.length === 0 ? (
            <div className="px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
              No alerts in this filter for <span className="font-semibold text-slate-700 dark:text-slate-200">{summary.scopeLabel}</span>.
            </div>
          ) : (
            visibleAlerts.map((alert) => {
              const Icon = getCategoryIcon(alert.category);
              const isCritical = alert.severity === 'critical';
              const isPetty = alert.category === 'petty_cash';
              const isApprovals = alert.category === 'approvals';

              const iconWellClass = isCritical
                ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400'
                : isPetty
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400'
                : isApprovals
                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400'
                : 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800/70 text-sky-600 dark:text-sky-400';

              const severityLabelClass = isCritical
                ? 'text-rose-700 dark:text-rose-400 font-bold'
                : alert.severity === 'warning'
                ? 'text-amber-700 dark:text-amber-400 font-bold'
                : 'text-indigo-700 dark:text-indigo-400 font-semibold';

              const remainingPct = alert.metadata.remainingPercent ?? 0;

              return (
                <div
                  key={alert.id}
                  data-alert-type={alert.type}
                  data-campus-id={alert.campusId}
                  className={`px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                    alert.read ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${iconWellClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      {/* Unboxed Metadata Line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className={severityLabelClass}>
                          {alert.severity === 'critical'
                            ? 'Critical'
                            : alert.severity === 'warning'
                            ? 'Attention'
                            : 'Notice'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                          {alert.campusCode}
                        </span>
                        {isPetty && alert.metadata.pettyCashFloat !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {remainingPct}% float remaining
                            </span>
                          </>
                        )}
                        {isApprovals && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {alert.metadata.pendingCount || alert.metadata.draftCount || 0} voucher(s)
                            </span>
                            {(alert.metadata.maxDaysPending || 0) > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  Oldest {alert.metadata.maxDaysPending}d
                                </span>
                              </>
                            )}
                          </>
                        )}
                        {!alert.read && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                              Unread
                            </span>
                          </>
                        )}
                      </div>

                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {alert.title}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {alert.message}
                      </p>

                      {/* Contextual Detail Footer */}
                      {isPetty && (alert.metadata.pettyCashFloat || 0) > 0 && (
                        <div className="pt-1 max-w-md space-y-1">
                          <div
                            role="progressbar"
                            aria-label={`Petty cash remaining for ${alert.campusName}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={remainingPct}
                            className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                          >
                            <svg
                              className="w-full h-full block"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect
                                x="0"
                                y="0"
                                width={Math.max(4, Math.min(100, remainingPct))}
                                height="4"
                                rx="2"
                                className={
                                  isCritical
                                    ? 'fill-rose-500'
                                    : remainingPct <= 35
                                    ? 'fill-amber-500'
                                    : 'fill-emerald-500'
                                }
                              />
                            </svg>
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              Balance: {formatShortPkr(alert.metadata.currentPettyCash || 0)}
                            </span>
                            <span>
                              Float: {formatShortPkr(alert.metadata.pettyCashFloat || 0)}
                            </span>
                          </div>
                        </div>
                      )}

                      {isApprovals &&
                        alert.metadata.voucherNosPreview &&
                        alert.metadata.voucherNosPreview.length > 0 && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            Queue: {alert.metadata.voucherNosPreview.join(', ')}
                            {(alert.metadata.pendingCount || 0) >
                            alert.metadata.voucherNosPreview.length
                              ? ` +${
                                  (alert.metadata.pendingCount || 0) -
                                  alert.metadata.voucherNosPreview.length
                                } more`
                              : ''}
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                    {!alert.read && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(alert.id)}
                        title="Mark alert as read"
                        aria-label={`Mark ${alert.title} as read`}
                        className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDismiss(alert.id)}
                      title="Dismiss alert"
                      aria-label={`Dismiss ${alert.title}`}
                      className="p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleActionClick(alert)}
                      className="px-3.5 py-2 rounded-lg aurora-btn-primary text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                    >
                      <span>{alert.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};

export default DashboardNotificationCenter;
