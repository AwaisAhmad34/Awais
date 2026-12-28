import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  FileJson,
  Receipt,
  Wallet,
  CheckCircle2,
  AlertTriangle,
  X,
  Building2,
  Eye,
  Lock,
  Sparkles,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { useTenantAuth } from '../context/TenantAuthContext';
import { getStoredSchoolClients } from '../services/platformSiteAdminService';
import { isUserReadOnlyRole } from '../services/rolePresets';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import { validateImportFile, validateUploadedTextContentClient } from '../utils/fileUploadGuard';
import {
  buildPettyCashCsv,
  buildPettyCashJson,
  buildPettyCashSampleCsv,
  buildVouchersCsv,
  buildVouchersJson,
  buildVouchersSampleCsv,
  DuplicatePolicy,
  parsePettyCashImport,
  parseVouchersImport,
  triggerFileDownload,
} from '../utils/voucherPettyCashIo';
import {
  runVoucherBatchQueue,
  VoucherBatchProgress,
} from '../utils/voucherBatchQueue';

export type VoucherPettyCashTab = 'vouchers' | 'pettycash';

interface VoucherPettyCashImportExportModalProps {
  isOpen: boolean;
  initialTab?: VoucherPettyCashTab;
  onClose: () => void;
}

export const VoucherPettyCashImportExportModal: React.FC<
  VoucherPettyCashImportExportModalProps
