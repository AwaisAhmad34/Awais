import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  FileSpreadsheet,
  Printer,
  Download,
  Calendar,
  Building2,
  CheckCircle2,
  Star,
  Layers,
  BookOpen,
  Columns,
  Table,
  FileCheck2,
  Wallet,
  Award,
  BarChart3,
  Clock,
  Lock,
} from 'lucide-react';
import {
  useAccounting,
  generateElementPdf,
  printOrDownloadElement,
  SchoolLogo,
} from '../core/aplusEngine';
import { formatAccountingInteger } from '../utils/accountingFormat';
import { resolveEffectiveAccountOpeningDrCr } from '../utils/campusOpeningBalance';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import {
  doesRecordMatchCampus,
  resolveCanonicalCampusId,
} from '../utils/campusBinding';
import {
  validateClientReportAccess,
  getStoredClientReportPermissions,
} from '../services/tenantIsolationService';
import { useTenantAuth } from '../context/TenantAuthContext';
import { isLevel4Or5User } from '../services/rolePresets';
import {
  DynamicReportSignatureBlock,
  ReportSignatureConfigPanel,
  RelevantReportKey,
} from './ReportSignatureManager';
import {
  ExtendedLedgerAndTrialBalanceTemplates,
  ExtendedReportId,
} from './ExtendedLedgerAndTrialBalanceTemplates';
import { generateAndDownloadReportPdf } from '../services/financialReportPdfGenerator';
import {
  ReportAccountDrilldownModal,
  type DrilldownAccountRow,
} from './ReportAccountDrilldownModal';
import { PettyCashAccountFilter } from './PettyCashAccountFilter';
import { CampusReportBrandingButton } from './CampusReportBrandingModal';
import {
  CAMPUS_REPORT_BRANDING_EVENT,
  resolveEffectiveCampusReportBranding,
} from '../utils/campusReportBranding';
import {
  downloadStyledInstitutionalExcel,
  downloadStyledInstitutionalPdf,
  extractStyledTableFromDom,
  extractVoucherAccountOptions,
  filterTransactionsBySelectedAccounts,
} from '../utils/styledInstitutionalExport';

export type ReportFormatId =
  | 'format_1_main'
  | 'format_2_executive_board'
  | 'format_3_daily_daybook'
  | 'format_4_t_account'
  | 'format_5_10col_worksheet'
  | 'format_6_monthly_matrix'
  | 'format_7_voucher_books'
  | 'format_8_campus_columnar'
  | 'format_9_expense_pettycash'
  | 'format_10_audit_certificate'
  | ExtendedReportId;

