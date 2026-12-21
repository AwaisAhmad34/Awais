import React from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  ShieldCheck,
  UserCheck,
  Printer,
  Check,
  X,
  StickyNote,
} from 'lucide-react';

export interface LedgerDetailAuditLog {
  id?: string;
  action?: string;
  performedBy?: string;
  performedByRole?: string;
  timestamp?: string;
  status?: string;
  notes?: string;
  rejectionReason?: string;
}

export interface LedgerDetailEntry {
  id?: string;
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  description?: string;
  debit?: number;
  credit?: number;
  refCheckNo?: string;
}

export interface LedgerDetailTransaction {
  id: string;
  voucherNo: string;
  voucherType?: string;
  campusId?: string;
  date?: string;
  narration?: string;
  chequeNo?: string;
  entries?: LedgerDetailEntry[];
  totalDebit?: number;
  totalCredit?: number;
  status?: string;
  preparedBy?: string;
  checkedBy?: string;
  approvedBy?: string;
  verifiedBy?: string;
  rejectedBy?: string;
  approvedAt?: string;
  rejectedAt?: string;
  approvalRemarks?: string;
  rejectionReason?: string;
  auditLogs?: LedgerDetailAuditLog[];
}

export interface LedgerRowApprovalAuth {
  isAuthorized: boolean;
  requiresDualApproval: boolean;
  requiresEscalation: boolean;
  escalationTarget?: string;
  reason: string;
  maxAuthorizedAmount: number;
}

export interface LedgerRowDetailPanelProps {
  transaction: LedgerDetailTransaction;
  campusLabel?: string;
  formatAmount?: (amount: number) => string;
  isReadOnly?: boolean;
  approvalAuth?: LedgerRowApprovalAuth;
  onApprove?: () => void;
  onReject?: () => void;
  onInspect?: () => void;
  onPrint?: () => void;
  onAddNote?: () => void;
}

function normalizeApprovalStatus(status?: string): 'Approved' | 'Rejected' | 'Pending' {
  const s = String(status || '').toLowerCase();
  if (s.includes('approv') || s.includes('posted') || s.includes('paid')) return 'Approved';
  if (s.includes('reject') || s.includes('cancel')) return 'Rejected';
  return 'Pending';
}

