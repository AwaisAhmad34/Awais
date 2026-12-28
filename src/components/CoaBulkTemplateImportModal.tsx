import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Lock,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { AccountHead, Campus } from '../core/aplusEngine';
import {
  CoaTemplateAccountItem,
  CoaTemplatePreviewRow,
  STANDARDIZED_CAMPUS_COA_TEMPLATES,
  analyzeCoaTemplateImport,
  parseCustomCoaTemplateText,
  sortTemplateItemsParentsFirst,
} from '../utils/coaTemplates';
import { COA_MAIN_CATEGORIES } from '../utils/coaHierarchy';
import { validateImportFile, validateUploadedTextContentClient } from '../utils/fileUploadGuard';

export interface CoaBulkTemplateImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  campuses: Campus[];
  defaultCampusId: string;
  canSelectCampus: boolean;
  accountHeads: AccountHead[];
  addAccountHead: (head: any) => AccountHead | void;
  updateCampusOpeningBalance?: (accountId: string, campusId: string, amount: number) => void;
  logActivity?: (
    action: string,
    entityType: string,
    entityId: string,
    details: string,
    campusId?: string,
    amount?: number,
    metadata?: Record<string, any>
  ) => void;
  onImportComplete: (summary: {
    targetCampusId: string;
    addedCount: number;
    initializedCount: number;
    skippedCount: number;
    templateName: string;
  }) => void;
}

const SAMPLE_CUSTOM_CSV = `Code,Account Title,Category,Group Code,Group Name,Parent Account Code,Opening Balance,Description
100-4-15,Fee Collection JazzCash Wallet,Asset,100-4,Cash & Bank,100-4-01,0,Campus digital wallet for student fee collection
400-1-25,Robotics & Coding Lab Fee,Revenue,400-1,Educational & Tuition Fees,,0,Monthly STEM lab tuition surcharge
500-4-25,Robotics Kit Consumables,Expense,500-4,Genral & Administrative Expenses,,0,Microcontrollers and sensors for student labs`;

const CATEGORY_TEXT_COLORS: Record<string, string> = {
  Asset: 'text-sky-700',
  Equity: 'text-violet-700 dark:text-violet-300',
  Liability: 'text-amber-700 dark:text-amber-300',
  Revenue: 'text-emerald-700 dark:text-emerald-300',
  Expense: 'text-rose-700 dark:text-rose-300',
};

const TEMPLATE_ACCENTS: Record<string, string> = {
  emerald: 'aurora-kpi-emerald',
  indigo: 'aurora-kpi-indigo',
  violet: 'aurora-kpi-violet',
  amber: 'aurora-kpi-amber',
};

