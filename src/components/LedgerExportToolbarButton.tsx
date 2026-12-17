import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
} from 'lucide-react';
import type {
  Campus,
  PettyCashTransaction,
  Transaction,
} from '../core/aplusEngine';
import {
  exportLedgerAuditCsv,
  exportLedgerAuditXlsx,
  exportLedgerLineItemsCsv,
  exportPettyCashAuditCsv,
  exportPettyCashAuditXlsx,
  type AuditExportResult,
} from '../utils/ledgerAuditExport';

export interface LedgerExportToolbarButtonProps {
  variant?: 'ledger' | 'petty_cash';
  transactions?: Transaction[];
  selectedTransactions?: Transaction[];
  pettyCashItems?: PettyCashTransaction[];
  campuses: Campus[];
  organizationName?: string;
  campusScopeLabel?: string;
  statusFilterLabel?: string;
  voucherTypeFilterLabel?: string;
  dateRangeLabel?: string;
  searchQuery?: string;
  categoryFilterLabel?: string;
  floatLimit?: number;
  currentBalance?: number;
  exportedBy?: string;
  reportTitle?: string;
  filePrefix?: string;
  compact?: boolean;
  onExported?: (format: 'csv' | 'line_csv' | 'xlsx', result: AuditExportResult) => void;
  className?: string;
}