function defaultFormatAmount(amount: number): string {
  return `PKR ${(Number(amount) || 0).toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatAuditTimestamp(ts?: string): string {
  if (!ts) return '';
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return String(ts);
  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const LedgerRowDetailPanel: React.FC<LedgerRowDetailPanelProps> = ({
  transaction,
  campusLabel,
  formatAmount = defaultFormatAmount,
  isReadOnly = false,
  approvalAuth,
  onApprove,
  onReject,
  onInspect,
  onPrint,
  onAddNote,
}) => {
  const entries = transaction.entries || [];
  const totalDebit = Number(transaction.totalDebit) || entries.reduce((s, e) => s + (Number(e.debit) || 0), 0);
  const totalCredit = Number(transaction.totalCredit) || entries.reduce((s, e) => s + (Number(e.credit) || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;
  const normStatus = normalizeApprovalStatus(transaction.status);
  const auditLogs = Array.isArray(transaction.auditLogs) ? transaction.auditLogs : [];

  return (
    <div
      data-testid="ledger-row-detail-panel"
      onClick={(e) => e.stopPropagation()}
      className="aurora-panel-enter bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 shadow-xs space-y-4 text-left"
    >
      {/* Top Bar: Voucher Line-Item Header + Balance Check + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Line-Item Breakdown</span>
          </span>
          <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
          <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            {entries.length} {entries.length === 1 ? 'line entry' : 'line entries'}
          </span>
          {campusLabel && (
            <>
              <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
              <span className="text-slate-600 dark:text-slate-300 font-medium">{campusLabel}</span>
            </>
          )}
          <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
          <span
            className={`font-mono text-[11px] font-bold tabular-nums ${
              isBalanced
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {isBalanced
              ? 'Double-Entry Balanced'
              : `Difference: ${formatAmount(Math.abs(totalDebit - totalCredit))}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isReadOnly && onApprove && normStatus !== 'Approved' && (
            <button
              type="button"
              disabled={approvalAuth ? !approvalAuth.isAuthorized : false}
              title={approvalAuth && !approvalAuth.isAuthorized ? approvalAuth.reason : 'Approve this voucher'}
              onClick={onApprove}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-bold transition-colors cursor-pointer"
            >
              <Check className="w-3 h-3 stroke-[2.5]" />
              <span>Approve</span>
            </button>
          )}
          {!isReadOnly && onReject && normStatus !== 'Rejected' && (
            <button
              type="button"
              onClick={onReject}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
            >
              <X className="w-3 h-3 stroke-[2.5]" />
              <span>Reject</span>
            </button>
          )}
          {onAddNote && (
            <button
              type="button"
              data-testid={`ledger-row-add-note-${transaction.id}`}
              onClick={onAddNote}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <StickyNote className="w-3 h-3" />
              <span>Quick Note</span>
            </button>
          )}
          {onInspect && (
            <button
              type="button"
              onClick={onInspect}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <FileText className="w-3 h-3" />
              <span>Full Voucher</span>
            </button>
          )}
          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Printer className="w-3 h-3" />
              <span>Print</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Content: Line Items Table + Approvals & Verification Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Line-Item Breakdown Table */}
        <div className="lg:col-span-8 table-screen-scroll-compact rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 px-2.5 text-center w-10">#</th>
                <th className="py-2 px-2.5 text-left w-28">Account Code</th>
                <th className="py-2 px-2.5 text-left">Account Head</th>
                <th className="py-2 px-2.5 text-left">Ref / Chq #</th>
                <th className="py-2 px-2.5 text-left">Line Narration</th>
                <th className="py-2 px-2.5 text-right w-28">Debit</th>
                <th className="py-2 px-2.5 text-right w-28">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 px-3 text-center text-slate-500 dark:text-slate-400">
                    No line items recorded on this voucher.
                  </td>
                </tr>
              ) : (
                entries.map((entry, idx) => (
                  <tr
                    key={entry.id || `${transaction.id}-entry-${idx}`}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-2 px-2.5 text-center font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-2.5 font-mono font-bold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                      {entry.accountCode || '—'}
                    </td>
                    <td className="py-2 px-2.5 font-semibold text-slate-800 dark:text-slate-100">
                      {entry.accountName || 'Account Head'}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {entry.refCheckNo || transaction.chequeNo || '—'}
                    </td>
                    <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300">
                      {entry.description || transaction.narration || '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {entry.debit ? formatAmount(entry.debit) : '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {entry.credit ? formatAmount(entry.credit) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {entries.length > 0 && (
              <tfoot>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white">
                  <td colSpan={5} className="py-2 px-2.5 text-right text-[11px] uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Line Totals
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatAmount(totalDebit)}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatAmount(totalCredit)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Approvals & Audit Chain Panel */}
        <div
          data-testid="ledger-row-approvals-section"
          className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-700/80 pb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Approvals &amp; Signatories</span>
            </span>

            {normStatus === 'Approved' ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Approved</span>
              </span>
            ) : normStatus === 'Rejected' ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 dark:text-rose-400">
                <XCircle className="w-3.5 h-3.5" />
                <span>Rejected</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                <Clock className="w-3.5 h-3.5" />
                <span>Pending Approval</span>
              </span>
            )}
          </div>

          <dl className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
                <UserCheck className="w-3 h-3" />
                <span>Prepared By</span>
              </dt>
              <dd className="font-semibold text-slate-800 dark:text-slate-100 text-right">
                {transaction.preparedBy || 'Campus Accountant'}
              </dd>
            </div>

            {(transaction.checkedBy || transaction.verifiedBy) && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Checked / Verified</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-100 text-right">
                  {transaction.checkedBy || transaction.verifiedBy}
                </dd>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-500 dark:text-slate-400 font-medium">
                {normStatus === 'Rejected' ? 'Rejected By' : 'Approved By'}
              </dt>
              <dd className="font-semibold text-slate-800 dark:text-slate-100 text-right">
                {normStatus === 'Rejected'
                  ? transaction.rejectedBy || 'Verification Officer'
                  : normStatus === 'Approved'
                  ? transaction.approvedBy || 'Authorized Approver'
                  : 'Awaiting Authorization'}
              </dd>
            </div>

            {(transaction.approvedAt || transaction.rejectedAt) && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400 font-medium">Decision Time</dt>
                <dd className="font-mono text-slate-600 dark:text-slate-300 text-right tabular-nums">
                  {formatAuditTimestamp(transaction.rejectedAt || transaction.approvedAt)}
                </dd>
              </div>
            )}
          </dl>

          {approvalAuth && normStatus === 'Pending' && (
            <div
              className={`rounded-md border p-2 text-[11px] leading-snug ${
                !approvalAuth.isAuthorized
                  ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                  : approvalAuth.requiresDualApproval
                  ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              <span className="font-bold">Matrix Policy: </span>
              <span>{approvalAuth.reason}</span>
            </div>
          )}

          {(transaction.rejectionReason || transaction.approvalRemarks) && (
            <div
              className={`rounded-md border p-2 text-[11px] ${
                normStatus === 'Rejected'
                  ? 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span className="font-bold">
                {normStatus === 'Rejected' ? 'Rejection Reason: ' : 'Approval Note: '}
              </span>
              <span>{transaction.rejectionReason || transaction.approvalRemarks}</span>
            </div>
          )}

          {/* Approval & Status Change Timeline */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Approval Activity ({auditLogs.length})
            </div>
            {auditLogs.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {normStatus === 'Pending'
                  ? 'No approval actions recorded yet.'
                  : `Recorded as ${normStatus} on ${transaction.date || 'ledger date'}.`}
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {auditLogs.slice(0, 5).map((log, idx) => (
                  <li
                    key={log.id || `${transaction.id}-audit-${idx}`}
                    className="rounded-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-100">
                      <span>{log.action || log.status || 'Review'}</span>
                      {log.timestamp && (
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatAuditTimestamp(log.timestamp)}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      {log.performedBy || 'Controller'}
                      {log.performedByRole ? ` (${log.performedByRole})` : ''}
                    </div>
                    {(log.notes || log.rejectionReason) && (
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {log.rejectionReason || log.notes}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