export const CoaBulkTemplateImportModal: React.FC<CoaBulkTemplateImportModalProps> = ({
  isOpen,
  onClose,
  campuses,
  defaultCampusId,
  canSelectCampus,
  accountHeads,
  addAccountHead,
  updateCampusOpeningBalance,
  logActivity,
  onImportComplete,
}) => {
  const resolvedDefaultCampus =
    (defaultCampusId && defaultCampusId !== 'all' ? defaultCampusId : '') ||
    campuses[0]?.id ||
    '';

  const [sourceTab, setSourceTab] = useState<'standardized' | 'custom'>('standardized');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    STANDARDIZED_CAMPUS_COA_TEMPLATES[0].id
  );
  const [targetCampusId, setTargetCampusId] = useState<string>(resolvedDefaultCampus);
  const [conflictPolicy, setConflictPolicy] = useState<'init_campus' | 'new_only'>('init_campus');
  const [previewCategory, setPreviewCategory] = useState<string>('ALL');
  const [previewStatusFilter, setPreviewStatusFilter] = useState<'all' | 'actionable' | 'new'>('all');
  const [customText, setCustomText] = useState<string>('');
  const [deselectedCodes, setDeselectedCodes] = useState<Record<string, boolean>>({});
  const [isImporting, setIsImporting] = useState(false);
  const [resultSummary, setResultSummary] = useState<{
    addedCount: number;
    initializedCount: number;
    skippedCount: number;
    templateName: string;
    campusName: string;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeTemplate = useMemo(
    () =>
      STANDARDIZED_CAMPUS_COA_TEMPLATES.find((t) => t.id === selectedTemplateId) ||
      STANDARDIZED_CAMPUS_COA_TEMPLATES[0],
    [selectedTemplateId]
  );

  const customParsed = useMemo(() => {
    if (sourceTab !== 'custom') return { items: [] as CoaTemplateAccountItem[], errors: [] as string[] };
    if (!customText.trim()) return { items: [], errors: [] };
    return parseCustomCoaTemplateText(customText);
  }, [sourceTab, customText]);

  const activeItems = useMemo(
    () => (sourceTab === 'standardized' ? activeTemplate.accounts : customParsed.items),
    [sourceTab, activeTemplate, customParsed.items]
  );

  const analysis = useMemo(
    () => analyzeCoaTemplateImport(activeItems, accountHeads || [], targetCampusId),
    [activeItems, accountHeads, targetCampusId]
  );

  const visibleRows = useMemo(() => {
    return analysis.rows.filter((row) => {
      if (previewCategory !== 'ALL' && row.item.category !== previewCategory) return false;
      if (previewStatusFilter === 'new' && row.status !== 'new') return false;
      if (previewStatusFilter === 'actionable') {
        if (row.status === 'already_ready') return false;
        if (conflictPolicy === 'new_only' && row.status === 'needs_campus_init') return false;
      }
      return true;
    });
  }, [analysis.rows, previewCategory, previewStatusFilter, conflictPolicy]);

  const isRowSelected = (row: CoaTemplatePreviewRow) => {
    const key = row.item.code.toLowerCase();
    if (key in deselectedCodes) return !deselectedCodes[key];
    if (row.status === 'already_ready') return false;
    if (conflictPolicy === 'new_only' && row.status === 'needs_campus_init') return false;
    return true;
  };

  const selectedRows = useMemo(
    () => analysis.rows.filter((r) => isRowSelected(r)),
    [analysis.rows, deselectedCodes, conflictPolicy]
  );

  if (!isOpen) return null;

  const targetCampus = campuses.find((c) => c.id === targetCampusId) || campuses[0];

  const handleToggleRow = (code: string, current: boolean) => {
    const key = code.toLowerCase();
    setDeselectedCodes((prev) => ({
      ...prev,
      [key]: current, // true means deselected
    }));
  };

  const handleSelectAllActionable = () => {
    setDeselectedCodes({});
  };

  const handleClearSelection = () => {
    const next: Record<string, boolean> = {};
    analysis.rows.forEach((r) => {
      next[r.item.code.toLowerCase()] = true;
    });
    setDeselectedCodes(next);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileCheck = validateImportFile(file, {
      allowedExtensions: ['.csv', '.json', '.txt'],
      maxBytes: 5 * 1024 * 1024,
    });
    if (!fileCheck.valid) {
      setImportError(fileCheck.error || 'Unsupported file type.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const contentCheck = validateUploadedTextContentClient(file.name, content);
      if (!contentCheck.valid) {
        setImportError(contentCheck.error || 'Invalid file content.');
        return;
      }
      setImportError(null);
      setCustomText(content);
      setSourceTab('custom');
      setDeselectedCodes({});
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CUSTOM_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Campus_COA_Template_Sample.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExecuteImport = async () => {
    setImportError(null);
    if (!targetCampusId) {
      setImportError('Please select a target campus branch.');
      return;
    }
    if (selectedRows.length === 0) {
      setImportError('Select at least one account head from the preview list to import.');
      return;
    }

    setIsImporting(true);
    try {
      const sortedItems = sortTemplateItemsParentsFirst(selectedRows.map((r) => r.item));
      const rowByCode = new Map(
        selectedRows.map((r) => [r.item.code.trim().toLowerCase(), r])
      );

      // Map existing codes to IDs + capture newly created parent IDs for child nesting
      const codeToId = new Map<string, string>();
      (accountHeads || []).forEach((h) => {
        codeToId.set(String(h.code || '').trim().toLowerCase(), h.id);
      });

      let addedCount = 0;
      let initializedCount = 0;
      let skippedCount = 0;

      for (const item of sortedItems) {
        const cleanCode = item.code.trim().toLowerCase();
        const meta = rowByCode.get(cleanCode);
        if (!meta) continue;

        if (meta.status === 'new' && !codeToId.has(cleanCode)) {
          const parentKey = item.parentAccountCode?.trim().toLowerCase();
          const resolvedParentId = parentKey ? codeToId.get(parentKey) : undefined;

          const created = addAccountHead({
            code: item.code,
            ledgerCode: item.code,
            accountId: item.accountId || item.code,
            name: item.name,
            category: item.category,
            type: item.type,
            accountType: item.accountType || item.groupName,
            mainCode: item.mainCode,
            mainAccount: item.mainAccount,
            groupCode: item.groupCode,
            groupName: item.groupName,
            parentAccountId: resolvedParentId,
            parentAccountCode: item.parentAccountCode,
            balance: Number(item.defaultOpeningBalance) || 0,
            campusId: targetCampusId,
            description: item.description,
          });

          if (created && typeof created === 'object' && 'id' in created) {
            codeToId.set(cleanCode, created.id);
          }
          addedCount += 1;
        } else if (
          meta.status === 'needs_campus_init' &&
          conflictPolicy === 'init_campus' &&
          meta.existingHeadId &&
          updateCampusOpeningBalance
        ) {
          const existingHead = (accountHeads || []).find((h) => h.id === meta.existingHeadId);
          const seedBalance =
            Number(item.defaultOpeningBalance) ||
            Number(existingHead?.campusBalances?.[targetCampusId] ?? 0) ||
            0;
          updateCampusOpeningBalance(meta.existingHeadId, targetCampusId, seedBalance);
          initializedCount += 1;
        } else {
          skippedCount += 1;
        }
      }

      const templateLabel =
        sourceTab === 'standardized' ? activeTemplate.name : 'Custom CSV/JSON Template';

      logActivity?.(
        'BULK_IMPORT_COA_TEMPLATE',
        'Chart of Accounts',
        targetCampusId,
        `Imported "${templateLabel}" for ${targetCampus?.name || targetCampusId}: ${addedCount} created, ${initializedCount} campus ledgers initialized.`,
        targetCampusId,
        addedCount + initializedCount,
        { templateId: sourceTab === 'standardized' ? activeTemplate.id : 'custom', addedCount, initializedCount }
      );

      setResultSummary({
        addedCount,
        initializedCount,
        skippedCount,
        templateName: templateLabel,
        campusName: targetCampus?.name || targetCampusId,
      });

      onImportComplete({
        targetCampusId,
        addedCount,
        initializedCount,
        skippedCount,
        templateName: templateLabel,
      });
    } catch (err: any) {
      setImportError(err?.message || 'Unable to complete template import. Please check permissions.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coa-template-import-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isImporting) onClose();
      }}
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div className="aurora-card aurora-modal-enter w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-slate-900 dark:text-white">
        {/* Header */}
        <div className="aurora-header-wash px-6 py-4 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl aurora-sidebar-active flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="coa-template-import-title"
                className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate"
              >
                Bulk Import Standardized Campus Chart of Accounts
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                Provision a standardized general ledger template or custom CSV/JSON pack for a new or existing campus
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isImporting}
            className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E8ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            aria-label="Close bulk template import"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {resultSummary ? (
          <div className="p-8 text-center space-y-5 my-auto aurora-success-pop">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Campus Chart of Accounts Provisioned
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-lg mx-auto">
                <strong className="text-slate-900 dark:text-white">{resultSummary.templateName}</strong> has been applied to{' '}
                <strong className="text-indigo-700 dark:text-indigo-300">{resultSummary.campusName}</strong> and synced to the Accounting Ledger.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-lg mx-auto text-left">
              <div className="aurora-kpi-card aurora-kpi-emerald p-3.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">New Heads Created</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
                  {resultSummary.addedCount}
                </div>
              </div>
              <div className="aurora-kpi-card aurora-kpi-indigo p-3.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Campus Ledgers Init</div>
                <div className="text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 mt-1">
                  {resultSummary.initializedCount}
                </div>
              </div>
              <div className="aurora-kpi-card p-3.5">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Skipped Existing</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200 mt-1">
                  {resultSummary.skippedCount}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResultSummary(null);
                  setDeselectedCodes({});
                }}
                className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                Import Another Template
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl aurora-btn-primary text-xs font-semibold cursor-pointer transition-all"
              >
                Done & View Tree
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {importError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {/* Step 1: Target Campus + Conflict Handling */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
              <div className="md:col-span-5 p-4 rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  1. Target Campus Branch
                </label>
                {canSelectCampus && campuses.length > 0 ? (
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-[#CBD5E1] rounded-xl px-3 py-2 focus-within:border-indigo-500">
                    <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <select
                      value={targetCampusId}
                      onChange={(e) => {
                        setTargetCampusId(e.target.value);
                        setDeselectedCodes({});
                      }}
                      className="bg-transparent text-xs font-bold text-slate-900 dark:text-white w-full focus:outline-hidden cursor-pointer"
                    >
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">
                      {targetCampus ? `${targetCampus.code} — ${targetCampus.name}` : 'Assigned Campus'}
                    </span>
                  </div>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  New account heads and campus opening balances will be bound directly to this branch.
                </p>
              </div>

              <div className="md:col-span-7 p-4 rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 space-y-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  2. Existing Account Code Policy
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConflictPolicy('init_campus');
                      setDeselectedCodes({});
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer aurora-interactive-card ${
                      conflictPolicy === 'init_campus'
                        ? 'bg-white dark:bg-slate-900 border-indigo-500 ring-2 ring-indigo-500/15'
                        : 'bg-white/70 dark:bg-slate-900/70 border-[#E2E8F0] dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900 dark:text-white">
                      <span>Create + Init Campus Slot</span>
                      {conflictPolicy === 'init_campus' && (
                        <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Creates missing heads and initializes campus ledger slot on existing shared codes.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConflictPolicy('new_only');
                      setDeselectedCodes({});
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer aurora-interactive-card ${
                      conflictPolicy === 'new_only'
                        ? 'bg-white dark:bg-slate-900 border-indigo-500 ring-2 ring-indigo-500/15'
                        : 'bg-white/70 dark:bg-slate-900/70 border-[#E2E8F0] dark:border-slate-700 hover:bg-white dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900 dark:text-white">
                      <span>Create New Codes Only</span>
                      {conflictPolicy === 'new_only' && (
                        <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Skips any account code already registered in the organization COA.
                    </p>
                  </button>
                </div>
              </div>
            </div>

            {/* Step 2: Source Switcher (Standardized vs Custom CSV/JSON) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  <span>3. Select Standardized Campus Template or Custom File</span>
                </span>

                <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-[#E2E8F0] dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      setSourceTab('standardized');
                      setDeselectedCodes({});
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      sourceTab === 'standardized'
                        ? 'aurora-sidebar-active shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Standardized Templates
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceTab('custom');
                      setDeselectedCodes({});
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      sourceTab === 'custom'
                        ? 'aurora-sidebar-active shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Custom CSV / JSON
                  </button>
                </div>
              </div>

              {sourceTab === 'standardized' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {STANDARDIZED_CAMPUS_COA_TEMPLATES.map((tpl) => {
                    const selected = selectedTemplateId === tpl.id;
                    const tplStats = analyzeCoaTemplateImport(
                      tpl.accounts,
                      accountHeads || [],
                      targetCampusId
                    );
                    const themeClass = TEMPLATE_ACCENTS[tpl.accentTheme] || 'aurora-kpi-indigo';
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setSelectedTemplateId(tpl.id);
                          setDeselectedCodes({});
                        }}
                        className={`p-4 rounded-2xl text-left cursor-pointer aurora-interactive-card border ${
                          selected
                            ? `${themeClass} border-indigo-500 ring-2 ring-indigo-500/20`
                            : 'bg-white dark:bg-slate-900 border-[#E8ECF4] dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{tpl.name}</span>
                            </div>
                            <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 mt-0.5">
                              {tpl.shortTag} · {tpl.accounts.length} account heads
                            </div>
                          </div>
                          {selected && (
                            <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                          {tpl.subtitle}
                        </p>

                        <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400 font-sans truncate">
                            {tpl.recommendedFor}
                          </span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                            {tplStats.newCount} new · {tplStats.needsCampusInitCount} campus init
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 rounded-2xl border border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Paste CSV or JSON rows (columns: <span className="font-mono text-slate-800 dark:text-slate-100">Code, Account Title, Category, Group Code, Group Name, Parent Code</span>)
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,.json,.txt"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>Upload File</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomText(SAMPLE_CUSTOM_CSV);
                          setDeselectedCodes({});
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Load Sample Rows</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSampleCsv}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Sample CSV</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={5}
                    value={customText}
                    onChange={(e) => {
                      setCustomText(e.target.value);
                      setDeselectedCodes({});
                    }}
                    placeholder={SAMPLE_CUSTOM_CSV}
                    className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#CBD5E1] font-mono text-[11px] text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:outline-hidden"
                  />

                  {customParsed.errors.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] space-y-0.5">
                      {customParsed.errors.slice(0, 4).map((err, i) => (
                        <div key={i}>· {err}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Step 3: Live Account Selection Preview Table */}
            <div className="rounded-2xl border border-[#E8ECF4] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-800/70 border-b border-[#E8ECF4] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">
                    4. Template Account Preview
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    · {analysis.newCount} new · {analysis.needsCampusInitCount} campus init · {analysis.alreadyReadyCount} already active
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <select
                    value={previewCategory}
                    onChange={(e) => setPreviewCategory(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="ALL">All Categories ({analysis.rows.length})</option>
                    {COA_MAIN_CATEGORIES.map((c) => (
                      <option key={c.mainCode} value={c.category}>
                        {c.shortLabel} ({analysis.categoryCounts[c.category]})
                      </option>
                    ))}
                  </select>

                  <select
                    value={previewStatusFilter}
                    onChange={(e) => setPreviewStatusFilter(e.target.value as any)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                  >
                    <option value="all">All Statuses</option>
                    <option value="actionable">Actionable Only</option>
                    <option value="new">New Heads Only</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleSelectAllActionable}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-semibold text-indigo-700 dark:text-indigo-300 cursor-pointer"
                  >
                    Select Actionable
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="table-screen-scroll-compact">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-[#E8ECF4] dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 z-10">
                    <tr>
                      <th className="py-2 px-3 w-10 text-center">Import</th>
                      <th className="py-2 px-3 w-32">Code</th>
                      <th className="py-2 px-3">Account Title & Hierarchy</th>
                      <th className="py-2 px-3 w-24">Category</th>
                      <th className="py-2 px-3 w-40">Group</th>
                      <th className="py-2 px-3 w-36 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                          No template accounts match the current preview filter.
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row) => {
                        const checked = isRowSelected(row);
                        const disabled =
                          row.status === 'already_ready' ||
                          (conflictPolicy === 'new_only' && row.status === 'needs_campus_init');
                        return (
                          <tr
                            key={row.item.code}
                            onClick={() => {
                              if (!disabled) handleToggleRow(row.item.code, checked);
                            }}
                            className={`transition-colors ${
                              disabled
                                ? 'opacity-55 bg-slate-50 dark:bg-slate-800/40'
                                : checked
                                ? 'bg-indigo-50 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/60/60 cursor-pointer'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer'
                            }`}
                          >
                            <td className="py-2 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => handleToggleRow(row.item.code, checked)}
                                onClick={(e) => e.stopPropagation()}
                                className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500 cursor-pointer"
                              />
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                              {row.item.code}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900 dark:text-white">{row.item.name}</div>
                              {row.item.parentAccountCode && (
                                <div className="text-[10px] text-indigo-700 dark:text-indigo-300 flex items-center gap-1 mt-0.5 font-mono">
                                  <GitBranch className="w-3 h-3" />
                                  <span>Child of {row.item.parentAccountCode}</span>
                                </div>
                              )}
                            </td>
                            <td className={`py-2 px-3 font-semibold ${CATEGORY_TEXT_COLORS[row.item.category] || 'text-slate-700 dark:text-slate-200'}`}>
                              {row.item.category}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[160px]">
                              {row.item.groupCode} · {row.item.groupName}
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap text-[11px] font-semibold">
                              {row.status === 'new' && (
                                <span className="text-emerald-700 dark:text-emerald-300">New Head</span>
                              )}
                              {row.status === 'needs_campus_init' && (
                                <span className="text-indigo-700 dark:text-indigo-300">
                                  {conflictPolicy === 'init_campus' ? 'Init Campus Slot' : 'Exists (Skip)'}
                                </span>
                              )}
                              {row.status === 'already_ready' && (
                                <span className="text-slate-400">Already Active</span>
                              )}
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

        {/* Footer */}
        {!resultSummary && (
          <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-800/70 border-t border-[#E8ECF4] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              Selected for <strong className="text-slate-900 dark:text-white">{targetCampus?.name || 'Campus'}</strong>:{' '}
              <strong className="font-mono text-indigo-700 dark:text-indigo-300">{selectedRows.length}</strong> account head{selectedRows.length === 1 ? '' : 's'}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isImporting}
                className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteImport}
                disabled={isImporting || selectedRows.length === 0}
                className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  selectedRows.length > 0 && !isImporting
                    ? 'aurora-btn-primary cursor-pointer'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {isImporting
                    ? 'Provisioning Campus COA...'
                    : `Import ${selectedRows.length} Account${selectedRows.length === 1 ? '' : 's'} to Campus`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