export const LedgerExportToolbarButton: React.FC<LedgerExportToolbarButtonProps> = ({
  variant = 'ledger',
  transactions = [],
  selectedTransactions = [],
  pettyCashItems = [],
  campuses = [],
  organizationName,
  campusScopeLabel,
  statusFilterLabel,
  voucherTypeFilterLabel,
  dateRangeLabel,
  searchQuery,
  categoryFilterLabel,
  floatLimit,
  currentBalance,
  exportedBy,
  reportTitle,
  filePrefix,
  compact = false,
  onExported,
  className = '',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [lastExportLabel, setLastExportLabel] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const activeCount =
    variant === 'petty_cash' ? pettyCashItems.length : transactions.length;
  const selectedCount = variant === 'ledger' ? selectedTransactions.length : 0;
  const isDisabled = activeCount === 0 && selectedCount === 0;

  const flashResult = (label: string) => {
    setLastExportLabel(label);
    setTimeout(() => {
      setLastExportLabel((prev) => (prev === label ? null : prev));
    }, 2800);
  };

  const runLedgerExport = (
    format: 'csv' | 'line_csv' | 'xlsx',
    useSelected = false
  ) => {
    const targetRows =
      useSelected && selectedTransactions.length > 0
        ? selectedTransactions
        : transactions;
    const ctx = {
      transactions: targetRows,
      campuses,
      organizationName,
      campusScopeLabel,
      statusFilterLabel,
      voucherTypeFilterLabel,
      dateRangeLabel,
      searchQuery,
      exportedBy,
      reportTitle,
      filePrefix,
      selectionModeLabel:
        useSelected && selectedTransactions.length > 0
          ? `Selected Vouchers (${selectedTransactions.length})`
          : `Filtered Ledger (${transactions.length})`,
    };

    const result =
      format === 'xlsx'
        ? exportLedgerAuditXlsx(ctx)
        : format === 'line_csv'
        ? exportLedgerLineItemsCsv(ctx)
        : exportLedgerAuditCsv(ctx);

    setMenuOpen(false);
    flashResult(
      format === 'xlsx'
        ? `Excel (${result.rowCount})`
        : format === 'line_csv'
        ? `Lines (${result.lineItemCount})`
        : `CSV (${result.rowCount})`
    );
    onExported?.(format, result);
  };

  const runPettyCashExport = (format: 'csv' | 'xlsx') => {
    const ctx = {
      items: pettyCashItems,
      campuses,
      organizationName,
      campusScopeLabel,
      categoryFilterLabel,
      searchQuery,
      exportedBy,
      floatLimit,
      currentBalance,
      filePrefix: filePrefix || 'Petty_Cash_Register',
    };
    const result =
      format === 'xlsx'
        ? exportPettyCashAuditXlsx(ctx)
        : exportPettyCashAuditCsv(ctx);
    setMenuOpen(false);
    flashResult(
      format === 'xlsx' ? `Excel (${result.rowCount})` : `CSV (${result.rowCount})`
    );
    onExported?.(format, result);
  };

  const handleDirectCsv = () => {
    if (isDisabled) return;
    if (variant === 'petty_cash') runPettyCashExport('csv');
    else runLedgerExport('csv', false);
  };

  const handleDirectXlsx = () => {
    if (isDisabled) return;
    if (variant === 'petty_cash') runPettyCashExport('xlsx');
    else runLedgerExport('xlsx', false);
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center print:hidden ${className}`}
    >
      <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs overflow-hidden divide-x divide-slate-200 dark:divide-slate-700">
        {/* Direct CSV Export */}
        <button
          type="button"
          data-testid="ledger-export-csv-btn"
          disabled={isDisabled}
          onClick={handleDirectCsv}
          title={`Export ${activeCount} filtered record(s) to UTF-8 CSV for offline audit`}
          aria-label="Export filtered rows to CSV"
          className={`inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>CSV</span>
        </button>

        {/* Direct Excel (.xlsx) Multi-Sheet Audit Workbook Export */}
        <button
          type="button"
          data-testid="ledger-export-xlsx-btn"
          disabled={isDisabled}
          onClick={handleDirectXlsx}
          title={
            variant === 'petty_cash'
              ? `Export ${activeCount} petty cash slip(s) to formatted Excel (.xlsx) workbook`
              : `Export ${activeCount} voucher(s) & line-item audit sheets to formatted Excel (.xlsx) workbook`
          }
          aria-label="Export filtered rows to Excel (.xlsx)"
          className={`inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Excel (.xlsx)</span>
        </button>

        {/* Additional Audit Export Options Menu (Line-Item CSV, Selected Vouchers) */}
        {variant === 'ledger' && (
          <button
            type="button"
            data-testid="ledger-export-menu-btn"
            disabled={isDisabled}
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-label="More offline audit export options"
            title="More offline audit export options (line-item breakdown, selected vouchers)"
            className={`inline-flex items-center justify-center px-1.5 py-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer`}
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}
      </div>

      {/* Transient Confirmation Tag */}
      {lastExportLabel && (
        <span
          role="status"
          className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums animate-in fade-in duration-150"
        >
          <Check className="w-3 h-3" />
          <span>{lastExportLabel}</span>
        </span>
      )}

      {/* Audit Export Dropdown Menu */}
      {menuOpen && variant === 'ledger' && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1.5 z-50 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800"
        >
          <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200">
            <span>Offline Audit Export</span>
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              {activeCount} filtered
            </span>
          </div>

          <div className="p-1.5 space-y-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => runLedgerExport('xlsx', false)}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors flex items-start gap-2.5 cursor-pointer group"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-300">
                  Audit Workbook (.xlsx)
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  3 sheets: Voucher Register, Line-Item Audit & Summary Totals ({activeCount})
                </div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => runLedgerExport('csv', false)}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-start gap-2.5 cursor-pointer"
            >
              <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Voucher Register (.csv)
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  Filtered voucher rows with Dr/Cr accounts, refs & approvals ({activeCount})
                </div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              data-testid="ledger-export-line-csv-btn"
              onClick={() => runLedgerExport('line_csv', false)}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-start gap-2.5 cursor-pointer"
            >
              <Layers className="w-4 h-4 text-violet-600 dark:text-violet-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Detailed Line Items (.csv)
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  Every individual debit/credit journal line for pivot reconciliation
                </div>
              </div>
            </button>
          </div>

          {selectedCount > 0 && (
            <div className="p-1.5 bg-indigo-50/50 dark:bg-indigo-950/30 space-y-1">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 tabular-nums">
                Selected Rows Only ({selectedCount})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  role="menuitem"
                  data-testid="ledger-export-selected-csv-btn"
                  onClick={() => runLedgerExport('csv', true)}
                  className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200 text-center cursor-pointer"
                >
                  Selected CSV
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="ledger-export-selected-xlsx-btn"
                  onClick={() => runLedgerExport('xlsx', true)}
                  className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white text-center cursor-pointer"
                >
                  Selected Excel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
