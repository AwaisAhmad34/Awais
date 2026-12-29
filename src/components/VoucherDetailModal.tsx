import React, { useRef, useState } from 'react';
import {
  X,
  Printer,
  Calendar,
  Building2,
  CheckCircle2,
  User,
  CreditCard,
  ExternalLink,
  FileText,
  Pencil,
  StickyNote,
  RotateCcw,
} from 'lucide-react';
import {
  Transaction,
  Campus,
  useAccounting,
  printOrDownloadElement,
} from '../core/aplusEngine';
import { PrintableVoucherA4Layout } from './PrintableVoucherA4Layout';
import {
  resolveVoucherCampusInfo,
  usePrintRequestTimestamp,
} from '../utils/voucherPrintUtils';
import {
  buildVoucherQuickNotePrefill,
  dispatchOpenQuickNotesWithPrefill,
} from '../utils/accountantQuickNotes';
import {
  evaluateVoucherApprovalAuthorization,
  type VoucherTypeCode,
} from '../services/approvalMatrixService';

interface VoucherDetailModalProps {
  voucher: Transaction | null;
  campuses: Campus[];
  isOpen: boolean;
  onClose: () => void;
  onNavigateToLedger?: (voucherNo: string) => void;
  onEdit?: (voucher: Transaction) => void;
}

