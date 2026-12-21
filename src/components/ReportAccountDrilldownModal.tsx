import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  Search,
  StickyNote,
  X,
} from 'lucide-react';
import type { Campus, Transaction } from '../core/aplusEngine';
import { formatAccountingInteger } from '../utils/accountingFormat';
import {
  buildVoucherQuickNotePrefill,
  dispatchOpenQuickNotesWithPrefill,
} from '../utils/accountantQuickNotes';
import { VoucherDetailModal } from './VoucherDetailModal';

export interface DrilldownAccountRow {
  head: {
    id: string;
    code: string;
    name: string;
    category: string;
  };
  openDr: number;
  openCr: number;
  periodDr: number;
  periodCr: number;
  closingDr: number;
  closingCr: number;
}

interface ReportAccountDrilldownModalProps {
  accountRow: DrilldownAccountRow | null;
  scopedVouchers: Transaction[];
  campuses: Campus[];
  dateFrom?: string;
  dateTo?: string;
  activeCampusId?: string;
  isOpen: boolean;
  onClose: () => void;
}

export const ReportAccountDrilldownModal: React.FC<ReportAccountDrilldownModalProps> = ({
  accountRow,
  scopedVouchers,
  campuses,
  dateFrom,
  dateTo,
  activeCampusId,
  isOpen,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [inspectVoucher, setInspectVoucher] = useState<Transaction | null>(null);

  const matchingLines = useMemo(() => {
    if (!accountRow) return [];
    const { head } = accountRow;
    const rows: Array<{
      tx: Transaction;
      debit: number;
      credit: number;
      campusCode: string;
    }> = [];

    for (const tx of scopedVouchers || []) {
      if (!tx) continue;
      let dr = 0;
      let cr = 0;
      let matched = false;
      for (const ent of tx.entries || []) {
        if (ent.accountId === head.id || ent.accountCode === head.code) {
          matched = true;
          dr += Number(ent.debit) || 0;
          cr += Number(ent.credit) || 0;
        }
      }
      if (matched) {
        const campus = campuses.find((c) => c.id === tx.campusId);
        rows.push({
          tx,
          debit: dr,
          credit: cr,
          campusCode: campus?.code || tx.campusId || '—',
        });
      }
    }

    rows.sort((a, b) => String(b.tx.date || '').localeCompare(String(a.tx.date || '')));
    return rows;
  }, [accountRow, scopedVouchers, campuses]);

  const filteredLines = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return matchingLines;
    return matchingLines.filter(({ tx, campusCode }) => {
      const hay = `${tx.voucherNo} ${tx.voucherType} ${tx.narration || ''} ${tx.chequeNo || ''} ${campusCode} ${tx.date}`.toLowerCase();
      return hay.includes(q);
    });
  }, [matchingLines, query]);

  if (!isOpen || !accountRow) return null;

  const { head } = accountRow;
  const closingLabel =
    accountRow.closingDr > 0
      ? `PKR ${formatAccountingInteger(accountRow.closingDr)} Dr`
      : accountRow.closingCr > 0
      ? `PKR ${formatAccountingInteger(accountRow.closingCr)} Cr`
      : 'PKR 0';

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-account-drilldown-title"
        data-testid="report-account-drilldown-modal"
        className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-6 bg-slate-900/55 backdrop-blur-xs"
      >
        <div className="w-full max-w-4xl max-h-[88vh] bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[#E8ECF4] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono text-indigo-700 dark:text-indigo-300 font-bold">
                  <span>{head.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{head.category}</span>
                  {(dateFrom || dateTo) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {dateFrom || 'Start'} to {dateTo || 'Latest'}
                      </span>
                    </>
                  )}
                </div>
                <h2
                  id="report-account-drilldown-title"
                  className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate"
                >
                  {head.name} — Underlying Voucher Ledger
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  dispatchOpenQuickNotesWithPrefill({
                    campusId: activeCampusId || 'all',
                    category: 'audit_followup',
                    priority: 'medium',
                    amount: Math.max(accountRow.closingDr, accountRow.closingCr) || undefined,
                    text: `[GL Review ${head.code} - ${head.name}] Closing balance: ${closingLabel} across ${matchingLines.length} voucher(s).`,
                  })
                }
                className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>Add Audit Note</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drill-down modal"
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Summary KPIs */}
          <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/50 border-b border-[#E8ECF4] dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Opening Balance
              </div>
              <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {accountRow.openDr > 0
                  ? `PKR ${formatAccountingInteger(accountRow.openDr)} Dr`
                  : accountRow.openCr > 0
                  ? `PKR ${formatAccountingInteger(accountRow.openCr)} Cr`
                  : 'PKR 0'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Period Debit
              </div>
              <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                PKR {formatAccountingInteger(accountRow.periodDr)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Period Credit
              </div>
              <div className="font-mono font-bold text-blue-700 dark:text-blue-400 mt-0.5 tabular-nums">
                PKR {formatAccountingInteger(accountRow.periodCr)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Net Closing
              </div>
              <div className="font-mono font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {closingLabel}
              </div>
            </div>
          </div>

          {/* Search */}
          <div className="px-5 py-3 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter vouchers by #, narration, date, or cheque ref..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {filteredLines.length} voucher(s)
            </span>
          </div>

          {/* Voucher Lines Table */}
          <div className="flex-1 overflow-y-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800 border-b border-[#E8ECF4] dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-3">Voucher #</th>
                  <th className="py-2.5 px-3">Campus</th>
                  <th className="py-2.5 px-3">Particulars / Narration</th>
                  <th className="py-2.5 px-3 text-right">Account Dr</th>
                  <th className="py-2.5 px-3 text-right">Account Cr</th>
                  <th className="py-2.5 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
                {filteredLines.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      No posted vouchers match this account head in the selected date window.
                    </td>
                  </tr>
                ) : (
                  filteredLines.map(({ tx, debit, credit, campusCode }) => (
                    <tr
                      key={tx.id}
                      onClick={() => setInspectVoucher(tx)}
                      className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {tx.date}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                        {tx.voucherNo} ({tx.voucherType})
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-300">
                        {campusCode}
                      </td>
                      <td className="py-2.5 px-3 max-w-xs truncate text-slate-700 dark:text-slate-200">
                        {tx.narration || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {debit > 0 ? formatAccountingInteger(debit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
                        {credit > 0 ? formatAccountingInteger(credit) : '—'}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              dispatchOpenQuickNotesWithPrefill(
                                buildVoucherQuickNotePrefill(tx, campusCode)
                              )
                            }
                            title="Add Quick Note for this voucher"
                            className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 cursor-pointer"
                          >
                            <StickyNote className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspectVoucher(tx)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>View</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <VoucherDetailModal
        voucher={inspectVoucher}
        campuses={campuses}
        isOpen={Boolean(inspectVoucher)}
        onClose={() => setInspectVoucher(null)}
      />
    </>
  );
};

export default ReportAccountDrilldownModal;