interface FormatDefinition {
  id: ReportFormatId;
  number: number;
  shortTitle: string;
  fullTitle: string;
  subtitle: string;
  isMain?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

export const TEN_REPORT_FORMATS: FormatDefinition[] = [
  {
    id: 'format_1_main',
    number: 1,
    shortTitle: '1. ★ Main Format (Current Standard)',
    fullTitle: 'Format 1 (MAIN): Official Institutional Standard Report Suite',
    subtitle:
      'Our primary institutional format with Custom Master Report, All Ledgers, 8-Col Trial Balance, P&L, Balance Sheet & 6-Signature Block',
    isMain: true,
    icon: Star,
  },
  {
    id: 'format_2_executive_board',
    number: 2,
    shortTitle: '2. Executive Board Summary',
    fullTitle: 'Format 2: Executive Board & Trustee Financial Digest',
    subtitle:
      'Condensed CFO Board presentation with Net Surplus KPIs, Category Breakdown & Key Ratios',
    icon: BarChart3,
  },
  {
    id: 'format_3_daily_daybook',
    number: 3,
    shortTitle: '3. Daily Daybook Scroll',
    fullTitle: 'Format 3: Chronological Daily Daybook & Cash/Bank Scroll',
    subtitle:
      'Date-ordered register of every voucher entry with daily debit/credit totals and running net movement',
    icon: Clock,
  },
  {
    id: 'format_4_t_account',
    number: 4,
    shortTitle: '4. T-Account (Dr | Cr Split)',
    fullTitle: 'Format 4: Classic Horizontal Two-Sided T-Account Ledger (Debit Left | Credit Right)',
    subtitle:
      'Traditional side-by-side Debit (Dr) and Credit (Cr) T-Account sheets per account head',
    icon: Columns,
  },
  {
    id: 'format_5_10col_worksheet',
    number: 5,
    shortTitle: '5. 10-Column Audit Worksheet',
    fullTitle: 'Format 5: 10-Column Statutory Auditor Working Paper',
    subtitle:
      'Opening Dr/Cr, Period Movement Dr/Cr, Closing Trial Balance Dr/Cr, Income Statement (P&L) & Balance Sheet columns',
    icon: Table,
  },
  {
    id: 'format_6_monthly_matrix',
    number: 6,
    shortTitle: '6. Month-Wise Matrix',
    fullTitle: 'Format 6: Month-by-Month Revenue & Expenditure Comparative Matrix',
    subtitle:
      'Cross-tabulated monthly financial performance across operating months with row and column totals',
    icon: Calendar,
  },
  {
    id: 'format_7_voucher_books',
    number: 7,
    shortTitle: '7. 5-Voucher Books Register',
    fullTitle: 'Format 7: Segregated Five-Voucher Books (BPV · BRV · CPV · CRV · JV)',
    subtitle:
      'Dedicated schedules for Bank Payment, Bank Receipt, Cash Payment, Cash Receipt & Journal Books',
    icon: BookOpen,
  },
  {
    id: 'format_8_campus_columnar',
    number: 8,
    shortTitle: '8. Multi-Campus Columnar',
    fullTitle: 'Format 8: Side-by-Side Multi-Campus Comparative Columnar Statement',
    subtitle:
      'Every campus branch displayed as a dedicated column alongside consolidated institutional totals',
    icon: Building2,
  },
  {
    id: 'format_9_expense_pettycash',
    number: 9,
    shortTitle: '9. Operating Expense Schedule',
    fullTitle: 'Format 9: Departmental Operating Expense Ledger Schedule',
    subtitle: 'General Ledger Operating Expense heads (500-series) breakdown',
    icon: Wallet,
  },
  {
    id: 'format_10_audit_certificate',
    number: 10,
    shortTitle: '10. Statutory Audit Certificate',
    fullTitle: 'Format 10: Single-Page Statutory Audit Certificate & Group Control Summary',
    subtitle:
      'Executive control totals by Main Account Group (100–500) with formal External & Internal Audit Certification',
    icon: Award,
  },
  {
    id: 'format_11_all_trial_balances',
    number: 11,
    shortTitle: '11. All Trial Balance Patterns (6 Styles)',
    fullTitle: 'Format 11: Multi-Pattern Trial Balance Suite (2-Col, 4-Col, 6-Col, 8-Col, Group & Class Matrix)',
    subtitle:
      'Switch between 6 Trial Balance structural patterns and 4 visual print themes',
    icon: Table,
  },
  {
    id: 'format_12_all_general_ledgers',
    number: 12,
    shortTitle: '12. All General Ledger Patterns (5 Styles)',
    fullTitle: 'Format 12: Complete General Ledger & Account Card Suite (Running Balance, T-Account, Master Book)',
    subtitle:
      'Running Balance Ledger, Two-Sided T-Account, All-Accounts Continuous Book & Voucher Matrix',
    icon: BookOpen,
  },
  {
    id: 'format_13_cash_bank_treasury',
    number: 13,
    shortTitle: '13. Triple-Col Cash & Bank Book',
    fullTitle: 'Format 13: Chronological Cash, Bank & Treasury Register (BRV, CRV, BPV, CPV)',
    subtitle:
      'Complete cash and bank receipts vs. payments scroll with voucher references',
    icon: Wallet,
  },
  {
    id: 'format_14_income_statement_patterns',
    number: 14,
    shortTitle: '14. Income & P&L Patterns (4 Styles)',
    fullTitle: 'Format 14: Multi-Pattern Income & Expenditure Statement (IFRS, T-Format & Common-Size %)',
    subtitle:
      'Vertical Multi-Step P&L, Traditional Two-Sided Expenditure | Income T-Format & % of Revenue Analysis',
    icon: BarChart3,
  },
  {
    id: 'format_15_balance_sheet_patterns',
    number: 15,
    shortTitle: '15. Balance Sheet Patterns (4 Styles)',
    fullTitle: 'Format 15: Multi-Pattern Statement of Financial Position (IAS-1 Vertical, Horizontal T & Liquidity)',
    subtitle:
      'Classified Vertical Balance Sheet, Traditional Horizontal Capital & Liabilities | Assets & % Structure',
    icon: Columns,
  },
  {
    id: 'format_16_receipts_payments_cashflow',
    number: 16,
    shortTitle: '16. Receipts & Payments / Cash Flow',
    fullTitle: 'Format 16: Two-Sided Receipts & Payments Account & Cash Flow Schedule',
    subtitle:
      'Side-by-side Cash/Bank Inflows (BRV/CRV) vs. Cash/Bank Outflows (BPV/CPV)',
    icon: FileCheck2,
  },
  {
    id: 'format_17_subledger_counterparty',
    number: 17,
    shortTitle: '17. Sub-Ledger & Cheque Register',
    fullTitle: 'Format 17: Counterparty, Payee & Cheque/Instrument Audit Sub-Ledger',
    subtitle:
      'Complete register of all vouchers with narration, payee, and instrument tracking',
    icon: FileSpreadsheet,
  },
  {
    id: 'format_18_group_control_hierarchy',
    number: 18,
    shortTitle: '18. Group Control Master Schedule',
    fullTitle: 'Format 18: Hierarchical Chart of Accounts & Ledger Control Schedule',
    subtitle:
      'Complete institutional ledger and voucher control register with custom print themes',
    icon: Layers,
  },
];

function formatNum(val: number): string {
  return formatAccountingInteger(val);
}

export const MultiFormatReportsHub: React.FC<{
  LegacyReportsHub?: React.ComponentType<any>;
}> = ({ LegacyReportsHub }) => {
  const {
    currentUser,
    accountHeads,
    transactions,
    campuses,
    currentCampusId,
    setCurrentCampusId,
    orgSettings,
    activePeriod,
    getAccountOpeningDrCr,
  } = useAccounting();

  const {
    platformRole,
    activeCampusId,
    activeCampusNode,
    isSuperAdmin: isTenantSuperAdmin,
    isClientOwner,
    authorizedCampuses,
  } = useTenantAuth();
  const isCampusAdmin =
    !isTenantSuperAdmin && !isClientOwner && platformRole === 'campus_admin' && Boolean(activeCampusId);
  const scopedCampusList = useMemo(
    () => (authorizedCampuses.length > 0 ? authorizedCampuses : campuses || []),
    [authorizedCampuses, campuses]
  );
  const authorizedCampusIdSet = useMemo(
    () => new Set(scopedCampusList.map((c) => c.id)),
    [scopedCampusList]
  );

  const isRestrictedLedgerOnly = isLevel4Or5User(currentUser);
  const visibleReportFormats = useMemo(
    () =>
      isRestrictedLedgerOnly
        ? TEN_REPORT_FORMATS.filter(
            (f) => f.id === 'format_12_all_general_ledgers' || f.id === 'format_4_t_account'
          )
        : TEN_REPORT_FORMATS,
    [isRestrictedLedgerOnly]
  );

  const [selectedFormat, setSelectedFormat] = useState<ReportFormatId>(
    isRestrictedLedgerOnly ? 'format_12_all_general_ledgers' : 'format_1_main'
  );
  const [format1Tab, setFormat1Tab] = useState<'trial_balance' | 'profit_loss' | 'balance_sheet' | 'ledger_summary'>(
    isRestrictedLedgerOnly ? 'ledger_summary' : 'trial_balance'
  );
  const [trialBalanceScope, setTrialBalanceScope] = useState<'active' | 'with_tx' | 'all'>('active');

  useEffect(() => {
    if (
      isRestrictedLedgerOnly &&
      selectedFormat !== 'format_12_all_general_ledgers' &&
      selectedFormat !== 'format_4_t_account'
    ) {
      setSelectedFormat('format_12_all_general_ledgers');
    }
  }, [isRestrictedLedgerOnly, selectedFormat]);

  // Validate if currently authenticated user / client has permissions to view this financial report
  const reportAccess = useMemo(() => {
    const isPlatformAdmin = Boolean(
      currentUser?.role === 'admin' ||
      currentUser?.role === 'superadmin' ||
      currentUser?.role === 'super_admin' ||
      currentUser?.role === 'owner' ||
      currentUser?.role === 'platform_super_admin' ||
      currentUser?.role === 'level_1_platform_super_admin' ||
      currentUser?.isSuperAdmin ||
      platformRole === 'super_admin'
    );
    if (isPlatformAdmin) return { allowed: true };

    // Standard financial reports are always accessible to institutional accountants & campus admins
    if (
      selectedFormat === 'format_1_main' ||
      selectedFormat === 'format_2_executive_board' ||
      selectedFormat === 'format_3_daily_daybook' ||
      selectedFormat === 'format_4_t_account' ||
      selectedFormat === 'format_5_10col_worksheet'
    ) {
      return { allowed: true };
    }

    const allPerms = getStoredClientReportPermissions();
    const tenantCtx = {
      clientId: currentUser?.clientId || 'client-aplus',
      userId: currentUser?.id || 'usr-active',
      userName: currentUser?.name || 'Active User',
      userRole: currentUser?.role || 'accountant',
      permissionLevel: (
        currentUser?.permissionLevel ||
        (currentUser?.role === 'admin' || currentUser?.role === 'campus_admin'
          ? 'level_3_main_campus_admin'
          : 'level_4_sub_campus_admin')
      ) as any,
      campusId: activeCampusId || (currentCampusId === 'all' ? null : currentCampusId),
      isPlatformAdmin: false,
      isClientAdmin: currentUser?.role === 'level_2_client_super_admin',
    };

    return validateClientReportAccess(
      tenantCtx,
      selectedFormat,
      currentCampusId === 'all' ? null : currentCampusId,
      currentCampusId === 'all',
      allPerms
    );
  }, [currentUser, selectedFormat, currentCampusId, activeCampusId, platformRole]);
  const [dateFrom, setDateFrom] = useState<string>(() => activePeriod?.startDate || '2026-07-01');
  const [dateTo, setDateTo] = useState<string>(
    () => new Date().toISOString().slice(0, 10)
  );
  const [selectedTAccountId, setSelectedTAccountId] = useState<string>('ALL');
  const [tAccountSearch, setTAccountSearch] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [showReportSignatures, setShowReportSignatures] = useState(false);
  const [brandingVer, setBrandingVer] = useState(0);
  useEffect(() => {
    const onBrand = () => setBrandingVer((v) => v + 1);
    window.addEventListener(CAMPUS_REPORT_BRANDING_EVENT, onBrand);
    return () => window.removeEventListener(CAMPUS_REPORT_BRANDING_EVENT, onBrand);
  }, []);
  const [drilldownAccountRow, setDrilldownAccountRow] = useState<DrilldownAccountRow | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const printRef = useRef<HTMLDivElement>(null);

  const activeFormatObj =
    TEN_REPORT_FORMATS.find((f) => f.id === selectedFormat) || TEN_REPORT_FORMATS[0];

  const resolvedCampusObj = useMemo(() => {
    const targetId = activeCampusId || currentCampusId;
    return (
      activeCampusNode ||
      campuses.find(
        (c) =>
          c.id === targetId ||
          (c.code && targetId && c.code.toLowerCase() === String(targetId).toLowerCase())
      ) ||
      (currentUser?.campusId
        ? campuses.find((c) => c.id === currentUser.campusId || c.code === currentUser.campusId)
        : undefined)
    );
  }, [activeCampusNode, activeCampusId, currentCampusId, campuses, currentUser?.campusId]);

  const campusLabel = isCampusAdmin
    ? `${resolvedCampusObj?.name || currentUser?.campusName || 'Main Campus'} (${resolvedCampusObj?.code || activeCampusId})`
    : currentCampusId === 'all'
    ? isClientOwner && !isTenantSuperAdmin
      ? `All Own Campuses Combined (Consolidated — ${scopedCampusList.length})`
      : 'All Campuses Combined (Consolidated)'
    : resolvedCampusObj?.name || scopedCampusList.find((c) => c.id === currentCampusId)?.name || 'Main Campus';

  const [orgBrandVersion, setOrgBrandVersion] = useState(0);
  useEffect(() => {
    const onClientsUpdated = () => setOrgBrandVersion((v) => v + 1);
    window.addEventListener('aplus-clients-updated', onClientsUpdated);
    return () => window.removeEventListener('aplus-clients-updated', onClientsUpdated);
  }, []);

  const resolvedOrgBrand = useMemo(
    () =>
      resolveOrganizationBrand({
        currentUser,
        campus: resolvedCampusObj || scopedCampusList[0] || null,
        campuses: scopedCampusList,
        currentCampusId,
        orgSettings,
      }),
    [currentUser, resolvedCampusObj, scopedCampusList, currentCampusId, orgSettings, orgBrandVersion]
  );

  // Scoped transactions for Formats 2–10
  const baseScopedVouchers = useMemo(() => {
    return (transactions || [])
      .filter((tx) => {
        if (isCampusAdmin) {
          if (!doesRecordMatchCampus(tx.campusId, activeCampusId, campuses)) return false;
        } else if (currentCampusId === 'all') {
          if (
            isClientOwner &&
            !isTenantSuperAdmin &&
            authorizedCampusIdSet.size > 0 &&
            !authorizedCampusIdSet.has(resolveCanonicalCampusId(tx.campusId, campuses))
          ) {
            return false;
          }
        } else if (!doesRecordMatchCampus(tx.campusId, currentCampusId, campuses)) {
          return false;
        }
        const d = (tx.date || '').slice(0, 10);
        if (dateFrom && d && d < dateFrom) return false;
        if (dateTo && d && d > dateTo) return false;
        return tx.status !== 'Rejected';
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  }, [
    transactions,
    campuses,
    currentCampusId,
    isCampusAdmin,
    activeCampusId,
    isClientOwner,
    isTenantSuperAdmin,
    authorizedCampusIdSet,
    dateFrom,
    dateTo,
  ]);

  const availableAccountOptions = useMemo(
    () => extractVoucherAccountOptions(baseScopedVouchers),
    [baseScopedVouchers]
  );

  const activeSelectedAccounts = useMemo(() => {
    if (selectedAccounts.length === 0) return [];
    const availSet = new Set(availableAccountOptions.map((o) => o.category.toLowerCase()));
    return selectedAccounts.filter((a) => availSet.has(a.toLowerCase()));
  }, [selectedAccounts, availableAccountOptions]);

  const scopedVouchers = useMemo(
    () => filterTransactionsBySelectedAccounts(baseScopedVouchers, activeSelectedAccounts),
    [baseScopedVouchers, activeSelectedAccounts]
  );

  // Compute Account-Level Movements & Balances for Formats 2–10
  const effectiveReportCampusId =
    isCampusAdmin && activeCampusId ? activeCampusId : currentCampusId;

  const accountAnalytics = useMemo(() => {
    return (accountHeads || []).map((head) => {
      let openDr = 0;
      let openCr = 0;
      if (getAccountOpeningDrCr && (isTenantSuperAdmin || effectiveReportCampusId !== 'all')) {
        const op = getAccountOpeningDrCr(head, effectiveReportCampusId);
        openDr = Number(op?.debit) || 0;
        openCr = Number(op?.credit) || 0;
      } else {
        const op = resolveEffectiveAccountOpeningDrCr(
          head,
          effectiveReportCampusId,
          scopedCampusList,
          accountHeads || []
        );
        openDr = op.debit;
        openCr = op.credit;
      }

      let periodDr = 0;
      let periodCr = 0;
      const drEntries: { date: string; voucherNo: string; narration: string; amount: number }[] = [];
      const crEntries: { date: string; voucherNo: string; narration: string; amount: number }[] = [];

      scopedVouchers.forEach((tx) => {
        (tx.entries || []).forEach((ent) => {
          const isMatch =
            ent.accountId === head.id ||
            ent.accountCode === head.code ||
            ent.accountCode === head.accountId;
          if (isMatch) {
            const dr = Number(ent.debit) || 0;
            const cr = Number(ent.credit) || 0;
            if (dr > 0) {
              periodDr += dr;
              drEntries.push({
                date: tx.date,
                voucherNo: tx.voucherNo,
                narration: ent.description || tx.narration || '',
                amount: dr,
              });
            }
            if (cr > 0) {
              periodCr += cr;
              crEntries.push({
                date: tx.date,
                voucherNo: tx.voucherNo,
                narration: ent.description || tx.narration || '',
                amount: cr,
              });
            }
          }
        });
      });

      const netDrCr = openDr + periodDr - (openCr + periodCr);
      const closingDr = netDrCr > 0 ? netDrCr : 0;
      const closingCr = netDrCr < 0 ? Math.abs(netDrCr) : 0;

      const isPL = head.category === 'Revenue' || head.category === 'Expense';
      const isBS =
        head.category === 'Asset' ||
        head.category === 'Liability' ||
        head.category === 'Equity';

      return {
        head,
        openDr,
        openCr,
        periodDr,
        periodCr,
        closingDr,
        closingCr,
        plDr: isPL ? closingDr : 0,
        plCr: isPL ? closingCr : 0,
        bsDr: isBS ? closingDr : 0,
        bsCr: isBS ? closingCr : 0,
        drEntries,
        crEntries,
        hasActivity:
          openDr > 0 || openCr > 0 || periodDr > 0 || periodCr > 0,
      };
    });
  }, [accountHeads, scopedVouchers, effectiveReportCampusId, getAccountOpeningDrCr, campuses]);

  const activeAccountRows = useMemo(() => {
    const active = accountAnalytics.filter((a) => a.hasActivity);
    return active.length > 0 ? active : accountAnalytics.slice(0, 25);
  }, [accountAnalytics]);

  const trialBalanceFilteredRows = useMemo(() => {
    if (trialBalanceScope === 'with_tx') {
      return accountAnalytics.filter((a) => a.periodDr > 0 || a.periodCr > 0);
    }
    if (trialBalanceScope === 'all') {
      return accountAnalytics;
    }
    return activeAccountRows;
  }, [accountAnalytics, activeAccountRows, trialBalanceScope]);

  const trialBalanceFilteredTotals = useMemo(() => {
    return trialBalanceFilteredRows.reduce(
      (acc, r) => {
        acc.openDr += r.openDr;
        acc.openCr += r.openCr;
        acc.periodDr += r.periodDr;
        acc.periodCr += r.periodCr;
        acc.closingDr += r.closingDr;
        acc.closingCr += r.closingCr;
        return acc;
      },
      { openDr: 0, openCr: 0, periodDr: 0, periodCr: 0, closingDr: 0, closingCr: 0 }
    );
  }, [trialBalanceFilteredRows]);

  const totals = useMemo(() => {
    let openDr = 0,
      openCr = 0,
      periodDr = 0,
      periodCr = 0,
      closingDr = 0,
      closingCr = 0,
      revenue = 0,
      expense = 0,
      assets = 0,
      liabilities = 0,
      equity = 0;

    accountAnalytics.forEach((row) => {
      openDr += row.openDr;
      openCr += row.openCr;
      periodDr += row.periodDr;
      periodCr += row.periodCr;
      closingDr += row.closingDr;
      closingCr += row.closingCr;

      if (row.head.category === 'Revenue') {
        revenue += Math.max(0, row.closingCr - row.closingDr);
      } else if (row.head.category === 'Expense') {
        expense += Math.max(0, row.closingDr - row.closingCr);
      } else if (row.head.category === 'Asset') {
        assets += Math.max(0, row.closingDr - row.closingCr);
      } else if (row.head.category === 'Liability') {
        liabilities += Math.max(0, row.closingCr - row.closingDr);
      } else if (row.head.category === 'Equity') {
        equity += Math.max(0, row.closingCr - row.closingDr);
      }
    });

    return {
      openDr,
      openCr,
      periodDr,
      periodCr,
      closingDr,
      closingCr,
      revenue,
      expense,
      netSurplus: revenue - expense,
      assets,
      liabilities,
      equity,
    };
  }, [accountAnalytics]);

  // Month list for Format 6
  const monthColumns = useMemo(() => {
    const monthsMap = new Map<string, string>();
    scopedVouchers.forEach((tx) => {
      const ym = (tx.date || '').slice(0, 7);
      if (ym) {
        const [y, m] = ym.split('-');
        const dateObj = new Date(Number(y), Number(m) - 1, 1);
        const label = dateObj.toLocaleDateString('en-US', {
          month: 'short',
          year: '2-digit',
        });
        monthsMap.set(ym, label);
      }
    });
    if (monthsMap.size === 0) {
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
        monthsMap.set(ym, label);
      }
    }
    return Array.from(monthsMap.entries()).map(([ym, label]) => ({ ym, label }));
  }, [scopedVouchers]);

  const handlePrintFormat = async () => {
    if (!printRef.current) return;
    setIsExporting(true);
    try {
      const res = await printOrDownloadElement(printRef.current, {
        title: `${activeFormatObj.fullTitle} (${dateFrom} to ${dateTo})`,
        orientation:
          selectedFormat === 'format_5_10col_worksheet' ||
          selectedFormat === 'format_6_monthly_matrix' ||
          selectedFormat === 'format_8_campus_columnar'
            ? 'landscape'
            : 'portrait',
        fallbackFileName: `Report_Format_${activeFormatObj.number}_${dateFrom}_to_${dateTo}`,
        scale: 2.2,
      });
      setToastMsg(res.message);
      setTimeout(() => setToastMsg(null), 5000);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdfFormat = async () => {
    setIsExporting(true);
    try {
      const isLandscape =
        selectedFormat === 'format_5_10col_worksheet' ||
        selectedFormat === 'format_6_monthly_matrix' ||
        selectedFormat === 'format_8_campus_columnar';

      // First attempt: High-fidelity direct vector PDF generation with jsPDF
      try {
        const rows = activeAccountRows.map((r) => ({
          code: r.head.code,
          name: r.head.name,
          category: r.head.category,
          openDr: r.openDr,
          openCr: r.openCr,
          periodDr: r.periodDr,
          periodCr: r.periodCr,
          closingDr: r.closingDr,
          closingCr: r.closingCr,
        }));

        const result = await generateAndDownloadReportPdf({
          reportTitle: activeFormatObj.fullTitle,
          reportSubtitle: activeFormatObj.subtitle,
          formatNumber: activeFormatObj.number,
          formatName: activeFormatObj.shortTitle,
          campusName: campusLabel,
          dateFrom,
          dateTo,
          schoolName: resolvedOrgBrand.name,
          logoUrl: resolvedOrgBrand.logoUrl,
          orientation: isLandscape ? 'landscape' : 'portrait',
          accountRows: rows,
          totals: totals,
          vouchers: scopedVouchers,
        });

        setToastMsg(`Successfully generated and downloaded PDF: ${result.fileName}`);
        setTimeout(() => setToastMsg(null), 5000);
        return;
      } catch (vectorErr) {
        console.warn('Vector PDF generation failed, falling back to DOM capture:', vectorErr);
      }

      // Fallback: DOM-based rendering
      if (printRef.current) {
        const fileName = `APlus_Format_${activeFormatObj.number}_${activeFormatObj.shortTitle
          .replace(/[^a-zA-Z0-9]/g, '_')}_${dateFrom}_to_${dateTo}.pdf`;
        await generateElementPdf(
          printRef.current,
          fileName,
          isLandscape ? 'landscape' : 'portrait',
          2.2,
          {
            addPageNumbers: true,
            margin: 6,
            docTitle: activeFormatObj.fullTitle,
            institutionName: resolvedOrgBrand.name,
          }
        );
        setToastMsg(`Exported PDF for ${activeFormatObj.shortTitle}`);
        setTimeout(() => setToastMsg(null), 5000);
      }
    } catch (err: any) {
      setToastMsg(`PDF Export Error: ${err?.message || 'Could not generate PDF.'}`);
      setTimeout(() => setToastMsg(null), 5000);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCsvFormat = () => {
    let csv = `"${resolvedOrgBrand.name} - ${activeFormatObj.fullTitle}"\n`;
    csv += `"Campus: ${campusLabel}","Period: ${dateFrom} to ${dateTo}"\n\n`;
    csv += `"Account Code","Account Title","Category","Opening Dr","Opening Cr","Period Dr","Period Cr","Closing Dr","Closing Cr"\n`;
    activeAccountRows.forEach((r) => {
      csv += `"${r.head.code}","${r.head.name.replace(/"/g, '""')}","${r.head.category}","${r.openDr}","${r.openCr}","${r.periodDr}","${r.periodCr}","${r.closingDr}","${r.closingCr}"\n`;
    });
    csv += `"TOTAL","CONSOLIDATED TOTALS","","${totals.openDr}","${totals.openCr}","${totals.periodDr}","${totals.periodCr}","${totals.closingDr}","${totals.closingCr}"\n`;

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Report_Format_${activeFormatObj.number}_${dateFrom}_to_${dateTo}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Dynamic Signature Footer powered by Super Admin & Campus Signature Controller
  const OfficialSignatureFooter = () => (
    <DynamicReportSignatureBlock
      reportKey={selectedFormat as RelevantReportKey}
      docRef={`FMT-${activeFormatObj.number}-${dateFrom}`}
      periodText={`FY ${activePeriod?.fiscalYear || '2026-2027'}`}
      campusRef={
        currentCampusId === 'all'
          ? 'CONSOLIDATED'
          : campuses.find((c) => c.id === currentCampusId)?.code || 'CAMPUS'
      }
    />
  );

  // Official Institutional Report Header shared across Formats 2–18
  const OfficialReportHeader = ({
    title,
  }: {
    formatNumber?: number;
    title: string;
    subtitle?: string;
  }) => (
    <div className="border-b-2 border-black pb-4 mb-5">
      <div
        className="report-top-org-header flex flex-wrap items-center justify-between gap-2 border-b border-black pb-1.5 mb-3 text-[10px] font-sans text-black"
        aria-label="Report Organization and Campus Header"
      >
        <div className="flex flex-col min-w-0">
          <span className="font-black uppercase tracking-wider text-[11px] text-black">
            {resolvedOrgBrand.name}
          </span>
          <span className="font-bold text-black">
            Campus: {campusLabel}
          </span>
        </div>
        <div className="text-right font-mono shrink-0">
          <div className="font-bold uppercase">
            FY {activePeriod?.fiscalYear || '2026-2027'}
          </div>
          <div>
            Period: {dateFrom} to {dateTo}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {resolvedOrgBrand.logoUrl ? (
            <img
              src={resolvedOrgBrand.logoUrl}
              alt={resolvedOrgBrand.name}
              className="w-12 h-12 rounded-xl object-contain bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-0.5 shrink-0"
            />
          ) : (
            <SchoolLogo
              campusId={resolvedCampusObj?.id || (currentCampusId !== 'all' ? currentCampusId : undefined)}
              size="md"
            />
          )}
          <div>
            <h1 className="text-lg sm:text-xl font-black uppercase tracking-tight text-black">
              {resolvedOrgBrand.name}
            </h1>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{title}</p>
          </div>
        </div>
        <div className="text-right text-xs font-mono space-y-0.5">
          <div className="font-black text-black uppercase">{campusLabel}</div>
          <div className="text-slate-700 dark:text-slate-200">
            Period: <strong>{dateFrom}</strong> to <strong>{dateTo}</strong>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* TOP 10-FORMAT SELECTOR COMMAND BAR */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 print:hidden">
        <div className="aurora-card p-4 sm:p-5 text-slate-800 dark:text-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-400/40 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  {isRestrictedLedgerOnly ? (
                    <span>General Ledger — Single &amp; All Accounts</span>
                  ) : (
                    <>
                      <span>18 Official Financial Report Formats &amp; Multi-Pattern Templates</span>
                      <span>·</span>
                      <span>Format #1 is Our Main Standard Format</span>
                    </>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {isRestrictedLedgerOnly
                    ? 'General Ledger Views (Other Financial Reports Restricted for Level 4 & 5 Users)'
                    : 'Select Report Format (1 to 18) — Covers All Trial Balances, All General Ledgers, P&L, B/S, Cash Flow & Visual Print Themes'}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400">Active Format:</span>
              <strong className="text-emerald-700 dark:text-emerald-300">{activeFormatObj.shortTitle}</strong>
            </div>
          </div>

          {/* Report Format Buttons Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {visibleReportFormats.map((fmt) => {
              const IconComp = fmt.icon;
              const isSelected = selectedFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSelectedFormat(fmt.id)}
                  className={`aurora-interactive-card text-left p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                    isSelected
                      ? 'aurora-sidebar-active text-white border-transparent font-bold'
                      : fmt.isMain
                      ? 'bg-amber-50/70 dark:bg-amber-950/50 hover:bg-amber-100/80 dark:hover:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800 font-bold'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border-[#E2E8F0] dark:border-slate-700 font-semibold'
                  }`}
                >
                  <IconComp
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      isSelected
                        ? 'text-white'
                        : fmt.isMain
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs leading-tight truncate">{fmt.shortTitle}</div>
                    <div
                      className={`text-[10px] mt-0.5 line-clamp-1 ${
                        isSelected ? 'text-indigo-100 font-medium' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {fmt.isMain ? 'Default Main Format We Use' : fmt.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Secondary Filter & Export Bar for all active formats */}
          {(!LegacyReportsHub || selectedFormat !== 'format_1_main') && (
            <div className="pt-3 border-t border-[#E8ECF4] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Campus Selector */}
                <div className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 border ${
                  isCampusAdmin
                    ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-[#E2E8F0] dark:border-slate-700 text-slate-900 dark:text-white'
                }`}>
                  <Building2 className={`w-3.5 h-3.5 ${isCampusAdmin ? 'text-amber-600' : 'text-slate-500 dark:text-slate-400'}`} />
                  {isCampusAdmin ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <span>{resolvedCampusObj?.name || currentUser?.campusName || 'Main Campus'} ({resolvedCampusObj?.code || activeCampusId})</span>
                      <span className="text-[9px] bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-400/30 px-1 py-0.2 rounded font-mono uppercase">Locked</span>
                    </div>
                  ) : (
                    <select
                      value={currentCampusId}
                      onChange={(e) => setCurrentCampusId(e.target.value)}
                      className="bg-transparent text-xs font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="text-slate-900 dark:text-white">
                        {isClientOwner && !isTenantSuperAdmin
                          ? `Consolidated — All Own Campuses (${scopedCampusList.length})`
                          : 'All Campuses (Consolidated)'}
                      </option>
                      {scopedCampusList.map((c) => (
                        <option key={c.id} value={c.id} className="text-slate-900 dark:text-white">
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Date From */}
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">From</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="bg-transparent text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>

                {/* Date To */}
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">To</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="bg-transparent text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>

                <PettyCashAccountFilter
                  options={availableAccountOptions}
                  selected={activeSelectedAccounts}
                  onChange={setSelectedAccounts}
                />

                <label className="inline-flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={showReportSignatures}
                    onChange={(e) => setShowReportSignatures(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-[#7ca22a] focus:ring-[#94b83d] cursor-pointer"
                  />
                  <span>Show Signatures</span>
                </label>

                <CampusReportBrandingButton
                  key={`fr-brand-${brandingVer}-${currentCampusId}`}
                  campusId={resolvedCampusObj?.id || (currentCampusId !== 'all' ? currentCampusId : scopedCampusList[0]?.id || '')}
                  campusName={resolvedCampusObj?.name}
                  campuses={scopedCampusList}
                  canSwitchCampus={!isCampusAdmin}
                  fallbackOrgName={resolvedOrgBrand.name}
                  fallbackSubTitle={orgSettings?.subTitle}
                  fallbackLogoUrl={resolvedOrgBrand.logoUrl}
                  fallbackSignatures={orgSettings?.signatures}
                  compact
                />

                {!isRestrictedLedgerOnly && (
                  <button
                    type="button"
                    onClick={() => setSelectedFormat('format_1_main')}
                    className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-700 dark:text-amber-300 text-xs font-bold cursor-pointer"
                  >
                    ★ Back to Format 1 (Main Format)
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  data-testid="financial-report-styled-excel-btn"
                  onClick={() => {
                    const eff = resolveEffectiveCampusReportBranding({
                      campusId: resolvedCampusObj?.id,
                      fallbackOrgName: resolvedOrgBrand.name,
                      fallbackSubTitle: orgSettings?.subTitle,
                      fallbackLogoUrl: resolvedOrgBrand.logoUrl,
                      fallbackSignatures: orgSettings?.signatures,
                    });
                    const tbl = extractStyledTableFromDom(printRef.current);
                    const fname = downloadStyledInstitutionalExcel({
                      organizationName: eff.organizationName,
                      campusName: campusLabel,
                      campusCode: resolvedCampusObj?.code || (currentCampusId === 'all' ? 'ALL' : ''),
                      subTitle: eff.subTitle,
                      logoUrl: eff.logoUrl,
                      bannerTitle: activeFormatObj.fullTitle.replace(/^Format\s+\d+:\s*/i, ''),
                      periodLabel: `Dated: ${dateFrom || 'Start'} to ${dateTo || 'Today'}`,
                      selectedAccounts: activeSelectedAccounts,
                      columns: tbl.headers.map((h, i) => ({
                        header: h,
                        widthWeight: i === 0 ? 18 : tbl.numericCols.has(i) ? 13 : 16,
                        excelWidth: i === 0 ? 28 : tbl.numericCols.has(i) ? 16 : 20,
                        align: tbl.numericCols.has(i) ? 'right' : 'left',
                        isNumeric: tbl.numericCols.has(i),
                      })),
                      rows: tbl.rows,
                      signatures: eff.signatures,
                      showSignatures: showReportSignatures,
                      filePrefix: `Financial_Report_F${activeFormatObj.number}`,
                      orientation: tbl.headers.length > 6 ? 'landscape' : 'portrait',
                    });
                    setToastMsg(`Downloaded styled Excel: ${fname}`);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#7ca22a] hover:bg-[#6a8c22] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Download Excel</span>
                </button>

                <button
                  type="button"
                  disabled={isExporting}
                  data-testid="financial-report-styled-pdf-btn"
                  onClick={() => {
                    void (async () => {
                      setIsExporting(true);
                      try {
                        const eff = resolveEffectiveCampusReportBranding({
                          campusId: resolvedCampusObj?.id,
                          fallbackOrgName: resolvedOrgBrand.name,
                          fallbackSubTitle: orgSettings?.subTitle,
                          fallbackLogoUrl: resolvedOrgBrand.logoUrl,
                          fallbackSignatures: orgSettings?.signatures,
                        });
                        const tbl = extractStyledTableFromDom(printRef.current);
                        if (tbl.rows.length > 0) {
                          const fname = await downloadStyledInstitutionalPdf({
                            organizationName: eff.organizationName,
                            campusName: campusLabel,
                            campusCode: resolvedCampusObj?.code || (currentCampusId === 'all' ? 'ALL' : ''),
                            subTitle: eff.subTitle,
                            logoUrl: eff.logoUrl,
                            bannerTitle: activeFormatObj.fullTitle.replace(/^Format\s+\d+:\s*/i, ''),
                            periodLabel: `Dated: ${dateFrom || 'Start'} to ${dateTo || 'Today'}`,
                            selectedAccounts: activeSelectedAccounts,
                            columns: tbl.headers.map((h, i) => ({
                              header: h,
                              widthWeight: i === 0 ? 18 : tbl.numericCols.has(i) ? 13 : 16,
                              excelWidth: i === 0 ? 28 : tbl.numericCols.has(i) ? 16 : 20,
                              align: tbl.numericCols.has(i) ? 'right' : 'left',
                              isNumeric: tbl.numericCols.has(i),
                            })),
                            rows: tbl.rows,
                            signatures: eff.signatures,
                            showSignatures: showReportSignatures,
                            filePrefix: `Financial_Report_F${activeFormatObj.number}`,
                            orientation: tbl.headers.length > 6 ? 'landscape' : 'portrait',
                          });
                          setToastMsg(`Downloaded styled PDF: ${fname}`);
                        } else {
                          await handleExportPdfFormat();
                        }
                      } finally {
                        setIsExporting(false);
                      }
                    })();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExporting ? 'Exporting...' : 'Download PDF'}</span>
                </button>

                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handlePrintFormat}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Format #{activeFormatObj.number}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsvFormat}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {toastMsg && (
          <div className="mt-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 text-emerald-900 dark:text-emerald-200 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-bold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{toastMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* SUPER ADMIN & CAMPUS SIGNATURE CONTROLLER FOR ALL RELEVANT REPORTS */}
        <div className="mt-3">
          <ReportSignatureConfigPanel
            activeFormatKey={
              selectedFormat === 'format_1_main'
                ? 'all_reports'
                : (selectedFormat as RelevantReportKey)
            }
          />
        </div>
      </div>

      {/* ACCESS CONTROL GUARD: If report is disabled for client or role is insufficient */}
      {!reportAccess.allowed && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-3xl p-8 sm:p-12 text-center space-y-4 shadow-xl">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto shadow-inner">
              <Lock className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-900 dark:text-white">Financial Report Access Restricted</h3>
              <p className="text-xs text-rose-700 dark:text-rose-300 max-w-xl mx-auto mt-2 font-mono bg-rose-50 dark:bg-rose-950/50 py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-800">
                {reportAccess.reason || 'This financial report is not authorized for your organization or user role by Platform Site Admin policy.'}
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Platform Site Administrators can grant or revoke report permissions per client organization from the Multi-Campus Management Hub under <strong>Client Report Permissions</strong>.
            </div>
          </div>
        </div>
      )}

      {/* FORMAT #1: Renders LegacyReportsHub if provided, otherwise renders full Master Financial Suite */}
      {reportAccess.allowed && selectedFormat === 'format_1_main' && LegacyReportsHub && (
        <LegacyReportsHub />
      )}

      {/* A4 Printable Institutional Container for Format 1 (when Legacy is absent) and Formats 2–18 */}
      {reportAccess.allowed && (!LegacyReportsHub || selectedFormat !== 'format_1_main') && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
          <div
            ref={printRef}
            className="bg-white border-2 border-black rounded-xl p-6 sm:p-8 shadow-sm text-black"
          >
            <OfficialReportHeader
              formatNumber={activeFormatObj.number}
              title={activeFormatObj.fullTitle}
              subtitle={activeFormatObj.subtitle}
            />

            {/* FORMAT 1: MASTER INSTITUTIONAL FINANCIAL SUITE */}
            {selectedFormat === 'format_1_main' && (
              <div className="space-y-6">
                {/* Metric Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="border-2 border-black p-3 bg-slate-50">
                    <div className="text-[10px] font-black uppercase text-slate-600">Total Operating Revenue</div>
                    <div className="text-lg font-black font-mono mt-0.5 text-emerald-800">Rs. {formatNum(totals.revenue)}</div>
                  </div>
                  <div className="border-2 border-black p-3 bg-slate-50">
                    <div className="text-[10px] font-black uppercase text-slate-600">Total Operating Expenses</div>
                    <div className="text-lg font-black font-mono mt-0.5 text-rose-800">Rs. {formatNum(totals.expense)}</div>
                  </div>
                  <div className="border-2 border-black p-3 bg-slate-50">
                    <div className="text-[10px] font-black uppercase text-slate-600">Net Operating Surplus / (Deficit)</div>
                    <div className={`text-lg font-black font-mono mt-0.5 ${totals.revenue >= totals.expense ? 'text-emerald-800' : 'text-rose-800'}`}>
                      Rs. {formatNum(totals.revenue - totals.expense)}
                    </div>
                  </div>
                  <div className="border-2 border-black p-3 bg-slate-50">
                    <div className="text-[10px] font-black uppercase text-slate-600">Trial Balance Invariant</div>
                    <div className="text-xs font-black font-mono mt-1 text-slate-900">
                      {Math.abs(totals.closingDr - totals.closingCr) < 1 ? (
                        <span className="text-emerald-700 font-bold">✓ BALANCED (Rs. {formatNum(totals.closingDr)})</span>
                      ) : (
                        <span className="text-rose-700 font-bold">Δ Diff: Rs. {formatNum(Math.abs(totals.closingDr - totals.closingCr))}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sub-Format Navigation Tabs (Hidden in Print) */}
                <div className="flex flex-wrap gap-2 print:hidden border-b-2 border-black pb-3">
                  <button
                    type="button"
                    onClick={() => setFormat1Tab('trial_balance')}
                    className={`px-3 py-1.5 text-xs font-black uppercase rounded-lg border transition-all cursor-pointer ${
                      format1Tab === 'trial_balance'
                        ? 'bg-black text-white border-black'
                        : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    1. 8-Column Trial Balance
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat1Tab('profit_loss')}
                    className={`px-3 py-1.5 text-xs font-black uppercase rounded-lg border transition-all cursor-pointer ${
                      format1Tab === 'profit_loss'
                        ? 'bg-black text-white border-black'
                        : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    2. Profit & Loss Statement (P&L)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat1Tab('balance_sheet')}
                    className={`px-3 py-1.5 text-xs font-black uppercase rounded-lg border transition-all cursor-pointer ${
                      format1Tab === 'balance_sheet'
                        ? 'bg-black text-white border-black'
                        : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    3. Balance Sheet (Financial Position)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat1Tab('ledger_summary')}
                    className={`px-3 py-1.5 text-xs font-black uppercase rounded-lg border transition-all cursor-pointer ${
                      format1Tab === 'ledger_summary'
                        ? 'bg-black text-white border-black'
                        : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    4. Master General Ledger Summary
                  </button>
                </div>

                {/* Sub-Tab 1: 8-Column Trial Balance */}
                {format1Tab === 'trial_balance' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-black uppercase tracking-wider text-black">
                        Comprehensive 8-Column Institutional Trial Balance
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 print:hidden">
                        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => setTrialBalanceScope('active')}
                            className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                              trialBalanceScope === 'active'
                                ? 'bg-black text-white'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            Active COA ({activeAccountRows.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setTrialBalanceScope('with_tx')}
                            className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                              trialBalanceScope === 'with_tx'
                                ? 'bg-black text-white'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            With Transactions Only
                          </button>
                          <button
                            type="button"
                            onClick={() => setTrialBalanceScope('all')}
                            className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                              trialBalanceScope === 'all'
                                ? 'bg-black text-white'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            All COA ({accountAnalytics.length})
                          </button>
                        </div>
                        <span className="text-[11px] font-mono text-slate-600 tabular-nums">
                          Shown: {trialBalanceFilteredRows.length}
                        </span>
                      </div>
                    </div>
                    <div className="table-screen-scroll border-2 border-black">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-black text-white text-[10px] uppercase font-mono">
                            <th rowSpan={2} className="border border-slate-700 p-2 text-left w-20">Code</th>
                            <th rowSpan={2} className="border border-slate-700 p-2 text-left">Account Head</th>
                            <th rowSpan={2} className="border border-slate-700 p-2 text-left w-24">Category</th>
                            <th colSpan={2} className="border border-slate-700 p-1 text-center">Opening Balance</th>
                            <th colSpan={2} className="border border-slate-700 p-1 text-center">Period Movement</th>
                            <th colSpan={2} className="border border-slate-700 p-1 text-center">Closing Balance</th>
                          </tr>
                          <tr className="bg-slate-900 text-slate-200 text-[9px] uppercase font-mono">
                            <th className="border border-slate-700 p-1 text-right w-20">Dr</th>
                            <th className="border border-slate-700 p-1 text-right w-20">Cr</th>
                            <th className="border border-slate-700 p-1 text-right w-20">Dr</th>
                            <th className="border border-slate-700 p-1 text-right w-20">Cr</th>
                            <th className="border border-slate-700 p-1 text-right w-20">Dr</th>
                            <th className="border border-slate-700 p-1 text-right w-20">Cr</th>
                          </tr>
                        </thead>
                        <tbody>
                          {trialBalanceFilteredRows.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="p-6 text-center text-slate-500 italic">
                                No Chart of Accounts heads have posted transactions in this date range.
                              </td>
                            </tr>
                          ) : (
                            trialBalanceFilteredRows.map((r, idx) => (
                              <tr
                                key={r.head.id || r.head.code}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to drill down into underlying vouchers for this account"
                                className={`cursor-pointer transition-colors ${idx % 2 === 0 ? 'bg-white hover:bg-indigo-50/70' : 'bg-slate-50/70 hover:bg-indigo-50/70'}`}
                              >
                                <td className="border border-slate-300 p-2 font-mono font-bold text-indigo-800">{r.head.code}</td>
                                <td className="border border-slate-300 p-2 font-bold underline decoration-dotted underline-offset-2">{r.head.name}</td>
                                <td className="border border-slate-300 p-2 font-mono text-[10px] text-slate-600">{r.head.category}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">{r.openDr ? formatNum(r.openDr) : '—'}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">{r.openCr ? formatNum(r.openCr) : '—'}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono font-semibold tabular-nums">{r.periodDr ? formatNum(r.periodDr) : '—'}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono font-semibold tabular-nums">{r.periodCr ? formatNum(r.periodCr) : '—'}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono font-black tabular-nums">{r.closingDr ? formatNum(r.closingDr) : '—'}</td>
                                <td className="border border-slate-300 p-2 text-right font-mono font-black tabular-nums">{r.closingCr ? formatNum(r.closingCr) : '—'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-black text-white font-mono text-xs font-black">
                            <td colSpan={3} className="border border-black p-2.5 uppercase">Consolidated Totals</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.openDr)}</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.openCr)}</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.periodDr)}</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.periodCr)}</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.closingDr)}</td>
                            <td className="border border-black p-2.5 text-right tabular-nums">{formatNum(trialBalanceFilteredTotals.closingCr)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}

                {/* Sub-Tab 2: Profit & Loss Statement */}
                {format1Tab === 'profit_loss' && (
                  <div className="space-y-4">
                    <h3 className="text-sm font-black uppercase tracking-wider text-black">
                      Comprehensive Statement of Profit & Loss (Income & Expenditure)
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Operating Revenues */}
                      <div className="border-2 border-black p-4 space-y-3">
                        <div className="border-b-2 border-black pb-1.5 flex justify-between items-center font-black uppercase text-xs">
                          <span>A. Operating Revenues & Inflows</span>
                          <span className="font-mono">Amount (PKR)</span>
                        </div>
                        <div className="space-y-1.5">
                          {activeAccountRows
                            .filter((r) => r.head.category === 'Revenue')
                            .map((r) => (
                              <div
                                key={r.head.id}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to inspect underlying vouchers"
                                className="flex justify-between text-xs py-1 px-1 -mx-1 rounded border-b border-slate-200 cursor-pointer hover:bg-indigo-50/70 transition-colors"
                              >
                                <span className="font-medium underline decoration-dotted underline-offset-2">{r.head.name} ({r.head.code})</span>
                                <span className="font-mono font-bold">Rs. {formatNum(Math.max(0, r.closingCr - r.closingDr))}</span>
                              </div>
                            ))}
                        </div>
                        <div className="border-t-2 border-black pt-2 flex justify-between text-xs font-black uppercase">
                          <span>Total Operating Revenues</span>
                          <span className="font-mono text-emerald-800">Rs. {formatNum(totals.revenue)}</span>
                        </div>
                      </div>

                      {/* Operating Expenditures */}
                      <div className="border-2 border-black p-4 space-y-3">
                        <div className="border-b-2 border-black pb-1.5 flex justify-between items-center font-black uppercase text-xs">
                          <span>B. Operating Expenditures & Disbursements</span>
                          <span className="font-mono">Amount (PKR)</span>
                        </div>
                        <div className="space-y-1.5">
                          {activeAccountRows
                            .filter((r) => r.head.category === 'Expense')
                            .map((r) => (
                              <div
                                key={r.head.id}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to inspect underlying vouchers"
                                className="flex justify-between text-xs py-1 px-1 -mx-1 rounded border-b border-slate-200 cursor-pointer hover:bg-indigo-50/70 transition-colors"
                              >
                                <span className="font-medium underline decoration-dotted underline-offset-2">{r.head.name} ({r.head.code})</span>
                                <span className="font-mono font-bold">Rs. {formatNum(Math.max(0, r.closingDr - r.closingCr))}</span>
                              </div>
                            ))}
                        </div>
                        <div className="border-t-2 border-black pt-2 flex justify-between text-xs font-black uppercase">
                          <span>Total Operating Expenditures</span>
                          <span className="font-mono text-rose-800">Rs. {formatNum(totals.expense)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="border-2 border-black p-4 bg-slate-50 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-black uppercase text-slate-700">Net Operating Surplus / (Deficit) for the Period</div>
                        <div className="text-[11px] text-slate-500">Total Operating Revenues minus Total Operating Expenditures</div>
                      </div>
                      <div className={`text-xl font-black font-mono ${totals.revenue >= totals.expense ? 'text-emerald-800' : 'text-rose-800'}`}>
                        Rs. {formatNum(totals.revenue - totals.expense)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-Tab 3: Balance Sheet */}
                {format1Tab === 'balance_sheet' && (
                  <div className="space-y-4">
                    <h3 className="text-sm font-black uppercase tracking-wider text-black">
                      Classified Statement of Financial Position (Balance Sheet)
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Assets */}
                      <div className="border-2 border-black p-4 space-y-3">
                        <div className="border-b-2 border-black pb-1.5 flex justify-between items-center font-black uppercase text-xs">
                          <span>Institutional Assets</span>
                          <span className="font-mono">Amount (PKR)</span>
                        </div>
                        <div className="space-y-1.5">
                          {activeAccountRows
                            .filter((r) => r.head.category === 'Asset')
                            .map((r) => (
                              <div
                                key={r.head.id}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to inspect underlying vouchers"
                                className="flex justify-between text-xs py-1 px-1 -mx-1 rounded border-b border-slate-200 cursor-pointer hover:bg-indigo-50/70 transition-colors"
                              >
                                <span className="font-medium underline decoration-dotted underline-offset-2">{r.head.name} ({r.head.code})</span>
                                <span className="font-mono font-bold">Rs. {formatNum(Math.max(0, r.closingDr - r.closingCr))}</span>
                              </div>
                            ))}
                        </div>
                        <div className="border-t-2 border-black pt-2 flex justify-between text-xs font-black uppercase bg-slate-50 p-2">
                          <span>Total Institutional Assets</span>
                          <span className="font-mono">Rs. {formatNum(totals.assets)}</span>
                        </div>
                      </div>

                      {/* Liabilities & Equity */}
                      <div className="border-2 border-black p-4 space-y-3">
                        <div className="border-b-2 border-black pb-1.5 flex justify-between items-center font-black uppercase text-xs">
                          <span>Liabilities & Institutional Capital</span>
                          <span className="font-mono">Amount (PKR)</span>
                        </div>
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Current & Long-Term Liabilities</div>
                          {activeAccountRows
                            .filter((r) => r.head.category === 'Liability')
                            .map((r) => (
                              <div
                                key={r.head.id}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to inspect underlying vouchers"
                                className="flex justify-between text-xs py-1 px-1 -mx-1 rounded border-b border-slate-200 cursor-pointer hover:bg-indigo-50/70 transition-colors"
                              >
                                <span className="font-medium underline decoration-dotted underline-offset-2">{r.head.name} ({r.head.code})</span>
                                <span className="font-mono font-bold">Rs. {formatNum(Math.max(0, r.closingCr - r.closingDr))}</span>
                              </div>
                            ))}
                          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider pt-2">Capital & Accumulated Surplus</div>
                          {activeAccountRows
                            .filter((r) => r.head.category === 'Equity')
                            .map((r) => (
                              <div
                                key={r.head.id}
                                onClick={() => setDrilldownAccountRow(r)}
                                title="Click to inspect underlying vouchers"
                                className="flex justify-between text-xs py-1 px-1 -mx-1 rounded border-b border-slate-200 cursor-pointer hover:bg-indigo-50/70 transition-colors"
                              >
                                <span className="font-medium underline decoration-dotted underline-offset-2">{r.head.name} ({r.head.code})</span>
                                <span className="font-mono font-bold">Rs. {formatNum(Math.max(0, r.closingCr - r.closingDr))}</span>
                              </div>
                            ))}
                          <div className="flex justify-between text-xs py-1 border-b border-slate-200 font-bold">
                            <span>Current Period Operating Surplus</span>
                            <span className="font-mono">Rs. {formatNum(totals.revenue - totals.expense)}</span>
                          </div>
                        </div>
                        <div className="border-t-2 border-black pt-2 flex justify-between text-xs font-black uppercase bg-slate-50 p-2">
                          <span>Total Liabilities & Capital</span>
                          <span className="font-mono">Rs. {formatNum(totals.liabilities + totals.equity + (totals.revenue - totals.expense))}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-Tab 4: General Ledger Summary */}
                {format1Tab === 'ledger_summary' && (
                  <div className="space-y-4">
                    <h3 className="text-sm font-black uppercase tracking-wider text-black">
                      Master General Ledger Activity & Balance Summary
                    </h3>
                    <div className="table-screen-scroll border-2 border-black">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-black text-white text-[10px] uppercase font-mono">
                            <th className="border border-slate-700 p-2 text-left">Code</th>
                            <th className="border border-slate-700 p-2 text-left">Account Title</th>
                            <th className="border border-slate-700 p-2 text-left">Category</th>
                            <th className="border border-slate-700 p-2 text-right">Debit Activity</th>
                            <th className="border border-slate-700 p-2 text-right">Credit Activity</th>
                            <th className="border border-slate-700 p-2 text-right">Net Closing Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeAccountRows.map((r, idx) => (
                            <tr
                              key={r.head.id}
                              onClick={() => setDrilldownAccountRow(r)}
                              title="Click to drill down into underlying vouchers for this account"
                              className={`cursor-pointer transition-colors ${idx % 2 === 0 ? 'bg-white hover:bg-indigo-50/70' : 'bg-slate-50 hover:bg-indigo-50/70'}`}
                            >
                              <td className="border border-slate-300 p-2 font-mono font-bold text-indigo-800">{r.head.code}</td>
                              <td className="border border-slate-300 p-2 font-bold underline decoration-dotted underline-offset-2">{r.head.name}</td>
                              <td className="border border-slate-300 p-2 font-mono text-[10px] text-slate-600">{r.head.category}</td>
                              <td className="border border-slate-300 p-2 text-right font-mono">{formatNum(r.periodDr)}</td>
                              <td className="border border-slate-300 p-2 text-right font-mono">{formatNum(r.periodCr)}</td>
                              <td className="border border-slate-300 p-2 text-right font-mono font-black">
                                {r.closingDr ? `Rs. ${formatNum(r.closingDr)} Dr` : r.closingCr ? `Rs. ${formatNum(r.closingCr)} Cr` : 'Rs. 0'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Dynamic 6-Signature Authorization Footer */}
                <div className="pt-4 border-t-2 border-black">
                  <OfficialSignatureFooter />
                </div>
              </div>
            )}

            {/* FORMAT 2: EXECUTIVE BOARD & TRUSTEE SUMMARY */}
            {selectedFormat === 'format_2_executive_board' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="border-2 border-black p-4">
                    <div className="text-[10px] font-black uppercase text-slate-600">
                      Total Operating Revenue
                    </div>
                    <div className="text-xl font-black font-mono mt-1">
                      Rs. {formatNum(totals.revenue)}
                    </div>
                  </div>
                  <div className="border-2 border-black p-4">
                    <div className="text-[10px] font-black uppercase text-slate-600">
                      Total Operating Expenditure
                    </div>
                    <div className="text-xl font-black font-mono mt-1">
                      Rs. {formatNum(totals.expense)}
                    </div>
                  </div>
                  <div className="border-2 border-black p-4 bg-slate-50">
                    <div className="text-[10px] font-black uppercase text-slate-600">
                      Net Surplus / (Deficit)
                    </div>
                    <div className="text-xl font-black font-mono mt-1">
                      Rs. {formatNum(totals.netSurplus)}
                    </div>
                  </div>
                  <div className="border-2 border-black p-4">
                    <div className="text-[10px] font-black uppercase text-slate-600">
                      Total Assets Position
                    </div>
                    <div className="text-xl font-black font-mono mt-1">
                      Rs. {formatNum(totals.assets)}
                    </div>
                  </div>
                </div>

                <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th className="border border-black p-2.5 text-left">Classification Group</th>
                      <th className="border border-black p-2.5 text-center">Active Heads</th>
                      <th className="border border-black p-2.5 text-right">Opening Dr (PKR)</th>
                      <th className="border border-black p-2.5 text-right">Period Movement Dr</th>
                      <th className="border border-black p-2.5 text-right">Period Movement Cr</th>
                      <th className="border border-black p-2.5 text-right">Closing Net Position</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'] as const).map(
                      (cat) => {
                        const rows = accountAnalytics.filter((a) => a.head.category === cat);
                        const opDr = rows.reduce((s, r) => s + r.openDr - r.openCr, 0);
                        const pDr = rows.reduce((s, r) => s + r.periodDr, 0);
                        const pCr = rows.reduce((s, r) => s + r.periodCr, 0);
                        const closeNet = rows.reduce(
                          (s, r) => s + (r.closingDr - r.closingCr),
                          0
                        );
                        return (
                          <tr key={cat} className="border-b border-black font-semibold">
                            <td className="border border-black p-2.5 font-black uppercase">
                              {cat} Accounts
                            </td>
                            <td className="border border-black p-2.5 text-center font-mono">
                              {rows.length}
                            </td>
                            <td className="border border-black p-2.5 text-right font-mono">
                              {formatNum(opDr)}
                            </td>
                            <td className="border border-black p-2.5 text-right font-mono">
                              {formatNum(pDr)}
                            </td>
                            <td className="border border-black p-2.5 text-right font-mono">
                              {formatNum(pCr)}
                            </td>
                            <td className="border border-black p-2.5 text-right font-mono font-black">
                              {formatNum(Math.abs(closeNet))} {closeNet >= 0 ? 'Dr' : 'Cr'}
                            </td>
                          </tr>
                        );
                      }
                    )}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {/* FORMAT 3: CHRONOLOGICAL DAILY DAYBOOK SCROLL */}
            {selectedFormat === 'format_3_daily_daybook' && (
              <div className="space-y-4">
                <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th className="border border-black p-2 text-center w-12">Sr#</th>
                      <th className="border border-black p-2 text-left">Date</th>
                      <th className="border border-black p-2 text-left">Voucher #</th>
                      <th className="border border-black p-2 text-center">Type</th>
                      <th className="border border-black p-2 text-left">Particulars / Account Lines</th>
                      <th className="border border-black p-2 text-right">Debit (PKR)</th>
                      <th className="border border-black p-2 text-right">Credit (PKR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scopedVouchers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-6 text-center font-semibold text-slate-500">
                          No vouchers recorded in the selected date range ({dateFrom} to {dateTo}).
                        </td>
                      </tr>
                    ) : (
                      scopedVouchers.map((tx, idx) => (
                        <tr key={tx.id} className="border-b border-black align-top">
                          <td className="border border-black p-2 text-center font-mono">
                            {idx + 1}
                          </td>
                          <td className="border border-black p-2 font-mono">{tx.date}</td>
                          <td className="border border-black p-2 font-mono font-bold">
                            {tx.voucherNo}
                          </td>
                          <td className="border border-black p-2 text-center font-mono font-bold">
                            {tx.voucherType}
                          </td>
                          <td className="border border-black p-2">
                            <div className="font-bold">{tx.narration}</div>
                            <div className="text-[11px] text-slate-600 mt-1 space-y-0.5">
                              {(tx.entries || []).map((e, i) => (
                                <div key={i} className="font-mono">
                                  [{e.accountCode}] {e.accountName}:{' '}
                                  {Number(e.debit) > 0
                                    ? `Dr ${formatNum(Number(e.debit))}`
                                    : `Cr ${formatNum(Number(e.credit))}`}
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="border border-black p-2 text-right font-mono font-bold">
                            {formatNum(Number(tx.totalDebit) || 0)}
                          </td>
                          <td className="border border-black p-2 text-right font-mono font-bold">
                            {formatNum(Number(tx.totalCredit) || 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 border-t-2 border-black font-black">
                      <td colSpan={5} className="border border-black p-2 text-right uppercase">
                        Daybook Grand Totals ({scopedVouchers.length} Vouchers)
                      </td>
                      <td className="border border-black p-2 text-right font-mono underline decoration-double">
                        {formatNum(
                          scopedVouchers.reduce((s, v) => s + (Number(v.totalDebit) || 0), 0)
                        )}
                      </td>
                      <td className="border border-black p-2 text-right font-mono underline decoration-double">
                        {formatNum(
                          scopedVouchers.reduce((s, v) => s + (Number(v.totalCredit) || 0), 0)
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              </div>
            )}

            {/* FORMAT 4: T-ACCOUNT (HORIZONTAL TWO-SIDED DR | CR) */}
            {selectedFormat === 'format_4_t_account' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-3 print:hidden">
                  <label className="text-xs font-bold">Filter T-Account Head:</label>
                  <input
                    type="text"
                    value={tAccountSearch}
                    onChange={(e) => setTAccountSearch(e.target.value)}
                    placeholder="Search account head by name or code..."
                    className="px-3 py-1.5 border border-black rounded text-xs font-medium w-64 bg-white focus:outline-none focus:ring-1 focus:ring-black"
                  />
                  <select
                    value={selectedTAccountId}
                    onChange={(e) => setSelectedTAccountId(e.target.value)}
                    className="px-3 py-1.5 border border-black rounded text-xs font-bold"
                  >
                    <option value="ALL">All Active Ledger Accounts ({activeAccountRows.length})</option>
                    {accountHeads
                      .filter((h) => {
                        const q = tAccountSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          h.name.toLowerCase().includes(q) ||
                          h.code.toLowerCase().includes(q) ||
                          (h.category || '').toLowerCase().includes(q)
                        );
                      })
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          [{h.code}] {h.name}
                        </option>
                      ))}
                  </select>
                </div>

                {activeAccountRows
                  .filter((r) => selectedTAccountId === 'ALL' || r.head.id === selectedTAccountId)
                  .slice(0, 15)
                  .map((item) => (
                    <div key={item.head.id} className="border-2 border-black">
                      <div className="bg-slate-100 border-b-2 border-black px-3 py-2 flex items-center justify-between text-xs font-black uppercase">
                        <span>
                          Dr. — [{item.head.code}] {item.head.name} ({item.head.category})
                        </span>
                        <span>Cr.</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x-2 divide-black text-xs">
                        {/* Left Debit Side */}
                        <div className="p-2.5">
                          <div className="text-[10px] font-black uppercase border-b border-black pb-1 mb-1.5 flex justify-between">
                            <span>Debit (Dr) Particulars</span>
                            <span>Amount (PKR)</span>
                          </div>
                          {item.openDr > 0 && (
                            <div className="flex justify-between font-mono py-0.5 font-semibold">
                              <span>To Balance b/d (Opening)</span>
                              <span>{formatNum(item.openDr)}</span>
                            </div>
                          )}
                          {item.drEntries.map((d, idx) => (
                            <div key={idx} className="flex justify-between font-mono py-0.5">
                              <span className="truncate pr-2">
                                {d.date} · {d.voucherNo} ({d.narration})
                              </span>
                              <span>{formatNum(d.amount)}</span>
                            </div>
                          ))}
                          <div className="mt-2 pt-1 border-t border-black flex justify-between font-mono font-black">
                            <span>Total Debit (Dr)</span>
                            <span>{formatNum(item.openDr + item.periodDr)}</span>
                          </div>
                        </div>

                        {/* Right Credit Side */}
                        <div className="p-2.5">
                          <div className="text-[10px] font-black uppercase border-b border-black pb-1 mb-1.5 flex justify-between">
                            <span>Credit (Cr) Particulars</span>
                            <span>Amount (PKR)</span>
                          </div>
                          {item.openCr > 0 && (
                            <div className="flex justify-between font-mono py-0.5 font-semibold">
                              <span>By Balance b/d (Opening)</span>
                              <span>{formatNum(item.openCr)}</span>
                            </div>
                          )}
                          {item.crEntries.map((c, idx) => (
                            <div key={idx} className="flex justify-between font-mono py-0.5">
                              <span className="truncate pr-2">
                                {c.date} · {c.voucherNo} ({c.narration})
                              </span>
                              <span>{formatNum(c.amount)}</span>
                            </div>
                          ))}
                          <div className="mt-2 pt-1 border-t border-black flex justify-between font-mono font-black">
                            <span>Total Credit (Cr)</span>
                            <span>{formatNum(item.openCr + item.periodCr)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="bg-slate-50 border-t border-black px-3 py-1.5 text-right text-xs font-mono font-black">
                        Closing Balance c/d:{' '}
                        {item.closingDr > 0
                          ? `Rs. ${formatNum(item.closingDr)} (Dr)`
                          : item.closingCr > 0
                          ? `Rs. ${formatNum(item.closingCr)} (Cr)`
                          : 'Rs. 0 (Nil)'}
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {/* FORMAT 5: 10-COLUMN STATUTORY AUDITOR WORKSHEET */}
            {selectedFormat === 'format_5_10col_worksheet' && (
              <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th rowSpan={2} className="border border-black p-1.5 text-left">
                        Code
                      </th>
                      <th rowSpan={2} className="border border-black p-1.5 text-left">
                        Account Head
                      </th>
                      <th colSpan={2} className="border border-black p-1.5 text-center">
                        Opening Balance
                      </th>
                      <th colSpan={2} className="border border-black p-1.5 text-center">
                        Period Movement
                      </th>
                      <th colSpan={2} className="border border-black p-1.5 text-center">
                        Closing Trial Balance
                      </th>
                      <th colSpan={2} className="border border-black p-1.5 text-center">
                        Income Stmt (P&L)
                      </th>
                      <th colSpan={2} className="border border-black p-1.5 text-center">
                        Balance Sheet
                      </th>
                    </tr>
                    <tr className="bg-slate-50 border-b-2 border-black font-bold font-mono">
                      <th className="border border-black p-1 text-right">Dr</th>
                      <th className="border border-black p-1 text-right">Cr</th>
                      <th className="border border-black p-1 text-right">Dr</th>
                      <th className="border border-black p-1 text-right">Cr</th>
                      <th className="border border-black p-1 text-right">Dr</th>
                      <th className="border border-black p-1 text-right">Cr</th>
                      <th className="border border-black p-1 text-right">Expense (Dr)</th>
                      <th className="border border-black p-1 text-right">Revenue (Cr)</th>
                      <th className="border border-black p-1 text-right">Assets (Dr)</th>
                      <th className="border border-black p-1 text-right">Liab/Eq (Cr)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeAccountRows.map((r) => (
                      <tr
                        key={r.head.id}
                        onClick={() => setDrilldownAccountRow(r)}
                        title="Click to inspect underlying vouchers"
                        className="border-b border-black font-mono cursor-pointer hover:bg-indigo-50/70 transition-colors"
                      >
                        <td className="border border-black p-1.5 font-bold text-indigo-800">{r.head.code}</td>
                        <td className="border border-black p-1.5 font-sans font-semibold underline decoration-dotted underline-offset-2">
                          {r.head.name}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.openDr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.openCr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.periodDr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.periodCr)}
                        </td>
                        <td className="border border-black p-1.5 text-right font-bold">
                          {formatNum(r.closingDr)}
                        </td>
                        <td className="border border-black p-1.5 text-right font-bold">
                          {formatNum(r.closingCr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.plDr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.plCr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.bsDr)}
                        </td>
                        <td className="border border-black p-1.5 text-right">
                          {formatNum(r.bsCr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 border-t-2 border-black font-black font-mono">
                      <td colSpan={2} className="border border-black p-1.5 text-right uppercase">
                        10-Column Totals
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.openDr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.openCr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.periodDr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.periodCr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.closingDr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.closingCr)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.expense)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.revenue)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.assets)}
                      </td>
                      <td className="border border-black p-1.5 text-right">
                        {formatNum(totals.liabilities + totals.equity)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* FORMAT 6: MONTH-WISE COMPARATIVE MATRIX */}
            {selectedFormat === 'format_6_monthly_matrix' && (
              <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th className="border border-black p-2 text-left">Code</th>
                      <th className="border border-black p-2 text-left">Account Head</th>
                      <th className="border border-black p-2 text-center">Type</th>
                      {monthColumns.map((m) => (
                        <th key={m.ym} className="border border-black p-2 text-right font-mono">
                          {m.label}
                        </th>
                      ))}
                      <th className="border border-black p-2 text-right">Row Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeAccountRows.map((r) => {
                      let rowSum = 0;
                      return (
                        <tr
                          key={r.head.id}
                          onClick={() => setDrilldownAccountRow(r)}
                          title="Click to inspect underlying vouchers"
                          className="border-b border-black cursor-pointer hover:bg-indigo-50/70 transition-colors"
                        >
                          <td className="border border-black p-2 font-mono font-bold text-indigo-800">
                            {r.head.code}
                          </td>
                          <td className="border border-black p-2 font-semibold underline decoration-dotted underline-offset-2">{r.head.name}</td>
                          <td className="border border-black p-2 text-center text-[11px]">
                            {r.head.category}
                          </td>
                          {monthColumns.map((m) => {
                            let monthAmt = 0;
                            scopedVouchers
                              .filter((tx) => (tx.date || '').startsWith(m.ym))
                              .forEach((tx) => {
                                (tx.entries || []).forEach((ent) => {
                                  if (
                                    ent.accountId === r.head.id ||
                                    ent.accountCode === r.head.code
                                  ) {
                                    monthAmt +=
                                      (Number(ent.debit) || 0) + (Number(ent.credit) || 0);
                                  }
                                });
                              });
                            rowSum += monthAmt;
                            return (
                              <td
                                key={m.ym}
                                className="border border-black p-2 text-right font-mono"
                              >
                                {formatNum(monthAmt)}
                              </td>
                            );
                          })}
                          <td className="border border-black p-2 text-right font-mono font-black">
                            {formatNum(rowSum)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* FORMAT 7: SEGREGATED 5-VOUCHER BOOKS REGISTER */}
            {selectedFormat === 'format_7_voucher_books' && (
              <div className="space-y-6">
                {(
                  [
                    { code: 'BPV', title: 'Bank Payment Voucher Book (BPV)' },
                    { code: 'BRV', title: 'Bank Receipt Voucher Book (BRV)' },
                    { code: 'CPV', title: 'Cash Payment Voucher Book (CPV)' },
                    { code: 'CRV', title: 'Cash Receipt Voucher Book (CRV)' },
                    { code: 'JV', title: 'Journal Voucher Book (JV)' },
                  ] as const
                ).map((book) => {
                  const list = scopedVouchers.filter((v) => v.voucherType === book.code);
                  const bookDr = list.reduce((s, v) => s + (Number(v.totalDebit) || 0), 0);
                  const bookCr = list.reduce((s, v) => s + (Number(v.totalCredit) || 0), 0);
                  return (
                    <div key={book.code} className="border-2 border-black">
                      <div className="bg-slate-100 border-b-2 border-black px-3 py-2 flex items-center justify-between text-xs font-black uppercase">
                        <span>{book.title}</span>
                        <span className="font-mono">
                          {list.length} Vouchers · Total: Rs. {formatNum(bookDr)}
                        </span>
                      </div>
                      <div className="table-screen-scroll">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-black font-bold">
                            <th className="border-r border-black p-2 text-left">Date</th>
                            <th className="border-r border-black p-2 text-left">Voucher #</th>
                            <th className="border-r border-black p-2 text-left">Narration</th>
                            <th className="border-r border-black p-2 text-right">Debit (PKR)</th>
                            <th className="p-2 text-right">Credit (PKR)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {list.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="p-3 text-center text-slate-500">
                                No {book.code} vouchers recorded in period.
                              </td>
                            </tr>
                          ) : (
                            list.map((v) => (
                              <tr key={v.id} className="border-b border-black">
                                <td className="border-r border-black p-2 font-mono">{v.date}</td>
                                <td className="border-r border-black p-2 font-mono font-bold">
                                  {v.voucherNo}
                                </td>
                                <td className="border-r border-black p-2">{v.narration}</td>
                                <td className="border-r border-black p-2 text-right font-mono">
                                  {formatNum(Number(v.totalDebit) || 0)}
                                </td>
                                <td className="p-2 text-right font-mono">
                                  {formatNum(Number(v.totalCredit) || 0)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-100 border-t border-black font-black font-mono">
                            <td colSpan={3} className="border-r border-black p-2 text-right">
                              {book.code} Book Subtotal
                            </td>
                            <td className="border-r border-black p-2 text-right">
                              {formatNum(bookDr)}
                            </td>
                            <td className="p-2 text-right">{formatNum(bookCr)}</td>
                          </tr>
                        </tfoot>
                      </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* FORMAT 8: MULTI-CAMPUS SIDE-BY-SIDE COLUMNAR FORMAT */}
            {selectedFormat === 'format_8_campus_columnar' && (
              <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th className="border border-black p-2 text-left">Code</th>
                      <th className="border border-black p-2 text-left">Account Head</th>
                      <th className="border border-black p-2 text-center">Category</th>
                      {scopedCampusList.length === 0 ? (
                        <th className="border border-black p-2 text-center">
                          No Campuses Created Yet
                        </th>
                      ) : (
                        scopedCampusList.map((c) => (
                          <th key={c.id} className="border border-black p-2 text-right">
                            {c.name} ({c.code})
                          </th>
                        ))
                      )}
                      <th className="border border-black p-2 text-right">Consolidated Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeAccountRows.map((r) => (
                      <tr
                        key={r.head.id}
                        onClick={() => setDrilldownAccountRow(r)}
                        title="Click to inspect underlying vouchers"
                        className="border-b border-black cursor-pointer hover:bg-indigo-50/70 transition-colors"
                      >
                        <td className="border border-black p-2 font-mono font-bold text-indigo-800">
                          {r.head.code}
                        </td>
                        <td className="border border-black p-2 font-semibold underline decoration-dotted underline-offset-2">{r.head.name}</td>
                        <td className="border border-black p-2 text-center">{r.head.category}</td>
                        {scopedCampusList.length === 0 ? (
                          <td className="border border-black p-2 text-center font-mono">0</td>
                        ) : (
                          scopedCampusList.map((c) => {
                            let cBal = 0;
                            (transactions || [])
                              .filter(
                                (tx) =>
                                  doesRecordMatchCampus(tx.campusId, c.id, campuses) &&
                                  tx.status !== 'Rejected'
                              )
                              .forEach((tx) => {
                                (tx.entries || []).forEach((ent) => {
                                  if (
                                    ent.accountId === r.head.id ||
                                    ent.accountCode === r.head.code
                                  ) {
                                    cBal +=
                                      (Number(ent.debit) || 0) - (Number(ent.credit) || 0);
                                  }
                                });
                              });
                            return (
                              <td
                                key={c.id}
                                className="border border-black p-2 text-right font-mono"
                              >
                                {formatNum(cBal)}
                              </td>
                            );
                          })
                        )}
                        <td className="border border-black p-2 text-right font-mono font-black">
                          {formatNum(Math.max(r.closingDr, r.closingCr))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* FORMAT 9: DEPARTMENTAL OPERATING EXPENSE SCHEDULE */}
            {selectedFormat === 'format_9_expense_pettycash' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-xs font-black uppercase mb-2">
                    General Ledger Operating Expense Heads (500-Series)
                  </h3>
                  <div className="table-screen-scroll">
                  <table className="w-full border-collapse border-2 border-black text-xs">
                    <thead>
                      <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                        <th className="border border-black p-2 text-left">Account Code</th>
                        <th className="border border-black p-2 text-left">Expense Head</th>
                        <th className="border border-black p-2 text-right">Opening Dr</th>
                        <th className="border border-black p-2 text-right">Period Expense Dr</th>
                        <th className="border border-black p-2 text-right">Closing Expense Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accountAnalytics
                        .filter((a) => a.head.category === 'Expense')
                        .slice(0, 25)
                        .map((r) => (
                          <tr
                            key={r.head.id}
                            onClick={() => setDrilldownAccountRow(r)}
                            title="Click to inspect underlying vouchers"
                            className="border-b border-black cursor-pointer hover:bg-indigo-50/70 transition-colors"
                          >
                            <td className="border border-black p-2 font-mono font-bold text-indigo-800">
                              {r.head.code}
                            </td>
                            <td className="border border-black p-2 font-semibold underline decoration-dotted underline-offset-2">
                              {r.head.name}
                            </td>
                            <td className="border border-black p-2 text-right font-mono">
                              {formatNum(r.openDr)}
                            </td>
                            <td className="border border-black p-2 text-right font-mono">
                              {formatNum(r.periodDr)}
                            </td>
                            <td className="border border-black p-2 text-right font-mono font-black">
                              {formatNum(r.closingDr)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              </div>
            )}

            {/* FORMAT 10: STATUTORY AUDIT CERTIFICATE & GROUP CONTROL SUMMARY */}
            {selectedFormat === 'format_10_audit_certificate' && (
              <div className="space-y-6">
                <div className="border-2 border-black p-4 bg-slate-50 text-xs leading-relaxed">
                  <div className="font-black uppercase text-sm mb-1">
                    Statutory Internal & External Audit Certification Statement
                  </div>
                  <p>
                    We hereby certify that the General Ledger registers and voucher books (BPV, BRV,
                    CPV, CRV, JV) of{' '}
                    <strong>{resolvedOrgBrand.name}</strong> (
                    <strong>{campusLabel}</strong>) for the period <strong>{dateFrom}</strong> to{' '}
                    <strong>{dateTo}</strong> have been examined in accordance with double-entry
                    accounting standards.
                  </p>
                </div>

                <div className="table-screen-scroll">
                <table className="w-full border-collapse border-2 border-black text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b-2 border-black font-black uppercase">
                      <th className="border border-black p-2.5 text-left">Main Control Code</th>
                      <th className="border border-black p-2.5 text-left">Account Classification</th>
                      <th className="border border-black p-2.5 text-center">Total Heads</th>
                      <th className="border border-black p-2.5 text-right">Closing Debit (PKR)</th>
                      <th className="border border-black p-2.5 text-right">Closing Credit (PKR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { code: '100', cat: 'Asset', label: '100 — ASSETS (Fixed & Current)' },
                      { code: '200', cat: 'Liability', label: '200 — LIABILITIES' },
                      { code: '300', cat: 'Equity', label: '300 — EQUITY & RESERVES' },
                      { code: '400', cat: 'Revenue', label: '400 — OPERATING REVENUE / INCOME' },
                      { code: '500', cat: 'Expense', label: '500 — OPERATING EXPENSES' },
                    ].map((grp) => {
                      const rows = accountAnalytics.filter((a) => a.head.category === grp.cat);
                      const dr = rows.reduce((s, r) => s + r.closingDr, 0);
                      const cr = rows.reduce((s, r) => s + r.closingCr, 0);
                      return (
                        <tr key={grp.code} className="border-b border-black font-semibold">
                          <td className="border border-black p-2.5 font-mono font-black">
                            {grp.code}
                          </td>
                          <td className="border border-black p-2.5 font-bold">{grp.label}</td>
                          <td className="border border-black p-2.5 text-center font-mono">
                            {rows.length}
                          </td>
                          <td className="border border-black p-2.5 text-right font-mono">
                            {formatNum(dr)}
                          </td>
                          <td className="border border-black p-2.5 text-right font-mono">
                            {formatNum(cr)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 border-t-2 border-black font-black font-mono">
                      <td colSpan={3} className="border border-black p-2.5 text-right uppercase">
                        Certified Trial Balance Control Totals
                      </td>
                      <td className="border border-black p-2.5 text-right underline decoration-double">
                        Rs. {formatNum(totals.closingDr)}
                      </td>
                      <td className="border border-black p-2.5 text-right underline decoration-double">
                        Rs. {formatNum(totals.closingCr)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                </div>
              </div>
            )}

            {/* FORMATS 11–18: EXTENDED MULTI-PATTERN TRIAL BALANCE, GENERAL LEDGER, P&L, BALANCE SHEET & CASH FLOW TEMPLATES */}
            {selectedFormat.startsWith('format_1') &&
              selectedFormat !== 'format_10_audit_certificate' && (
                <ExtendedLedgerAndTrialBalanceTemplates
                  selectedFormat={selectedFormat as ExtendedReportId}
                  accountAnalytics={accountAnalytics}
                  activeAccountRows={activeAccountRows}
                  scopedVouchers={scopedVouchers}
                  totals={totals}
                />
              )}

            <OfficialSignatureFooter />
          </div>
        </div>
      )}

      <ReportAccountDrilldownModal
        accountRow={drilldownAccountRow}
        scopedVouchers={scopedVouchers}
        campuses={campuses}
        dateFrom={dateFrom}
        dateTo={dateTo}
        activeCampusId={isCampusAdmin ? activeCampusId || currentCampusId : currentCampusId}
        isOpen={Boolean(drilldownAccountRow)}
        onClose={() => setDrilldownAccountRow(null)}
      />
    </div>
  );
};