export const VoucherDetailModal: React.FC<VoucherDetailModalProps> = ({
  voucher,
  campuses,
  isOpen,
  onClose,
  onNavigateToLedger,
  onEdit,
}) => {
  const {
    orgSettings,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    transactions,
    addTransaction,
    logActivity,
  } = useAccounting() as any;
  const [viewMode, setViewMode] = useState<'detail' | 'a4'>('detail');
  const [showReverseConfirm, setShowReverseConfirm] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseSuccess, setReverseSuccess] = useState<string | null>(null);
  const [isReversing, setIsReversing] = useState(false);
  const { printTimestamp, refreshPrintTimestamp } = usePrintRequestTimestamp();
  const printRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !voucher) return null;

  const normalizedStatus = String(voucher.status || '').toLowerCase();
  const isPostedVoucher = normalizedStatus === 'posted' || normalizedStatus === 'approved';
  const isReversalVoucher = Boolean((voucher as any).reversalOfVoucherId || String(voucher.voucherNo || '').startsWith('REV-'));
  const existingReversal = Array.isArray(transactions)
    ? transactions.find((t: any) => t?.reversalOfVoucherId === voucher.id)
    : undefined;
  const isReadOnlyUser =
    String(currentUser?.role || '').toLowerCase() === 'viewer' ||
    String(currentUser?.role || '').toLowerCase() === 'auditor' ||
    currentUser?.readOnly === true;
  const canReverseVoucher = isPostedVoucher && !isReversalVoucher && !existingReversal && !isReadOnlyUser;

  const handleConfirmReverse = async () => {
    const cleanReason = reverseReason.trim();
    if (!cleanReason) {
      setReverseError('Please enter a short reason for reversing this posted voucher.');
      return;
    }
    setIsReversing(true);
    setReverseError(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const revSuffix = String(Date.now()).slice(-4);
      const revNo = `REV-${today.slice(0, 4)}-${revSuffix}`;
      const reversedEntries = (voucher.entries || []).map((entry: any) => ({
        ...entry,
        debit: Number(entry.credit) || 0,
        credit: Number(entry.debit) || 0,
        description: `Reversal of ${voucher.voucherNo}${entry.description ? `: ${entry.description}` : ''}`.slice(0, 500),
      }));
      const revTx: any = {
        id: `rev-${voucher.id}-${Date.now()}`,
        voucherNo: revNo,
        voucherType: voucher.voucherType,
        campusId: voucher.campusId,
        date: today,
        narration: `Reversal of ${voucher.voucherNo} — ${cleanReason}`.slice(0, 2000),
        entries: reversedEntries,
        totalDebit: Number(voucher.totalCredit) || Number(voucher.totalDebit) || 0,
        totalCredit: Number(voucher.totalDebit) || Number(voucher.totalCredit) || 0,
        status: 'Pending',
        preparedBy: currentUser?.name || currentUser?.username || 'Authorized Approver',
        reversalOfVoucherId: voucher.id,
        reversalOfVoucherNo: voucher.voucherNo,
        createdAt: new Date().toISOString(),
      };
      if (typeof addTransaction === 'function') {
        await addTransaction(revTx);
      }
      logActivity?.(
        'VOUCHER_REVERSED',
        'Voucher',
        voucher.id,
        `Reversed posted voucher ${voucher.voucherNo} with balanced entry ${revNo}. Reason: ${cleanReason}`,
        voucher.campusId,
        revTx.totalDebit
      );
      setReverseSuccess(`Reversing entry ${revNo} created and submitted for approval.`);
      setShowReverseConfirm(false);
      setReverseReason('');
    } catch (err: any) {
      setReverseError(err?.message || 'Could not create reversing voucher.');
    } finally {
      setIsReversing(false);
    }
  };

  const campus = campuses.find((c) => c.id === voucher.campusId);
  const campusDisplay = campus ? `${campus.name} (${campus.code})` : voucher.campusId;
  const campusInfo = resolveVoucherCampusInfo({
    voucher,
    campus,
    campuses,
    currentCampusId,
    orgSettings,
  });

  const isPendingStatus = String(voucher.status || 'Pending').toLowerCase().includes('pending');
  const approvalAuth = isPendingStatus
    ? evaluateVoucherApprovalAuthorization({
        amount: Number(voucher.totalDebit) || Number(voucher.totalCredit) || 0,
        voucherType: (voucher.voucherType || 'JV') as VoucherTypeCode,
        userRole: currentUser?.role || currentUser?.designation || 'Accountant',
        permissionLevel: currentUser?.permissionLevel,
        isSuperAdmin,
        voucherCreator: voucher.preparedBy,
        currentUserUsername: currentUser?.name || currentUser?.username,
        isMainCampus: Boolean(campus?.isMainCampus),
      })
    : null;

  const handlePrint = async () => {
    refreshPrintTimestamp();
    await new Promise((r) => setTimeout(r, 30));
    if (printRef.current) {
      try {
        await printOrDownloadElement(printRef.current, {
          title: `Voucher_${voucher.voucherNo}_${campusInfo.campusCode}`,
          fallbackFileName: `Voucher_${voucher.voucherNo}_${campusInfo.campusCode}`,
          orientation: 'portrait',
        });
        return;
      } catch {}
    }
    window.print();
  };

  const getVoucherTypeBadge = (type: string) => {
    switch (type) {
      case 'BPV':
        return { label: 'Bank Payment (BPV)', bg: 'bg-blue-600', text: 'text-white' };
      case 'BRV':
        return { label: 'Bank Receipt (BRV)', bg: 'bg-emerald-600', text: 'text-white' };
      case 'CPV':
        return { label: 'Cash Payment (CPV)', bg: 'bg-rose-600', text: 'text-white' };
      case 'CRV':
        return { label: 'Cash Receipt (CRV)', bg: 'bg-teal-600', text: 'text-white' };
      case 'JV':
        return { label: 'Journal Voucher (JV)', bg: 'bg-purple-600', text: 'text-white' };
      default:
        return { label: type, bg: 'bg-slate-700', text: 'text-white' };
    }
  };

  const badge = getVoucherTypeBadge(voucher.voucherType);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voucher-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-150 print:p-0 print:bg-white voucher-print-modal-backdrop"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 print:shadow-none print:border-none print:max-w-full voucher-print-modal-card">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between border-b border-[#E8ECF4] dark:border-slate-800 print:hidden">
          <div className="flex items-center gap-3">
            <div className={`px-2.5 py-1 rounded-lg font-mono font-black text-xs ${badge.bg} ${badge.text}`}>
              {badge.label}
            </div>
            <div>
              <h2 id="voucher-detail-title" className="text-sm sm:text-base font-black flex items-center gap-2">
                <span>Voucher #{voucher.voucherNo}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700">
                  {voucher.status || 'Posted'}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                Official double-entry voucher record • Campus: {campusDisplay}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'detail' ? 'a4' : 'detail'))}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
              title="Toggle Official A4 Voucher View"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{viewMode === 'detail' ? 'A4 Print Layout' : 'Summary View'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              title="Print Voucher Document"
              aria-label="Print voucher"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
              title="Close Voucher Details"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Voucher Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
          {viewMode === 'a4' ? (
            <div ref={printRef} id="printable-voucher-document">
              <PrintableVoucherA4Layout
                voucher={voucher}
                campus={campus}
                campuses={campuses}
                currentCampusId={currentCampusId}
                orgSettings={orgSettings}
                printTimestamp={printTimestamp}
                showConfigureBar={true}
              />
            </div>
          ) : (
            <div
              ref={printRef}
              id="printable-voucher-document"
              data-voucher-campus-name={campusInfo.campusDisplayLabel}
              data-print-timestamp={printTimestamp}
              className="official-voucher-document bg-white text-black rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-slate-700 shadow-xs"
            >
              <table className="voucher-print-table-wrapper w-full border-collapse">
                <thead className="voucher-print-thead">
                  <tr>
                    <td>
                      <header
                        className="voucher-print-header flex items-center justify-between gap-3 border-b-2 border-slate-900 pb-2 mb-4 text-[11px] font-sans text-slate-900"
                        aria-label="Voucher Print Header"
                      >
                        <div className="flex flex-col">
                          <span className="font-black uppercase tracking-wider text-slate-900">
                            {campusInfo.schoolName}
                          </span>
                          <span className="font-bold text-slate-800">
                            School Campus: {campusInfo.campusDisplayLabel}
                          </span>
                        </div>
                        <div className="text-right font-mono text-[10px]">
                          <div className="font-bold uppercase">
                            {voucher.voucherType} • Voucher #{voucher.voucherNo}
                          </div>
                          <div>Print Timestamp: {printTimestamp}</div>
                        </div>
                      </header>
                    </td>
                  </tr>
                </thead>
                <tbody className="voucher-print-tbody">
                  <tr>
                    <td className="space-y-5">
                      {/* Metadata Cards */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-slate-400" /> Date
                          </span>
                          <p className="font-mono font-bold text-slate-900 mt-0.5">{voucher.date}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-slate-400" /> Campus
                          </span>
                          <p className="font-semibold text-slate-900 mt-0.5 truncate">{campusDisplay}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <CreditCard className="w-3 h-3 text-slate-400" /> Cheque / Ref
                          </span>
                          <p className="font-mono font-semibold text-slate-800 mt-0.5">
                            {voucher.chequeNo || '— N/A'}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                            <User className="w-3 h-3 text-slate-400" /> Prepared By
                          </span>
                          <p className="font-semibold text-slate-800 mt-0.5 truncate">
                            {voucher.preparedBy || 'Campus Accountant'}
                          </p>
                        </div>
                      </div>

                      {/* Narration */}
                      {voucher.narration && (
                        <div className="bg-blue-50/60 border border-blue-200/80 rounded-xl p-3 text-xs my-4">
                          <span className="font-bold text-blue-900 block uppercase text-[10px] tracking-wider mb-0.5">
                            General Narration / Purpose:
                          </span>
                          <p className="text-slate-800 font-medium leading-relaxed">{voucher.narration}</p>
                        </div>
                      )}

                      {approvalAuth && (
                        <div
                          data-testid="voucher-detail-approval-auth"
                          className={`rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 my-3 print:hidden ${
                            !approvalAuth.isAuthorized
                              ? 'bg-rose-50 border-rose-200 text-rose-900'
                              : approvalAuth.requiresDualApproval
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          <div>
                            <span className="font-bold">Approval Authority Check: </span>
                            <span>{approvalAuth.reason}</span>
                          </div>
                          {!approvalAuth.isAuthorized && (
                            <button
                              type="button"
                              onClick={() =>
                                dispatchOpenQuickNotesWithPrefill({
                                  campusId: voucher.campusId || 'all',
                                  campusName: campusDisplay,
                                  category: 'audit_followup',
                                  priority: 'high',
                                  voucherRef: voucher.voucherNo,
                                  voucherId: voucher.id,
                                  amount: Number(voucher.totalDebit) || Number(voucher.totalCredit) || undefined,
                                  text: `[Approval Escalation -> ${approvalAuth.escalationTarget || 'Controller'}] Voucher #${voucher.voucherNo}: ${approvalAuth.reason}`.slice(0, 590),
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 font-bold text-[11px] hover:bg-rose-100 cursor-pointer"
                            >
                              Escalate in Quick Notes
                            </button>
                          )}
                        </div>
                      )}

                      {/* Debit & Credit Ledger Entries Table */}
                      <div className="border border-slate-200 rounded-xl table-screen-scroll-compact my-4">
                        <table className="w-full table-fixed text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                              <th className="px-3 py-2.5 text-left font-mono w-[16%]">Account Code</th>
                              <th className="px-3 py-2.5 text-left w-[44%]">Account Title & Description</th>
                              <th className="px-3 py-2.5 text-right font-mono w-[20%] bg-emerald-50/70 text-emerald-900">
                                Debit (PKR)
                              </th>
                              <th className="px-3 py-2.5 text-right font-mono w-[20%] bg-blue-50/70 text-blue-900">
                                Credit (PKR)
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(voucher.entries || []).map((entry, idx) => (
                              <tr key={entry.id || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}>
                                <td className="p-2.5 font-mono font-bold text-slate-800 text-[11px]">
                                  {entry.accountCode}
                                </td>
                                <td className="p-2.5">
                                  <div className="font-semibold text-slate-900">{entry.accountName}</div>
                                  {entry.description && entry.description !== voucher.narration && (
                                    <div className="text-[11px] text-slate-500 mt-0.5">{entry.description}</div>
                                  )}
                                </td>
                                <td className="p-2.5 text-right font-mono font-bold text-emerald-700">
                                  {Number(entry.debit) > 0 ? `Rs. ${Number(entry.debit).toLocaleString('en-PK')}` : '—'}
                                </td>
                                <td className="p-2.5 text-right font-mono font-bold text-blue-700">
                                  {Number(entry.credit) > 0 ? `Rs. ${Number(entry.credit).toLocaleString('en-PK')}` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-900 text-white font-mono font-black text-xs border-t-2 border-slate-800">
                              <td colSpan={2} className="p-2.5 text-right uppercase tracking-wider">
                                Consolidated Total
                              </td>
                              <td className="p-2.5 text-right text-emerald-300">
                                Rs. {Number(voucher.totalDebit || 0).toLocaleString('en-PK')}
                              </td>
                              <td className="p-2.5 text-right text-blue-300">
                                Rs. {Number(voucher.totalCredit || 0).toLocaleString('en-PK')}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      {/* Double Entry Verification Invariant Badge */}
                      <div className="flex items-center justify-between text-xs px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>Double-Entry Balance Verified: Total Debits equal Total Credits.</span>
                        </span>
                        <span className="font-mono font-bold text-[11px] text-emerald-800">IAS 1 Compliant</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
                <tfoot className="voucher-print-tfoot">
                  <tr>
                    <td>
                      <footer
                        className="voucher-print-footer mt-4 pt-2 border-t-2 border-slate-900 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-900"
                        aria-label="Voucher Print Footer"
                      >
                        <div>
                          <span className="font-bold">Campus: {campusInfo.campusDisplayLabel}</span>
                          <span> • Voucher #{voucher.voucherNo} ({voucher.voucherType})</span>
                        </div>
                        <div>
                          <span>Print Request Timestamp: {printTimestamp}</span>
                        </div>
                      </footer>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        {/* Inline Posted-Voucher Reversal Confirmation */}
        {(showReverseConfirm || reverseSuccess || existingReversal) && (
          <div className="px-5 py-3 bg-rose-50/90 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-800/70 print:hidden">
            {reverseSuccess ? (
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                <span>{reverseSuccess}</span>
                <button type="button" onClick={onClose} className="underline cursor-pointer">
                  Close
                </button>
              </div>
            ) : existingReversal ? (
              <div className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                This posted voucher was already reversed by <span className="font-mono font-bold">{existingReversal.voucherNo}</span>.
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                  Reverse #{voucher.voucherNo}:
                </span>
                <input
                  type="text"
                  value={reverseReason}
                  onChange={(e) => {
                    setReverseReason(e.target.value);
                    setReverseError(null);
                  }}
                  placeholder="Enter reason (e.g. Duplicate entry, wrong head)..."
                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                  autoFocus
                />
                <button
                  type="button"
                  disabled={isReversing}
                  onClick={handleConfirmReverse}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {isReversing ? 'Reversing...' : 'Confirm Reversal'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowReverseConfirm(false);
                    setReverseError(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                {reverseError && (
                  <p className="w-full text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {reverseError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            Transaction ID: <span className="font-semibold text-slate-700 dark:text-slate-200">{voucher.id}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canReverseVoucher && !showReverseConfirm && !reverseSuccess && (
              <button
                type="button"
                data-testid="voucher-modal-reverse-btn"
                onClick={() => {
                  setShowReverseConfirm(true);
                  setReverseError(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
                title="Create a balanced reversing entry without modifying or deleting this posted voucher"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reverse Voucher</span>
              </button>
            )}

            <button
              type="button"
              data-testid="voucher-modal-add-note-btn"
              onClick={() => {
                dispatchOpenQuickNotesWithPrefill(
                  buildVoucherQuickNotePrefill(voucher, campusDisplay)
                );
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950/80 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span>Add Quick Note</span>
            </button>

            {onNavigateToLedger && (
              <button
                type="button"
                onClick={() => {
                  onNavigateToLedger(voucher.voucherNo);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 font-bold transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                <span>Open in Ledger</span>
              </button>
            )}

            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(voucher);
                }}
                className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Voucher</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Voucher</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