> = ({ isOpen, initialTab = 'vouchers', onClose }) => {
  const {
    isSuperAdmin: accountingIsSuperAdmin,
    currentUser,
    campuses,
    currentCampusId,
    orgSettings,
    accountHeads,
    transactions,
    pettyCashTransactions,
    addTransaction,
    addTransactionsBatch,
    addPettyCashTransaction,
    addPettyCashTransactionsBatch,
    logActivity,
  } = useAccounting();

  const {
    isSuperAdmin: tenantIsSuperAdmin,
    isClientOwner,
    authorizedCampuses: tenantAuthorizedCampuses,
  } = useTenantAuth();

  const isSuperAdmin = Boolean(accountingIsSuperAdmin || tenantIsSuperAdmin);
  const canAccessAllCampuses = isSuperAdmin || isClientOwner;
  const clients = useMemo(() => getStoredSchoolClients(), [isOpen]);

  const [activeTab, setActiveTab] = useState<VoucherPettyCashTab>(initialTab);
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('skip');
  const [rawInput, setRawInput] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [queueProgress, setQueueProgress] = useState<VoucherBatchProgress | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const isReadOnly = isUserReadOnlyRole(currentUser);

  // Authorized campuses respecting Level 1, Level 2 org owner, and branch-locked roles
  const authorizedCampuses = useMemo(() => {
    if (isSuperAdmin) return campuses;
    if (tenantAuthorizedCampuses.length > 0) return tenantAuthorizedCampuses;
    if (canAccessAllCampuses) {
      return campuses.filter(
        (c) =>
          !currentUser?.clientId ||
          !c.clientId ||
          c.clientId === currentUser.clientId
      );
    }
    const assignedId = currentUser?.campusId || (currentCampusId !== 'all' ? currentCampusId : '');
    const assigned = campuses.filter((c) => c.id === assignedId);
    return assigned.length > 0 ? assigned : campuses.slice(0, 1);
  }, [campuses, tenantAuthorizedCampuses, isSuperAdmin, canAccessAllCampuses, currentUser, currentCampusId]);

  const authorizedCampusIds = useMemo(
    () => authorizedCampuses.map((c) => c.id),
    [authorizedCampuses]
  );

  const defaultSingleCampusId = useMemo(() => {
    if (currentCampusId !== 'all' && authorizedCampusIds.includes(currentCampusId)) {
      return currentCampusId;
    }
    return authorizedCampuses[0]?.id || campuses[0]?.id || 'campus-khiali';
  }, [currentCampusId, authorizedCampusIds, authorizedCampuses, campuses]);

  const [selectedScopeCampusId, setSelectedScopeCampusId] = useState<string>(
    canAccessAllCampuses ? currentCampusId : defaultSingleCampusId
  );

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setRawInput('');
      setStatusBanner(null);
      setSelectedScopeCampusId(
        canAccessAllCampuses ? currentCampusId : defaultSingleCampusId
      );
    }
  }, [isOpen, initialTab, canAccessAllCampuses, currentCampusId, defaultSingleCampusId]);

  const effectiveTargetCampusId =
    selectedScopeCampusId === 'all' ? defaultSingleCampusId : selectedScopeCampusId;

  const scopedVouchers = useMemo(() => {
    const allowedSet = new Set(authorizedCampusIds);
    return transactions.filter((tx) => {
      if (!isSuperAdmin && !allowedSet.has(tx.campusId)) return false;
      if (selectedScopeCampusId === 'all') return true;
      return tx.campusId === selectedScopeCampusId;
    });
  }, [transactions, authorizedCampusIds, isSuperAdmin, selectedScopeCampusId]);

  const scopedPettyCash = useMemo(() => {
    const allowedSet = new Set(authorizedCampusIds);
    return pettyCashTransactions.filter((pc) => {
      if (!isSuperAdmin && !allowedSet.has(pc.campusId)) return false;
      if (selectedScopeCampusId === 'all') return true;
      return pc.campusId === selectedScopeCampusId;
    });
  }, [pettyCashTransactions, authorizedCampusIds, isSuperAdmin, selectedScopeCampusId]);

  const activeCampusObj = useMemo(
    () =>
      authorizedCampuses.find((c) => c.id === effectiveTargetCampusId) ||
      authorizedCampuses[0],
    [authorizedCampuses, effectiveTargetCampusId]
  );

  const scopeLabel =
    selectedScopeCampusId === 'all'
      ? isSuperAdmin
        ? 'All Registered Campuses (Consolidated)'
        : 'All Own Organization Campuses'
      : `${activeCampusObj?.code || ''} — ${activeCampusObj?.name || effectiveTargetCampusId}`;

  const brand = useMemo(
    () =>
      resolveOrganizationBrand({
        currentUser,
        campus: activeCampusObj,
        campuses: authorizedCampuses,
        currentCampusId: selectedScopeCampusId,
        orgSettings,
        clients,
      }),
    [currentUser, activeCampusObj, authorizedCampuses, selectedScopeCampusId, orgSettings, clients]
  );

  const previewResult = useMemo(() => {
    if (!rawInput.trim()) return null;
    const opts = {
      accountHeads,
      campuses,
      allowedCampusIds: authorizedCampusIds,
      defaultCampusId: effectiveTargetCampusId,
      duplicatePolicy,
      existingVouchers: transactions,
      existingPettyCash: pettyCashTransactions,
      createdByName: currentUser?.name || currentUser?.username || 'Authorized User',
      isSuperAdmin,
    };
    return activeTab === 'vouchers'
      ? { kind: 'vouchers' as const, data: parseVouchersImport(rawInput, opts) }
      : { kind: 'pettycash' as const, data: parsePettyCashImport(rawInput, opts) };
  }, [
    rawInput,
    activeTab,
    accountHeads,
    campuses,
    authorizedCampusIds,
    effectiveTargetCampusId,
    duplicatePolicy,
    transactions,
    pettyCashTransactions,
    currentUser,
    isSuperAdmin,
  ]);

  if (!isOpen) return null;

  const dateTag = new Date().toISOString().slice(0, 10);
  const campusTag =
    selectedScopeCampusId === 'all'
      ? 'Consolidated'
      : activeCampusObj?.code || selectedScopeCampusId;

  const handleExportVouchersCsv = () => {
    if (scopedVouchers.length === 0) {
      setStatusBanner({
        type: 'info',
        message: 'No vouchers found in the selected campus scope to export.',
      });
      return;
    }
    const csv = buildVouchersCsv(scopedVouchers, campuses);
    triggerFileDownload(
      `Accord_Vouchers_${campusTag}_${dateTag}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    logActivity?.(
      'VOUCHERS_EXPORT_CSV',
      'Transaction',
      `vouchers-csv-${Date.now()}`,
      `Exported ${scopedVouchers.length} vouchers (${scopeLabel}) to CSV.`
    );
    setStatusBanner({
      type: 'success',
      message: `Exported ${scopedVouchers.length} voucher(s) for ${scopeLabel} as CSV.`,
    });
  };

  const handleExportVouchersJson = () => {
    if (scopedVouchers.length === 0) {
      setStatusBanner({
        type: 'info',
        message: 'No vouchers found in the selected campus scope to export.',
      });
      return;
    }
    const json = buildVouchersJson(scopedVouchers, {
      organizationName: brand.name,
      campusScopeLabel: scopeLabel,
      exportedBy: currentUser?.name || currentUser?.username,
    });
    triggerFileDownload(
      `Accord_Vouchers_${campusTag}_${dateTag}.json`,
      json,
      'application/json;charset=utf-8;'
    );
    logActivity?.(
      'VOUCHERS_EXPORT_JSON',
      'Transaction',
      `vouchers-json-${Date.now()}`,
      `Exported ${scopedVouchers.length} vouchers (${scopeLabel}) to JSON.`
    );
    setStatusBanner({
      type: 'success',
      message: `Exported ${scopedVouchers.length} voucher(s) for ${scopeLabel} as JSON.`,
    });
  };

  const handleExportPettyCashCsv = () => {
    if (scopedPettyCash.length === 0) {
      setStatusBanner({
        type: 'info',
        message: 'No petty cash entries found in the selected campus scope to export.',
      });
      return;
    }
    const csv = buildPettyCashCsv(scopedPettyCash, campuses);
    triggerFileDownload(
      `Accord_Petty_Cash_${campusTag}_${dateTag}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    logActivity?.(
      'PETTY_CASH_EXPORT_CSV',
      'PettyCash',
      `pettycash-csv-${Date.now()}`,
      `Exported ${scopedPettyCash.length} petty cash entries (${scopeLabel}) to CSV.`
    );
    setStatusBanner({
      type: 'success',
      message: `Exported ${scopedPettyCash.length} petty cash slip(s) for ${scopeLabel} as CSV.`,
    });
  };

  const handleExportPettyCashJson = () => {
    if (scopedPettyCash.length === 0) {
      setStatusBanner({
        type: 'info',
        message: 'No petty cash entries found in the selected campus scope to export.',
      });
      return;
    }
    const json = buildPettyCashJson(scopedPettyCash, {
      organizationName: brand.name,
      campusScopeLabel: scopeLabel,
      exportedBy: currentUser?.name || currentUser?.username,
    });
    triggerFileDownload(
      `Accord_Petty_Cash_${campusTag}_${dateTag}.json`,
      json,
      'application/json;charset=utf-8;'
    );
    logActivity?.(
      'PETTY_CASH_EXPORT_JSON',
      'PettyCash',
      `pettycash-json-${Date.now()}`,
      `Exported ${scopedPettyCash.length} petty cash entries (${scopeLabel}) to JSON.`
    );
    setStatusBanner({
      type: 'success',
      message: `Exported ${scopedPettyCash.length} petty cash slip(s) for ${scopeLabel} as JSON.`,
    });
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileCheck = validateImportFile(file, {
      allowedExtensions: ['.csv', '.json'],
      maxBytes: 5 * 1024 * 1024,
    });
    if (!fileCheck.valid) {
      setStatusBanner({ type: 'error', message: fileCheck.error || 'Unsupported import file.' });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      const contentCheck = validateUploadedTextContentClient(file.name, content);
      if (!contentCheck.valid) {
        setStatusBanner({ type: 'error', message: contentCheck.error || 'Invalid file content.' });
        return;
      }
      setRawInput(content);
      setStatusBanner({
        type: 'info',
        message: `Loaded "${file.name}" for review. Check the preview below and click Confirm Import.`,
      });
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCommitImport = async () => {
    if (isReadOnly) {
      setStatusBanner({
        type: 'error',
        message: 'Read-Only account cannot import financial records.',
      });
      return;
    }
    if (!previewResult) return;
    setIsImporting(true);
    setQueueProgress(null);
    try {
      if (previewResult.kind === 'vouchers') {
        const { validItems, skippedCount: parseSkipped, errors } = previewResult.data;
        if (errors.length > 0) {
          setStatusBanner({ type: 'error', message: errors[0] });
          return;
        }
        if (validItems.length === 0) {
          setStatusBanner({
            type: 'error',
            message: 'No valid vouchers ready to import. Review skipped rows above.',
          });
          return;
        }

        const summary = await runVoucherBatchQueue(
          {
            items: validItems,
            chunkSize: 40,
            yieldDelayMs: 12,
            duplicatePolicy,
            commitBatch:
              typeof addTransactionsBatch === 'function'
                ? (chunk, opts) => addTransactionsBatch(chunk, opts)
                : undefined,
            commitSingleFallback: (item) => addTransaction(item),
          },
          (progress) => setQueueProgress(progress)
        );

        const totalSkipped = parseSkipped + summary.skippedCount;
        if (summary.importedCount === 0 && summary.errors.length > 0) {
          setStatusBanner({
            type: 'error',
            message: `Import aborted: ${summary.errors[0]}`,
          });
          return;
        }

        logActivity?.(
          'VOUCHERS_BULK_IMPORT',
          'Transaction',
          `voucher-imp-${Date.now()}`,
          `Imported ${summary.importedCount} vouchers in ${summary.totalChunks} chunk(s) into ${scopeLabel}${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}.`
        );
        setStatusBanner({
          type: 'success',
          message: `Imported ${summary.importedCount} voucher(s) across ${summary.totalChunks} chunk(s).${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}`,
        });
        setRawInput('');
      } else {
        const { validItems, skippedCount: parseSkipped, errors } = previewResult.data;
        if (errors.length > 0) {
          setStatusBanner({ type: 'error', message: errors[0] });
          return;
        }
        if (validItems.length === 0) {
          setStatusBanner({
            type: 'error',
            message: 'No valid petty cash entries ready to import. Review skipped rows above.',
          });
          return;
        }

        let importedCount = 0;
        let runtimeSkipped = 0;

        if (typeof addPettyCashTransactionsBatch === 'function') {
          const batchRes = addPettyCashTransactionsBatch(validItems, { duplicatePolicy });
          importedCount = batchRes.importedCount;
          runtimeSkipped = batchRes.skippedCount;
        } else {
          for (const item of validItems) {
            try {
              addPettyCashTransaction(item);
              importedCount++;
            } catch {
              runtimeSkipped++;
            }
          }
        }

        const totalSkipped = parseSkipped + runtimeSkipped;
        logActivity?.(
          'PETTY_CASH_BULK_IMPORT',
          'PettyCash',
          `petty-imp-${Date.now()}`,
          `Imported ${importedCount} petty cash entries into ${scopeLabel}${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}.`
        );
        setStatusBanner({
          type: 'success',
          message: `Imported ${importedCount} petty cash slip(s).${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}`,
        });
        setRawInput('');
      }
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        message: err?.message || 'Unexpected error while importing records. Please check your file data.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vpc-import-export-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 print:hidden animate-in fade-in duration-150"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-[#E8ECF4] dark:border-slate-800 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-slate-900 dark:text-white">
        {/* Header */}
        <div className="bg-gradient-to-r from-violet-50/90 via-white to-sky-50/80 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 px-6 py-4 flex items-center justify-between border-b border-[#E8ECF4] dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl aurora-sidebar-active text-white flex items-center justify-center shadow-xs shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="vpc-import-export-title"
                className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white"
              >
                Voucher &amp; Petty Cash Import / Export Hub
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Export clean Excel CSV / JSON backups or batch import vouchers and petty cash slips with live validation
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Import Export Hub"
            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab & Campus Scope Bar */}
        <div className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-[#E8ECF4] dark:border-slate-800 px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('vouchers');
                setRawInput('');
                setStatusBanner(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'vouchers'
                  ? 'aurora-sidebar-active text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>Vouchers ({scopedVouchers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('pettycash');
                setRawInput('');
                setStatusBanner(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'pettycash'
                  ? 'aurora-sidebar-active text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wallet className="w-4 h-4" />
              <span>Petty Cash ({scopedPettyCash.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="font-semibold text-slate-600 dark:text-slate-300">Scope:</span>
            {canAccessAllCampuses ? (
              <select
                value={selectedScopeCampusId}
                onChange={(e) => setSelectedScopeCampusId(e.target.value)}
                aria-label="Select campus scope for import and export"
                className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer outline-none focus:border-indigo-500"
              >
                <option value="all">
                  {isSuperAdmin
                    ? 'Consolidated — All Campuses'
                    : 'Consolidated — All Own Campuses'}
                </option>
                {authorizedCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 font-bold text-slate-800 dark:text-slate-100">
                {scopeLabel}
              </span>
            )}
          </div>
        </div>

        {/* Status Toast */}
        {statusBanner && (
          <div
            role="status"
            className={`mx-6 mt-4 p-3 rounded-xl border text-xs font-bold flex items-center gap-2.5 shrink-0 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : statusBanner.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200'
            }`}
          >
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="flex-1">{statusBanner.message}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,text/csv,application/json"
          onChange={handleFilePicked}
          className="hidden"
        />

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Section 1: Export Card */}
          <div className="aurora-card bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {activeTab === 'vouchers'
                      ? 'Export General Ledger Vouchers'
                      : 'Export Petty Cash Register'}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Active selection:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">{scopeLabel}</strong> •{' '}
                  <span className="font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300">
                    {activeTab === 'vouchers'
                      ? `${scopedVouchers.length} vouchers`
                      : `${scopedPettyCash.length} slips`}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={
                    activeTab === 'vouchers'
                      ? handleExportVouchersCsv
                      : handleExportPettyCashCsv
                  }
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Export CSV (Excel)</span>
                </button>

                <button
                  type="button"
                  onClick={
                    activeTab === 'vouchers'
                      ? handleExportVouchersJson
                      : handleExportPettyCashJson
                  }
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Export JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      activeTab === 'vouchers'
                        ? 'Accord_Sample_Vouchers_Template.csv'
                        : 'Accord_Sample_Petty_Cash_Template.csv',
                      activeTab === 'vouchers'
                        ? buildVouchersSampleCsv(effectiveTargetCampusId)
                        : buildPettyCashSampleCsv(effectiveTargetCampusId)
                    )
                  }
                  className="px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Sample CSV</span>
                </button>
              </div>
            </div>
          </div>

          {/* Section 2: Import Card */}
          {isReadOnly ? (
            <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <div className="font-bold">Read-Only Clearance Active</div>
                <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                  You can export CSV/JSON reports for audit purposes, while batch imports are restricted to authorized campus accountants and administrators.
                </p>
              </div>
            </div>
          ) : (
            <div className="aurora-card bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>
                      {activeTab === 'vouchers'
                        ? 'Batch Import Vouchers (.CSV or .JSON)'
                        : 'Batch Import Petty Cash Slips (.CSV or .JSON)'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeTab === 'vouchers' ? (
                      <>
                        Columns:{' '}
                        <code className="font-mono text-indigo-700 dark:text-indigo-300">
                          voucherNo,voucherType,campusId,date,debitAccountCode,creditAccountCode,amount,narration,chequeNo,status
                        </code>
                      </>
                    ) : (
                      <>
                        Columns:{' '}
                        <code className="font-mono text-indigo-700 dark:text-indigo-300">
                          voucherNo,campusId,date,type,payee,category,accountCode,amount,narration,receiptNo
                        </code>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload .CSV / .JSON File</span>
                  </button>
                </div>
              </div>

              {/* Duplicate Policy & Sample Helper */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    If Voucher/Slip # already exists:
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                    <input
                      type="radio"
                      name="vpc-dup-policy"
                      checked={duplicatePolicy === 'skip'}
                      onChange={() => setDuplicatePolicy('skip')}
                      className="accent-indigo-600"
                    />
                    <span>Skip duplicate (Safe)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                    <input
                      type="radio"
                      name="vpc-dup-policy"
                      checked={duplicatePolicy === 'auto_renumber'}
                      onChange={() => setDuplicatePolicy('auto_renumber')}
                      className="accent-indigo-600"
                    />
                    <span>Auto-assign suffix</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setRawInput(
                      activeTab === 'vouchers'
                        ? buildVouchersSampleCsv(effectiveTargetCampusId)
                        : buildPettyCashSampleCsv(effectiveTargetCampusId)
                    )
                  }
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Load Sample CSV Rows</span>
                </button>
              </div>

              {/* Paste / Inspect Textarea */}
              <div>
                <textarea
                  rows={5}
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder={
                    activeTab === 'vouchers'
                      ? `Paste CSV rows or JSON array here, or upload a file above...\nExample: CPV-IMP-001,CPV,${effectiveTargetCampusId},${dateTag},500-3-01,100-4-01,4500,Office stationery expense,CASH-101,Approved`
                      : `Paste CSV rows or JSON array here, or upload a file above...\nExample: PCV-IMP-001,${effectiveTargetCampusId},${dateTag},Disbursement,Book Depot,Stationery,500-3-01,2500,Markers and paper reams,BILL-101`
                  }
                  className="w-full p-3 bg-[#F8FAFC] dark:bg-slate-950 focus:bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl font-mono text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                />
              </div>

              {/* Live Validation Preview */}
              {previewResult && (
                <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 p-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Validation Preview</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold">
                        {previewResult.data.validItems.length} Ready
                      </span>
                      {previewResult.data.skippedCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-bold">
                          {previewResult.data.skippedCount} Skipped
                        </span>
                      )}
                    </div>
                  </div>

                  {previewResult.data.errors.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 font-medium">
                      {previewResult.data.errors.join(' ')}
                    </div>
                  )}

                  {previewResult.data.validItems.length > 0 && (
                    <div className="table-screen-scroll-compact rounded-lg border border-[#E8ECF4] dark:border-slate-800 bg-white dark:bg-slate-900">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-[#E8ECF4] dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase font-bold">
                          <tr>
                            <th className="py-1.5 px-2.5">Voucher / Slip #</th>
                            <th className="py-1.5 px-2.5">Date</th>
                            <th className="py-1.5 px-2.5">
                              {previewResult.kind === 'vouchers' ? 'Type' : 'Payee / Category'}
                            </th>
                            <th className="py-1.5 px-2.5 text-right">Amount (PKR)</th>
                            <th className="py-1.5 px-2.5">Narration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
                          {previewResult.kind === 'vouchers'
                            ? previewResult.data.validItems.slice(0, 5).map((v, i) => (
                                <tr key={i}>
                                  <td className="py-1.5 px-2.5 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                    {v.voucherNo}
                                  </td>
                                  <td className="py-1.5 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                                    {v.date}
                                  </td>
                                  <td className="py-1.5 px-2.5 font-bold text-slate-800 dark:text-slate-100">
                                    {v.voucherType}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                    {v.totalDebit.toLocaleString('en-PK')}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 truncate max-w-[220px]">
                                    {v.narration}
                                  </td>
                                </tr>
                              ))
                            : previewResult.data.validItems.slice(0, 5).map((pc, i) => (
                                <tr key={i}>
                                  <td className="py-1.5 px-2.5 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                    {pc.voucherNo}
                                  </td>
                                  <td className="py-1.5 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                                    {pc.date}
                                  </td>
                                  <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100">
                                    {pc.payee} · {pc.category}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                    {pc.amount.toLocaleString('en-PK')}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 truncate max-w-[220px]">
                                    {pc.narration}
                                  </td>
                                </tr>
                              ))}
                        </tbody>
                      </table>
                      {previewResult.data.validItems.length > 5 && (
                        <div className="px-2.5 py-1 text-[10px] text-slate-500 dark:text-slate-400 bg-[#F8FAFC] dark:bg-slate-950 border-t border-[#E8ECF4] dark:border-slate-800">
                          +{previewResult.data.validItems.length - 5} more valid rows ready to import
                        </div>
                      )}
                    </div>
                  )}

                  {previewResult.data.skippedReasons.length > 0 && (
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg p-2 space-y-0.5 max-h-24 overflow-y-auto">
                      {previewResult.data.skippedReasons.slice(0, 5).map((msg, idx) => (
                        <div key={idx}>• {msg}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Chunked Queue Live Progress */}
              {isImporting && queueProgress && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between font-bold text-indigo-950 dark:text-indigo-200">
                    <span>
                      Processing Chunk {queueProgress.chunkIndex} of {queueProgress.totalChunks}
                    </span>
                    <span className="font-mono tabular-nums">
                      {queueProgress.processedCount} / {queueProgress.totalCount} ({queueProgress.percent}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-150"
                      style={{ width: `${queueProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-1">
                {rawInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawInput('');
                      setStatusBanner(null);
                      setQueueProgress(null);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Clear Input
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCommitImport}
                  disabled={
                    isImporting ||
                    !previewResult ||
                    previewResult.data.validItems.length === 0 ||
                    previewResult.data.errors.length > 0
                  }
                  className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isImporting
                      ? queueProgress
                        ? `Queueing Chunk ${queueProgress.chunkIndex}/${queueProgress.totalChunks}...`
                        : 'Importing...'
                      : previewResult && previewResult.data.validItems.length > 0
                      ? `Confirm Import (${previewResult.data.validItems.length})`
                      : `Import ${activeTab === 'vouchers' ? 'Vouchers' : 'Petty Cash'}`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-[#F8FAFC] dark:bg-slate-950 border-t border-[#E8ECF4] dark:border-slate-800 px-6 py-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <span>
            Imported records are validated and saved immediately to your workspace ledger.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
