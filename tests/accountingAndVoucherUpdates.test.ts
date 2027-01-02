import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'rollup/parseAst';
import {
  formatAccountingNumber,
  formatAccountingInteger,
  formatAccountingPKR,
} from '../src/utils/accountingFormat';
import {
  extractAvailableExpenseCategories,
  filterAndGroupPettyCashExpenses,
  formatReportDisplayDate,
  buildAccountFilterSummaryLabel,
  buildPettyCashReportFileName,
  buildStyledPettyCashExpenseXlsx,
  buildPettyCashExpensePdfDoc,
} from '../src/utils/pettyCashExpenseReportExport';
import {
  extractVoucherAccountOptions,
  filterTransactionsBySelectedAccounts,
  buildVoucherLedgerStyledPayload,
  buildStyledInstitutionalXlsx,
  buildStyledInstitutionalPdfDoc,
} from '../src/utils/styledInstitutionalExport';
import {
  resolveExpenseDeptGroupCode,
  evaluateVoucherBudgetImpact,
  buildBudgetExceptionQuickNotePayload,
} from '../src/utils/budgetGuardrails';
import { buildBudgetVariancePdfFilename } from '../src/utils/budgetVariancePdfExport';
import {
  buildReplenishmentVoucherPayload,
  canUserApproveReplenishment,
  computeCampusReplenishmentSnapshot,
  computeNetworkReplenishmentSummary,
  generateReplenishmentVoucherNo,
  isReplenishmentVoucher,
} from '../src/utils/pettyCashReplenishment';
import { buildReplenishmentPdfFilename } from '../src/utils/pettyCashReplenishmentPdfExport';
import {
  buildPairedInterCampusTransferVouchers,
  canUserApproveInterCampusTransfer,
  computeInterCampusReconciliation,
  generateTransferRefCode,
  isInterCampusTransferVoucher,
  resolveInterCampusControlAccounts,
  resolveTransferMethodAccounts,
} from '../src/utils/interCampusTransfer';
import {
  LedgerSortState,
  nextLedgerSortState,
  sortLedgerTransactions,
} from '../src/utils/ledgerSort';
import {
  matchesLedgerSearch,
  filterLedgerTransactionsBySearch,
} from '../src/utils/ledgerSearch';
import { resolveOrganizationBrand } from '../src/utils/organizationBrand';
import {
  buildVouchersCsv,
  buildVouchersJson,
  parseVouchersImport,
  parseNumericAmount,
  buildPettyCashCsv,
  buildPettyCashJson,
  parsePettyCashImport,
} from '../src/utils/voucherPettyCashIo';
import {
  normalizeEditableLines,
  validateAndBuildUpdatedVoucher,
} from '../src/utils/voucherEditUtils';
import {
  mergeCloudCollections,
  sortRecordsByDateDesc,
  buildOrgScopedStateSlices,
  buildBoundedLiveStateSnapshot,
  computeRecordSyncSignature,
} from '../src/utils/cloudCollectionMerge';
import { computeSyncFingerprint } from '../src/services/realtimeSyncScheduler';
import {
  resolveEffectiveCampusScope,
  getAuthorizedCampusesForUser,
  filterRecordsByCampusScope,
  sortRecentRecordsDesc,
  resolveCanonicalCampusId,
  doesRecordMatchCampus,
  isClientOwnerUser,
} from '../src/utils/campusBinding';
import {
  filterCampusesForUser,
  filterTransactionsForUser,
  filterPettyCashForUser,
} from '../src/services/multiTenantDataService';
import {
  voucherChunkGenerator,
  streamCsvSlicesGenerator,
  voucherBatchWriteQueue,
  runVoucherBatchQueue,
  VoucherBatchProgress,
} from '../src/utils/voucherBatchQueue';
import {
  resolveChartOfAccountsAccess,
  isCreditNormalAccount,
  suggestNextAccountCode,
  buildNewAccountHeadPayload,
} from '../src/utils/coaPermissions';
import {
  buildChartOfAccountsTree,
  wouldCreateParentCycle,
  suggestNextHierarchyCode,
  buildChartOfAccountsCsv,
  collectAvailableSubGroups,
  collectExpandableTreeKeys,
  getTreeStats,
  splitTextForHighlight,
} from '../src/utils/coaHierarchy';
import {
  BACKUP_SNAPSHOTS_KEY,
  LAST_AUTO_BACKUP_KEY,
  buildCompactBackupJson,
  persistBackupSnapshotsQuotaSafe,
  safeLocalStorageSet,
} from '../src/utils/safeStorage';
import {
  STANDARDIZED_CAMPUS_COA_TEMPLATES,
  analyzeCoaTemplateImport,
  parseCustomCoaTemplateText,
  sortTemplateItemsParentsFirst,
  summarizeTemplateAccounts,
} from '../src/utils/coaTemplates';
import {
  OWNER_SETUP_PATHS,
  MODULE_TAB_TO_PATH,
  getPathForModuleTab,
  resolveModuleTabFromPath,
  isOwnerSetupLocation,
} from '../src/utils/appRoutes';
import {
  THEME_STORAGE_KEY,
  readStoredThemeMode,
} from '../src/context/ThemeContext';
import {
  canUserApproveVouchers,
  computeScopedDashboardNotifications,
  evaluateLowPettyCashAlert,
  evaluatePendingApprovalAlert,
} from '../src/utils/campusNotifications';
import {
  buildDailyCashflowSeries,
  classifyVoucherCashMovement,
} from '../src/utils/ledgerDailyCashflow';
import {
  buildCampusFiscalExpenditureTrendSeries,
  buildFiscalExpenditureTrendCsv,
  listAvailableFiscalYearStarts,
  pickDefaultFiscalYearStart,
} from '../src/utils/campusFiscalExpenditureTrends';
import {
  buildLedgerAuditCsv,
  buildLedgerLineItemsCsv,
  buildLedgerAuditXlsx,
  buildPettyCashAuditCsv,
  buildPettyCashAuditXlsx,
  computeCrc32,
  sanitizeSpreadsheetText,
  sanitizeXmlText,
  columnIndexToExcelLetters,
} from '../src/utils/ledgerAuditExport';
import {
  PLATFORM_UNASSIGNED_CLIENT_ID,
  filterUsersBySelectedClients,
  buildClientUserLoginCsv,
  buildClientUserLoginXlsx,
} from '../src/utils/clientUserLoginExport';
import { computeKpiTiltDegrees } from '../src/utils/kpiCardTilt';
import {
  QUICK_NOTE_LIMITS,
  QUICK_NOTE_PRIORITY_META,
  buildCashCountQuickNotePrefill,
  buildVoucherQuickNotePrefill,
  computeCrossLinkStats,
  countQuickNotesByPriority,
  filterLinkableCashCounts,
  filterLinkableVouchers,
  filterQuickNotes,
  findNotesLinkedToCashCount,
  findNotesLinkedToVoucher,
  getNextQuickNotePriority,
  isCashCountQuickNote,
  mergeQuickNotesLists,
  normalizeQuickNotePriority,
  resolveLinkedCashCountForNote,
  resolveLinkedVoucherForNote,
  resolveTargetCampusSelection,
  sanitizeQuickNotePayload,
  sortQuickNotes,
  splitTextByKeywords,
  summarizeQuickNotes,
} from '../src/utils/accountantQuickNotes';
import {
  buildAccountantNotesExportFilename,
  buildAccountantNotesPdfDocument,
  buildAccountantNotesSummaryMeta,
} from '../src/utils/accountantNotesExport';
import {
  buildBlockerAuditNotePrefills,
  buildPeriodLockKey,
  canOverridePeriodCloseBlockers,
  evaluateMonthClosingReadiness,
  getMonthDateBounds,
  isTransactionDateLockedByPolicy,
  listMonthsForFiscalPeriod,
  type CampusPeriodLockRecord,
} from '../src/utils/fiscalPeriodClosing';
import {
  buildBankDiscrepancyQuickNotePrefill,
  matchBankStatementLines,
  normalizeBankStatementDate,
  parseBankStatementCsv,
} from '../src/utils/bankStatementAutoMatch';
import { evaluateVoucherApprovalAuthorization } from '../src/services/approvalMatrixService';
import {
  evaluateMonthClosePendingAlert,
  evaluateOverdueCashCountAlert,
} from '../src/utils/campusNotifications';
import {
  computeYearEndRolloverPreview,
  evaluateFiscalYearClosingReadiness,
  findRetainedEarningsAccount,
  resolveNextFiscalPeriodDates,
} from '../src/utils/fiscalYearClosing';

const ROOT = process.cwd();
const readSource = (relPath: string) =>
  fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Update 2: negative balances display in parentheses across accountingFormat utilities and aplusEngine Q()', () => {
  assert.equal(formatAccountingNumber(-1250), '(1,250.00)');
  assert.equal(formatAccountingNumber(-1250.5), '(1,250.50)');
  assert.equal(formatAccountingNumber(1250), '1,250.00');
  assert.equal(formatAccountingNumber(0), '0.00');
  assert.equal(formatAccountingNumber(-0.001), '0.00');

  assert.equal(formatAccountingInteger(-1250), '(1,250)');
  assert.equal(formatAccountingInteger(1250), '1,250');
  assert.equal(formatAccountingInteger(0), '0');

  assert.equal(formatAccountingPKR(-1250), 'Rs. (1,250)');
  assert.equal(formatAccountingPKR(1250), 'Rs. 1,250');

  const engine = readSource('src/core/aplusEngine.js');
  assert.ok(
    engine.includes('return t<0?`(${n})`:n}function pn('),
    'aplusEngine number formatter should wrap negative amounts in parentheses'
  );

  const hub = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.ok(hub.includes('formatAccountingInteger'));
  assert.equal(hub.includes('formatNum(Math.abs(opDr))'), false);
  assert.equal(hub.includes('formatNum(Math.abs(cBal))'), false);

  const ext = readSource('src/components/ExtendedLedgerAndTrialBalanceTemplates.tsx');
  assert.ok(ext.includes('formatAccountingInteger'));

  const pdfGen = readSource('src/services/financialReportPdfGenerator.ts');
  assert.ok(pdfGen.includes('formatAccountingNumber'));

  const ledgerPdf = readSource('src/components/FullTransactionLedgerPdfExport.tsx');
  assert.ok(ledgerPdf.includes('formatAccountingInteger'));
});

test('Update 1: petty cash transactions remain internal-only and do not post GL vouchers or appear in financial reports', () => {
  const engine = readSource('src/core/aplusEngine.js');

  // Verify Pw (CorePettyCash) handlers no longer invoke GL addTransaction f(...)
  const pwStart = engine.indexOf('Pw=()=>{');
  assert.notEqual(pwStart, -1);
  const pwSlice = engine.slice(pwStart, pwStart + 5000);
  assert.equal(pwSlice.includes('VOUCHER_NUMBER_EXISTS'), false);
  assert.equal(pwSlice.includes('m(w.id'), false);
  assert.equal(pwSlice.includes('g(C.id)'), false);

  // Verify ft (replenishPettyCash) and ut (updatePettyCashBatch) do not create/update GL transactions
  const ftIdx = engine.indexOf('ft=(e,n,r,i,a)=>{');
  assert.notEqual(ftIdx, -1);
  const ftSlice = engine.slice(ftIdx, ftIdx + 650);
  assert.equal(ftSlice.includes('rt({'), false);

  const utIdx = engine.indexOf('ut=(e,r,i)=>{');
  assert.notEqual(utIdx, -1);
  const utSlice = engine.slice(utIdx, utIdx + 650);
  assert.equal(utSlice.includes('m('), false);
  assert.equal(utSlice.includes('voucherType:'), false);

  // Verify report engine excludes petty cash report sections & CSV columns
  assert.equal(engine.includes('Petty Cash Float (PKR),'), false);
  assert.equal(engine.includes('Include Petty Cash'), false);
  assert.equal(engine.includes('y.pettyCash'), false);

  // Verify MultiFormatReportsHub & financialReportPdfGenerator exclude petty cash register from reports
  const hub = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.equal(hub.includes('Part B: Petty Cash Imprest Register'), false);
  assert.equal(hub.includes('scopedPettyCash'), false);

  const sigMgr = readSource('src/components/ReportSignatureManager.tsx');
  assert.equal(sigMgr.includes('Expense & Petty Cash'), false);
});

test('Update 3: editing a transaction permits changing voucherType and enforces unique voucherNo on create & edit', () => {
  const engine = readSource('src/core/aplusEngine.js');
  assert.ok(engine.includes('VOUCHER_NUMBER_EXISTS') || engine.includes('already exists'));
  assert.ok(engine.includes('ot=(e,t)=>{'));

  const editModal = readSource('src/components/VoucherEditingModal.tsx');
  assert.ok(editModal.includes('formVoucherType'));
  assert.ok(editModal.includes('formVoucherNo'));
  assert.ok(editModal.includes('getNextVoucherNumber'));
  assert.ok(editModal.includes('voucherType: formVoucherType'));
  assert.ok(editModal.includes('voucherNo: cleanVoucherNo'));
  assert.ok(editModal.includes('is already assigned to another transaction'));

  const expressModal = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(expressModal.includes('transactions,'));
  assert.ok(expressModal.includes('already exists'));
  assert.ok(expressModal.includes('setGeneratedVoucherNo'));
});

test('Update 4: financial reports omit bottom narration and unnecessary boilerplate text', () => {
  const engine = readSource('src/core/aplusEngine.js');
  assert.equal(engine.includes('Official Physical Audit Record'), false);
  assert.equal(engine.includes('IAS 1 & IFRS COMPLIANT'), false);
  assert.equal(engine.includes('Closed into Institutional Capital Fund'), false);

  const hub = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.equal(hub.includes('Official Report Format #'), false);

  const pdfGen = readSource('src/services/financialReportPdfGenerator.ts');
  assert.equal(pdfGen.includes('Official Institutional Financial Report'), false);

  const ledgerPdf = readSource('src/components/FullTransactionLedgerPdfExport.tsx');
  assert.equal(ledgerPdf.includes('Double-Entry Verified'), false);
});

test('Update 5: QR code removed from vouchers and printable voucher columns fit single A4 page while preserving print header/footer', () => {
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  assert.equal(a4.includes('VoucherQRCodeBadge'), false);
  assert.equal(a4.includes('Verification Status'), false);
  assert.ok(a4.includes('max-w-[210mm]'));
  assert.ok(a4.includes('table-fixed'));
  assert.ok(a4.includes('break-inside-avoid'));
  assert.ok(a4.includes('voucher-print-table-wrapper'));
  assert.ok(a4.includes('voucher-print-header'));
  assert.ok(a4.includes('voucher-print-footer'));

  const detail = readSource('src/components/VoucherDetailModal.tsx');
  assert.equal(detail.includes('VoucherQRCodeBadge'), false);
  assert.ok(detail.includes('max-w-4xl'));
  assert.ok(detail.includes('table-fixed'));

  const engine = readSource('src/core/aplusEngine.js');
  assert.equal(engine.includes('VoucherQRCodeBadge'), false);
});

test('Update 6: newly created users resolve via email or username, dispatch verified login cleanly, and enforce manual login on refresh', () => {
  const secAuth = readSource('src/services/secureAuthentication.ts');
  assert.ok(secAuth.includes('.edu.pk'));
  assert.ok(secAuth.includes('aplus-verified-login'));
  assert.ok(secAuth.includes('memberships'));

  const firebaseSrc = readSource('src/firebase.ts');
  assert.ok(firebaseSrc.includes('inMemoryPersistence'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('hadAuthenticatedUserRef'));

  const syncSrc = readSource('src/services/globalUserSyncService.ts');
  assert.ok(syncSrc.includes(".replace(/\\//g, '_')"));
});

test('Regression Guard: every jsxs/jsxDEV call in aplusEngine.js passes static children as an Array', () => {
  const code = readSource('src/core/aplusEngine.js');
  const ast = parseAst(code);
  const bad: string[] = [];

  const isJsxsCallee = (callee: any): boolean => {
    if (!callee) return false;
    if (callee.type === 'Identifier') return callee.name === 'jsxs' || callee.name === 'jsxDEV';
    if (callee.type === 'MemberExpression') {
      return callee.property?.name === 'jsxs' || callee.property?.name === 'jsxDEV';
    }
    if (callee.type === 'SequenceExpression') {
      return isJsxsCallee(callee.expressions[callee.expressions.length - 1]);
    }
    return false;
  };

  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node.type === 'CallExpression' && isJsxsCallee(node.callee)) {
      const props = node.arguments?.[1];
      const ch =
        props?.type === 'ObjectExpression'
          ? props.properties.find(
              (p: any) =>
                p.type === 'Property' &&
                (p.key?.name === 'children' || p.key?.value === 'children')
            )
          : null;
      if (!ch || ch.value?.type !== 'ArrayExpression') {
        bad.push(code.slice(node.start, node.start + 140));
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (v && typeof v === 'object') walk(v);
    }
  };

  walk(ast);
  assert.deepEqual(bad, []);
});

test('Update 7: single-page A4 voucher export, bottom-only Sign Out, Account Head search, and non-blocking Petty Cash Delete', () => {
  const engine = readSource('src/core/aplusEngine.js');
  const topBar = readSource('src/components/AplusTopBar.tsx');
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  const css = readSource('src/index.css');
  const hub = readSource('src/components/MultiFormatReportsHub.tsx');
  const extMod = readSource('src/components/PlatformAdminExtendedModules.tsx');

  // 1. Voucher layout fits single A4 page per voucher without overflow clipping
  assert.ok(engine.includes('_vPages=e?.id===`vouchers-report-document`?Array.from(e.querySelectorAll(`.voucher-page-wrapper`)):[]'));
  assert.ok(engine.includes('Math.min(d/_cv.width,p/_cv.height)'));
  assert.ok(a4.includes('a4-voucher-sheet bg-white text-black max-w-[210mm]'));
  assert.ok(css.includes('.voucher-page-wrapper'));

  // 2. Top bar omits Sign Out; Sign Out appears in bottom footer and sidebar bottom
  assert.equal(topBar.includes('<span>Sign Out</span>'), false);
  assert.ok(engine.includes('onClick:()=>{_appLogout?.()},className:`px-3 py-1 rounded-lg bg-rose-50'));
  assert.ok(engine.includes('window.__APLUS_LOGOUT__?.()'));

  // 3. Account Head search filter on singleLedger & T-Account reports
  assert.ok(engine.includes('Search account head by name or code...'));
  assert.ok(hub.includes('Search account head by name or code...'));

  // 4. Petty cash Recent Transactions Delete works without blocked window.confirm
  const pwStart = engine.indexOf('Pw=()=>{');
  const pwEnd = engine.indexOf(',Yw=(');
  const pwFull = engine.slice(pwStart, pwEnd);
  assert.equal(pwFull.includes('window.confirm'), false);
  assert.ok(pwFull.includes('Recent Transactions ('));
  assert.ok(pwFull.includes('_confirmDelPc'));
  assert.ok(extMod.includes('deletePettyCashTransaction(pc.id)'));
});

test('Update 8: top-top organization/campus report header and contained short Particulars/Narration cells', () => {
  const engine = readSource('src/core/aplusEngine.js');
  const hub = readSource('src/components/MultiFormatReportsHub.tsx');

  // 1. Top-top text organization & campus header in Vw and MultiFormatReportsHub
  const vwStart = engine.indexOf('var Vw=');
  const vwEnd = engine.indexOf('Hw=e=>');
  const vwCode = engine.slice(vwStart, vwEnd);
  assert.ok(vwCode.includes('hideTopOrgBar:_hideTopOrgBar=!0'));
  assert.ok(vwCode.includes('!_hideTopOrgBar&&'));
  assert.equal(hub.includes('report-top-org-header'), false);

  // 2. Opening B/F rows keep Particulars/Narration strictly in its own column with short text (no colSpan:2)
  assert.equal(engine.includes('Balance Brought Forward from Previous Period'), false);
  assert.equal(engine.includes('Balance Brought Forward from Previous Fiscal Period'), false);
  assert.equal(engine.includes('Initial Balance b/f'), false);
  assert.ok(engine.includes('children:`Balance B/F`'));
  assert.ok(engine.includes('max-w-[240px] break-words'));
});

test('Update 9: single-line wide Description/Particulars voucher columns, Trial Balance with-transactions filter, and unified executive Sidebar', () => {
  const engine = readSource('src/core/aplusEngine.js');
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  const topBar = readSource('src/components/AplusTopBar.tsx');
  const hub = readSource('src/components/MultiFormatReportsHub.tsx');
  const css = readSource('src/index.css');

  // 1. Voucher table compact columns + wide single-line Description / Particulars
  assert.ok(a4.includes('w-[4%]'));
  assert.ok(a4.includes('w-[40%] text-left whitespace-nowrap'));
  assert.ok(a4.includes('whitespace-nowrap truncate'));
  assert.ok(engine.includes('w-[4%] text-center whitespace-nowrap'));
  assert.ok(engine.includes('w-[40%] text-left whitespace-nowrap'));
  assert.ok(engine.includes('whitespace-nowrap truncate'));

  // 2. Trial Balance COA-with-transactions filter option
  assert.ok(engine.includes('_tbScope'));
  assert.ok(engine.includes('With Transactions Only'));
  assert.ok(engine.includes('_tbTotals'));
  assert.ok(hub.includes("trialBalanceScope === 'with_tx'"));
  assert.ok(hub.includes('With Transactions Only'));

  // 3. Streamlined TopBar + unified executive Sidebar housing all tool actions cleanly
  assert.ok(topBar.includes('__APLUS_OPEN_TOOL__'));
  assert.equal(topBar.includes('<span>Platform Site Admin Hub</span>'), false);
  assert.equal(topBar.includes('<span>Restore Deleted COA</span>'), false);
  assert.equal(topBar.includes('<span>Sync to Cloud</span>'), false);

  const unStart = engine.indexOf('un=({');
  const unEnd = engine.indexOf(',dn=({', unStart);
  const sidebarCode = engine.slice(unStart, unEnd);
  assert.ok(sidebarCode.includes('Filter menu & tools...'));
  assert.ok(sidebarCode.includes('__APLUS_OPEN_TOOL__'));
  assert.ok(sidebarCode.includes('Platform Site Admin Hub'));
  assert.ok(sidebarCode.includes('Restore Deleted COA'));
  assert.ok(sidebarCode.includes('Sync to Cloud'));
  assert.equal(sidebarCode.includes('animate-pulse'), false);
  assert.ok(css.includes('.sidebar-hide-min'));
});

test('Update 10: toggleSidebarMinimized does not dispatch events inside a React state updater', () => {
  const app = readSource('src/App.tsx');
  const start = app.indexOf('const toggleSidebarMinimized');
  const end = app.indexOf('useEffect(() => {', start);
  const block = app.slice(start, end);
  assert.equal(block.includes('setIsSidebarMinimized((prev)'), false);
  assert.ok(block.includes('const next = !isSidebarMinimized;'));
  assert.ok(block.includes('setIsSidebarMinimized(next);'));
});

test('Update 11: PlatformSiteAdminHub matches screen height and enables scrollable main pane with no-scrollbar', () => {
  const app = readSource('src/App.tsx');
  const hub = readSource('src/components/PlatformSiteAdminHub.tsx');

  assert.ok(app.includes('h-screen overflow-hidden flex flex-col aurora-page-bg'));
  assert.equal(hub.includes('min-h-[820px]'), false);
  assert.equal(hub.includes('max-h-[700px]'), false);
  assert.ok(hub.includes('flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden'));
  assert.ok(hub.includes('<main className="flex-1 min-h-0 p-5 sm:p-6 overflow-y-auto no-scrollbar bg-[#F8F9FC] dark:bg-slate-950/60">'));
});

test('Update 12: .no-scrollbar class, Accord Ledger platform branding, and Platform Owner Setup option in login page', () => {
  const css = readSource('src/index.css');
  const html = readSource('index.html');
  const app = readSource('src/App.tsx');
  const login = readSource('src/components/DynamicCampusLoginPortal.tsx');
  const adminSvc = readSource('src/services/platformSiteAdminService.ts');
  const engine = readSource('src/core/aplusEngine.js');

  // 1. .no-scrollbar defined in index.css and applied across main containers
  assert.ok(css.includes('.no-scrollbar'));
  assert.ok(css.includes('scrollbar-width: none !important;'));
  assert.ok(css.includes('.no-scrollbar::-webkit-scrollbar'));
  assert.ok(html.includes('<html lang="en" class="no-scrollbar">'));
  assert.ok(app.includes('no-scrollbar'));
  assert.ok(css.includes('.smooth-scroll'));
  assert.ok(engine.includes('smooth-scroll'));

  // 2. Accord Ledger platform name across HTML, Platform settings, and Login Page
  assert.ok(html.includes('Accord Ledger'));
  assert.ok(adminSvc.includes("platformName: 'Accord Ledger'"));
  assert.ok(login.includes('Accord Ledger'));

  // 3. Platform Owner Setup lives on private hidden setup portal routes, not exposed on public login portal
  const ownerSetupPortal = readSource('src/components/OwnerClientSetupPortal.tsx');
  assert.ok(ownerSetupPortal.includes('Accord Ledger — Platform Owner Setup'));
  assert.equal(login.includes('Platform Owner Setup'), false);
  assert.equal(login.includes('setIsOwnerSetupOpen'), false);
});

test('Update 13: A4 and fallback voucher tables enforce colgroup column widths and executive sans-serif typography', () => {
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  const engine = readSource('src/core/aplusEngine.js');
  const css = readSource('src/index.css');

  // 1. Explicit <colgroup> before <thead> so table-fixed does not flatten column widths behind colSpan header row
  const colgroupPosA4 = a4.indexOf('<colgroup>');
  const theadPosA4 = a4.indexOf('<thead>', colgroupPosA4);
  assert.notEqual(colgroupPosA4, -1);
  assert.ok(theadPosA4 > colgroupPosA4);
  assert.ok(a4.includes('<col className="w-[40%]" />'));
  assert.ok(a4.includes('<col className="w-[9%]" />'));

  const colgroupPosEng = engine.indexOf('jsxs)(`colgroup`');
  const descPosEng = engine.indexOf('Description / Particulars');
  assert.notEqual(colgroupPosEng, -1);
  assert.ok(colgroupPosEng < descPosEng);

  // 2. Executive sans-serif voucher typography & crisp refined borders/shading
  assert.ok(a4.includes('a4-voucher-title font-sans font-extrabold'));
  assert.ok(a4.includes('bg-slate-100 text-slate-950'));
  assert.ok(a4.includes('leading-snug break-words'));
  assert.equal(a4.includes('a4-voucher-title font-serif'), false);
  assert.ok(css.includes('.a4-voucher-typo-10pt'));
  assert.ok(css.includes('font-size: 8.75pt;'));
});

test('Update 14: Level 2 Organization Owner can switch own campuses and open Consolidated Reports without cross-tenant leakage', () => {
  const auth = readSource('src/context/TenantAuthContext.tsx');
  const app = readSource('src/App.tsx');
  const reportsHub = readSource('src/components/MultiFormatReportsHub.tsx');
  const engine = readSource('src/core/aplusEngine.js');

  // 1. TenantAuthContext exposes isClientOwner and authorizedCampuses and does not branch-lock Level 2 owners
  assert.ok(auth.includes('isClientOwner: boolean;'));
  assert.ok(auth.includes('authorizedCampuses: Campus[];'));
  assert.ok(auth.includes('const canSwitchOwnCampuses = isSuper || isClientOwner;'));
  assert.ok(auth.includes('!canSwitchOwnCampuses && role === \'campus_admin\' && Boolean(activeCampusId)'));

  // 2. App.tsx Level 2 banner includes Consolidated All Own Campuses option and Consolidated Reports action
  assert.ok(app.includes('<option value="all">'));
  assert.ok(app.includes('Consolidated — All Own Campuses'));
  assert.ok(app.includes('Consolidated Reports'));
  assert.ok(app.includes("new CustomEvent('aplus-navigate-tab', { detail: { tab: 'reports' } })"));

  // 3. MultiFormatReportsHub isolates Consolidated Reports to authorizedCampusIdSet for Level 2 owners
  assert.ok(reportsHub.includes('isClientOwner &&'));
  assert.ok(reportsHub.includes('authorizedCampusIdSet.size > 0'));
  assert.ok(reportsHub.includes('!authorizedCampusIdSet.has(resolveCanonicalCampusId(tx.campusId, campuses))'));

  // 4. aplusEngine.js enables multi-campus switching & Consolidated Reports for Level 2 in header, sidebar, dashboard, and reports
  assert.ok(engine.includes('aplus-navigate-tab'));
  assert.ok(engine.includes('_canSwitchCampuses'));
  assert.ok(engine.includes('_dnCanAll'));
  assert.ok(engine.includes('Consolidated Reports'));
  assert.ok(engine.includes('_ywCanAll'));
  assert.ok(engine.includes('_eteCanAll'));
  assert.ok(engine.includes('_mwCanAll'));
  assert.ok(engine.includes('_pwCanAll'));
});

test('Update 15: Per-campus voucher/petty-cash counting isolation, Level 2 opening balances, and organization name/logo in financial reports', () => {
  // 1. resolveOrganizationBrand runtime resolution prioritizes active client name & logo, with campus/custom fallback
  const clientBrand = resolveOrganizationBrand({
    currentUser: { clientId: 'client-beacon', role: 'level_2_client_super_admin' },
    campus: {
      id: 'campus-sub-2',
      clientId: 'client-beacon',
      name: 'South Branch',
      code: 'SB-02',
      city: 'Lahore',
      address: '',
      phone: '',
      email: '',
      accountantName: '',
      pettyCashFloat: 50000,
      currentPettyCash: 50000,
      status: 'active',
    },
    campuses: [],
    currentCampusId: 'campus-sub-2',
    orgSettings: { schoolName: 'A+ School System' },
    clients: [
      {
        id: 'client-beacon',
        name: 'Beacon Horizon Academy',
        code: 'BHA',
        logoUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      } as any,
    ],
  });
  assert.equal(clientBrand.name, 'Beacon Horizon Academy');
  assert.equal(clientBrand.logoUrl, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');

  const campusLogoOverride = resolveOrganizationBrand({
    currentUser: { clientId: 'client-beacon' },
    campus: {
      id: 'campus-sub-2',
      clientId: 'client-beacon',
      name: 'South Branch',
      code: 'SB-02',
      city: 'Lahore',
      address: '',
      phone: '',
      email: '',
      accountantName: '',
      pettyCashFloat: 50000,
      currentPettyCash: 50000,
      status: 'active',
      logoType: 'upload',
      logoBase64: 'data:image/png;base64,CAMPUS_CUSTOM_LOGO',
    },
    orgSettings: { schoolName: 'Custom Settings School' },
    clients: [{ id: 'client-beacon', name: 'A+ School System', logoUrl: 'https://example.com/client.png' } as any],
  });
  assert.equal(campusLogoOverride.name, 'Custom Settings School');
  assert.equal(campusLogoOverride.logoUrl, 'data:image/png;base64,CAMPUS_CUSTOM_LOGO');

  // 2. Per-campus voucher & petty cash numbering + UI counting isolation
  const engine = readSource('src/core/aplusEngine.js');
  const topBar = readSource('src/components/AplusTopBar.tsx');
  const approvalHub = readSource('src/components/BulkVoucherApprovalHub.tsx');

  assert.ok(engine.includes('campusScoped=n&&n!==`all`?list.filter(x=>x.campusId===n):list'));
  assert.ok(engine.includes('pcScoped=e&&e!==`all`?h.filter(t=>t.campusId===e):h'));
  assert.ok(engine.includes('targetCid=e.campusId&&e.campusId!==`all`?e.campusId:(_userOwnTxCid||d)'));
  assert.ok(engine.includes('[w,y,txList]'));
  assert.ok(engine.includes('_prevPwG=(0,v.useRef)(g)'));
  assert.ok(engine.includes('let switched=_prevPwG.current!==g'));
  assert.ok(engine.includes('Safe Ledger & Float Replenishment (`,r.filter(x=>g===`all`||__doesRecordMatchCampus(x.campusId,g,e)).length,`)'));
  assert.ok(engine.includes('transactionCount:_iteTxCount,pettyCashCount:_itePcCount'));
  assert.ok(engine.includes('badge:_sbCampuses.length'));
  assert.ok(topBar.includes('effectivePendingScope'));
  assert.ok(approvalHub.includes('authorizedCampusIdSet'));

  // 3. Level 2 opening balances editability on sub-campuses
  assert.ok(engine.includes('_opEdit=Boolean(a||_opCanAll)'));
  assert.ok(engine.includes('!_opEdit&&(0,K.jsxs)(`div`'));
  assert.ok(engine.includes('_opEdit&&(0,K.jsxs)(`button`,{onClick:M'));

  // 4. Organization Name and Logo in financial reports and PDF exports
  const reportsHub = readSource('src/components/MultiFormatReportsHub.tsx');
  const pdfGen = readSource('src/services/financialReportPdfGenerator.ts');
  const ledgerPdf = readSource('src/components/FullTransactionLedgerPdfExport.tsx');

  assert.ok(reportsHub.includes('resolvedOrgBrand'));
  assert.ok(reportsHub.includes('resolvedOrgBrand.logoUrl'));
  assert.ok(reportsHub.includes('logoUrl: resolvedOrgBrand.logoUrl'));
  assert.ok(pdfGen.includes('resolvePdfLogoDataUrl'));
  assert.ok(ledgerPdf.includes('resolvedOrgBrand'));
  assert.ok(engine.includes('resolveOrganizationBrand as __resolveOrgBrand'));
  assert.ok(engine.includes('_vwBrand=__resolveOrgBrand'));
  assert.ok(engine.includes('_nwBrand=__resolveOrgBrand'));
  assert.ok(engine.includes('_awBrand=__resolveOrgBrand'));
  assert.ok(engine.includes('_jwBrand=__resolveOrgBrand'));
  assert.ok(engine.includes('_ywBrand=__resolveOrgBrand'));
});

test('Update 16: Luminous Aurora design system tokens and UI surfaces preserve print sheet integrity', () => {
  const html = readSource('index.html');
  const css = readSource('src/index.css');
  const app = readSource('src/App.tsx');
  const login = readSource('src/components/DynamicCampusLoginPortal.tsx');
  const topBar = readSource('src/components/AplusTopBar.tsx');
  const adminHub = readSource('src/components/PlatformSiteAdminHub.tsx');
  const ownerHub = readSource('src/components/ClientOwnerManagementHub.tsx');
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  const engine = readSource('src/core/aplusEngine.js');

  // 1. Typography & Luminous Aurora CSS tokens
  assert.ok(html.includes('Plus+Jakarta+Sans'));
  assert.ok(html.includes('#f8f9fc'));
  assert.ok(css.includes('.aurora-page-bg'));
  assert.ok(css.includes('.aurora-card'));
  assert.ok(css.includes('.aurora-sidebar-active'));
  assert.ok(css.includes('.aurora-btn-primary'));
  assert.ok(css.includes('.aurora-kpi-card'));
  assert.ok(css.includes('.aurora-kpi-violet'));
  assert.ok(css.includes('.aurora-kpi-amber'));
  assert.ok(css.includes('.aurora-kpi-emerald'));
  assert.ok(css.includes('.aurora-kpi-rose'));

  // 2. Key app shells use Luminous Aurora light canvas & active navigation pills
  assert.ok(app.includes('aurora-page-bg'));
  assert.ok(login.includes('aurora-page-bg'));
  assert.ok(login.includes('aurora-sidebar-active'));
  assert.ok(login.includes('border-[#E8ECF4]'));
  assert.ok(topBar.includes('bg-white/95'));
  assert.ok(adminHub.includes('aurora-sidebar-active'));
  assert.ok(adminHub.includes('aurora-kpi-violet'));
  assert.ok(ownerHub.includes('aurora-page-bg'));
  assert.ok(ownerHub.includes('aurora-sidebar-active'));
  assert.ok(engine.includes('aurora-sidebar-active'));
  assert.ok(engine.includes('aurora-kpi-violet'));
  assert.ok(engine.includes('aurora-page-bg'));

  // 3. Official printable A4 voucher & report templates remain crisp black-on-white
  assert.ok(a4.includes('a4-voucher-sheet bg-white text-black'));
  assert.ok(css.includes('@media print'));
});

test('Update 17: Voucher and Petty Cash CSV/JSON import & export round-trips, duplicate policy, and UI integration', () => {
  const sampleCampuses: any[] = [
    { id: 'c-main', code: 'MAIN', name: 'Main Campus', clientId: 'client-1' },
    { id: 'c-other', code: 'OTH', name: 'External Tenant', clientId: 'client-2' },
  ];
  const sampleHeads: any[] = [
    { id: 'acc-cash', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' },
    { id: 'acc-stat', code: '500-3-01', name: 'Stationery Expense', category: 'Expense' },
  ];

  // 1. Voucher CSV Export -> Parse Round-trip
  const sampleVouchers: any[] = [
    {
      id: 'tx-1',
      voucherNo: 'CPV-001',
      voucherType: 'CPV',
      campusId: 'c-main',
      date: '2026-11-30',
      narration: 'Markers, ink & registers',
      chequeNo: 'CASH-1',
      status: 'Approved',
      preparedBy: 'Accountant',
      totalDebit: 4500,
      totalCredit: 4500,
      entries: [
        { id: 'e1', accountId: 'acc-stat', accountCode: '500-3-01', accountName: 'Stationery Expense', description: 'Markers', debit: 4500, credit: 0 },
        { id: 'e2', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: 'Cash paid', debit: 0, credit: 4500 },
      ],
    },
  ];
  const voucherCsv = buildVouchersCsv(sampleVouchers, sampleCampuses);
  assert.ok(voucherCsv.includes('CPV-001'));
  assert.ok(voucherCsv.includes('"Markers, ink & registers"'));

  const voucherJson = buildVouchersJson(sampleVouchers, { campusScopeLabel: 'Main Campus' });
  const parsedFromJson = parseVouchersImport(voucherJson, {
    accountHeads: sampleHeads,
    campuses: sampleCampuses,
    allowedCampusIds: ['c-main'],
    defaultCampusId: 'c-main',
    duplicatePolicy: 'skip',
    existingVouchers: [{ voucherNo: 'CPV-001', campusId: 'c-main' }],
  });
  assert.equal(parsedFromJson.validItems.length, 0);
  assert.equal(parsedFromJson.skippedCount, 1);

  const renumbered = parseVouchersImport(voucherCsv, {
    accountHeads: sampleHeads,
    campuses: sampleCampuses,
    allowedCampusIds: ['c-main'],
    defaultCampusId: 'c-main',
    duplicatePolicy: 'auto_renumber',
    existingVouchers: [{ voucherNo: 'CPV-001', campusId: 'c-main' }],
  });
  assert.equal(renumbered.validItems.length, 1);
  assert.equal(renumbered.validItems[0].voucherNo, 'CPV-001-IMP-1');
  assert.equal(renumbered.validItems[0].totalDebit, 4500);

  // Cross-tenant rejection on vouchers for non-super-admin
  const crossTenantCsv = 'voucherNo,voucherType,campusId,date,debitAccountCode,creditAccountCode,amount,narration\nCPV-999,CPV,c-other,2026-11-30,500-3-01,100-4-01,500,Cross tenant attempt\n';
  const crossBlocked = parseVouchersImport(crossTenantCsv, {
    accountHeads: sampleHeads,
    campuses: sampleCampuses,
    allowedCampusIds: ['c-main'],
    defaultCampusId: 'c-main',
    isSuperAdmin: false,
  });
  assert.equal(crossBlocked.validItems.length, 0);
  assert.equal(crossBlocked.skippedCount, 1);

  // 2. Petty Cash CSV/JSON Export -> Parse Round-trip
  const samplePc: any[] = [
    {
      id: 'pc-1',
      voucherNo: 'PCV-001',
      campusId: 'c-main',
      date: '2026-11-30',
      type: 'Disbursement',
      payee: 'Al-Karam Book Depot',
      category: 'Stationery',
      accountId: 'acc-stat',
      accountCode: '500-3-01',
      amount: 2500,
      narration: 'Office paper & files',
      receiptNo: 'BILL-88',
      approvedBy: 'Principal',
    },
  ];
  const pcCsv = buildPettyCashCsv(samplePc, sampleCampuses);
  assert.ok(pcCsv.includes('PCV-001'));
  const pcJson = buildPettyCashJson(samplePc, { campusScopeLabel: 'Main Campus' });
  const parsedPc = parsePettyCashImport(pcJson, {
    accountHeads: sampleHeads,
    campuses: sampleCampuses,
    allowedCampusIds: ['c-main'],
    defaultCampusId: 'c-main',
    duplicatePolicy: 'skip',
    existingPettyCash: [],
  });
  assert.equal(parsedPc.validItems.length, 1);
  assert.equal(parsedPc.validItems[0].payee, 'Al-Karam Book Depot');
  assert.equal(parsedPc.validItems[0].amount, 2500);

  // 3. UI & Tool Dispatcher Wiring across Voucher, Petty Cash & Modals
  const topBar = readSource('src/components/AplusTopBar.tsx');
  const engine = readSource('src/core/aplusEngine.js');
  const bulkHub = readSource('src/components/BulkVoucherApprovalHub.tsx');
  const superModal = readSource('src/components/SuperAdminImportModal.tsx');

  assert.ok(topBar.includes("case 'voucher_import_export':"));
  assert.ok(topBar.includes("case 'petty_cash_import_export':"));
  assert.ok(topBar.includes('<VoucherPettyCashImportExportModal'));
  assert.ok(engine.includes("window.__APLUS_OPEN_TOOL__?.(`voucher_import_export`)"));
  assert.ok(engine.includes("window.__APLUS_OPEN_TOOL__?.(`petty_cash_import_export`)"));
  assert.ok(engine.includes('Import / Export Vouchers'));
  assert.ok(engine.includes('Import / Export Petty Cash'));
  assert.ok(bulkHub.includes("voucher_import_export"));
  assert.ok(superModal.includes('Export Vouchers CSV'));
  assert.ok(superModal.includes('Export Petty Cash CSV'));
});

test('Update 18: campus credentials receive full uncapped vouchers and petty cash without subcollection truncation', () => {
  // 1. Simulate live_state having 60 vouchers (e.g. July 2026 Khiali vouchers beyond the old 40-doc cap)
  // and 59 petty cash records (beyond the old 25-doc cap), while subcollection only had newer partial subset
  const masterVouchers = Array.from({ length: 60 }, (_, idx) => {
    const num = idx + 1;
    const isKhiali = num > 42;
    return {
      id: `v-${num}`,
      voucherNo: isKhiali ? `CRV-ASS-KH-01-26-${num - 42}` : `CPV-MAIN-26-${num}`,
      campusId: isKhiali ? 'c-khiali' : 'c-main',
      date: isKhiali ? '2026-07-02' : '2026-11-15',
      revision: 1,
      updatedAt: '2026-11-20T10:00:00.000Z',
    };
  });
  // Old subcollection only had the newest 40 main-campus vouchers
  const partialSubVouchers = [
    ...masterVouchers.slice(0, 40),
    // Plus a newer updated revision of v-10 from real-time edit
    { ...masterVouchers[9], status: 'Approved', revision: 3, updatedAt: '2026-12-01T08:00:00.000Z' },
  ];

  const mergedVouchers = sortRecordsByDateDesc(
    mergeCloudCollections(masterVouchers, partialSubVouchers, new Set(['v-59']), new Set(['v-60']))
  );
  // 60 - 2 deleted (v-59 in trashIds, v-60 in removedIds) = 58 retained (including 16 Khiali July 2026 vouchers)
  assert.equal(mergedVouchers.length, 58);
  const khialiRetained = mergedVouchers.filter((v) => v.campusId === 'c-khiali');
  assert.equal(khialiRetained.length, 16);
  const v10 = mergedVouchers.find((v) => v.id === 'v-10') as any;
  assert.equal(v10?.revision, 3);
  assert.equal(v10?.status, 'Approved');
  assert.equal(mergedVouchers.some((v) => v.id === 'v-59' || v.id === 'v-60'), false);

  // 2. Petty Cash (>25 items, e.g., 59 items where subcollection previously capped at 25)
  const masterPetty = Array.from({ length: 59 }, (_, i) => ({
    id: `pc-${i + 1}`,
    campusId: 'c-khiali',
    date: '2026-07-10',
  }));
  const partialSubPetty = masterPetty.slice(0, 25);
  const mergedPetty = mergeCloudCollections(masterPetty, partialSubPetty, new Set());
  assert.equal(mergedPetty.length, 59);

  // 3. Multi-org slicing: non-super-admin remains isolated, super admin routes each org cleanly
  const multiState = {
    campuses: [
      { id: 'c-aplus-kh', clientId: 'client-aplus', name: 'Khiali' },
      { id: 'c-other-1', clientId: 'client-other', name: 'Other School' },
    ],
    transactions: [
      { id: 't1', campusId: 'c-aplus-kh', clientId: 'client-aplus' },
      { id: 't2', campusId: 'c-other-1', clientId: 'client-other' },
    ],
    pettyCashTransactions: [
      { id: 'p1', campusId: 'c-aplus-kh', clientId: 'client-aplus' },
      { id: 'p2', campusId: 'c-other-1', clientId: 'client-other' },
    ],
  };

  const tenantSlices = buildOrgScopedStateSlices(multiState, 'client-aplus', false);
  assert.equal(tenantSlices.size, 1);
  assert.equal(tenantSlices.get('client-aplus')?.transactions.length, 1);
  assert.equal(tenantSlices.get('client-aplus')?.transactions[0].id, 't1');

  const superSlices = buildOrgScopedStateSlices(multiState, 'client-aplus', true, [
    { id: 'client-aplus' },
    { id: 'client-other' },
  ]);
  assert.equal(superSlices.get('client-aplus')?.transactions.length, 1);
  assert.equal(superSlices.get('client-other')?.transactions.length, 1);
  assert.equal(superSlices.get('client-other')?.transactions[0].id, 't2');

  // 4. Verify firebaseSync.ts removed truncation caps & uses chunked batch commits + backfill
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);
  assert.equal(syncSrc.includes('.slice(0, 25)'), false);
  assert.equal(syncSrc.includes('.slice(0, 20)'), false);
  assert.equal(syncSrc.includes('.slice(0, 30)'), false);
  assert.ok(syncSrc.includes('commitBatchedSetOps'));
  assert.ok(syncSrc.includes('activeSyncGeneration'));
  assert.ok(syncSrc.includes('fetchOrgCollectionsFromFirestore'));

  // 5. Verify aplusEngine.js stamps clientId, resolves code/id/permittedCampusIds, and parses cleanly
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('clientId:_txCampClientId'));
  assert.ok(engineSrc.includes('_iteMatchedC'));
  assert.ok(engineSrc.includes('_mwMatchedC'));

  const bulkSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(bulkSrc.includes('resolveBranchCampusId'));
});

test('Update 19: voucher edit option and resilient batch voucher import without TDZ crash or throttling stall', () => {
  const sampleHeads: any[] = [
    { id: 'acc-cash', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' },
    { id: 'acc-exp', code: '500-3-01', name: 'Stationery Expense', category: 'Expense' },
  ];
  const sampleCampuses: any[] = [
    { id: 'campus-khiali', code: 'ASS-KH-01', name: 'A + School System Khiali' },
    { id: 'campus-cvt', code: 'ASS-CVT-01', name: 'A + School System CVT' },
  ];

  // 1. Voucher Edit validation & Rejected -> Pending resubmission
  const rejectedVoucher: any = {
    id: 'tx-rej-1',
    voucherNo: 'CPV-AUG-003',
    voucherType: 'CPV',
    campusId: 'campus-khiali',
    date: '2026-08-08',
    chequeNo: 'CASH-AUG-003',
    narration: 'Kamti 3rd Installment',
    status: 'Rejected',
    rejectionReason: 'Supporting receipt missing',
    totalDebit: 150000,
    totalCredit: 150000,
    revision: 2,
    entries: [
      {
        id: 'l1',
        accountId: 'acc-exp',
        accountCode: '500-3-01',
        accountName: 'Stationery Expense',
        description: 'Installment',
        debit: 150000,
        credit: 0,
      },
      {
        id: 'l2',
        accountId: 'acc-cash',
        accountCode: '100-4-01',
        accountName: 'Cash in Hand',
        description: 'Cash paid',
        debit: 0,
        credit: 150000,
      },
    ],
  };

  const lines = normalizeEditableLines(rejectedVoucher.entries);
  assert.equal(lines.length, 2);

  // Unbalanced lines should be rejected
  const unbalanced = validateAndBuildUpdatedVoucher({
    originalVoucher: rejectedVoucher,
    draft: {
      voucherNo: 'CPV-AUG-003',
      voucherType: 'CPV',
      campusId: 'campus-khiali',
      date: '2026-08-08',
      chequeNo: 'CASH-AUG-003',
      narration: 'Kamti 3rd Installment',
      status: 'Rejected',
      entries: [lines[0], { ...lines[1], credit: 140000 }],
    },
    existingTransactions: [rejectedVoucher],
    accountHeads: sampleHeads,
  });
  assert.equal(unbalanced.ok, false);
  assert.ok(unbalanced.error?.includes('out of balance'));

  // Duplicate voucher number on SAME campus should be rejected, different campus allowed
  const otherSameCampus: any = {
    ...rejectedVoucher,
    id: 'tx-other',
    voucherNo: 'CPV-AUG-004',
  };
  const otherDiffCampus: any = {
    ...rejectedVoucher,
    id: 'tx-diff-campus',
    campusId: 'campus-cvt',
    voucherNo: 'CPV-AUG-005',
  };

  const dupSameCampus = validateAndBuildUpdatedVoucher({
    originalVoucher: rejectedVoucher,
    draft: {
      voucherNo: 'CPV-AUG-004',
      voucherType: 'CPV',
      campusId: 'campus-khiali',
      date: '2026-08-08',
      chequeNo: 'CASH-AUG-003',
      narration: 'Updated narration',
      status: 'Rejected',
      entries: lines,
    },
    existingTransactions: [rejectedVoucher, otherSameCampus, otherDiffCampus],
    accountHeads: sampleHeads,
  });
  assert.equal(dupSameCampus.ok, false);

  // Valid edit with Rejected -> Pending resubmission + revision bump
  const validEdit = validateAndBuildUpdatedVoucher({
    originalVoucher: rejectedVoucher,
    draft: {
      voucherNo: 'CPV-AUG-005',
      voucherType: 'CPV',
      campusId: 'campus-khiali',
      date: '2026-08-09',
      chequeNo: 'CASH-AUG-003-REV',
      narration: 'Kamti 3rd Installment (Receipt Attached)',
      status: 'Rejected',
      entries: lines,
    },
    existingTransactions: [rejectedVoucher, otherSameCampus, otherDiffCampus],
    accountHeads: sampleHeads,
    resubmitRejectedToPending: true,
    editedBy: 'ahmed',
  });
  assert.equal(validEdit.ok, true);
  assert.equal(validEdit.patch?.status, 'Pending');
  assert.equal(validEdit.patch?.revision, 3);
  assert.equal(validEdit.patch?.rejectionReason, undefined);
  assert.equal(validEdit.patch?.voucherNo, 'CPV-AUG-005');

  // 2. Edit Option UI wiring in Engine Ledger Table, Detail Modal & Bulk Hub
  const engineSrc = readSource('src/core/aplusEngine.js');
  const bulkSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  const detailSrc = readSource('src/components/VoucherDetailModal.tsx');
  const editModalSrc = readSource('src/components/VoucherEditModal.tsx');

  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__VoucherEditModal'));
  assert.ok(engineSrc.includes('Edit Voucher'));
  assert.ok(bulkSrc.includes('<VoucherEditModal'));
  assert.ok(detailSrc.includes('onEdit'));
  assert.ok(editModalSrc.includes('isReadOnlyUser'));

  // 3. Import TDZ bug fixed + Batch Import & numeric parsing for 120+ formatted vouchers
  assert.equal(
    engineSrc.includes('_txCampClientId=e.clientId||t.find(c=>c.id===targetCid)?.clientId||a?.clientId,t=new Date().toISOString()'),
    false,
    'rt must not shadow outer campuses variable t before initialization'
  );
  assert.ok(engineSrc.includes('addTransactionsBatch:rtBatch'));
  assert.ok(engineSrc.includes('addPettyCashTransactionsBatch:ctBatch'));
  assert.ok(engineSrc.includes('VBatch(created)'));
  assert.ok(engineSrc.includes('HBatch(created)'));

  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('async syncVouchersBatch('));
  assert.ok(syncSrc.includes('async syncPettyCashBatch('));

  const importExportSrc = readSource('src/components/VoucherPettyCashImportExportModal.tsx');
  assert.ok(importExportSrc.includes('addTransactionsBatch'));
  assert.ok(importExportSrc.includes('addPettyCashTransactionsBatch'));
  assert.ok(importExportSrc.includes('catch (err: any)'));

  const superImportSrc = readSource('src/components/SuperAdminImportModal.tsx');
  assert.ok(superImportSrc.includes('addTransactionsBatch'));
  assert.ok(superImportSrc.includes('parseNumericAmount'));

  assert.equal(parseNumericAmount('75,800.00'), 75800);
  assert.equal(parseNumericAmount('PKR 4,500'), 4500);

  // Large 120-voucher CSV with comma-formatted amounts parses cleanly without drops
  const csvLines = [
    'voucherNo,voucherType,campusId,date,debitAccountCode,creditAccountCode,amount,narration,chequeNo,status',
    ...Array.from({ length: 120 }, (_, i) => {
      const n = String(i + 1).padStart(3, '0');
      return `CPV-BULK-${n},CPV,campus-khiali,2026-09-01,500-3-01,100-4-01,"12,500.00",Bulk row ${n},CASH-${n},Approved`;
    }),
  ].join('\n');

  const parsed120 = parseVouchersImport(csvLines, {
    accountHeads: sampleHeads,
    campuses: sampleCampuses,
    allowedCampusIds: ['campus-khiali'],
    defaultCampusId: 'campus-khiali',
    duplicatePolicy: 'skip',
    existingVouchers: [],
    isSuperAdmin: false,
  });
  assert.equal(parsed120.errors.length, 0);
  assert.equal(parsed120.skippedCount, 0);
  assert.equal(parsed120.validItems.length, 120);
  assert.equal(parsed120.validItems[119].totalDebit, 12500);
});

test('Update 20: strict own-campus binding in voucher & refill entry, own-campus quick search isolation, and modal UI polish', () => {
  const campuses = [
    { id: 'campus-khiali', name: 'A + School System Khiali', code: 'ASS-KH-01', clientId: 'client-aplus', pettyCashFloat: 50000, currentPettyCash: 0 },
    { id: 'campus-cvt', name: 'A + School System CVT', code: 'ASS-CVT-02', clientId: 'client-aplus', pettyCashFloat: 50000, currentPettyCash: 12000 },
    { id: 'campus-apex-1', name: 'Apex Main Campus', code: 'APX-01', clientId: 'client-apex', pettyCashFloat: 50000, currentPettyCash: 30000 },
  ] as any[];

  const branchUser = {
    id: 'user-ahmed',
    username: 'ahmed',
    name: 'ahmed',
    role: 'campus_accountant',
    campusId: 'campus-khiali',
    clientId: 'client-aplus',
  } as any;

  const branchUserByCode = {
    id: 'user-code',
    username: 'khiali_acc',
    name: 'Khiali Accountant',
    role: 'campus_accountant',
    campusId: 'ASS-KH-01',
    clientId: 'client-aplus',
  } as any;

  const level2Owner = {
    id: 'user-owner',
    username: 'aplus_owner',
    name: 'Aplus Owner',
    role: 'level_2_client_super_admin',
    clientId: 'client-aplus',
    campusId: 'campus-khiali',
  } as any;

  const allVouchers = [
    { id: 'tx-1', voucherNo: 'CPV-AUG-017', campusId: 'campus-cvt', clientId: 'client-aplus', date: '2026-08-31', totalDebit: 27990 },
    { id: 'tx-2', voucherNo: 'CRV-AUG-020', campusId: 'campus-cvt', clientId: 'client-aplus', date: '2026-08-31', totalDebit: 173200 },
    { id: 'tx-3', voucherNo: 'CPV-KH-001', campusId: 'campus-khiali', clientId: 'client-aplus', date: '2026-08-15', totalDebit: 15000 },
    { id: 'tx-4', voucherNo: 'CPV-KH-002', campusId: 'campus-khiali', clientId: 'client-aplus', date: '2026-09-02', totalDebit: 22000 },
    { id: 'tx-5', voucherNo: 'APX-001', campusId: 'campus-apex-1', clientId: 'client-apex', date: '2026-09-03', totalDebit: 99000 },
  ] as any[];

  // 1. Branch-locked user ignores stale currentCampusId ('all' or another campus) and binds strictly to own campus
  const branchScope = resolveEffectiveCampusScope({
    campuses,
    currentUser: branchUser,
    isSuperAdmin: false,
    currentCampusId: 'campus-cvt',
  });
  assert.equal(branchScope.isBranchLocked, true);
  assert.equal(branchScope.canSwitchCampuses, false);
  assert.equal(branchScope.lockedCampusId, 'campus-khiali');
  assert.equal(branchScope.activeCampusId, 'campus-khiali');
  assert.deepEqual(
    branchScope.authorizedCampuses.map((c) => c.id),
    ['campus-khiali']
  );

  // Branch user with campus code instead of id still resolves accurately
  const codeScope = resolveEffectiveCampusScope({
    campuses,
    currentUser: branchUserByCode,
    isSuperAdmin: false,
    currentCampusId: 'all',
  });
  assert.equal(codeScope.lockedCampusId, 'campus-khiali');

  // 2. Quick search records strictly show own campus recent vouchers sorted descending
  const branchSearchResults = sortRecentRecordsDesc(
    filterRecordsByCampusScope(allVouchers, branchScope, branchUser)
  );
  assert.deepEqual(
    branchSearchResults.map((v) => v.voucherNo),
    ['CPV-KH-002', 'CPV-KH-001']
  );

  // 3. Level 2 Client Owner sees only own-org campuses and vouchers, never other tenants
  const ownerCampuses = getAuthorizedCampusesForUser({
    campuses,
    currentUser: level2Owner,
    isSuperAdmin: false,
  });
  assert.deepEqual(
    ownerCampuses.map((c) => c.id),
    ['campus-khiali', 'campus-cvt']
  );

  const ownerScope = resolveEffectiveCampusScope({
    campuses,
    currentUser: level2Owner,
    isSuperAdmin: false,
    currentCampusId: 'all',
  });
  const ownerVouchers = filterRecordsByCampusScope(allVouchers, ownerScope, level2Owner);
  assert.equal(ownerVouchers.some((v) => v.campusId === 'campus-apex-1'), false);
  assert.equal(ownerVouchers.length, 4);

  // 4. Component & Engine source checks
  const expressVoucherSrc = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(expressVoucherSrc.includes('resolveEffectiveCampusScope'));
  assert.ok(expressVoucherSrc.includes('canSelectCampus'));
  assert.ok(expressVoucherSrc.includes('tx.campusId === targetCampusId'));
  assert.equal(expressVoucherSrc.includes('⚡ Post & Save to Cloud'), false);
  assert.equal(expressVoucherSrc.includes('Overlay Mode'), false);
  assert.ok(expressVoucherSrc.includes('text-white cursor-pointer'));

  const expressPettySrc = readSource('src/components/ExpressPettyCashModal.tsx');
  assert.ok(expressPettySrc.includes('resolveEffectiveCampusScope'));
  assert.ok(expressPettySrc.includes('campus?.currentPettyCash ?? currentFloat'));
  assert.equal(expressPettySrc.includes('border-emerald-900'), false);
  assert.equal(expressPettySrc.includes('⚡ Record & Save to Cloud'), false);

  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('scopedSearchVouchers'));
  assert.ok(topBarSrc.includes('scopedSearchPettyCash'));
  assert.ok(topBarSrc.includes('searchScopeLabel'));

  const commandBarSrc = readSource('src/components/SmartCommandBar.tsx');
  assert.ok(commandBarSrc.includes('scopedTransactions'));
  assert.ok(commandBarSrc.includes('campusScope.canSwitchCampuses'));

  const globalSearchSrc = readSource('src/components/GlobalRecordSearchModule.tsx');
  assert.ok(globalSearchSrc.includes('isCampusAllowed'));
  assert.ok(globalSearchSrc.includes('canSwitchCampuses ?'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__getAuthorizedCampuses'));
  assert.ok(engineSrc.includes('__resolveCampusIdForUser'));
  assert.ok(engineSrc.includes('_pwResolvedOwn'));
  assert.ok(engineSrc.includes('_kwResolvedOwn'));
  assert.ok(engineSrc.includes('_eteResolvedOwn'));
});

test('Update 21: async-generator chunked voucher batch queue prevents memory spikes and A4 continuous report fixes overflow & repeated controls', async () => {
  const sampleHeads: any[] = [
    { id: 'acc-cash', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' },
    { id: 'acc-exp', code: '500-3-01', name: 'Stationery Expense', category: 'Expense' },
  ];
  const sampleCampuses: any[] = [
    { id: 'campus-khiali', code: 'ASS-KH-01', name: 'A + School System Khiali' },
  ];

  // 1. Synchronous chunk generator yields 7 slices for 250 items at chunkSize=40
  const items250 = Array.from({ length: 250 }, (_, idx) => idx + 1);
  const slices = Array.from(voucherChunkGenerator(items250, 40));
  assert.equal(slices.length, 7);
  assert.equal(slices[0].chunk.length, 40);
  assert.equal(slices[6].chunk.length, 10);

  // 2. Streaming CSV generator + async-generator batch queue writes 250 rows in 7 chunks without OOM
  const bigCsv = [
    'voucherNo,voucherType,campusId,date,debitAccountCode,creditAccountCode,amount,narration,chequeNo,status',
    ...Array.from({ length: 250 }, (_, idx) => {
      const n = String(idx + 1).padStart(4, '0');
      return `CPV-Q-${n},CPV,campus-khiali,2026-10-01,500-3-01,100-4-01,1500,"Batch queue item ${n}",CHQ-${n},Approved`;
    }),
  ].join('\n');

  const csvSlices: number[] = [];
  for await (const s of streamCsvSlicesGenerator(bigCsv, 50, async () => {})) {
    csvSlices.push(s.rowCount);
  }
  assert.deepEqual(csvSlices, [50, 50, 50, 50, 50]);

  const progressSnapshots: VoucherBatchProgress[] = [];
  const writtenChunks: number[] = [];
  const summary = await runVoucherBatchQueue(
    {
      rawInput: bigCsv,
      parseOptions: {
        accountHeads: sampleHeads,
        campuses: sampleCampuses,
        allowedCampusIds: ['campus-khiali'],
        defaultCampusId: 'campus-khiali',
        existingVouchers: [],
        isSuperAdmin: false,
      },
      chunkSize: 40,
      yieldDelayMs: 0,
      yieldFn: async () => {},
      commitBatch: (chunk) => {
        writtenChunks.push(chunk.length);
        return { importedCount: chunk.length, skippedCount: 0 };
      },
    },
    (p) => progressSnapshots.push(p)
  );

  assert.equal(summary.status, 'completed');
  assert.equal(summary.totalCount, 250);
  assert.equal(summary.importedCount, 250);
  assert.equal(summary.totalChunks, 7);
  assert.deepEqual(writtenChunks, [40, 40, 40, 40, 40, 40, 10]);
  assert.ok(progressSnapshots.length >= 7);
  assert.equal(progressSnapshots[progressSnapshots.length - 1].percent, 100);

  // 3. Mid-queue AbortController cancellation stops safely after chunk 2
  const abortController = new AbortController();
  let chunksBeforeAbort = 0;
  const gen = voucherBatchWriteQueue({
    rawInput: bigCsv,
    parseOptions: {
      accountHeads: sampleHeads,
      campuses: sampleCampuses,
      allowedCampusIds: ['campus-khiali'],
      defaultCampusId: 'campus-khiali',
      existingVouchers: [],
    },
    chunkSize: 40,
    yieldDelayMs: 0,
    yieldFn: async () => {},
    signal: abortController.signal,
    commitBatch: (chunk) => {
      chunksBeforeAbort++;
      if (chunksBeforeAbort >= 2) {
        abortController.abort();
      }
      return { importedCount: chunk.length, skippedCount: 0 };
    },
  });

  let cancelSummary: any = null;
  while (true) {
    const step = await gen.next();
    if (step.done) {
      cancelSummary = step.value;
      break;
    }
  }
  assert.equal(cancelSummary.status, 'cancelled');
  assert.equal(cancelSummary.importedCount, 80);

  // 4. Chunk failure isolation via commitSingleFallback
  const drafts = Array.from({ length: 5 }, (_, i) => ({
    voucherNo: `CPV-ERR-${i + 1}`,
    voucherType: 'CPV',
    campusId: 'campus-khiali',
    date: '2026-10-01',
    narration: 'Fallback test',
    status: 'Approved',
    totalDebit: 1000,
    totalCredit: 1000,
    entries: [],
  })) as any[];

  const fallbackSummary = await runVoucherBatchQueue({
    items: drafts,
    chunkSize: 5,
    yieldDelayMs: 0,
    yieldFn: async () => {},
    commitBatch: () => {
      throw new Error('Simulated batch error');
    },
    commitSingleFallback: (item) => {
      if (item.voucherNo === 'CPV-ERR-3') throw new Error('Bad row #3');
    },
  });
  assert.equal(fallbackSummary.importedCount, 4);
  assert.equal(fallbackSummary.failedCount, 1);
  assert.ok(fallbackSummary.errors[0].includes('Bad row #3'));

  // 5. UI Wiring & Contrast Fixes
  const bulkMgr = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(bulkMgr.includes('voucherBatchWriteQueue'));
  assert.ok(bulkMgr.includes("activePanel === 'batch_import_queue'"));
  assert.ok(bulkMgr.includes('AbortController'));
  assert.equal(bulkMgr.includes('text-sm font-black text-white">Authentication Required'), false);
  assert.equal(bulkMgr.includes('tracking-tight text-white'), false);
  assert.equal(bulkMgr.includes('text-sm font-bold text-white">Delete'), false);

  const ledgerPdf = readSource('src/components/FullTransactionLedgerPdfExport.tsx');
  assert.equal(ledgerPdf.includes('tracking-tight text-white'), false);

  // 6. A4 Voucher Layout & Continuous Print Studio Fixes
  const a4 = readSource('src/components/PrintableVoucherA4Layout.tsx');
  assert.ok(a4.includes('<col className="w-[12%]" />'));
  assert.ok(a4.includes('Ref / Chq'));
  assert.ok(a4.includes('grid grid-cols-12 divide-x divide-slate-800'));
  assert.ok(a4.includes('setPaddingPreset(initialPadding)'));
  assert.ok(a4.includes('setTypographyScale(initialTypo)'));

  const engine = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engine));
  assert.ok(engine.includes('showConfigureBar:!1,paddingPreset:_a4Pad,typographyScale:_a4Typo'));
  assert.ok(engine.includes('maxWidth:`210mm`'));
  assert.ok(engine.includes('A4 Density:'));
});

test('Update 22: Chart of Accounts creation unlocked for Level 1 & Level 2 Organization Owners with tenant-scoped balances and RBAC guards', () => {
  // 1. Permission Matrix Resolution
  const platformAdmin = {
    id: 'sa-1',
    username: 'superadmin',
    name: 'Platform Admin',
    role: 'super_admin',
    permissionLevel: 'level_1_platform_admin',
  } as any;
  const level1Perm = resolveChartOfAccountsAccess(platformAdmin, true);
  assert.equal(level1Perm.canCreate, true);
  assert.equal(level1Perm.canEdit, true);
  assert.equal(level1Perm.canDelete, true);
  assert.equal(level1Perm.canSwitchCampusValues, true);

  const clientOwner = {
    id: 'owner-maqsood',
    username: 'Maqsood',
    name: 'Maqsood',
    role: 'level_2_client_super_admin',
    permissionLevel: 'level_2_client_super_admin',
    clientId: 'client-aplus',
  } as any;
  const level2Perm = resolveChartOfAccountsAccess(clientOwner, false);
  assert.equal(level2Perm.canCreate, true);
  assert.equal(level2Perm.canEdit, true);
  assert.equal(level2Perm.canDelete, false);
  assert.equal(level2Perm.canDeleteCustom, true);
  assert.equal(level2Perm.canSyncOfficial, true);
  assert.equal(level2Perm.canSwitchCampusValues, true);

  const mainCampusAdmin = {
    id: 'main-1',
    username: 'main_admin',
    name: 'Main Admin',
    role: 'level_3_main_campus_admin',
    permissionLevel: 'level_3_main_campus_admin',
    campusId: 'campus-main',
    clientId: 'client-aplus',
  } as any;
  const level3Default = resolveChartOfAccountsAccess(mainCampusAdmin, false);
  assert.equal(level3Default.canCreate, false);
  assert.equal(level3Default.canSyncOfficial, true);

  const level3WithOverride = resolveChartOfAccountsAccess(mainCampusAdmin, false, {
    create_account_heads: { create: true, edit: true },
  });
  assert.equal(level3WithOverride.canCreate, true);
  assert.equal(level3WithOverride.canEdit, true);

  const branchUser = {
    id: 'br-1',
    username: 'khiali_acc',
    name: 'Khiali Accountant',
    role: 'campus_accountant',
    permissionLevel: 'level_5_branch_user',
    campusId: 'campus-khiali',
    clientId: 'client-aplus',
  } as any;
  const level5Perm = resolveChartOfAccountsAccess(branchUser, false);
  assert.equal(level5Perm.canCreate, false);
  assert.equal(level5Perm.canEdit, false);
  assert.equal(level5Perm.canDelete, false);

  // 2. Credit-Normal classification & Sequential code suggestion
  assert.equal(isCreditNormalAccount('Asset', '100-4-01', 'Cash & Bank', 'Cash in Hand'), false);
  assert.equal(isCreditNormalAccount('Asset', '100-2-01', 'Accumulated Depreciation', 'Accumulated Dep - Bldg'), true);
  assert.equal(isCreditNormalAccount('Expense', '500-3-01', 'Operating Expense', 'Utilities'), false);
  assert.equal(isCreditNormalAccount('Revenue', '400-1-01', 'Income', 'Tuition Fee'), true);
  assert.equal(isCreditNormalAccount('Liability', '200-1-01', 'Payable', 'Accounts Payable'), true);

  const suggested = suggestNextAccountCode(
    [
      { code: '500-3-01' },
      { code: '500-3-09' },
      { code: '100-1-01' },
    ],
    '500-3'
  );
  assert.equal(suggested, '500-3-10');

  // 3. New Account Head payload builder with campus-scoped opening balance (Dr vs Cr)
  const assetHead = buildNewAccountHeadPayload(
    {
      code: '100-1-25',
      accountId: 'SB-01',
      name: 'Interactive Smart Boards',
      category: 'Asset',
      type: 'Asset',
      mainCode: '100',
      mainAccount: 'Non-Current Assets',
      groupCode: '100-1',
      groupName: 'Fixed Assets',
      balance: 250000,
      campusId: 'campus-khiali',
    },
    {
      currentUser: clientOwner,
      activeCampusId: 'all',
      campuses: [{ id: 'campus-khiali' }, { id: 'campus-cvt' }],
    }
  );
  assert.equal(assetHead.code, '100-1-25');
  assert.equal(assetHead.accountId, 'SB-01');
  assert.equal(assetHead.clientId, 'client-aplus');
  assert.equal((assetHead as any).isCustom, true);
  assert.equal(assetHead.campusBalances?.['campus-khiali'], 250000);
  assert.equal(assetHead.campusDebitBalances?.['campus-khiali'], 250000);
  assert.equal(assetHead.campusCreditBalances?.['campus-khiali'], 0);

  const revenueHead = buildNewAccountHeadPayload(
    {
      code: '400-1-12',
      name: 'Robotics Club Fee',
      category: 'Revenue',
      type: 'Income',
      balance: 85000,
      campusId: 'campus-cvt',
    },
    {
      currentUser: clientOwner,
      campuses: [{ id: 'campus-khiali' }, { id: 'campus-cvt' }],
    }
  );
  assert.equal(revenueHead.campusCreditBalances?.['campus-cvt'], 85000);
  assert.equal(revenueHead.campusDebitBalances?.['campus-cvt'], 0);

  // 4. Engine & Component Integration Verification
  const engine = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engine));
  assert.ok(engine.includes('__resolveCoaAccess'));
  assert.ok(engine.includes('__buildNewAccountHead'));
  assert.ok(engine.includes('Create Account Head'));
  assert.ok(engine.includes('_zwCampuses'));
  assert.ok(engine.includes('aplus-open-create-coa'));
  assert.equal(
    engine.includes('if(!l)throw Error(`Access Denied: Only Super Administrators can create account heads.`)'),
    false
  );
  assert.equal(
    engine.includes('if(!s){ne({message:`Access Denied: Only Super Administrators can create account heads.`'),
    false
  );

  const ownerHub = readSource('src/components/ClientOwnerManagementHub.tsx');
  assert.ok(ownerHub.includes('aplus-open-create-coa'));
  assert.ok(ownerHub.includes('Chart of Accounts'));

  const expressModal = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(expressModal.includes('resolveChartOfAccountsAccess'));
  assert.ok(expressModal.includes('Create Account Head'));
});

test('Update 23: ChartOfAccountsManager supports hierarchical Parent/Child grouping, rollups, cycle detection, and AccountingContext persistence', () => {
  const sampleHeads: any[] = [
    {
      id: 'acc-bank-parent',
      code: '100-4-02',
      name: 'Bank Accounts Control',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      balance: 100000,
    },
    {
      id: 'acc-bank-hbl',
      code: '100-4-02-01',
      name: 'HBL Main Branch Operational',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-parent',
      parentAccountCode: '100-4-02',
      balance: 450000,
    },
    {
      id: 'acc-bank-meezan',
      code: '100-4-02-02',
      name: 'Meezan Bank Fee Collection',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-parent',
      parentAccountCode: '100-4-02',
      balance: 300000,
    },
    {
      id: 'acc-meezan-sub',
      code: '100-4-02-02-01',
      name: 'Meezan Digital Wallet Sub-Account',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-meezan',
      parentAccountCode: '100-4-02-02',
      balance: 50000,
    },
    {
      id: 'acc-util-1',
      code: '500-2-01',
      name: 'Electricity & WAPDA',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-2',
      groupName: 'Utilities Expense',
      balance: 45000,
    },
    {
      id: 'acc-custom-grp',
      code: '500-11-01',
      name: 'Robotics Lab Consumables',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-11',
      groupName: 'STEM Lab Expenses',
      balance: 18000,
    },
  ];

  // 1. Sub-group discovery merges standard groups + custom group (500-11)
  const subGroups = collectAvailableSubGroups(sampleHeads);
  assert.ok(subGroups.some((g) => g.groupCode === '500-11' && g.groupName === 'STEM Lab Expenses'));

  // 2. Hierarchical tree rollups (3 levels deep: parent -> child -> grandchild)
  const tree = buildChartOfAccountsTree(sampleHeads, {
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: (h) => (h.id === 'acc-bank-hbl' ? 3 : h.id === 'acc-meezan-sub' ? 2 : 0),
  });
  const assetsCat = tree.find((c) => c.def.mainCode === '100');
  assert.ok(assetsCat);
  assert.equal(assetsCat.accountCount, 4);
  assert.equal(assetsCat.rollupBalance, 900000);
  assert.equal(assetsCat.rollupVoucherCount, 5);

  const cashGroup = assetsCat.groups.find((g) => g.groupCode === '100-4');
  assert.ok(cashGroup);
  assert.equal(cashGroup.accounts.length, 1);
  const bankParentNode = cashGroup.accounts[0];
  assert.equal(bankParentNode.account.id, 'acc-bank-parent');
  assert.equal(bankParentNode.children.length, 2);
  assert.equal(bankParentNode.rollupBalance, 900000);
  const meezanNode = bankParentNode.children.find((n) => n.account.id === 'acc-bank-meezan');
  assert.ok(meezanNode);
  assert.equal(meezanNode.children.length, 1);
  assert.equal(meezanNode.rollupBalance, 350000);

  // 3. Cycle detection prevents attaching a parent to itself or any descendant
  assert.equal(wouldCreateParentCycle(sampleHeads, 'acc-bank-parent', 'acc-bank-parent'), true);
  assert.equal(wouldCreateParentCycle(sampleHeads, 'acc-bank-parent', 'acc-meezan-sub'), true);
  assert.equal(wouldCreateParentCycle(sampleHeads, 'acc-bank-hbl', 'acc-bank-parent'), false);

  // 4. Child code suggestion under parent vs sub-group
  assert.equal(
    suggestNextHierarchyCode(sampleHeads, '100-4-02', 'acc-bank-parent'),
    '100-4-02-03'
  );
  assert.equal(suggestNextHierarchyCode(sampleHeads, '500-2'), '500-2-02');

  // 5. Parent/child payload persistence & CSV export
  const createdChild = buildNewAccountHeadPayload(
    {
      code: '100-4-02-03',
      name: 'Allied Bank Escrow',
      category: 'Asset',
      mainCode: '100',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-parent',
      parentAccountCode: '100-4-02',
      balance: 25000,
    },
    { currentUser: { clientId: 'client-aplus' } as any }
  );
  assert.equal(createdChild.parentAccountId, 'acc-bank-parent');
  assert.equal(createdChild.parentAccountCode, '100-4-02');

  const csv = buildChartOfAccountsCsv(sampleHeads, {
    orgName: 'A+ School System',
    scopeLabel: 'Consolidated',
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: () => 0,
  });
  assert.ok(csv.includes('Parent Account Code'));
  assert.ok(csv.includes('100-4-02-01'));
  assert.ok(csv.includes('Bank Accounts Control'));

  // 6. Component & Engine integration verification
  const coaMgrSrc = readSource('src/components/ChartOfAccountsManager.tsx');
  assert.ok(coaMgrSrc.includes('useAccounting()'));
  assert.ok(coaMgrSrc.includes('addAccountHead('));
  assert.ok(coaMgrSrc.includes('updateAccountHead('));
  assert.ok(coaMgrSrc.includes('deleteAccountHead('));
  assert.ok(coaMgrSrc.includes('buildChartOfAccountsTree'));
  assert.ok(coaMgrSrc.includes('Parent Account'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('__APLUS_COA_MANAGER__ = ChartOfAccountsManager'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('window.__APLUS_COA_MANAGER__'));
});

test('Update 24: searchable collapsible tree-view preserves true rollups during search, highlights matches, supports tree focus filters & structural connectors', () => {
  const sampleHeads: any[] = [
    {
      id: 'acc-bank-ctrl',
      code: '100-4-02',
      name: 'Bank Accounts Control',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      balance: 100000,
    },
    {
      id: 'acc-hbl',
      code: '100-4-02-01',
      name: 'HBL Main Operational',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-ctrl',
      parentAccountCode: '100-4-02',
      balance: 450000,
      isCustom: true,
    },
    {
      id: 'acc-meezan',
      code: '100-4-02-02',
      name: 'Meezan Bank Fee Collection',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-bank-ctrl',
      parentAccountCode: '100-4-02',
      balance: 300000,
    },
    {
      id: 'acc-meezan-wallet',
      code: '100-4-02-02-01',
      name: 'Meezan Digital Wallet',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      parentAccountId: 'acc-meezan',
      parentAccountCode: '100-4-02-02',
      balance: 50000,
    },
    {
      id: 'acc-standalone-exp',
      code: '500-2-01',
      name: 'Electricity & WAPDA',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      groupCode: '500-2',
      groupName: 'Utilities Expense',
      balance: 0,
    },
  ];

  // 1. Highlight text splitting is case-insensitive and preserves exact casing
  const segments = splitTextForHighlight('Meezan Digital Wallet', 'wallet');
  assert.deepEqual(segments, [
    { text: 'Meezan Digital ', match: false },
    { text: 'Wallet', match: true },
  ]);

  // 2. Searching a grandchild keeps its full parent chain AND retains true unfiltered rollup balances
  const childSearchTree = buildChartOfAccountsTree(sampleHeads, {
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: () => 0,
    searchQuery: 'wallet',
  });
  assert.equal(childSearchTree.length, 1);
  const ctrlNode = childSearchTree[0].groups[0].accounts[0];
  assert.equal(ctrlNode.account.id, 'acc-bank-ctrl');
  assert.equal(ctrlNode.isDirectMatch, false);
  assert.equal(ctrlNode.hasMatchingDescendant, true);
  assert.equal(ctrlNode.rollupBalance, 900000); // True full subtree balance (100k + 450k + 300k + 50k)
  assert.equal(ctrlNode.totalDescendantCount, 3);
  assert.equal(ctrlNode.children.length, 1); // Only Meezan branch kept in chain, HBL sibling pruned
  assert.equal(ctrlNode.children[0].children[0].isDirectMatch, true);
  assert.deepEqual(ctrlNode.children[0].children[0].ancestorPathCodes, ['100-4-02', '100-4-02-02']);

  // 3. Searching a parent account retains its child subtree when includeDescendantsOfDirectMatch is active
  const parentSearchTree = buildChartOfAccountsTree(sampleHeads, {
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: () => 0,
    searchQuery: 'Bank Accounts Control',
  });
  assert.equal(parentSearchTree[0].groups[0].accounts[0].isDirectMatch, true);
  assert.equal(parentSearchTree[0].groups[0].accounts[0].children.length, 2);

  // 4. Tree mode filter: 'nested_only' isolates parent/child branches and omits flat standalone leaves
  const nestedTree = buildChartOfAccountsTree(sampleHeads, {
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: () => 0,
    treeModeFilter: 'nested_only',
  });
  assert.equal(nestedTree.length, 1);
  assert.equal(nestedTree[0].def.mainCode, '100');

  // 5. Tree stats & expandable key collection
  const fullTree = buildChartOfAccountsTree(sampleHeads, {
    getBalance: (h) => Number(h.balance) || 0,
    getVoucherCount: () => 0,
  });
  const stats = getTreeStats(fullTree);
  assert.equal(stats.totalNodes, 5);
  assert.equal(stats.parentNodeCount, 2); // acc-bank-ctrl & acc-meezan
  assert.equal(stats.nestedChildCount, 3);
  assert.equal(stats.maxDepth, 2);

  const keys = collectExpandableTreeKeys(fullTree);
  assert.deepEqual(keys.categoryCodes, ['100', '200', '300', '400', '500']);
  assert.deepEqual(keys.groupCodes, ['100-4', '500-2']);
  assert.deepEqual(keys.parentAccountIds, ['acc-bank-ctrl', 'acc-meezan']);

  // 6. Component UI verification: no inline style={} in ChartOfAccountsManager, highlights, tree focus, and search collapse overrides
  const coaMgrSrc = readSource('src/components/ChartOfAccountsManager.tsx');
  assert.equal(coaMgrSrc.includes('style={{'), false, 'Tree connector rails should use pure Tailwind without inline styles');
  assert.ok(coaMgrSrc.includes('HighlightText'));
  assert.ok(coaMgrSrc.includes('treeModeFilter'));
  assert.ok(coaMgrSrc.includes('searchNodeOverrides'));
  assert.ok(coaMgrSrc.includes('expandGroupsOnly'));
  assert.ok(coaMgrSrc.includes('aria-expanded={expanded}'));
});

test('Update 25: QuotaExceededError in ams_backup_snapshots_v1 is eliminated via pure state updaters, compact serialization, and quota-safe storage eviction', () => {
  // 1. Compact backup JSON omits indentation whitespace
  const samplePayload = { transactions: [{ id: 'tx-1', amount: 500 }], campuses: [{ id: 'c1' }] };
  const compact = buildCompactBackupJson(samplePayload);
  assert.equal(compact.includes('\n'), false);
  assert.ok(compact.length < JSON.stringify(samplePayload, null, 2).length);

  // 2. Simulated browser window.localStorage throwing QuotaExceededError until backup caches are evicted
  const store = new Map<string, string>([
    [LAST_AUTO_BACKUP_KEY, 'large-auto-backup-cache'],
    [
      BACKUP_SNAPSHOTS_KEY,
      JSON.stringify([
        { id: 's1', jsonData: 'a' },
        { id: 's2', jsonData: 'b' },
      ]),
    ],
  ]);

  let quotaArmed = true;
  const originalWindow = (globalThis as any).window;
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (quotaArmed && k === 'ams_transactions_v5_clean') {
          const err: any = new Error('Setting the value exceeded the quota.');
          err.name = 'QuotaExceededError';
          err.code = 22;
          throw err;
        }
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
        if (k === LAST_AUTO_BACKUP_KEY) {
          quotaArmed = false; // freeing backup cache releases quota
        }
      },
    },
  };

  try {
    // Primary key write triggers eviction of LAST_AUTO_BACKUP_KEY + retry and succeeds cleanly
    const ok = safeLocalStorageSet('ams_transactions_v5_clean', '[{"id":"tx-new"}]');
    assert.equal(ok, true);
    assert.equal(store.get('ams_transactions_v5_clean'), '[{"id":"tx-new"}]');
    assert.equal(store.has(LAST_AUTO_BACKUP_KEY), false);

    // persistBackupSnapshotsQuotaSafe compacts pretty JSON and enforces byte budget without throwing
    const bloatedSnapshots = [
      { id: 'new', jsonData: JSON.stringify({ huge: 'x'.repeat(200) }, null, 2) },
      { id: 'mid', jsonData: JSON.stringify({ huge: 'y'.repeat(200) }, null, 2) },
      { id: 'old', jsonData: JSON.stringify({ huge: 'z'.repeat(200) }, null, 2) },
      { id: 'extra', jsonData: JSON.stringify({ huge: 'w'.repeat(200) }, null, 2) },
    ];
    const saved = persistBackupSnapshotsQuotaSafe(BACKUP_SNAPSHOTS_KEY, bloatedSnapshots, 420);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].id, 'new');
    assert.equal(saved[0].jsonData.includes('\n'), false);

    // Even if localStorage.setItem ALWAYS throws QuotaExceededError, persistBackupSnapshotsQuotaSafe never crashes
    (globalThis as any).window.localStorage.setItem = () => {
      const err: any = new Error('Hard quota full');
      err.name = 'QuotaExceededError';
      throw err;
    };
    assert.doesNotThrow(() => {
      persistBackupSnapshotsQuotaSafe(BACKUP_SNAPSHOTS_KEY, bloatedSnapshots);
      safeLocalStorageSet('ams_transactions_v5_clean', '[]');
    });
  } finally {
    (globalThis as any).window = originalWindow;
  }

  // 3. Engine check: no localStorage.setItem inside ce(...) useState updaters
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.equal(
    engineSrc.includes('ce(e=>{let t=[u,...e.slice(0,9)];return localStorage.setItem(q.BACKUP_SNAPSHOTS'),
    false,
    'ce(...) updater must remain pure and never write BACKUP_SNAPSHOTS during React render'
  );
  assert.ok(engineSrc.includes('__persistBackupSnapshots(q.BACKUP_SNAPSHOTS,se)'));
  assert.ok(engineSrc.includes('__safeStorageSet(q.LAST_AUTO_BACKUP'));
  assert.ok(engineSrc.includes('ce(e=>[u,...e].slice(0,3))'));
});

test('Update 26: ChartOfAccountsManager bulk standardized campus templates & Luminous Aurora theme/animations in Voucher and Petty Cash entry', () => {
  // 1. All built-in campus templates have valid unique codes and balanced structure
  assert.ok(STANDARDIZED_CAMPUS_COA_TEMPLATES.length >= 4);
  for (const tpl of STANDARDIZED_CAMPUS_COA_TEMPLATES) {
    assert.ok(tpl.accounts.length > 0, `Template ${tpl.id} must include accounts`);
    const seen = new Set<string>();
    for (const acc of tpl.accounts) {
      const k = acc.code.toLowerCase();
      assert.equal(seen.has(k), false, `Duplicate code ${acc.code} in template ${tpl.id}`);
      seen.add(k);
    }
    const counts = summarizeTemplateAccounts(tpl.accounts);
    const totalByCategory =
      counts.Asset + counts.Equity + counts.Liability + counts.Revenue + counts.Expense;
    assert.equal(totalByCategory, tpl.accounts.length);
  }

  // 2. Official 157 template covers all 157 institutional accounts
  const officialTpl = STANDARDIZED_CAMPUS_COA_TEMPLATES.find((t) => t.id === 'official_157_standard');
  assert.ok(officialTpl);
  assert.equal(officialTpl.accounts.length, 157);

  // 3. Parent-first topological sorting places parent accounts ahead of children
  const stemTpl = STANDARDIZED_CAMPUS_COA_TEMPLATES.find((t) => t.id === 'stem_science_labs_wing')!;
  const reversed = [...stemTpl.accounts].reverse();
  const sorted = sortTemplateItemsParentsFirst(reversed);
  const ctrlIdx = sorted.findIndex((x) => x.code === '100-1-20');
  const childIdx = sorted.findIndex((x) => x.code === '100-1-20-01');
  assert.ok(ctrlIdx >= 0 && childIdx > ctrlIdx, 'Parent control head must sort before child sub-accounts');

  // 4. Campus conflict analyzer detects new heads vs uninitialized campus slots vs already active heads
  const existingHeads: any[] = [
    {
      id: 'acc-existing-only-khiali',
      code: '100-1-20',
      name: 'STEM & Robotics Lab Assets Control',
      category: 'Asset',
      type: 'FixedAsset',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-1',
      groupName: 'Fixed Assets',
      balance: 50000,
      campusBalances: { 'campus-khiali': 50000 },
    },
    {
      id: 'acc-existing-both',
      code: '400-1-20',
      name: 'Science & Computer Lab Fee Income',
      category: 'Revenue',
      type: 'Revenue',
      mainCode: '400',
      mainAccount: '400 — REVENUE / INCOME',
      groupCode: '400-1',
      groupName: 'Educational & Tuition Fees',
      balance: 10000,
      campusBalances: { 'campus-khiali': 10000, 'campus-new-branch': 0 },
    },
  ];
  const analysis = analyzeCoaTemplateImport(stemTpl.accounts, existingHeads, 'campus-new-branch');
  assert.equal(analysis.needsCampusInitCount, 1);
  assert.equal(analysis.alreadyReadyCount, 1);
  assert.equal(analysis.newCount, stemTpl.accounts.length - 2);

  // 5. Custom CSV / JSON template parser handles quoted descriptions and parent codes
  const csvSample = [
    'Code,Account Title,Category,Group Code,Group Name,Parent Account Code,Opening Balance,Description',
    '100-4-88,"Campus JazzCash, Till Account",Asset,100-4,Cash & Bank,100-4-01,25000,"Digital fee till"',
    '500-4-88,Robotics Spare Parts,Expense,500-4,Genral & Administrative Expenses,,0,Microcontrollers',
  ].join('\n');
  const parsedCsv = parseCustomCoaTemplateText(csvSample);
  assert.equal(parsedCsv.errors.length, 0);
  assert.equal(parsedCsv.items.length, 2);
  assert.equal(parsedCsv.items[0].name, 'Campus JazzCash, Till Account');
  assert.equal(parsedCsv.items[0].parentAccountCode, '100-4-01');
  assert.equal(parsedCsv.items[0].defaultOpeningBalance, 25000);

  const parsedJson = parseCustomCoaTemplateText(
    JSON.stringify([{ code: '400-1-99', name: 'Summer Camp Fee', category: 'Revenue' }])
  );
  assert.equal(parsedJson.items.length, 1);
  assert.equal(parsedJson.items[0].category, 'Revenue');

  // 6. ChartOfAccountsManager + CoaBulkTemplateImportModal integration & pure-Tailwind guard
  const coaMgrSrc = readSource('src/components/ChartOfAccountsManager.tsx');
  assert.equal(coaMgrSrc.includes('style={{'), false);
  assert.ok(coaMgrSrc.includes('CoaBulkTemplateImportModal'));
  assert.ok(coaMgrSrc.includes('Bulk Campus Templates'));

  const modalSrc = readSource('src/components/CoaBulkTemplateImportModal.tsx');
  assert.ok(modalSrc.includes('STANDARDIZED_CAMPUS_COA_TEMPLATES'));
  assert.ok(modalSrc.includes('aurora-modal-enter'));
  assert.ok(modalSrc.includes('sortTemplateItemsParentsFirst'));

  // 7. Luminous Aurora theme + compositor animation verification across CSS, modals, and core engine views
  const indexCss = readSource('src/index.css');
  assert.ok(indexCss.includes('@keyframes auroraModalEnter'));
  assert.ok(indexCss.includes('@keyframes auroraPanelEnter'));
  assert.ok(indexCss.includes('@keyframes auroraSuccessPop'));
  assert.ok(indexCss.includes('prefers-reduced-motion: reduce'));

  const voucherModalSrc = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(voucherModalSrc.includes('aurora-modal-enter'));
  assert.ok(voucherModalSrc.includes('aurora-header-wash'));
  assert.ok(voucherModalSrc.includes('aurora-btn-primary'));

  const pettyModalSrc = readSource('src/components/ExpressPettyCashModal.tsx');
  assert.ok(pettyModalSrc.includes('aurora-modal-enter'));
  assert.ok(pettyModalSrc.includes('aurora-kpi-emerald'));
  assert.ok(pettyModalSrc.includes('aurora-btn-primary'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('aurora-panel-enter'));
  assert.ok(engineSrc.includes('aurora-header-wash'));

  // 8. Edit-Voucher-matched structured layout verification across Voucher & Petty Cash entry
  assert.ok(voucherModalSrc.includes('Voucher Line Entries'));
  assert.ok(voucherModalSrc.includes('Account Head (Code &amp; Title)'));
  assert.ok(voucherModalSrc.includes('bg-violet-600 hover:bg-violet-700'));
  assert.ok(pettyModalSrc.includes('Petty Cash Line Entries'));
  assert.ok(pettyModalSrc.includes('bg-violet-600 hover:bg-violet-700'));
  assert.ok(engineSrc.includes('Voucher Line Entries'));
  assert.ok(engineSrc.includes('Petty Cash Line Entries'));
  assert.ok(engineSrc.includes('Account Head (Code & Title)'));
});

test('Update 27: All controlled input/select/textarea elements guard against undefined values', () => {
  // 1. AST walk across src/core/aplusEngine.js ensuring zero unguarded MemberExpression value/checked props
  const engineSrc = readSource('src/core/aplusEngine.js');
  const ast = parseAst(engineSrc);

  const getTagName = (node: any): string | null => {
    if (!node) return null;
    if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
    if (
      node.type === 'TemplateLiteral' &&
      node.expressions.length === 0 &&
      node.quasis.length === 1
    ) {
      return node.quasis[0].value?.cooked ?? null;
    }
    return null;
  };

  const unguardedProps: string[] = [];
  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && Array.isArray(node.arguments) && node.arguments.length >= 2) {
      const tag = getTagName(node.arguments[0]);
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        const propsObj = node.arguments[1];
        if (propsObj && propsObj.type === 'ObjectExpression') {
          for (const prop of propsObj.properties) {
            if (
              prop.type === 'Property' &&
              prop.key?.type === 'Identifier' &&
              (prop.key.name === 'value' || prop.key.name === 'checked') &&
              prop.value?.type === 'MemberExpression'
            ) {
              unguardedProps.push(`${tag}.${prop.key.name}@${prop.start}`);
            }
          }
        }
      }
    }
    for (const key of Object.keys(node)) {
      const child = (node as any)[key];
      if (Array.isArray(child)) {
        for (const item of child) visit(item);
      } else if (child && typeof child.type === 'string') {
        visit(child);
      }
    }
  };
  visit(ast);
  assert.deepEqual(
    unguardedProps,
    [],
    `Found unguarded MemberExpression controlled props in aplusEngine.js: ${unguardedProps.join(', ')}`
  );

  // 2. Verify core engine Voucher & Petty Cash entry line/draft guards
  assert.ok(engineSrc.includes('e.description??``') || engineSrc.includes("e.description??''"));
  assert.ok(engineSrc.includes('e.trDescription??``') || engineSrc.includes("e.trDescription??''"));
  assert.ok(engineSrc.includes('e.debit==null'));

  // 3. Verify React TSX modal and manager controlled-input safeguards
  const financialHealthSrc = readSource('src/components/FinancialHealthAndSuggestions.tsx');
  assert.ok(financialHealthSrc.includes("(campuses[0]?.id ?? '')"));

  const expressVoucherSrc = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(expressVoucherSrc.includes("voucherType ?? 'CPV'"));
  assert.ok(expressVoucherSrc.includes("row.description ?? ''"));

  const expressPettySrc = readSource('src/components/ExpressPettyCashModal.tsx');
  assert.ok(expressPettySrc.includes("voucherNo ?? ''"));
  assert.ok(expressPettySrc.includes("row.description ?? ''"));

  const voucherEditSrc = readSource('src/components/VoucherEditModal.tsx');
  assert.ok(voucherEditSrc.includes('Boolean(resubmitRejected)'));
  assert.ok(voucherEditSrc.includes("row.refCheckNo ?? ''"));

  const voucherEditingSrc = readSource('src/components/VoucherEditingModal.tsx');
  assert.ok(voucherEditingSrc.includes("formVoucherType ?? 'BPV'"));
  assert.ok(voucherEditingSrc.includes("formNarration ?? ''"));

  const coaMgrSrc = readSource('src/components/ChartOfAccountsManager.tsx');
  assert.ok(coaMgrSrc.includes("formModal.groupCode ?? ''"));
  assert.ok(coaMgrSrc.includes("formModal.accountId ?? ''"));

  const sigMgrSrc = readSource('src/components/ReportSignatureManager.tsx');
  assert.ok(sigMgrSrc.includes('Boolean(currentRule.includeDateColumn)'));
  assert.ok(sigMgrSrc.includes("person.roleTitle ?? ''"));

  const secureVoucherSrc = readSource('src/components/secure/VoucherWorkspace.tsx');
  assert.ok(secureVoucherSrc.includes("draft.voucherNo ?? ''"));

  const dailyCashSrc = readSource('src/components/DailyCashSummary.tsx');
  assert.ok(dailyCashSrc.includes("quickEntryModal.campusId ?? ''"));
});

test('Update 28: global dark mode toggle, hidden owner/client setup URL, per-module URLs, cloud/settings cleanup & report contrast fixes', () => {
  // 1. Global dark mode infrastructure (ThemeContext + index.html pre-render + Tailwind v4 @custom-variant dark)
  assert.equal(THEME_STORAGE_KEY, 'aplus_theme_mode');
  assert.equal(readStoredThemeMode(), 'light');

  const css = readSource('src/index.css');
  assert.ok(css.includes('@custom-variant dark (&:where(.dark, .dark *));'));
  assert.ok(css.includes('.dark .aurora-page-bg'));
  assert.ok(css.includes('.aurora-theme-icon'));

  const html = readSource('index.html');
  assert.ok(html.includes('aplus_theme_mode'));
  assert.ok(html.includes("root.classList.add('dark')"));

  const themeCtxSrc = readSource('src/context/ThemeContext.tsx');
  assert.ok(themeCtxSrc.includes('ThemeToggleButton'));
  assert.ok(themeCtxSrc.includes('data-testid="global-theme-toggle"'));

  // 2. Hidden owner/client setup URL detection & separation from public login screen
  assert.ok((OWNER_SETUP_PATHS as readonly string[]).includes('/owner-setup'));
  assert.ok((OWNER_SETUP_PATHS as readonly string[]).includes('/owner-client-setup'));
  assert.equal(isOwnerSetupLocation({ pathname: '/owner-setup' }), true);
  assert.equal(isOwnerSetupLocation({ pathname: '/setup/owner-client/' }), true);
  assert.equal(isOwnerSetupLocation({ hash: '#/owner-setup' }), true);
  assert.equal(isOwnerSetupLocation({ search: '?setup=owner-client' }), true);
  assert.equal(isOwnerSetupLocation({ pathname: '/login' }), false);

  const loginSrc = readSource('src/components/DynamicCampusLoginPortal.tsx');
  assert.equal(loginSrc.includes('/owner-setup'), false);
  assert.equal(loginSrc.includes('Clean Slate Setup Mode'), false);
  assert.equal(loginSrc.includes('Cloud Synchronization Active'), false);
  assert.ok(loginSrc.includes('ThemeToggleButton'));

  const ownerPortalSrc = readSource('src/components/OwnerClientSetupPortal.tsx');
  assert.ok(ownerPortalSrc.includes('Platform Super Admin'));
  assert.ok(ownerPortalSrc.includes('level_2_client_super_admin'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('ThemeProvider'));
  assert.ok(appSrc.includes('OwnerClientSetupPortal'));
  assert.ok(appSrc.includes('isOwnerSetupLocation'));

  // 3. Dedicated module URLs & browser history sync (including standalone /signatures route)
  assert.equal(getPathForModuleTab('dashboard'), '/dashboard');
  assert.equal(getPathForModuleTab('transaction'), '/voucher-entry');
  assert.equal(getPathForModuleTab('pettycash'), '/petty-cash');
  assert.equal(getPathForModuleTab('reports'), '/reports');
  assert.equal(getPathForModuleTab('signatures'), '/signatures');
  assert.equal(getPathForModuleTab('accounts'), '/chart-of-accounts');
  assert.equal(resolveModuleTabFromPath('/signatures'), 'signatures');
  assert.equal(resolveModuleTabFromPath('/voucher-entry/'), 'transaction');
  assert.ok(Object.keys(MODULE_TAB_TO_PATH).length >= 20);

  // 4. Legacy Settings removal & standalone Report Signatures module in aplusEngine
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes("id:`signatures`,label:`Report Signatures`"));
  assert.ok(engineSrc.includes('__APLUS_REPORT_SIGNATURES_MANAGER__'));
  assert.ok(appSrc.includes('ReportSignatureConfigPanel'));
  assert.ok(engineSrc.includes('popstate'));
  assert.equal(engineSrc.includes('Cloud SQL (PG)'), false);
  assert.equal(engineSrc.includes('Cloud SQL Linked'), false);
  assert.equal(engineSrc.includes('IFRS Ready'), false);
  assert.equal(engineSrc.includes('Automatic Cloud Sync Active'), false);

  // 5. Cloud status clutter removed across headers & modals
  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('ThemeToggleButton'));
  assert.equal(topBarSrc.includes('Auto-Synced'), false);
  assert.equal(topBarSrc.includes('Pending Sync'), false);

  const approvalHubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.equal(approvalHubSrc.includes('Cloud Synced'), false);

  const clientPermsSrc = readSource('src/components/ClientFinancialReportsPermissionsManager.tsx');
  assert.equal(clientPermsSrc.includes('Live Cloud Synced'), false);
  assert.ok(clientPermsSrc.includes('dark:text-slate-100'));

  const importModalSrc = readSource('src/components/VoucherPettyCashImportExportModal.tsx');
  assert.equal(importModalSrc.includes('queued cloud sync'), false);
  assert.equal(importModalSrc.includes('Firestore cloud sync'), false);

  // 6. Report Signatures & Multi-Format Reports contrast and dark mode polish
  const sigMgrSrc = readSource('src/components/ReportSignatureManager.tsx');
  assert.ok(sigMgrSrc.includes('initialOpen = false'));
  assert.ok(sigMgrSrc.includes('dark:bg-slate-900'));

  const multiRptSrc = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.ok(multiRptSrc.includes('dark:bg-slate-900'));
  assert.ok(multiRptSrc.includes("isSelected ? 'text-indigo-100 font-medium'"));

  const dailyCashSrc = readSource('src/components/DailyCashSummary.tsx');
  assert.ok(dailyCashSrc.includes('aurora-header-wash'));
  assert.ok(dailyCashSrc.includes('dark:from-emerald-950/50'));
});

test('Update 29: context-aware proactive dashboard notification system scopes low petty cash & pending approvals by active campus', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const campuses: any[] = [
    {
      id: 'campus-a',
      code: 'KHL-01',
      name: 'Khiali Main Campus',
      clientId: 'client-1',
      pettyCashFloat: 50000,
      currentPettyCash: 6000, // 12% left -> critical low petty cash
      status: 'active',
      isMainCampus: true,
    },
    {
      id: 'campus-b',
      code: 'CVT-02',
      name: 'Civil Lines Branch',
      clientId: 'client-1',
      pettyCashFloat: 50000,
      currentPettyCash: 16000, // 32% left -> warning low petty cash
      status: 'active',
    },
    {
      id: 'campus-c',
      code: 'MDL-03',
      name: 'Model Town Branch',
      clientId: 'client-1',
      pettyCashFloat: 50000,
      currentPettyCash: 45000, // 90% left -> healthy
      status: 'active',
    },
    {
      id: 'campus-d-zero',
      code: 'ZERO-04',
      name: 'Fresh Campus Unfunded',
      clientId: 'client-1',
      pettyCashFloat: 0,
      currentPettyCash: 0, // clean slate zero -> no false alert
      status: 'active',
    },
    {
      id: 'campus-e-overdrawn',
      code: 'OVR-05',
      name: 'Overdrawn Branch',
      clientId: 'client-1',
      pettyCashFloat: 0,
      currentPettyCash: -2500, // overdrawn without float -> critical
      status: 'active',
    },
    {
      id: 'campus-other-tenant',
      code: 'EXT-99',
      name: 'External Tenant Campus',
      clientId: 'client-2',
      pettyCashFloat: 40000,
      currentPettyCash: 1000,
      status: 'active',
    },
  ];

  const transactions: any[] = [
    {
      id: 'tx-p1',
      voucherNo: 'BPV-KHL-01',
      voucherType: 'BPV',
      campusId: 'campus-a',
      clientId: 'client-1',
      date: '2026-11-29', // 5 days old -> escalates to critical
      totalDebit: 42000,
      totalCredit: 42000,
      status: 'Pending',
    },
    {
      id: 'tx-p2',
      voucherNo: 'CPV-CVT-01',
      voucherType: 'CPV',
      campusId: 'campus-b',
      clientId: 'client-1',
      date: '2026-12-04', // today -> warning
      totalDebit: 8500,
      totalCredit: 8500,
      status: 'Pending',
    },
    {
      id: 'tx-approved-c',
      voucherNo: 'CRV-MDL-01',
      voucherType: 'CRV',
      campusId: 'campus-c',
      clientId: 'client-1',
      date: '2026-12-04',
      totalDebit: 25000,
      totalCredit: 25000,
      status: 'Approved',
    },
    {
      id: 'tx-ext',
      voucherNo: 'CPV-EXT-01',
      voucherType: 'CPV',
      campusId: 'campus-other-tenant',
      clientId: 'client-2',
      date: '2026-12-01',
      totalDebit: 19000,
      totalCredit: 19000,
      status: 'Pending',
    },
  ];

  const pettyCashTransactions: any[] = [
    { id: 'pc-1', campusId: 'campus-a', type: 'Disbursement', amount: 44000, date: '2026-12-03' },
  ];

  // 1. Unit alert checks (critical vs warning vs healthy vs clean-slate zero vs overdrawn)
  const alertA = evaluateLowPettyCashAlert({
    campus: campuses[0],
    pettyCashTransactions,
    now,
    readMap: {},
  });
  assert.ok(alertA);
  assert.equal(alertA.severity, 'critical');
  assert.equal(alertA.metadata.shortfallToReplenish, 44000);
  assert.equal(alertA.metadata.remainingPercent, 12);

  const alertB = evaluateLowPettyCashAlert({
    campus: campuses[1],
    pettyCashTransactions: [],
    now,
    readMap: {},
  });
  assert.ok(alertB);
  assert.equal(alertB.severity, 'warning');

  assert.equal(
    evaluateLowPettyCashAlert({ campus: campuses[2], pettyCashTransactions: [], now, readMap: {} }),
    null
  );
  assert.equal(
    evaluateLowPettyCashAlert({ campus: campuses[3], pettyCashTransactions: [], now, readMap: {} }),
    null
  );

  const alertOverdrawn = evaluateLowPettyCashAlert({
    campus: campuses[4],
    pettyCashTransactions: [],
    now,
    readMap: {},
  });
  assert.ok(alertOverdrawn);
  assert.equal(alertOverdrawn.severity, 'critical');

  // 2. Role-aware pending approval evaluation
  const approverPendingA = evaluatePendingApprovalAlert({
    campus: campuses[0],
    transactions,
    canApprove: true,
    now,
    readMap: {},
  });
  assert.ok(approverPendingA);
  assert.equal(approverPendingA.severity, 'critical'); // aged 5 days
  assert.equal(approverPendingA.actionLabel, 'Review & Approve');
  assert.equal(approverPendingA.metadata.totalPendingAmount, 42000);

  const staffPendingB = evaluatePendingApprovalAlert({
    campus: campuses[1],
    transactions,
    canApprove: false,
    now,
    readMap: {},
  });
  assert.ok(staffPendingB);
  assert.equal(staffPendingB.severity, 'warning');
  assert.equal(staffPendingB.actionLabel, 'View Pending Queue');
  assert.equal(canUserApproveVouchers({ role: 'campus_accountant' } as any, false), true);
  assert.equal(canUserApproveVouchers({ role: 'read_only', readOnly: true } as any, false), false);

  // 3. Context-aware scoping: Client Owner viewing a single campus sees ONLY that campus's alerts
  const clientOwner: any = {
    id: 'u-owner',
    role: 'level_2_client_super_admin',
    clientId: 'client-1',
    status: 'active',
  };

  const scopedCampusA = computeScopedDashboardNotifications({
    campuses,
    transactions,
    pettyCashTransactions,
    currentUser: clientOwner,
    isSuperAdmin: false,
    currentCampusId: 'campus-a',
    now,
  });
  assert.equal(scopedCampusA.scopedCampusCount, 1);
  assert.equal(scopedCampusA.alerts.length, 2); // critical low petty cash + critical pending approval
  assert.ok(scopedCampusA.alerts.every((a) => a.campusId === 'campus-a'));
  assert.equal(scopedCampusA.totalPendingVoucherCount, 1);
  assert.equal(scopedCampusA.totalPendingVoucherAmount, 42000);

  // Switching to healthy Campus C immediately clears proactive alerts for that campus scope
  const scopedCampusC = computeScopedDashboardNotifications({
    campuses,
    transactions,
    pettyCashTransactions,
    currentUser: clientOwner,
    isSuperAdmin: false,
    currentCampusId: 'campus-c',
    now,
  });
  assert.equal(scopedCampusC.alerts.length, 0);

  // Consolidated view for client-1 never leaks client-2 external tenant campus
  const consolidatedClient1 = computeScopedDashboardNotifications({
    campuses,
    transactions,
    pettyCashTransactions,
    currentUser: clientOwner,
    isSuperAdmin: false,
    currentCampusId: 'all',
    now,
  });
  assert.equal(
    consolidatedClient1.alerts.some((a) => a.campusId === 'campus-other-tenant'),
    false
  );
  assert.equal(consolidatedClient1.lowPettyCashAlertCount, 3); // campus-a, campus-b, campus-e-overdrawn
  assert.equal(consolidatedClient1.pendingApprovalAlertCount, 2); // campus-a, campus-b

  // Branch-locked Campus Accountant cannot escape their own campus scope
  const branchAccountant: any = {
    id: 'u-acc-b',
    role: 'campus_accountant',
    clientId: 'client-1',
    campusId: 'campus-b',
    status: 'active',
  };
  const lockedScope = computeScopedDashboardNotifications({
    campuses,
    transactions,
    pettyCashTransactions,
    currentUser: branchAccountant,
    isSuperAdmin: false,
    currentCampusId: 'campus-a',
    now,
  });
  assert.equal(lockedScope.scopedCampusCount, 1);
  assert.ok(lockedScope.alerts.every((a) => a.campusId === 'campus-b'));

  // Dismiss tracking accurately suppresses dismissed alert & reports count
  const withDismissed = computeScopedDashboardNotifications({
    campuses,
    transactions,
    pettyCashTransactions,
    currentUser: clientOwner,
    currentCampusId: 'campus-a',
    dismissedMap: { 'notif-pc-overdue-campus-a': true },
    now,
  });
  assert.equal(withDismissed.alerts.length, 1);
  assert.equal(withDismissed.dismissedInScopeCount, 1);

  // 4. Component, registration, & core engine verification
  const widgetSrc = readSource('src/components/DashboardNotificationCenter.tsx');
  assert.ok(widgetSrc.includes('computeScopedDashboardNotifications'));
  assert.equal(widgetSrc.includes('style={{'), false);
  assert.equal(widgetSrc.includes('animate-pulse'), false);
  assert.ok(widgetSrc.includes('Low Petty Cash'));
  assert.ok(widgetSrc.includes('Pending Approvals'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('__APLUS_DASHBOARD_NOTIFICATIONS__ = DashboardNotificationCenter'));

  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(legacySrc.includes('__APLUS_DASHBOARD_NOTIFICATIONS__ = DashboardNotificationCenter'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('window.__APLUS_DASHBOARD_NOTIFICATIONS__'));
  assert.ok(engineSrc.includes('aplus-notifications-updated'));
  assert.ok(engineSrc.includes('Approvals'));
});

test('Transaction ledger date-range picker includes smooth row-filtering animations and filtered entry count badge', () => {
  const indexCss = readSource('src/index.css');
  assert.ok(indexCss.includes('@keyframes ledgerRowsEnter'));
  assert.ok(indexCss.includes('@keyframes ledgerRowEnter'));
  assert.ok(indexCss.includes('@keyframes ledgerBadgePop'));
  assert.ok(indexCss.includes('.ledger-rows-transition'));
  assert.ok(indexCss.includes('.ledger-row-enter'));
  assert.ok(indexCss.includes('.ledger-row-hover'));
  assert.ok(indexCss.includes('.ledger-row-hover:hover'));
  assert.ok(indexCss.includes('.dark .ledger-row-hover:hover'));
  assert.ok(indexCss.includes('.ledger-badge-pop'));
  assert.ok(indexCss.includes('@media (prefers-reduced-motion: reduce)'));

  const approvalHubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(approvalHubSrc.includes('data-testid="filtered-entries-badge"'));
  assert.ok(approvalHubSrc.includes('ledger-badge-pop'));
  assert.ok(approvalHubSrc.includes('ledger-rows-transition'));
  assert.ok(approvalHubSrc.includes('ledger-row-enter'));
  assert.ok(approvalHubSrc.includes('ledger-row-hover'));
  assert.ok(approvalHubSrc.includes('aria-label="Filter queue from date"'));
  assert.ok(approvalHubSrc.includes('aria-label="Filter queue to date"'));

  const managerSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(managerSrc.includes('data-testid="filtered-entries-badge"'));
  assert.ok(managerSrc.includes('ledger-badge-pop'));
  assert.ok(managerSrc.includes('ledger-rows-transition'));
  assert.ok(managerSrc.includes('ledger-row-enter'));
  assert.ok(managerSrc.includes('ledger-row-hover'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  assert.ok(mwSection.includes('filtered-entries-badge'));
  assert.ok(mwSection.includes('ledger-badge-pop'));
  assert.ok(mwSection.includes('ledger-rows-transition'));
  assert.ok(mwSection.includes('ledger-row-enter'));
  assert.ok(mwSection.includes('ledger-row-hover'));
  assert.ok(mwSection.includes('mw-rows-'));
});

test('Transaction ledger sortable column headers sort cleanly by Date, Voucher Number, and Amount with directional indicators', () => {
  // 1. State transitions cycle correctly (column activate -> flip -> clear)
  let state: LedgerSortState = { key: null, direction: 'desc' };
  state = nextLedgerSortState(state, 'date');
  assert.deepEqual(state, { key: 'date', direction: 'desc' });
  state = nextLedgerSortState(state, 'date');
  assert.deepEqual(state, { key: 'date', direction: 'asc' });
  state = nextLedgerSortState(state, 'date');
  assert.deepEqual(state, { key: null, direction: 'desc' });

  state = nextLedgerSortState(state, 'voucherNo');
  assert.deepEqual(state, { key: 'voucherNo', direction: 'asc' });
  state = nextLedgerSortState(state, 'voucherNo');
  assert.deepEqual(state, { key: 'voucherNo', direction: 'desc' });

  state = nextLedgerSortState(state, 'amount');
  assert.deepEqual(state, { key: 'amount', direction: 'desc' });

  // 2. Pure sorting without mutating input array
  const sample = [
    { id: '1', date: '2026-12-02', voucherNo: 'BPV-10', totalDebit: 4500, totalCredit: 4500 },
    { id: '2', date: '2026-12-05', voucherNo: 'BPV-2', totalDebit: 12000, totalCredit: 12000 },
    { id: '3', date: '2026-12-01', voucherNo: 'CRV-3', totalDebit: 800, totalCredit: 800 },
  ];
  const originalSnapshot = sample.map((r) => r.id);

  assert.deepEqual(
    sortLedgerTransactions(sample, 'date', 'asc').map((r) => r.id),
    ['3', '1', '2']
  );
  assert.deepEqual(
    sortLedgerTransactions(sample, 'date', 'desc').map((r) => r.id),
    ['2', '1', '3']
  );

  // Natural numeric voucher number ordering (BPV-2 before BPV-10)
  assert.deepEqual(
    sortLedgerTransactions(sample, 'voucherNo', 'asc').map((r) => r.voucherNo),
    ['BPV-2', 'BPV-10', 'CRV-3']
  );
  assert.deepEqual(
    sortLedgerTransactions(sample, 'voucherNo', 'desc').map((r) => r.voucherNo),
    ['CRV-3', 'BPV-10', 'BPV-2']
  );

  // Amount sorting (Debit/Credit)
  assert.deepEqual(
    sortLedgerTransactions(sample, 'amount', 'asc').map((r) => r.id),
    ['3', '1', '2']
  );
  assert.deepEqual(
    sortLedgerTransactions(sample, 'amount', 'desc').map((r) => r.id),
    ['2', '1', '3']
  );
  assert.deepEqual(sample.map((r) => r.id), originalSnapshot);

  // 3. Verify UI wiring & directional indicator icons in all ledger tables
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__SortUp'));
  assert.ok(engineSrc.includes('__SortDown'));
  assert.ok(engineSrc.includes('__SortIdle'));
  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  assert.ok(mwSection.includes('sort-header-date'));
  assert.ok(mwSection.includes('sort-header-voucherNo'));
  assert.ok(mwSection.includes('sort-header-amount-debit'));
  assert.ok(mwSection.includes('sort-header-amount-credit'));
  assert.ok(mwSection.includes("'aria-sort'"));

  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('sort-header-date'));
  assert.ok(hubSrc.includes('sort-header-voucherNo'));
  assert.ok(hubSrc.includes('sort-header-amount-debit'));
  assert.ok(hubSrc.includes('sort-header-amount-credit'));
  assert.ok(hubSrc.includes('aria-sort={'));

  const mgrSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(mgrSrc.includes('sort-header-date'));
  assert.ok(mgrSrc.includes('sort-header-voucherNo'));
  assert.ok(mgrSrc.includes('sort-header-amount'));
  assert.ok(mgrSrc.includes('aria-sort={'));
});

test('Main transaction ledger expandable row detail view renders line-item breakdowns and approvals cleanly', () => {
  const detailSrc = readSource('src/components/LedgerRowDetailPanel.tsx');
  assert.equal(detailSrc.includes('style={{'), false);
  assert.equal(detailSrc.includes('animate-pulse'), false);
  assert.ok(detailSrc.includes('Line-Item Breakdown'));
  assert.ok(detailSrc.includes('Approvals &amp; Signatories'));
  assert.ok(detailSrc.includes('Approval Activity'));
  assert.ok(detailSrc.includes('Double-Entry Balanced'));
  assert.ok(detailSrc.includes('transaction.preparedBy'));
  assert.ok(detailSrc.includes('transaction.approvedBy'));
  assert.ok(detailSrc.includes('transaction.rejectedBy'));
  assert.ok(detailSrc.includes('transaction.auditLogs'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__LedgerRowDetailPanel'));
  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  assert.ok(mwSection.includes('_mwExpandedIds'));
  assert.ok(mwSection.includes('_mwToggleExpand'));
  assert.ok(mwSection.includes('_mwToggleAllExpand'));
  assert.ok(mwSection.includes('expand-all-rows-btn'));
  assert.ok(mwSection.includes('expand-row-btn'));
  assert.ok(mwSection.includes('ledger-transaction-row'));
  assert.ok(mwSection.includes('colSpan:12'));
  assert.ok(mwSection.includes('colSpan:8'));
  assert.ok(mwSection.includes('__LedgerRowDetailPanel'));

  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes("import { LedgerRowDetailPanel } from './LedgerRowDetailPanel';"));
  assert.ok(hubSrc.includes('onClick={() => handleToggleExpandRow(tx.id)}'));
  assert.ok(hubSrc.includes('<LedgerRowDetailPanel'));
});

test('Main transaction ledger real-time text search filters by narration, voucher number, and account title with dark-mode polish', () => {
  const campuses = [
    { id: 'c1', code: 'KHL-01', name: 'Khiali Main Campus' },
    { id: 'c2', code: 'CVT-02', name: 'Civil Lines Branch' },
  ];
  const sampleTransactions = [
    {
      id: 'tx-1',
      voucherNo: 'CPV-KHL-0042',
      voucherType: 'CPV',
      campusId: 'c1',
      narration: 'Monthly electricity utility settlement for science wing',
      totalDebit: 18500,
      totalCredit: 18500,
      entries: [
        { accountCode: '500-2-01', accountName: 'Electricity Utility Expense', debit: 18500, credit: 0 },
        { accountCode: '100-4-01', accountName: 'Cash In Hand', debit: 0, credit: 18500 },
      ],
    },
    {
      id: 'tx-2',
      voucherNo: 'CRV-CVT-0109',
      voucherType: 'CRV',
      campusId: 'c2',
      narration: 'December tuition fee collection batch',
      totalDebit: 75000,
      totalCredit: 75000,
      entries: [
        { accountCode: '100-4-01', accountName: 'Cash In Hand', debit: 75000, credit: 0 },
        { accountCode: '400-1-01', accountName: 'Tution Fee Revenue', debit: 0, credit: 75000 },
      ],
    },
    {
      id: 'tx-3',
      voucherNo: 'BPV-KHL-0088',
      voucherType: 'BPV',
      campusId: 'c1',
      narration: 'Classroom whiteboard markers & exam paper pack',
      totalDebit: 12000,
      totalCredit: 12000,
      entries: [
        { accountCode: '500-4-03', accountName: 'Stationery & Printing Expense', debit: 12000, credit: 0 },
        { accountCode: '100-4-02', accountName: 'Meezan Bank', debit: 0, credit: 12000 },
      ],
    },
  ];

  // 1. Filter by voucher number (case-insensitive)
  assert.deepEqual(
    filterLedgerTransactionsBySearch(sampleTransactions, 'crv-cvt-0109', campuses).map((t) => t.id),
    ['tx-2']
  );

  // 2. Filter by narration
  assert.deepEqual(
    filterLedgerTransactionsBySearch(sampleTransactions, 'science wing', campuses).map((t) => t.id),
    ['tx-1']
  );

  // 3. Filter by account title (entries[].accountName)
  assert.deepEqual(
    filterLedgerTransactionsBySearch(sampleTransactions, 'Stationery & Printing Expense', campuses).map((t) => t.id),
    ['tx-3']
  );

  // 4. Filter by comma-formatted amount or multi-word cross-field query
  assert.deepEqual(
    filterLedgerTransactionsBySearch(sampleTransactions, '75,000', campuses).map((t) => t.id),
    ['tx-2']
  );
  assert.deepEqual(
    filterLedgerTransactionsBySearch(sampleTransactions, 'KHL-01 Meezan', campuses).map((t) => t.id),
    ['tx-3']
  );
  assert.equal(matchesLedgerSearch(sampleTransactions[0], 'nonexistent', campuses[0]), false);
  assert.equal(filterLedgerTransactionsBySearch(sampleTransactions, '   ', campuses).length, 3);

  // 5. Verify Mw real-time search & dark-mode contrast fixes in core engine
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__matchesLedgerSearch'));
  assert.equal(/focus:bg-white(?![^`"']*dark:focus:)/.test(engineSrc), false);
  assert.equal(/dark:bg-slate-900[^`"']*text-black(?![^`"']*dark:text-)/.test(engineSrc), false);
  assert.equal(engineSrc.includes('animate-pulse'), false);

  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  assert.ok(mwSection.includes('ledger-search-input'));
  assert.ok(mwSection.includes('ledger-search-clear'));
  assert.ok(mwSection.includes('ledger-empty-clear-search'));
  assert.ok(mwSection.includes('Search by narration, voucher #, or account title...'));
  assert.ok(mwSection.includes('dark:focus:bg-slate-900'));
  assert.ok(mwSection.includes('bg-[#edf6b6] dark:bg-slate-800/95'));
  assert.ok(mwSection.includes('dark:text-emerald-300'));
  assert.ok(mwSection.includes('dark:bg-slate-950 p-6 flex justify-center'));

  // 6. Verify companion ledgers & modals maintain clean dark mode & search consistency
  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('matchesLedgerSearch'));
  assert.ok(hubSrc.includes('data-testid="hub-search-input"'));
  assert.ok(hubSrc.includes('dark:focus:bg-slate-900'));

  const mgrSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(mgrSrc.includes('matchesLedgerSearch'));
  assert.ok(mgrSrc.includes('data-testid="manager-search-input"'));
});

test('Interactive Recharts daily cashflow summary card aggregates inflows vs outflows for selected fiscal range and mounts above transaction ledger', () => {
  const accountHeads = [
    { id: 'h-cash', code: '100-4-01', name: 'Cash In Hand', type: 'cash', accountType: 'Cash' },
    { id: 'h-bank', code: '100-4-02', name: 'Meezan Bank Main', type: 'bank', accountType: 'Bank' },
    { id: 'h-fee', code: '400-1-01', name: 'Tuition Fee Income', type: 'income', accountType: 'Income' },
    { id: 'h-exp', code: '500-2-01', name: 'Utilities Expense', type: 'expense', accountType: 'Expense' },
    { id: 'h-accrual', code: '200-1-01', name: 'Accrued Payables', type: 'liability', accountType: 'Liability' },
  ];

  const txs = [
    {
      id: 'tx-1',
      date: '2026-12-01',
      voucherType: 'CRV',
      status: 'Approved',
      totalDebit: 90000,
      totalCredit: 90000,
      entries: [
        { accountId: 'h-cash', accountCode: '100-4-01', debit: 90000, credit: 0 },
        { accountId: 'h-fee', accountCode: '400-1-01', debit: 0, credit: 90000 },
      ],
    },
    {
      id: 'tx-2',
      date: '2026-12-01',
      voucherType: 'BPV',
      status: 'Posted',
      totalDebit: 25000,
      totalCredit: 25000,
      entries: [
        { accountId: 'h-exp', accountCode: '500-2-01', debit: 25000, credit: 0 },
        { accountId: 'h-bank', accountCode: '100-4-02', debit: 0, credit: 25000 },
      ],
    },
    {
      id: 'tx-3',
      date: '2026-12-03',
      voucherType: 'BPV',
      status: 'Approved',
      totalDebit: 40000,
      totalCredit: 40000,
      entries: [
        { accountId: 'h-exp', accountCode: '500-2-01', debit: 40000, credit: 0 },
        { accountId: 'h-bank', accountCode: '100-4-02', debit: 0, credit: 40000 },
      ],
    },
    {
      id: 'tx-jv-noncash',
      date: '2026-12-02',
      voucherType: 'JV',
      status: 'Approved',
      totalDebit: 15000,
      totalCredit: 15000,
      entries: [
        { accountId: 'h-exp', accountCode: '500-2-01', debit: 15000, credit: 0 },
        { accountId: 'h-accrual', accountCode: '200-1-01', debit: 0, credit: 15000 },
      ],
    },
    {
      id: 'tx-rejected',
      date: '2026-12-03',
      voucherType: 'BRV',
      status: 'Rejected',
      totalDebit: 500000,
      totalCredit: 500000,
      entries: [
        { accountId: 'h-bank', accountCode: '100-4-02', debit: 500000, credit: 0 },
        { accountId: 'h-fee', accountCode: '400-1-01', debit: 0, credit: 500000 },
      ],
    },
    {
      id: 'tx-out-of-range',
      date: '2026-11-28',
      voucherType: 'BRV',
      status: 'Approved',
      totalDebit: 120000,
      totalCredit: 120000,
      entries: [
        { accountId: 'h-bank', accountCode: '100-4-02', debit: 120000, credit: 0 },
        { accountId: 'h-fee', accountCode: '400-1-01', debit: 0, credit: 120000 },
      ],
    },
  ];

  // 1. Direct voucher classification excludes non-cash JVs
  const headMap = new Map(accountHeads.map((h) => [h.id, h]));
  assert.deepEqual(classifyVoucherCashMovement(txs[0], headMap), { inflow: 90000, outflow: 0 });
  assert.deepEqual(classifyVoucherCashMovement(txs[1], headMap), { inflow: 0, outflow: 25000 });
  assert.deepEqual(classifyVoucherCashMovement(txs[3], headMap), { inflow: 0, outflow: 0 });

  // 2. Bounded short fiscal range builds continuous daily axis including zero-activity intermediate calendar day
  const decRange = buildDailyCashflowSeries({
    transactions: txs,
    accountHeads,
    startDate: '2026-12-01',
    endDate: '2026-12-04',
  });
  assert.equal(decRange.continuousDailyAxis, true);
  assert.equal(decRange.points.length, 4);
  assert.deepEqual(
    decRange.points.map((p) => p.date),
    ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']
  );
  assert.equal(decRange.points[0].inflow, 90000);
  assert.equal(decRange.points[0].outflow, 25000);
  assert.equal(decRange.points[0].net, 65000);
  assert.equal(decRange.points[1].inflow, 0);
  assert.equal(decRange.points[1].outflow, 0);
  assert.equal(decRange.points[2].outflow, 40000);
  assert.equal(decRange.totalInflow, 90000);
  assert.equal(decRange.totalOutflow, 65000);
  assert.equal(decRange.netCashflow, 25000);
  assert.equal(decRange.activeDays, 2);
  assert.equal(decRange.voucherCount, 3);
  assert.equal(decRange.peakInflowDay?.date, '2026-12-01');
  assert.equal(decRange.peakOutflowDay?.date, '2026-12-03');

  // 3. Open fiscal range (All Recorded Periods) aggregates active cash days chronologically without 365 empty ticks
  const allRange = buildDailyCashflowSeries({
    transactions: txs,
    accountHeads,
    startDate: '',
    endDate: '',
  });
  assert.equal(allRange.continuousDailyAxis, false);
  assert.deepEqual(
    allRange.points.map((p) => p.date),
    ['2026-11-28', '2026-12-01', '2026-12-03']
  );
  assert.equal(allRange.totalInflow, 210000);
  assert.equal(allRange.totalOutflow, 65000);
  assert.equal(allRange.netCashflow, 145000);

  // 4. Interactive Recharts summary card component & dark-mode checks
  const cardSrc = readSource('src/components/LedgerDailyCashflowCard.tsx');
  assert.ok(cardSrc.includes("from 'recharts'"));
  assert.ok(cardSrc.includes('<ResponsiveContainer'));
  assert.ok(cardSrc.includes('<BarChart'));
  assert.ok(cardSrc.includes('<AreaChart'));
  assert.ok(cardSrc.includes('data-testid="ledger-daily-cashflow-card"'));
  assert.ok(cardSrc.includes('data-testid="cashflow-toggle-inflow"'));
  assert.ok(cardSrc.includes('data-testid="cashflow-toggle-outflow"'));
  assert.ok(cardSrc.includes('data-testid="cashflow-mode-bar"'));
  assert.ok(cardSrc.includes('data-testid="cashflow-mode-area"'));
  assert.ok(cardSrc.includes('tabular-nums'));
  assert.ok(cardSrc.includes('dark:bg-slate-900'));
  assert.equal(cardSrc.includes('style={{'), false);
  assert.equal(cardSrc.includes('animate-pulse'), false);

  // 5. Mounted directly above transaction ledger inside Mw (src/core/aplusEngine.js)
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__LedgerDailyCashflowCard'));
  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  const cardMountIdx = mwSection.indexOf('__LedgerDailyCashflowCard');
  const searchInputIdx = mwSection.indexOf('ledger-search-input');
  assert.ok(cardMountIdx > 0 && searchInputIdx > cardMountIdx, 'Cashflow summary card must render above the transaction ledger controls and table');
  assert.ok(mwSection.includes('startDate:E,endDate:O,periodLabel:oe'));
});

test('Update 31: every screen data table adapts height to viewport and scrolls internally with sticky headers while preserving A4 print output', () => {
  const css = readSource('src/index.css');
  assert.ok(css.includes('.table-screen-scroll'));
  assert.ok(css.includes('.table-screen-scroll-compact'));
  assert.ok(css.includes('clamp(260px, 60dvh, 720px)'));
  assert.ok(css.includes('clamp(200px, 42dvh, 440px)'));
  assert.ok(css.includes('overscroll-behavior: contain;'));
  assert.ok(css.includes('.table-screen-scroll > table > thead'));
  assert.ok(css.includes('@media print'));
  assert.ok(css.includes('max-height: none !important;'));
  assert.ok(css.includes('overflow: visible !important;'));

  // 2. Engine AST & scroll containers across Mw / Pw / screen tables, leaving printable voucher sheet intact
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('table-screen-scroll'));
  assert.ok(engineSrc.includes('table-screen-scroll-compact'));

  const mwSection = engineSrc.slice(engineSrc.indexOf('Mw=({'), engineSrc.indexOf('Pw=()=>'));
  assert.ok(mwSection.includes('table-screen-scroll'));

  const pwSection = engineSrc.slice(engineSrc.indexOf('Pw=()=>'), engineSrc.indexOf('Yw=()=>{'));
  assert.ok(pwSection.includes('table-screen-scroll'));

  const printableDocPos = engineSrc.indexOf('id:`printable-voucher-document`');
  assert.notEqual(printableDocPos, -1);
  const printableSlice = engineSrc.slice(printableDocPos, printableDocPos + 1200);
  assert.equal(printableSlice.includes('table-screen-scroll'), false);

  // 3. Key TSX modules use viewport-adaptive table scroll wrappers
  const expectedScrollComponents = [
    'src/components/BulkVoucherApprovalHub.tsx',
    'src/components/ChartOfAccountsManager.tsx',
    'src/components/BudgetVarianceWidget.tsx',
    'src/components/LedgerRowDetailPanel.tsx',
    'src/components/BulkVoucherAndAccessManager.tsx',
    'src/components/ClientOwnerManagementHub.tsx',
    'src/components/MultiFormatReportsHub.tsx',
    'src/components/PlatformSiteAdminHub.tsx',
    'src/components/SecureAuditTrail.tsx',
    'src/components/PhysicalCashReconciliation.tsx',
    'src/components/VoucherEditingModal.tsx',
    'src/components/VoucherDetailModal.tsx',
    'src/components/ModernErpSuite.tsx',
  ];
  for (const relPath of expectedScrollComponents) {
    const src = readSource(relPath);
    assert.ok(
      src.includes('table-screen-scroll'),
      `${relPath} must use table-screen-scroll or table-screen-scroll-compact`
    );
  }
});

test('Update 32: comparative monthly expenditure line chart aggregates multi-campus fiscal year utilization trends cleanly', () => {
  const campuses: any[] = [
    {
      id: 'campus-main',
      code: 'MAIN',
      name: 'Main Campus',
      shortName: 'Main',
      isMainCampus: true,
      clientId: 'client-1',
    },
    {
      id: 'campus-c2',
      code: 'C2',
      name: 'Khiali Branch',
      shortName: 'Khiali',
      isMainCampus: false,
      clientId: 'client-1',
    },
  ];

  const budgetLimits = {
    'campus-main': 100000,
    'campus-c2': 50000,
  };

  const transactions: any[] = [
    {
      id: 'tx-jul-main',
      campusId: 'campus-main',
      date: '2026-07-15',
      voucherType: 'BPV',
      status: 'Approved',
      totalDebit: 85000,
      totalCredit: 85000,
      entries: [
        { accountCode: '500-1-01', accountName: 'Staff Salaries', debit: 85000, credit: 0 },
        { accountCode: '100-4-02', accountName: 'Bank', debit: 0, credit: 85000 },
      ],
    },
    {
      id: 'tx-aug-main-jv-exp',
      campusId: 'campus-main',
      date: '2026-08-10',
      voucherType: 'JV',
      status: 'Posted',
      totalDebit: 40000,
      totalCredit: 40000,
      entries: [
        { accountCode: '500-2-01', accountName: 'Electricity Expense', debit: 40000, credit: 0 },
        { accountCode: '200-1-01', accountName: 'Accrued Payable', debit: 0, credit: 40000 },
      ],
    },
    {
      id: 'tx-jul-c2',
      campusId: 'campus-c2',
      date: '2026-07-20',
      voucherType: 'CPV',
      status: 'Approved',
      totalDebit: 55000,
      totalCredit: 55000,
      entries: [
        { accountCode: '500-6-01', accountName: 'Repairs Expense', debit: 55000, credit: 0 },
        { accountCode: '100-4-01', accountName: 'Cash In Hand', debit: 0, credit: 55000 },
      ],
    },
    {
      id: 'tx-rejected-ignored',
      campusId: 'campus-c2',
      date: '2026-09-05',
      voucherType: 'BPV',
      status: 'Rejected',
      totalDebit: 900000,
      totalCredit: 900000,
      entries: [
        { accountCode: '500-4-01', accountName: 'Admin Expense', debit: 900000, credit: 0 },
        { accountCode: '100-4-02', accountName: 'Bank', debit: 0, credit: 900000 },
      ],
    },
  ];

  const pettyCashTransactions: any[] = [
    {
      id: 'pc-aug-c2',
      campusId: 'campus-c2',
      date: '2026-08-12',
      type: 'Disbursement',
      amount: 10000,
      category: 'Stationery',
    },
    {
      id: 'pc-aug-replenish-ignored',
      campusId: 'campus-c2',
      date: '2026-08-14',
      type: 'Replenishment',
      amount: 30000,
      category: 'Replenishment',
    },
  ];

  // 1. Available Fiscal Years detection & smart default selection
  const fyOptions = listAvailableFiscalYearStarts({
    transactions,
    pettyCashTransactions,
    calendarMode: 'jul_jun',
    referenceDate: new Date('2026-12-14T00:00:00Z'),
  });
  assert.ok(fyOptions.some((o) => o.startYear === 2026 && o.hasActivity && o.isCurrent));
  assert.equal(pickDefaultFiscalYearStart(fyOptions), 2026);

  // 2. Fiscal year Jul–Jun series with Petty Cash included
  const fySeries = buildCampusFiscalExpenditureTrendSeries({
    campuses,
    transactions,
    pettyCashTransactions,
    budgetLimits,
    startYear: 2026,
    calendarMode: 'jul_jun',
    includePettyCash: true,
  });

  assert.equal(fySeries.points.length, 12);
  assert.equal(fySeries.points[0].monthKey, '2026-07');
  assert.equal(fySeries.points[11].monthKey, '2027-06');
  assert.equal(fySeries.points[0].pacedBurnPct, 8.3);
  assert.equal(fySeries.points[11].pacedBurnPct, 100);

  // July 2026: Main 85k (85% of 100k = near limit), C2 55k (110% of 50k = over cap)
  assert.equal(fySeries.points[0]['spend_campus-main'], 85000);
  assert.equal(fySeries.points[0]['util_campus-main'], 85);
  assert.equal(fySeries.points[0]['spend_campus-c2'], 55000);
  assert.equal(fySeries.points[0]['util_campus-c2'], 110);

  // August 2026: Main 40k (cumSpend 125k), C2 10k petty cash (cumSpend 65k)
  assert.equal(fySeries.points[1]['spend_campus-main'], 40000);
  assert.equal(fySeries.points[1]['cumSpend_campus-main'], 125000);
  assert.equal(fySeries.points[1]['spend_campus-c2'], 10000);
  assert.equal(fySeries.points[1]['cumSpend_campus-c2'], 65000);

  // September 2026: Rejected 900k excluded completely
  assert.equal(fySeries.points[2]['spend_campus-c2'], 0);

  assert.equal(fySeries.totalFySpend, 190000);
  assert.equal(fySeries.overBudgetCampusMonths, 1);
  assert.equal(fySeries.nearLimitCampusMonths, 1);
  assert.equal(fySeries.activeMonthsCount, 2);
  assert.equal(fySeries.peakCampusMonth?.campusCode, 'C2');
  assert.equal(fySeries.peakCampusMonth?.utilizationPct, 110);

  // 3. Petty cash exclusion mode
  const withoutPetty = buildCampusFiscalExpenditureTrendSeries({
    campuses,
    transactions,
    pettyCashTransactions,
    budgetLimits,
    startYear: 2026,
    calendarMode: 'jul_jun',
    includePettyCash: false,
  });
  assert.equal(withoutPetty.points[1]['spend_campus-c2'], 0);
  assert.equal(withoutPetty.totalFySpend, 180000);

  // 4. Calendar Jan–Dec mode axis ordering
  const cySeries = buildCampusFiscalExpenditureTrendSeries({
    campuses,
    transactions,
    pettyCashTransactions,
    budgetLimits,
    startYear: 2026,
    calendarMode: 'jan_dec',
    includePettyCash: true,
  });
  assert.equal(cySeries.points[0].monthKey, '2026-01');
  assert.equal(cySeries.points[6].monthKey, '2026-07');
  assert.equal(cySeries.points[11].monthKey, '2026-12');

  // 5. CSV export includes campus columns and network totals
  const csv = buildFiscalExpenditureTrendCsv(fySeries);
  assert.ok(csv.includes('MAIN Spend (PKR)'));
  assert.ok(csv.includes('C2 Utilization (%)'));
  assert.ok(csv.includes('Jul 2026'));

  // 6. Component & multi-page wiring verification
  const chartSrc = readSource('src/components/CampusFiscalExpenditureLineChart.tsx');
  assert.ok(chartSrc.includes("from 'recharts'"));
  assert.ok(chartSrc.includes('<LineChart'));
  assert.ok(chartSrc.includes('<ResponsiveContainer'));
  assert.ok(chartSrc.includes('<ReferenceLine'));
  assert.ok(chartSrc.includes('resolveEffectiveCampusScope'));
  assert.ok(chartSrc.includes('data-testid="campus-fiscal-expenditure-line-chart"'));
  assert.ok(chartSrc.includes('data-testid="trend-mode-utilization"'));
  assert.ok(chartSrc.includes('data-testid="trend-mode-spend"'));
  assert.ok(chartSrc.includes('data-testid="trend-mode-cumulative"'));
  assert.ok(chartSrc.includes('tabular-nums'));
  assert.ok(chartSrc.includes('dark:bg-slate-900'));
  assert.equal(chartSrc.includes('style={{'), false);
  assert.equal(chartSrc.includes('animate-pulse'), false);

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('__APLUS_CAMPUS_FISCAL_LINE_CHART__ = CampusFiscalExpenditureLineChart'));

  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(legacySrc.includes('__APLUS_CAMPUS_FISCAL_LINE_CHART__ = CampusFiscalExpenditureLineChart'));

  const ownerHubSrc = readSource('src/components/ClientOwnerManagementHub.tsx');
  assert.ok(ownerHubSrc.includes('<CampusFiscalExpenditureLineChart'));

  const erpSrc = readSource('src/components/ModernErpSuite.tsx');
  assert.ok(erpSrc.includes('<CampusFiscalExpenditureLineChart'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('window.__APLUS_CAMPUS_FISCAL_LINE_CHART__'));
});

test('Update 30: offline CSV and multi-sheet OOXML Excel (.xlsx) export tools work directly inside transaction ledger, voucher queues, and petty cash register', () => {
  const sampleCampuses: any[] = [
    { id: 'c1', code: 'KHI', name: 'Khiali Campus', pettyCashFloat: 50000, currentPettyCash: 32000, status: 'active' },
    { id: 'c2', code: 'CVT', name: 'Civil Lines Campus', pettyCashFloat: 50000, currentPettyCash: 45000, status: 'active' },
  ];

  const sampleVouchers: any[] = [
    {
      id: 'tx-1',
      voucherNo: 'BPV-2026-001',
      voucherType: 'BPV',
      campusId: 'c1',
      date: '2026-10-15',
      narration: '=CMD|"/C calc"!A0 Utility bill & <WAPDA> "October"',
      chequeNo: 'CHQ-9981',
      status: 'Posted',
      preparedBy: 'Ali Raza',
      approvedBy: 'Director Finance',
      totalDebit: 42500,
      totalCredit: 42500,
      entries: [
        {
          id: 'e1',
          accountId: 'a1',
          accountCode: '500-2-01',
          accountName: 'Electricity Expense',
          description: 'Meter #104 payment',
          debit: 42500,
          credit: 0,
          refCheckNo: 'INV-442',
        },
        {
          id: 'e2',
          accountId: 'a2',
          accountCode: '100-4-02',
          accountName: 'HBL Operational Bank',
          description: 'Cheque issued',
          debit: 0,
          credit: 42500,
          refCheckNo: 'CHQ-9981',
        },
      ],
    },
    {
      id: 'tx-2',
      voucherNo: 'CRV-2026-019',
      voucherType: 'CRV',
      campusId: 'c2',
      date: '2026-10-16',
      narration: 'Tuition fee batch',
      status: 'Pending',
      preparedBy: 'Sara Khan',
      totalDebit: 150000,
      totalCredit: 150000,
      entries: [
        {
          id: 'e3',
          accountId: 'a3',
          accountCode: '100-4-01',
          accountName: 'Cash In Hand',
          description: 'Morning counter deposit',
          debit: 150000,
          credit: 0,
        },
        {
          id: 'e4',
          accountId: 'a4',
          accountCode: '400-1-01',
          accountName: 'Tuition Fee Income',
          description: 'Student challans',
          debit: 0,
          credit: 150000,
        },
      ],
    },
  ];

  // 1. Formula injection protection & negative numbers preservation
  assert.equal(sanitizeSpreadsheetText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetText('@cmd'), "'@cmd");
  assert.equal(sanitizeSpreadsheetText('+cmd'), "'+cmd");
  assert.equal(sanitizeSpreadsheetText('-2500.50'), '-2500.50');
  assert.ok(sanitizeXmlText('A & <B>\u0007').includes('A &amp; &lt;B&gt;'));
  assert.equal(sanitizeXmlText('A & <B>\u0007').includes('\u0007'), false);
  assert.equal(columnIndexToExcelLetters(0), 'A');
  assert.equal(columnIndexToExcelLetters(16), 'Q');
  assert.equal(columnIndexToExcelLetters(26), 'AA');

  // 2. CSV Voucher Register export
  const csvRes = buildLedgerAuditCsv({
    transactions: sampleVouchers,
    campuses: sampleCampuses,
    organizationName: 'Al-Noor Education Network',
    campusScopeLabel: 'Consolidated',
    statusFilterLabel: 'ALL',
    voucherTypeFilterLabel: 'ALL',
    dateRangeLabel: '2026-10-01 to 2026-10-31',
    searchQuery: '',
    exportedBy: 'Chief Auditor',
  });
  assert.ok(csvRes.csv.startsWith('\uFEFF'));
  assert.equal(csvRes.meta.rowCount, 2);
  assert.equal(csvRes.meta.lineItemCount, 4);
  assert.equal(csvRes.meta.totalDebit, 192500);
  assert.equal(csvRes.meta.totalCredit, 192500);
  assert.ok(csvRes.meta.filename.endsWith('.csv'));
  assert.ok(csvRes.csv.includes("'=CMD"));
  assert.ok(csvRes.csv.includes('500-2-01 - Electricity Expense'));
  assert.ok(csvRes.csv.includes('Consolidated Totals (2 voucher(s))'));
  assert.ok(csvRes.csv.includes('Approved')); // Normalized from Posted

  // 3. Detailed Line Items CSV export
  const linesRes = buildLedgerLineItemsCsv({
    transactions: sampleVouchers,
    campuses: sampleCampuses,
    organizationName: 'Al-Noor Education Network',
    campusScopeLabel: 'KHI',
  });
  assert.equal(linesRes.meta.lineItemCount, 4);
  assert.ok(linesRes.csv.includes('INV-442'));
  assert.ok(linesRes.csv.includes('400-1-01'));
  assert.ok(linesRes.csv.includes('Consolidated Line-Item Totals (4 line(s))'));

  // 4. Multi-sheet OOXML Excel (.xlsx) ZIP archive integrity & content validation
  const xlsxRes = buildLedgerAuditXlsx({
    transactions: sampleVouchers,
    campuses: sampleCampuses,
    organizationName: 'Al-Noor Education Network',
    campusScopeLabel: 'Consolidated',
    statusFilterLabel: 'ALL',
    voucherTypeFilterLabel: 'ALL',
    dateRangeLabel: 'Oct 2026',
    exportedBy: 'Chief Auditor',
  });
  assert.ok(xlsxRes.meta.filename.endsWith('.xlsx'));
  assert.equal(xlsxRes.meta.rowCount, 2);
  assert.equal(xlsxRes.meta.lineItemCount, 4);

  const bytes = xlsxRes.bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Check ZIP local file header & EOCD signatures
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);

  // Parse all STORE ZIP entries & verify every CRC32
  const decoder = new TextDecoder();
  const zipEntries = new Map<string, string>();
  let offset = 0;
  while (offset < bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const expectedCrc = view.getUint32(offset + 14, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    assert.equal(method, 0);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    const fileData = bytes.subarray(dataStart, dataStart + compSize);
    assert.equal(computeCrc32(fileData), expectedCrc);
    zipEntries.set(name, decoder.decode(fileData));
    offset = dataStart + compSize;
  }

  assert.ok(zipEntries.has('[Content_Types].xml'));
  assert.ok(zipEntries.has('_rels/.rels'));
  assert.ok(zipEntries.has('xl/workbook.xml'));
  assert.ok(zipEntries.has('xl/_rels/workbook.xml.rels'));
  assert.ok(zipEntries.has('xl/styles.xml'));
  assert.ok(zipEntries.has('xl/worksheets/sheet1.xml'));
  assert.ok(zipEntries.has('xl/worksheets/sheet2.xml'));
  assert.ok(zipEntries.has('xl/worksheets/sheet3.xml'));

  const workbookXml = zipEntries.get('xl/workbook.xml')!;
  assert.ok(workbookXml.includes('name="Voucher Register"'));
  assert.ok(workbookXml.includes('name="Line Item Audit"'));
  assert.ok(workbookXml.includes('name="Audit Summary"'));

  const sheet1Xml = zipEntries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet1Xml.includes('BPV-2026-001'));
  assert.ok(sheet1Xml.includes('&lt;WAPDA&gt;'));
  assert.ok(sheet1Xml.includes('<v>192500</v>'));
  assert.ok(sheet1Xml.includes('<autoFilter ref="A6:Q9"/>'));
  assert.ok(sheet1Xml.includes('ySplit="6"'));

  const sheet2Xml = zipEntries.get('xl/worksheets/sheet2.xml')!;
  assert.ok(sheet2Xml.includes('Electricity Expense'));
  assert.ok(sheet2Xml.includes('Tuition Fee Income'));
  assert.ok(sheet2Xml.includes('<v>42500</v>'));

  const sheet3Xml = zipEntries.get('xl/worksheets/sheet3.xml')!;
  assert.ok(sheet3Xml.includes('BPV'));
  assert.ok(sheet3Xml.includes('CRV'));
  assert.ok(sheet3Xml.includes('Pending'));

  // 5. Petty Cash Register CSV & XLSX Export
  const samplePettyCash: any[] = [
    {
      id: 'pc-1',
      voucherNo: 'PC-101',
      trNo: '1',
      campusId: 'c1',
      date: '2026-10-12',
      type: 'Disbursement',
      payee: 'Stationery Mart',
      category: 'Printing & Stationery Exp.',
      amount: 3400,
      narration: 'A4 paper reams',
      receiptNo: 'RCPT-88',
      approvedBy: 'Principal',
      balanceAfter: 46600,
    },
  ];
  const pcCsv = buildPettyCashAuditCsv({
    items: samplePettyCash,
    campuses: sampleCampuses,
    organizationName: 'Al-Noor Education Network',
    campusScopeLabel: 'Khiali Campus',
    floatLimit: 50000,
    currentBalance: 46600,
  });
  assert.ok(pcCsv.csv.includes('PC-101'));
  assert.ok(pcCsv.csv.includes('3400'));

  const pcXlsx = buildPettyCashAuditXlsx({
    items: samplePettyCash,
    campuses: sampleCampuses,
    organizationName: 'Al-Noor Education Network',
    campusScopeLabel: 'Khiali Campus',
    floatLimit: 50000,
    currentBalance: 46600,
  });
  assert.equal(pcXlsx.meta.totalDebit, 3400);
  assert.ok(pcXlsx.meta.filename.endsWith('.xlsx'));

  // 6. UI & Engine Integration Verification across Ledger & Voucher Lists
  const exportBtnSrc = readSource('src/components/LedgerExportToolbarButton.tsx');
  assert.ok(exportBtnSrc.includes('data-testid="ledger-export-csv-btn"'));
  assert.ok(exportBtnSrc.includes('data-testid="ledger-export-xlsx-btn"'));
  assert.ok(exportBtnSrc.includes('data-testid="ledger-export-line-csv-btn"'));
  assert.ok(exportBtnSrc.includes('data-testid="ledger-export-selected-xlsx-btn"'));
  assert.equal(exportBtnSrc.includes('window.alert'), false);
  assert.equal(exportBtnSrc.includes('style={{'), false);

  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('<LedgerExportToolbarButton'));
  assert.ok(hubSrc.includes('selectedTransactions={selectedVouchers}'));
  assert.ok(hubSrc.includes('transactions={filteredTransactions}'));

  const mgrSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(mgrSrc.includes('<LedgerExportToolbarButton'));
  assert.ok(mgrSrc.includes('transactions={filteredVouchers}'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('__APLUS_LEDGER_EXPORT_CONTROL__ = LedgerExportToolbarButton'));
  assert.ok(appSrc.includes('__APLUS_LEDGER_EXPORT_UTILS__'));

  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(legacySrc.includes('__APLUS_LEDGER_EXPORT_CONTROL__ = LedgerExportToolbarButton'));
  assert.ok(legacySrc.includes('__APLUS_LEDGER_EXPORT_UTILS__'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('window.__APLUS_LEDGER_EXPORT_CONTROL__'));
  assert.ok(engineSrc.includes('window.__APLUS_LEDGER_EXPORT_UTILS__?.exportLedgerAuditCsv'));
  assert.ok(engineSrc.includes('window.__APLUS_LEDGER_EXPORT_UTILS__?.exportPettyCashAuditCsv'));
});

test('Update 34: Enhanced ledger row hover animations and selected-clients user login details export', () => {
  // 1. CSS transition, hover/active/expanded states & reduced-motion compliance
  const cssSrc = readSource('src/index.css');
  assert.ok(cssSrc.includes('.ledger-row-hover'));
  assert.ok(cssSrc.includes('cubic-bezier(0.16, 1, 0.3, 1)'));
  assert.ok(cssSrc.includes('.ledger-row-hover:active'));
  assert.ok(cssSrc.includes('.ledger-row-hover:focus-visible'));
  assert.ok(cssSrc.includes('.dark .ledger-row-hover:hover'));
  assert.ok(cssSrc.includes('.ledger-row-expanded'));
  assert.ok(cssSrc.includes('.ledger-cell-shift'));
  assert.ok(cssSrc.includes('tr.ledger-row-hover:hover .ledger-cell-shift'));
  assert.ok(cssSrc.includes('.ledger-detail-expand'));

  // 2. Consistent row interaction classes across all ledger tables
  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('ledger-row-hover'));
  assert.ok(hubSrc.includes('ledger-row-expanded'));
  assert.ok(hubSrc.includes('ledger-cell-shift'));
  assert.ok(hubSrc.includes('ledger-detail-expand'));

  const mgrSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(mgrSrc.includes('ledger-row-hover'));
  assert.ok(mgrSrc.includes('ledger-row-expanded'));
  assert.ok(mgrSrc.includes('ledger-cell-shift'));
  assert.ok(mgrSrc.includes('ledger-detail-expand'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('ledger-row-expanded'));
  assert.ok(engineSrc.includes('ledger-cell-shift'));
  assert.ok(engineSrc.includes('ledger-detail-expand'));
  assert.ok(engineSrc.includes('_t.map((e,t)=>(0,K.jsxs)(`tr`,{className:`ledger-row-enter ledger-row-hover'));

  // 3. Multi-Tenant Client User Login Export logic & password safety
  const sampleClients: any[] = [
    {
      id: 'client-al-noor',
      name: 'Al-Noor Education Network',
      code: 'ANEN',
      tier: 'Enterprise',
      status: 'active',
    },
    {
      id: 'client-beacon',
      name: 'Beacon Science Academy',
      code: 'BSA',
      tier: 'Professional',
      status: 'active',
    },
  ];
  const sampleCampuses: any[] = [
    { id: 'c1', code: 'AN-MAIN', name: 'Al-Noor Main Campus', clientId: 'client-al-noor' },
    { id: 'c2', code: 'AN-GIRL', name: 'Al-Noor Girls Campus', clientId: 'client-al-noor' },
    { id: 'c3', code: 'BSA-HQ', name: 'Beacon HQ Campus', clientId: 'client-beacon' },
  ];
  const sampleUsers: any[] = [
    {
      id: 'u1',
      uid: 'u1',
      username: 'an.director',
      name: 'Tariq Mahmood',
      email: 'tariq@alnoor.edu.pk',
      password: 'TopSecretPassword!99',
      role: 'Client Owner',
      permissionLevel: 'level_2_client_super_admin',
      clientId: 'client-al-noor',
      campusId: 'c1',
      campusName: 'Al-Noor Main Campus',
      permittedCampusIds: ['c1', 'c2'],
      allowedModules: ['all'],
      status: 'active',
      readOnly: false,
      syncedToCloud: true,
      createdAt: '2026-09-01T10:00:00Z',
    },
    {
      id: 'u2',
      uid: 'u2',
      username: 'an.auditor',
      name: 'Sana Iqbal',
      email: 'sana@alnoor.edu.pk',
      password: 'AuditorSecretPassword!88',
      role: 'Read-Only Auditor',
      permissionLevel: 'level_4_sub_campus_admin',
      // No direct clientId -> must inherit via campus c2
      campusId: 'c2',
      allowedModules: ['ledger', 'reports'],
      status: 'suspended',
      readOnly: true,
      syncedToCloud: false,
      createdAt: '2026-10-05T09:15:00Z',
    },
    {
      id: 'u3',
      uid: 'u3',
      username: 'bsa.cashier',
      name: '=FormulaAttackName',
      email: 'cashier@beacon.edu.pk',
      password: 'BeaconPassword!77',
      role: 'Cashier',
      permissionLevel: 'level_5_staff',
      clientId: 'client-beacon',
      campusId: 'c3',
      allowedModules: ['petty_cash'],
      status: 'active',
      syncedToCloud: true,
      createdAt: '2026-11-01T08:00:00Z',
    },
    {
      id: 'u4',
      uid: 'u4',
      username: 'root.super',
      name: 'Platform Creator',
      email: 'root@platform.local',
      role: 'Platform Super Admin',
      permissionLevel: 'level_1_platform_super_admin',
      isSuperAdmin: true,
      allowedModules: ['all'],
      status: 'active',
      syncedToCloud: true,
      createdAt: '2026-08-01T00:00:00Z',
    },
  ];
  const sampleLogins: any[] = [
    {
      id: 'act-1',
      timestamp: '2026-12-14T08:30:00Z',
      epochMs: Date.parse('2026-12-14T08:30:00Z'),
      campusId: 'c1',
      campusName: 'Al-Noor Main Campus',
      campusCode: 'AN-MAIN',
      userName: 'Tariq Mahmood',
      userRole: 'Client Owner',
      userEmail: 'tariq@alnoor.edu.pk',
      ipAddress: '10.0.0.5',
      device: 'Chrome 122 (Windows 11)',
      status: 'success',
      method: 'portal_login',
    },
  ];

  // Filter strictly to selected Al-Noor client (includes campus-inherited user u2)
  const alNoorFiltered = filterUsersBySelectedClients({
    users: sampleUsers,
    clients: sampleClients,
    campuses: sampleCampuses,
    selectedClientIds: ['client-al-noor'],
  });
  assert.equal(alNoorFiltered.length, 2);
  assert.deepEqual(
    alNoorFiltered.map((u) => u.username),
    ['an.director', 'an.auditor']
  );

  // Filter multi-select Al-Noor + Platform unassigned
  const multiFiltered = filterUsersBySelectedClients({
    users: sampleUsers,
    clients: sampleClients,
    campuses: sampleCampuses,
    selectedClientIds: ['client-al-noor', PLATFORM_UNASSIGNED_CLIENT_ID],
  });
  assert.equal(multiFiltered.length, 3);

  // CSV Export for selected client excludes other clients & never leaks plaintext passwords
  const csvRes = buildClientUserLoginCsv({
    users: sampleUsers,
    clients: sampleClients,
    campuses: sampleCampuses,
    selectedClientIds: ['client-al-noor'],
    loginActivities: sampleLogins,
    exportedBy: 'Site Owner',
  });
  assert.equal(csvRes.meta.userCount, 2);
  assert.equal(csvRes.meta.clientCount, 1);
  assert.ok(csvRes.meta.filename.endsWith('.csv'));
  assert.ok(csvRes.csv.includes('tariq@alnoor.edu.pk'));
  assert.ok(csvRes.csv.includes('sana@alnoor.edu.pk'));
  assert.ok(csvRes.csv.includes('Chrome 122 (Windows 11)'));
  assert.ok(csvRes.csv.includes('Read-Only'));
  assert.equal(csvRes.csv.includes('cashier@beacon.edu.pk'), false);
  assert.equal(csvRes.csv.includes('TopSecretPassword!99'), false);
  assert.equal(csvRes.csv.includes('AuditorSecretPassword!88'), false);

  // Multi-sheet XLSX Export for selected clients (checks formula neutralization & ZIP CRC32)
  const xlsxRes = buildClientUserLoginXlsx({
    users: sampleUsers,
    clients: sampleClients,
    campuses: sampleCampuses,
    selectedClientIds: ['client-beacon'],
    loginActivities: sampleLogins,
    exportedBy: 'Site Owner',
  });
  assert.equal(xlsxRes.meta.userCount, 1);
  assert.ok(xlsxRes.meta.filename.endsWith('.xlsx'));
  const bytes = xlsxRes.bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const decoder = new TextDecoder();
  const entries = new Map<string, string>();
  let pos = 0;
  while (pos < bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const expectedCrc = view.getUint32(pos + 14, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = decoder.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen + extraLen;
    const data = bytes.subarray(start, start + compSize);
    assert.equal(computeCrc32(data), expectedCrc);
    entries.set(name, decoder.decode(data));
    pos = start + compSize;
  }
  assert.ok(entries.get('xl/workbook.xml')?.includes('name="User Login Details"'));
  assert.ok(entries.get('xl/workbook.xml')?.includes('name="Client Summary"'));
  const sheetXml = entries.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheetXml.includes('cashier@beacon.edu.pk'));
  assert.ok(sheetXml.includes('&apos;=FormulaAttackName'));
  assert.equal(sheetXml.includes('BeaconPassword!77'), false);

  // 4. PlatformSiteAdminHub Multi-Tenant User Accounts Directory UI wiring check
  const adminSrc = readSource('src/components/PlatformSiteAdminHub.tsx');
  assert.ok(adminSrc.includes('data-testid="directory-client-filter-btn"'));
  assert.ok(adminSrc.includes('data-testid="directory-client-filter-menu"'));
  assert.ok(adminSrc.includes('data-testid="export-client-logins-csv-btn"'));
  assert.ok(adminSrc.includes('data-testid="export-client-logins-xlsx-btn"'));
  assert.ok(adminSrc.includes('handleExportSelectedClientsUserLogins'));
  assert.equal(adminSrc.includes('window.alert'), false);
});

// ----------------------------------------------------------------------------
// UPDATE 35: Smooth Entrance Animations & 3D Hover Tilt on Campus Summary KPI Cards
// ----------------------------------------------------------------------------

test('Update 35: Campus summary KPI cards implement smooth staggered entrance animations and 3D hover tilt effects across dashboards', () => {
  // 1. Tilt angle computation math & bounds clamping
  const rect = { left: 100, top: 200, width: 200, height: 100 };

  // Center pointer produces neutral tilt
  assert.deepEqual(computeKpiTiltDegrees(200, 250, rect), {
    rotateX: 0,
    rotateY: 0,
    glowX: 50,
    glowY: 50,
  });

  // Top-left corner tilts up (+rotateX) and left (-rotateY) within +/-4.5deg
  const topLeft = computeKpiTiltDegrees(100, 200, rect);
  assert.equal(topLeft.rotateX, 4.5);
  assert.equal(topLeft.rotateY, -4.5);
  assert.equal(topLeft.glowX, 0);
  assert.equal(topLeft.glowY, 0);

  // Out-of-bounds bottom-right clamps strictly to [-4.5, +4.5]
  const bottomRightClamped = computeKpiTiltDegrees(999, 999, rect);
  assert.equal(bottomRightClamped.rotateX, -4.5);
  assert.equal(bottomRightClamped.rotateY, 4.5);
  assert.equal(bottomRightClamped.glowX, 100);
  assert.equal(bottomRightClamped.glowY, 100);

  // Zero-size / invalid bounding box safely returns neutral
  assert.deepEqual(computeKpiTiltDegrees(10, 10, { left: 0, top: 0, width: 0, height: 50 }), {
    rotateX: 0,
    rotateY: 0,
    glowX: 50,
    glowY: 50,
  });

  // 2. Global CSS animation + tilt rules & prefers-reduced-motion compliance
  const indexCss = readSource('src/index.css');
  assert.ok(indexCss.includes('@keyframes auroraKpiEnter'));
  assert.ok(indexCss.includes('.campus-kpi-card'));
  assert.ok(indexCss.includes('.campus-kpi-card:nth-child(12)'));
  assert.ok(indexCss.includes('.aurora-kpi-card:hover'));
  assert.ok(indexCss.includes('scale(1.018)'));
  assert.ok(indexCss.includes('perspective(900px)'));
  assert.ok(indexCss.includes('--kpi-rx'));
  assert.ok(indexCss.includes('--kpi-ry'));
  assert.ok(indexCss.includes('--kpi-glow-x'));
  assert.ok(indexCss.includes('--kpi-glow-y'));
  assert.ok(indexCss.includes('.kpi-icon-badge'));
  assert.ok(indexCss.includes('.kpi-metric-value'));
  assert.ok(indexCss.includes('@media (prefers-reduced-motion: reduce)'));

  // 3. Component & Engine coverage across all campus summary KPI grids
  const kpiFiles = [
    'src/components/CampusDashboardOverview.tsx',
    'src/components/DailyCashSummary.tsx',
    'src/components/CampusFiscalExpenditureLineChart.tsx',
    'src/components/CampusMonthlyBudgetExpenditureChart.tsx',
    'src/components/PlatformSiteAdminHub.tsx',
    'src/components/ClientOwnerManagementHub.tsx',
    'src/components/BulkVoucherAndAccessManager.tsx',
    'src/components/ModernErpSuite.tsx',
  ];

  for (const rel of kpiFiles) {
    const src = readSource(rel);
    assert.ok(src.includes('kpiTiltHandlers'), `${rel} should wire kpiTiltHandlers`);
    assert.ok(src.includes('campus-kpi-card'), `${rel} should apply campus-kpi-card class`);
  }

  const campusOverviewSrc = readSource('src/components/CampusDashboardOverview.tsx');
  assert.equal(campusOverviewSrc.includes('style={{'), false);
  assert.ok(campusOverviewSrc.includes('kpi-metric-value'));
  assert.ok(campusOverviewSrc.includes('data-testid="campus-summary-kpi-card"'));

  const tiltUtilSrc = readSource('src/utils/kpiCardTilt.ts');
  assert.equal(tiltUtilSrc.includes('style={{'), false);
  assert.ok(tiltUtilSrc.includes('prefers-reduced-motion: reduce'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('__APLUS_KPI_TILT__ = kpiTiltHandlers'));

  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(legacySrc.includes('__APLUS_KPI_TILT__ = kpiTiltHandlers'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('window.__APLUS_KPI_TILT__'));
  assert.ok(engineSrc.includes('campus-kpi-card'));
});

// ----------------------------------------------------------------------------
// UPDATE 36: Floating Quick Notes Widget for Campus Accountants
// ----------------------------------------------------------------------------

test('Update 36: Floating accountant quick notes enforce tenant/campus scoping, sorting, bounds sanitization, and cloud blueprint wiring', () => {
  // 1. Payload sanitization enforces max length, non-negative amount, valid IDs, and pinned/completed consistency
  const longText = 'Check bank reconciliation slip '.repeat(30);
  const sanitized = sanitizeQuickNotePayload({
    id: 'bad id!@#',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    campusName: 'Al-Noor Main Campus',
    authorId: 'u-acc-1',
    authorName: 'Tariq Mahmood',
    category: 'reconciliation',
    priority: 'urgent',
    text: longText,
    voucherRef: 'BPV-2026-041',
    amount: 45250.756,
    pinned: true,
    completed: false,
  });

  assert.ok(QUICK_NOTE_LIMITS.idPattern.test(sanitized.id));
  assert.equal(sanitized.text.length, QUICK_NOTE_LIMITS.textMaxLength);
  assert.equal(sanitized.voucherRef, 'BPV-2026-041');
  assert.equal(sanitized.amount, 45250.76);
  // Legacy 'urgent' priority normalizes cleanly to 'high'
  assert.equal(sanitized.priority, 'high');
  assert.equal(sanitized.pinned, true);

  // Negative amounts are discarded cleanly; completing a note clears pin
  const completedNote = sanitizeQuickNotePayload({
    id: 'note-2',
    clientId: 'client-al-noor',
    campusId: 'campus-south',
    campusName: 'South Campus',
    category: 'voucher_reminder',
    priority: 'normal',
    text: 'Principal counter-signature collected on CPV-108',
    amount: -500,
    pinned: true,
    completed: true,
    updatedAt: '2026-12-14T18:00:00.000Z',
  });
  assert.equal(completedNote.amount, undefined);
  assert.equal(completedNote.pinned, false);
  assert.equal(completedNote.completed, true);
  // Legacy 'normal' normalizes cleanly to 'medium'
  assert.equal(completedNote.priority, 'medium');

  const mediumOpenNote = sanitizeQuickNotePayload({
    id: 'note-3',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    campusName: 'Al-Noor Main Campus',
    category: 'voucher_reminder',
    priority: 'medium',
    text: 'Follow up electricity bill voucher attachment',
    voucherRef: 'CPV-2026-088',
    pinned: false,
    completed: false,
    updatedAt: '2026-12-14T19:00:00.000Z',
  });

  const highOpenNote = sanitizeQuickNotePayload({
    id: 'note-4',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    campusName: 'Al-Noor Main Campus',
    category: 'audit_followup',
    priority: 'high',
    text: 'Verify unpresented cheque #99412 before month close',
    pinned: false,
    completed: false,
    updatedAt: '2026-12-14T17:00:00.000Z',
  });

  const lowOpenNote = sanitizeQuickNotePayload({
    id: 'note-5',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    campusName: 'Al-Noor Main Campus',
    category: 'general',
    priority: 'low',
    text: 'Archive signed stationery receipts for Q4 binder',
    pinned: false,
    completed: false,
    updatedAt: '2026-12-14T19:30:00.000Z',
  });

  const otherTenantNote = sanitizeQuickNotePayload({
    id: 'note-other',
    clientId: 'client-beacon',
    campusId: 'campus-main',
    campusName: 'Beacon Campus',
    category: 'general',
    priority: 'medium',
    text: 'External tenant note must remain isolated',
    pinned: true,
    completed: false,
  });

  const allNotes = [
    completedNote,
    lowOpenNote,
    mediumOpenNote,
    highOpenNote,
    sanitized,
    otherTenantNote,
  ];

  // 2. Filtering enforces strict tenant clientId isolation, campus scope, and priority color tag filter
  const mainCampusOpen = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    includeAllCampuses: false,
    status: 'open',
  });
  assert.equal(mainCampusOpen.length, 4);
  assert.equal(mainCampusOpen.some((n) => n.clientId === 'client-beacon'), false);

  const highOnly = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    includeAllCampuses: false,
    priority: 'high',
    status: 'open',
  });
  assert.deepEqual(
    highOnly.map((n) => n.id),
    ['note-4', sanitized.id]
  );

  const lowOnly = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    includeAllCampuses: false,
    priority: 'low',
    status: 'open',
  });
  assert.deepEqual(
    lowOnly.map((n) => n.id),
    ['note-5']
  );

  // Search filters by voucherRef or text or priority label
  const voucherSearch = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    includeAllCampuses: true,
    searchQuery: 'CPV-2026-088',
  });
  assert.deepEqual(
    voucherSearch.map((n) => n.id),
    ['note-3']
  );

  // 3. Sorting puts pinned open first, then High -> Medium -> Low priority open, then completed
  const sortedTenant = sortQuickNotes(
    filterQuickNotes({
      notes: allNotes,
      clientId: 'client-al-noor',
      includeAllCampuses: true,
    })
  );
  assert.deepEqual(
    sortedTenant.map((n) => n.id),
    [sanitized.id, 'note-4', 'note-3', 'note-5', 'note-2']
  );

  // 4. Summary totals calculate open, high, medium, low, voucher, reconciliation, and completed counts
  const summary = summarizeQuickNotes(sortedTenant);
  assert.deepEqual(summary, {
    total: 5,
    openCount: 4,
    highCount: 2,
    mediumCount: 1,
    lowCount: 1,
    pendingVoucherCount: 1,
    reconciliationCount: 1,
    completedCount: 1,
  });

  // Priority normalization & cycling helpers
  assert.equal(normalizeQuickNotePriority('urgent'), 'high');
  assert.equal(normalizeQuickNotePriority('normal'), 'medium');
  assert.equal(normalizeQuickNotePriority('low'), 'low');
  assert.equal(getNextQuickNotePriority('high'), 'medium');
  assert.equal(getNextQuickNotePriority('medium'), 'low');
  assert.equal(getNextQuickNotePriority('low'), 'high');
  assert.ok(QUICK_NOTE_PRIORITY_META.high.swatchClass.includes('rose'));
  assert.ok(QUICK_NOTE_PRIORITY_META.medium.swatchClass.includes('amber'));
  assert.ok(QUICK_NOTE_PRIORITY_META.low.swatchClass.includes('emerald'));

  // Multi-keyword search matches across body text, voucher ref, priority label, and PKR amount
  const multiKeywordHigh = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    includeAllCampuses: true,
    searchQuery: 'high 99412',
  });
  assert.deepEqual(
    multiKeywordHigh.map((n) => n.id),
    ['note-4']
  );

  const amountKeywordSearch = filterQuickNotes({
    notes: allNotes,
    clientId: 'client-al-noor',
    includeAllCampuses: true,
    searchQuery: '45250.76',
  });
  assert.deepEqual(
    amountKeywordSearch.map((n) => n.id),
    [sanitized.id]
  );

  const priorityCountCheck = countQuickNotesByPriority(sortedTenant);
  assert.deepEqual(priorityCountCheck, {
    total: 5,
    high: 2,
    medium: 2,
    low: 1,
  });

  const highlightSegments = splitTextByKeywords(
    'Verify unpresented cheque #99412',
    'cheque 99412'
  );
  assert.deepEqual(
    highlightSegments.filter((s) => s.match).map((s) => s.text.toLowerCase()),
    ['cheque', '99412']
  );

  // 5. Merge keeps newer updatedAt version without duplicating IDs
  const editedNormal = {
    ...mediumOpenNote,
    text: 'Updated attachment reminder',
    updatedAt: '2026-12-14T20:05:00.000Z',
  };
  const merged = mergeQuickNotesLists([editedNormal], [mediumOpenNote, highOpenNote]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((n) => n.id === 'note-3')?.text, 'Updated attachment reminder');

  // 6. Blueprint, service error handling, widget zero-inline-style, and App wiring checks
  const blueprintSrc = readSource('firebase-blueprint.json');
  assert.ok(blueprintSrc.includes('"AccountantQuickNote"'));
  assert.ok(blueprintSrc.includes('/organizations/{clientId}/accountant_notes/{noteId}'));
  assert.ok(blueprintSrc.includes('"enum": ["high", "medium", "low"]'));

  const serviceSrc = readSource('src/services/accountantNotesService.ts');
  assert.ok(serviceSrc.includes('handleFirestoreError'));
  assert.ok(serviceSrc.includes('OperationType'));
  assert.ok(serviceSrc.includes('onAuthStateChanged'));
  assert.ok(serviceSrc.includes('limit(120)'));

  const widgetSrc = readSource('src/components/FloatingAccountantNotesWidget.tsx');
  assert.equal(widgetSrc.includes('style={{'), false);
  assert.equal(widgetSrc.includes('animate-pulse'), false);
  assert.equal(widgetSrc.includes('border-l-4'), false);
  assert.equal(widgetSrc.includes('window.alert'), false);
  assert.ok(widgetSrc.includes('data-testid="floating-quick-notes-toggle"'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-drawer"'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-campus-select"'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-target-campus-select"'));
  assert.ok(widgetSrc.includes('data-testid="quick-note-search-input"'));
  assert.ok(widgetSrc.includes('data-testid="quick-note-search-clear"'));
  assert.ok(widgetSrc.includes('data-testid="quick-note-reset-filters-btn"'));
  assert.ok(widgetSrc.includes('HighlightedNoteText'));
  assert.ok(widgetSrc.includes('quick-note-priority-'));
  assert.ok(widgetSrc.includes('quick-note-priority-filter-'));
  assert.ok(widgetSrc.includes('quick-note-cycle-priority-'));
  assert.ok(widgetSrc.includes('quick-notes-drawer-enter'));
  assert.ok(widgetSrc.includes('quick-notes-drawer-exit'));
  assert.ok(widgetSrc.includes('isDrawerMounted'));
  assert.ok(widgetSrc.includes('isDrawerClosing'));
  assert.ok(widgetSrc.includes('filterCampusesForUser'));
  assert.ok(widgetSrc.includes('resolveTargetCampusSelection'));
  assert.ok(widgetSrc.includes('tabular-nums'));

  const indexCssSrc = readSource('src/index.css');
  assert.ok(indexCssSrc.includes('@keyframes quickNotesSlideFadeIn'));
  assert.ok(indexCssSrc.includes('@keyframes quickNotesSlideFadeOut'));
  assert.ok(indexCssSrc.includes('.quick-notes-drawer-enter'));
  assert.ok(indexCssSrc.includes('.quick-notes-drawer-exit'));

  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('FloatingAccountantNotesWidget'));

  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(legacySrc.includes('FloatingAccountantNotesWidget'));

  // 7. Strict selective campus targeting & authorized campus enforcement
  const genericAllCampusNote = sanitizeQuickNotePayload({
    id: 'note-all-branch',
    clientId: 'client-al-noor',
    campusId: 'all',
    campusName: 'All Campuses',
    category: 'general',
    priority: 'normal',
    text: 'Org-wide closing checklist reminder',
    completed: false,
  });

  const strictMainOnly = filterQuickNotes({
    notes: [...allNotes, genericAllCampusNote],
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    includeAllCampuses: false,
  });
  assert.equal(strictMainOnly.some((n) => n.campusId === 'all'), false);
  assert.equal(strictMainOnly.some((n) => n.campusId === 'campus-south'), false);
  assert.equal(strictMainOnly.every((n) => n.campusId === 'campus-main'), true);

  const authorizedScopedAll = filterQuickNotes({
    notes: [...allNotes, genericAllCampusNote],
    clientId: 'client-al-noor',
    includeAllCampuses: true,
    authorizedCampusIds: ['campus-main'],
  });
  assert.equal(authorizedScopedAll.some((n) => n.campusId === 'campus-south'), false);
  assert.equal(authorizedScopedAll.some((n) => n.campusId === 'campus-main'), true);
  assert.equal(authorizedScopedAll.some((n) => n.campusId === 'all'), true);

  const authorizedCampusesList = [
    { id: 'campus-main', name: 'Al-Noor Main Campus' },
    { id: 'campus-south', name: 'South Campus' },
  ];

  // Selecting a specific campus locks target save campus to that same branch
  const targetedBranch = resolveTargetCampusSelection({
    authorizedCampuses: authorizedCampusesList,
    selectedViewCampusId: 'campus-south',
    composerTargetCampusId: 'campus-main',
    canViewAllCampuses: true,
  });
  assert.equal(targetedBranch.effectiveViewCampusId, 'campus-south');
  assert.equal(targetedBranch.effectiveTargetCampusId, 'campus-south');
  assert.equal(targetedBranch.effectiveTargetCampusName, 'South Campus');

  // Viewing all authorized campuses preserves chosen branch target for composer
  const allViewTargetedSave = resolveTargetCampusSelection({
    authorizedCampuses: authorizedCampusesList,
    selectedViewCampusId: 'all',
    composerTargetCampusId: 'campus-south',
    canViewAllCampuses: true,
  });
  assert.equal(allViewTargetedSave.effectiveViewCampusId, 'all');
  assert.equal(allViewTargetedSave.effectiveTargetCampusId, 'campus-south');
  assert.equal(allViewTargetedSave.effectiveTargetCampusName, 'South Campus');

  // Branch-locked user cannot select 'all' or an unauthorized campus
  const branchLockedSelection = resolveTargetCampusSelection({
    authorizedCampuses: [{ id: 'campus-south', name: 'South Campus' }],
    selectedViewCampusId: 'all',
    composerTargetCampusId: 'campus-main',
    canViewAllCampuses: false,
  });
  assert.equal(branchLockedSelection.effectiveViewCampusId, 'campus-south');
  assert.equal(branchLockedSelection.effectiveTargetCampusId, 'campus-south');
  assert.equal(branchLockedSelection.effectiveTargetCampusName, 'South Campus');
});

// ----------------------------------------------------------------------------
// UPDATE 37: Formatted PDF Export & Printable Audit Summary for Quick Notes
// ----------------------------------------------------------------------------

test('Update 37: Quick notes export builds formatted multi-page A4 PDF, summary totals, and isolated printable view', () => {
  const sampleDate = new Date(2026, 11, 16, 14, 30, 0);
  const filename = buildAccountantNotesExportFilename('Main Campus (KHL)', sampleDate);
  assert.equal(filename, 'campus-reminders-summary-main-campus-khl-20261216-1430.pdf');

  // Create 26 notes to verify multi-page A4 pagination and priority/PKR totaling
  const sampleNotes = Array.from({ length: 26 }, (_, idx) =>
    sanitizeQuickNotePayload({
      id: `audit-note-${idx + 1}`,
      clientId: 'client-al-noor',
      campusId: 'campus-main',
      campusName: 'Al-Noor Main Campus',
      authorId: 'u-acc-1',
      authorName: 'Tariq Mahmood',
      category: idx % 2 === 0 ? 'voucher_reminder' : 'reconciliation',
      priority: idx % 3 === 0 ? 'high' : idx % 3 === 1 ? 'medium' : 'low',
      text: `Verify pending audit evidence and bank clearance batch #${idx + 1} for monthly closing reconciliation`,
      voucherRef: `BPV-2026-${String(idx + 101)}`,
      amount: 1500 + idx * 100,
      pinned: idx === 0,
      completed: idx === 25,
      updatedAt: '2026-12-16T10:00:00.000Z',
    })
  );

  const meta = buildAccountantNotesSummaryMeta({
    notes: sampleNotes,
    schoolName: 'Al-Noor Grammar School',
    campusScopeLabel: 'Al-Noor Main Campus (KHL)',
    statusFilterLabel: 'All Statuses',
    priorityFilterLabel: 'All Priorities',
    categoryFilterLabel: 'All Types',
    searchQuery: 'batch',
    exportedBy: 'Tariq Mahmood',
    generatedAt: sampleDate,
  });

  assert.equal(meta.totalCount, 26);
  assert.equal(meta.openCount, 25);
  assert.equal(meta.completedCount, 1);
  assert.equal(meta.pinnedCount, 1);
  assert.equal(meta.highCount, 9);
  assert.equal(meta.mediumCount, 9);
  assert.equal(meta.lowCount, 8);
  assert.equal(meta.totalFlaggedAmount, 26 * 1500 + ((25 * 26) / 2) * 100);

  const pdfResult = buildAccountantNotesPdfDocument({
    notes: sampleNotes,
    schoolName: 'Al-Noor Grammar School',
    campusScopeLabel: 'Al-Noor Main Campus (KHL)',
    statusFilterLabel: 'Open Pending',
    priorityFilterLabel: 'High Priority',
    categoryFilterLabel: 'Pending Voucher',
    searchQuery: 'batch',
    exportedBy: 'Tariq Mahmood',
    generatedAt: sampleDate,
  });

  assert.ok(pdfResult.doc.getNumberOfPages() >= 2);
  const bytes = new Uint8Array(pdfResult.doc.output('arraybuffer'));
  const pdfMagic = String.fromCharCode(...bytes.slice(0, 5));
  assert.equal(pdfMagic, '%PDF-');

  // Verify printable summary CSS isolation & widget UI wiring
  const indexCssSrc = readSource('src/index.css');
  assert.ok(indexCssSrc.includes('#printable-quick-notes-summary'));
  assert.ok(
    indexCssSrc.includes('body:has(#printable-quick-notes-summary) #root > div > *:not(:has(#printable-quick-notes-summary))')
  );

  const widgetSrc = readSource('src/components/FloatingAccountantNotesWidget.tsx');
  assert.ok(widgetSrc.includes('data-testid="quick-notes-export-pdf-btn"'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-print-summary-btn"'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-print-modal"'));
  assert.ok(widgetSrc.includes('id="printable-quick-notes-summary"'));
  assert.ok(widgetSrc.includes('exportAccountantNotesPdf'));
  assert.ok(widgetSrc.includes('window.print()'));
  assert.equal(widgetSrc.includes('window.open'), false);
  assert.equal(widgetSrc.includes('style={{'), false);
});

// ----------------------------------------------------------------------------
// UPDATE 38: Quick Notes Voucher/Cash Cross-Linking & Firestore Tenant Isolation
// ----------------------------------------------------------------------------

test('Update 38: Quick notes cross-link vouchers & cash counts accurately and Firestore rules enforce multi-tenant isolation', () => {
  // 1. Voucher resolution by explicit voucherId and voucherNo with campus preference
  const sampleVouchers = [
    {
      id: 'tx-main-1',
      voucherNo: 'BPV-101',
      voucherType: 'BPV',
      campusId: 'campus-main',
      status: 'Pending',
      totalDebit: 42500,
      narration: 'Electricity bill WAPDA feeder #4',
    },
    {
      id: 'tx-south-1',
      voucherNo: 'BPV-101',
      voucherType: 'BPV',
      campusId: 'campus-south',
      status: 'Rejected',
      totalDebit: 18000,
      narration: 'Generator diesel refill',
    },
    {
      id: 'tx-main-2',
      voucherNo: 'CPV-209',
      voucherType: 'CPV',
      campusId: 'campus-main',
      status: 'Approved',
      totalDebit: 9500,
      narration: 'Lab glassware purchase',
    },
  ];

  // Explicit voucherId takes precedence
  const byId = resolveLinkedVoucherForNote(
    { voucherId: 'tx-south-1', voucherRef: 'BPV-101', campusId: 'campus-main' },
    sampleVouchers
  );
  assert.equal(byId?.id, 'tx-south-1');

  // When resolved by voucherNo, matching campus is preferred
  const byCampusRef = resolveLinkedVoucherForNote(
    { voucherRef: '#BPV-101', campusId: 'campus-south' },
    sampleVouchers
  );
  assert.equal(byCampusRef?.id, 'tx-south-1');

  // CSH- cash certificates should never resolve as vouchers
  const cashCertIgnored = resolveLinkedVoucherForNote(
    { voucherRef: 'CSH-2026-009', campusId: 'campus-main' },
    sampleVouchers
  );
  assert.equal(cashCertIgnored, null);

  // 2. Cash count resolution & detection
  const cashNote = sanitizeQuickNotePayload({
    id: 'note-cash-1',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    category: 'reconciliation',
    priority: 'high',
    text: 'Check shortage on safe drawer',
    voucherRef: 'CSH-2026-014',
    cashCountCertNo: 'CSH-2026-014',
    voucherId: 'invalid id with spaces', // rejected by idPattern sanitization
  });
  assert.equal(cashNote.cashCountCertNo, 'CSH-2026-014');
  assert.equal(cashNote.voucherId, undefined);
  assert.equal(isCashCountQuickNote(cashNote), true);

  const voucherOnlyNote = sanitizeQuickNotePayload({
    id: 'note-v-1',
    clientId: 'client-al-noor',
    campusId: 'campus-main',
    category: 'voucher_reminder',
    priority: 'medium',
    text: 'Follow up signoff',
    voucherRef: 'CPV-209',
    voucherId: 'tx-main-2',
  });
  assert.equal(voucherOnlyNote.voucherId, 'tx-main-2');
  assert.equal(isCashCountQuickNote(voucherOnlyNote), false);

  // Keyword filter matches cashCountCertNo
  const filteredCash = filterQuickNotes({
    notes: [cashNote, voucherOnlyNote],
    searchQuery: 'csh-2026-014',
  });
  assert.equal(filteredCash.length, 1);
  assert.equal(filteredCash[0].id, 'note-cash-1');

  const cashCounts = [
    {
      id: 'cc-1',
      certificateNo: 'CSH-2026-010',
      campusId: 'campus-south',
      campusName: 'South Campus',
      status: 'Balanced' as const,
      varianceAmount: 0,
    },
    {
      id: 'cc-2',
      certificateNo: 'CSH-2026-014',
      campusId: 'campus-main',
      campusName: 'Main Campus',
      status: 'Shortage' as const,
      varianceAmount: -2500,
    },
  ];
  assert.equal(resolveLinkedCashCountForNote(cashNote, cashCounts)?.id, 'cc-2');

  // 3. Prefill builders map statuses and variances properly
  const pendingPrefill = buildVoucherQuickNotePrefill(sampleVouchers[0], 'Main Campus');
  assert.equal(pendingPrefill.category, 'voucher_reminder');
  assert.equal(pendingPrefill.priority, 'medium');
  assert.equal(pendingPrefill.voucherId, 'tx-main-1');
  assert.equal(pendingPrefill.voucherRef, 'BPV-101');
  assert.equal(pendingPrefill.amount, 42500);

  const rejectedPrefill = buildVoucherQuickNotePrefill(sampleVouchers[1], 'South Campus');
  assert.equal(rejectedPrefill.category, 'audit_followup');
  assert.equal(rejectedPrefill.priority, 'high');

  const approvedPrefill = buildVoucherQuickNotePrefill(sampleVouchers[2], 'Main Campus');
  assert.equal(approvedPrefill.priority, 'low');

  const shortagePrefill = buildCashCountQuickNotePrefill({
    certificateNo: 'CSH-2026-014',
    campusId: 'campus-main',
    campusName: 'Main Campus',
    status: 'Shortage',
    varianceAmount: -2500,
    targetBookLabel: 'Petty Cash Safe',
    date: '2026-12-17',
  });
  assert.equal(shortagePrefill.category, 'reconciliation');
  assert.equal(shortagePrefill.priority, 'high');
  assert.equal(shortagePrefill.cashCountCertNo, 'CSH-2026-014');
  assert.equal(shortagePrefill.amount, 2500);
  assert.ok((shortagePrefill.text || '').includes('shortage'));

  // 4. Component cross-linking wiring checks
  const widgetSrc = readSource('src/components/FloatingAccountantNotesWidget.tsx');
  assert.ok(widgetSrc.includes('QUICK_NOTES_OPEN_EVENT'));
  assert.ok(widgetSrc.includes('dispatchLoadCashCountEvent'));
  assert.ok(widgetSrc.includes('dispatchLedgerSearchEvent'));
  assert.ok(widgetSrc.includes('<VoucherDetailModal'));
  assert.ok(widgetSrc.includes('<VoucherEditModal'));
  assert.ok(widgetSrc.includes('data-testid={`quick-note-open-voucher-'));
  assert.ok(widgetSrc.includes('data-testid={`quick-note-open-cash-'));
  assert.equal(widgetSrc.includes('style={{'), false);

  const modalSrc = readSource('src/components/VoucherDetailModal.tsx');
  assert.ok(modalSrc.includes('data-testid="voucher-modal-add-note-btn"'));
  assert.ok(modalSrc.includes('buildVoucherQuickNotePrefill'));
  assert.ok(modalSrc.includes('dispatchOpenQuickNotesWithPrefill'));

  const rowPanelSrc = readSource('src/components/LedgerRowDetailPanel.tsx');
  assert.ok(rowPanelSrc.includes('data-testid={`ledger-row-add-note-'));
  assert.ok(rowPanelSrc.includes('onAddNote'));

  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('consumePendingLedgerSearch'));
  assert.ok(hubSrc.includes('LEDGER_SEARCH_EVENT'));

  const cashRecSrc = readSource('src/components/PhysicalCashReconciliation.tsx');
  assert.ok(cashRecSrc.includes('consumePendingCashCountLoad'));
  assert.ok(cashRecSrc.includes('CASH_COUNT_LOAD_EVENT'));
  assert.ok(cashRecSrc.includes('data-testid="cash-rec-flag-note-btn"'));
  assert.ok(cashRecSrc.includes('data-testid={`cash-rec-history-note-'));
  assert.ok(cashRecSrc.includes('buildCashCountQuickNotePrefill'));

  // 5. Firestore Rules & Blueprint Synchronicity / Tenant Isolation verification
  const rulesSrc = readSource('firestore.rules');
  const blueprintSrc = readSource('firebase-blueprint.json');
  const blueprint = JSON.parse(blueprintSrc);

  // Must have explicit default-deny catch-all and MUST NOT have open wildcard match /{collection}/{id}
  assert.ok(rulesSrc.includes('match /{document=**} {\n      allow read, write: if false;'));
  assert.equal(rulesSrc.includes('match /{collection}/{id}'), false);

  // Multi-tenant checks on organizations, accountant_notes, audit, and operational subcollections
  assert.ok(rulesSrc.includes('function belongsToTenant(clientId)'));
  assert.ok(rulesSrc.includes('match /organizations/{clientId}'));
  assert.ok(rulesSrc.includes('match /accountant_notes/{noteId}'));
  assert.ok(rulesSrc.includes('isValidAccountantQuickNote(incoming(), clientId)'));
  assert.match(rulesSrc, /match \/audit\/\{logId\}[\s\S]*?allow update, delete: if false;/); // organization audit immutable for all roles
  assert.ok(rulesSrc.includes('allow update, delete: if false;')); // campus_login_activities immutable
  assert.ok(rulesSrc.includes('allow list: if isPlatformSuperAdmin();')); // login_directory non-listable

  // Validate blueprint synchronicity with rule constants
  const noteProps = blueprint.entities.AccountantQuickNote.properties;
  assert.equal(noteProps.text.maxLength, QUICK_NOTE_LIMITS.textMaxLength);
  assert.equal(noteProps.voucherRef.maxLength, QUICK_NOTE_LIMITS.voucherRefMaxLength);
  assert.equal(noteProps.cashCountCertNo.maxLength, QUICK_NOTE_LIMITS.cashCountCertNoMaxLength);
  assert.ok(rulesSrc.includes(`data.text.size() <= ${noteProps.text.maxLength}`));
  assert.ok(rulesSrc.includes(`data.voucherRef.size() <= ${noteProps.voucherRef.maxLength}`));
  assert.ok(rulesSrc.includes(`data.cashCountCertNo.size() <= ${noteProps.cashCountCertNo.maxLength}`));
});

// ----------------------------------------------------------------------------
// UPDATE 39: Interactive Cross-Linking Modal (Notes <-> Voucher IDs & Cash Counts)
// ----------------------------------------------------------------------------

test('Update 39: Interactive cross-linking modal filters vouchers & cash counts, resolves dual-linked notes, and clears removed links cleanly', () => {
  const vouchers = [
    {
      id: 'tx-v1',
      voucherNo: 'BPV-301',
      voucherType: 'BPV',
      date: '2026-12-17',
      campusId: 'campus-main',
      status: 'Pending',
      totalDebit: 55000,
      narration: 'Petty safe cash replenishment cheque',
      chequeNo: 'CHQ-9921',
    },
    {
      id: 'tx-v2',
      voucherNo: 'CPV-402',
      voucherType: 'CPV',
      date: '2026-12-15',
      campusId: 'campus-south',
      status: 'Rejected',
      totalDebit: 12000,
      narration: 'Stationery batch adjustment',
    },
    {
      id: 'tx-v3',
      voucherNo: 'CRV-115',
      voucherType: 'CRV',
      date: '2026-12-16',
      campusId: 'campus-main',
      status: 'Approved',
      totalDebit: 90000,
      narration: 'Fee counter cash deposit',
    },
  ];

  // Filter by campus + status + search keyword (matches chequeNo & ID)
  const mainPending = filterLinkableVouchers({
    transactions: vouchers,
    campusId: 'campus-main',
    statusFilter: 'pending',
    searchQuery: 'CHQ-9921',
  });
  assert.equal(mainPending.length, 1);
  assert.equal(mainPending[0].id, 'tx-v1');

  const rejectedAll = filterLinkableVouchers({
    transactions: vouchers,
    campusId: 'all',
    statusFilter: 'rejected',
  });
  assert.equal(rejectedAll.length, 1);
  assert.equal(rejectedAll[0].id, 'tx-v2');

  // Cash reconciliation filtering (variances only + keyword matching)
  const cashRecords = [
    {
      id: 'cash-1',
      certificateNo: 'CSH-2026-101',
      campusId: 'campus-main',
      campusName: 'Main Campus',
      status: 'Shortage' as const,
      varianceAmount: -4500,
      date: '2026-12-17',
      createdAt: '2026-12-17T10:00:00.000Z',
      targetBookLabel: 'Petty Cash Safe',
      custodianName: 'Imran',
    },
    {
      id: 'cash-2',
      certificateNo: 'CSH-2026-099',
      campusId: 'campus-main',
      campusName: 'Main Campus',
      status: 'Balanced' as const,
      varianceAmount: 0,
      date: '2026-12-16',
      createdAt: '2026-12-16T10:00:00.000Z',
      targetBookLabel: 'Cash In Hand',
      custodianName: 'Bilal',
    },
    {
      id: 'cash-3',
      certificateNo: 'CSH-2026-102',
      campusId: 'campus-south',
      campusName: 'South Campus',
      status: 'Overage' as const,
      varianceAmount: 1800,
      date: '2026-12-17',
      createdAt: '2026-12-17T11:30:00.000Z',
      targetBookLabel: 'Main Drawer',
      custodianName: 'Salman',
    },
  ];

  const mainVariances = filterLinkableCashCounts({
    records: cashRecords,
    campusId: 'campus-main',
    statusFilter: 'variances',
    searchQuery: 'imran 4,500',
  });
  assert.equal(mainVariances.length, 1);
  assert.equal(mainVariances[0].certificateNo, 'CSH-2026-101');

  // Dual-linked note + reverse lookup & cross-link coverage stats
  const dualLinkedNote = sanitizeQuickNotePayload({
    id: 'qn-dual-1',
    clientId: 'client-aplus',
    campusId: 'campus-main',
    category: 'reconciliation',
    priority: 'high',
    text: 'Replenishment voucher BPV-301 clears shortage in safe count CSH-2026-101',
    voucherId: 'tx-v1',
    voucherRef: 'BPV-301',
    cashCountCertNo: 'CSH-2026-101',
    amount: 4500,
  });
  const siblingCashNote = sanitizeQuickNotePayload({
    id: 'qn-cash-only',
    clientId: 'client-aplus',
    campusId: 'campus-main',
    category: 'reconciliation',
    priority: 'medium',
    text: 'Second signoff needed on CSH-2026-101',
    voucherRef: 'CSH-2026-101',
    cashCountCertNo: 'CSH-2026-101',
  });
  const unlinkedOpenNote = sanitizeQuickNotePayload({
    id: 'qn-unlinked',
    clientId: 'client-aplus',
    campusId: 'campus-main',
    category: 'general',
    priority: 'low',
    text: 'Confirm bank holiday schedule',
    completed: false,
  });

  const allNotes = [dualLinkedNote, siblingCashNote, unlinkedOpenNote];
  const stats = computeCrossLinkStats(allNotes);
  assert.equal(stats.total, 3);
  assert.equal(stats.voucherLinked, 1);
  assert.equal(stats.cashLinked, 2);
  assert.equal(stats.dualLinked, 1);
  assert.equal(stats.unlinkedOpen, 1);

  // Reverse lookups exclude current editing note cleanly
  assert.equal(
    findNotesLinkedToVoucher(allNotes, vouchers[0], 'qn-dual-1').length,
    0
  );
  assert.equal(
    findNotesLinkedToCashCount(allNotes, 'CSH-2026-101', 'qn-dual-1').map((n) => n.id).join(','),
    'qn-cash-only'
  );

  // Component & Firestore persistence verification
  const crossLinkModalSrc = readSource('src/components/QuickNoteCrossLinkModal.tsx');
  assert.ok(crossLinkModalSrc.includes('data-testid="quick-note-crosslink-modal"'));
  assert.ok(crossLinkModalSrc.includes('data-testid="crosslink-slot-voucher"'));
  assert.ok(crossLinkModalSrc.includes('data-testid="crosslink-slot-cash"'));
  assert.ok(crossLinkModalSrc.includes('data-testid="crosslink-tab-vouchers"'));
  assert.ok(crossLinkModalSrc.includes('data-testid="crosslink-tab-cash-counts"'));
  assert.ok(crossLinkModalSrc.includes('data-testid="crosslink-save-btn"'));
  assert.ok(crossLinkModalSrc.includes('fetchCashReconciliationsFromCloud'));
  assert.equal(crossLinkModalSrc.includes('window.open'), false);
  assert.equal(crossLinkModalSrc.includes('window.alert'), false);
  assert.equal(crossLinkModalSrc.includes('style={{'), false);

  const widgetSrc = readSource('src/components/FloatingAccountantNotesWidget.tsx');
  assert.ok(widgetSrc.includes('<QuickNoteCrossLinkModal'));
  assert.ok(widgetSrc.includes('data-testid="quick-notes-header-crosslink-btn"'));
  assert.ok(widgetSrc.includes('data-testid="quick-note-open-crosslink-draft-btn"'));
  assert.ok(widgetSrc.includes('data-testid={`quick-note-crosslink-'));

  const notesSvcSrc = readSource('src/services/accountantNotesService.ts');
  assert.equal(notesSvcSrc.includes('{ merge: true }'), false);
});

test('Update 40A: Month-End Closing readiness evaluator, period lock guard, override roles, and engine AST integrity', () => {
  // Date bounds & fiscal month listing
  const decBounds = getMonthDateBounds('2026-12');
  assert.equal(decBounds.startDate, '2026-12-01');
  assert.equal(decBounds.endDate, '2026-12-31');

  const fyMonths = listMonthsForFiscalPeriod('2026-07-01', '2026-09-30').map((m) => m.yearMonth);
  assert.deepEqual(fyMonths, ['2026-07', '2026-08', '2026-09']);

  // Readiness checklist detects all 4 blocker gates
  const readinessWithBlockers = evaluateMonthClosingReadiness({
    campusId: 'campus-main',
    campusName: 'Main Campus',
    yearMonth: '2026-11',
    transactions: [
      {
        id: 'tx-p1',
        voucherNo: 'CPV-101',
        voucherType: 'CPV',
        campusId: 'campus-main',
        date: '2026-11-12',
        status: 'Pending',
        totalDebit: 5000,
        totalCredit: 5000,
      },
      {
        id: 'tx-b1',
        voucherNo: 'BPV-201',
        voucherType: 'BPV',
        campusId: 'campus-main',
        date: '2026-11-18',
        status: 'Approved',
        totalDebit: 42000,
        totalCredit: 42000,
      },
    ],
    reconciledBankTxIds: {},
    cashReconciliationRecords: [
      {
        id: 'cr-1',
        certificateNo: 'CSH-1101',
        campusId: 'campus-main',
        date: '2026-11-10',
        status: 'Shortage',
        varianceAmount: -1500,
      },
    ],
    quickNotes: [
      {
        id: 'qn-hi',
        campusId: 'campus-main',
        category: 'audit',
        priority: 'high',
        completed: false,
        text: 'Investigate cash variance before close',
      },
    ],
    now: new Date('2026-11-30T12:00:00Z'),
  });

  assert.equal(readinessWithBlockers.readyToClose, false);
  assert.equal(readinessWithBlockers.totalBlockers, 4);
  assert.equal(readinessWithBlockers.stats.pendingVouchers, 1);
  assert.equal(readinessWithBlockers.stats.unreconciledBankCount, 1);
  assert.equal(readinessWithBlockers.stats.openHighPriorityNotesCount, 1);
  assert.equal(readinessWithBlockers.stats.cashVarianceAmount, -1500);

  // Auto-logging blocker audit notes creates quick-note prefills for failing operational gates
  const prefills = buildBlockerAuditNotePrefills(readinessWithBlockers);
  assert.equal(prefills.length, 3);
  assert.ok(prefills.every((p) => p.campusId === 'campus-main' && p.priority === 'high'));

  // Clean readiness when all gates pass
  const cleanReadiness = evaluateMonthClosingReadiness({
    campusId: 'campus-main',
    campusName: 'Main Campus',
    yearMonth: '2026-11',
    transactions: [
      {
        id: 'tx-b2',
        voucherNo: 'BPV-202',
        voucherType: 'BPV',
        campusId: 'campus-main',
        date: '2026-11-28',
        status: 'Approved',
        totalDebit: 18000,
        totalCredit: 18000,
      },
    ],
    reconciledBankTxIds: { 'tx-b2': true },
    cashReconciliationRecords: [
      {
        id: 'cr-ok',
        certificateNo: 'CSH-1129',
        campusId: 'campus-main',
        date: '2026-11-29',
        status: 'Balanced',
        varianceAmount: 0,
      },
    ],
    quickNotes: [],
    now: new Date('2026-11-30T12:00:00Z'),
  });
  assert.equal(cleanReadiness.readyToClose, true);
  assert.equal(cleanReadiness.totalBlockers, 0);

  // Override permissions
  assert.equal(canOverridePeriodCloseBlockers({ role: 'accountant' } as any, false), false);
  assert.equal(
    canOverridePeriodCloseBlockers({ permissionLevel: 'level_2_client_super_admin' } as any, false),
    true
  );
  assert.equal(canOverridePeriodCloseBlockers({ role: 'user' } as any, true), true);

  // Period lock policy checks (campus lock, 'all' consolidated lock, legacy Closed period)
  const lockMap: Record<string, CampusPeriodLockRecord> = {
    [buildPeriodLockKey('campus-main', '2026-10')]: {
      id: buildPeriodLockKey('campus-main', '2026-10'),
      key: buildPeriodLockKey('campus-main', '2026-10'),
      campusId: 'campus-main',
      campusName: 'Main Campus',
      yearMonth: '2026-10',
      monthLabel: 'October 2026',
      status: 'Locked',
      lockedBy: 'Controller',
      updatedAt: '2026-11-02T10:00:00Z',
    },
    [buildPeriodLockKey('all', '2026-09')]: {
      id: buildPeriodLockKey('all', '2026-09'),
      key: buildPeriodLockKey('all', '2026-09'),
      campusId: 'all',
      campusName: 'All Campuses',
      yearMonth: '2026-09',
      monthLabel: 'September 2026',
      status: 'Locked',
      lockedBy: 'Director',
      updatedAt: '2026-10-02T10:00:00Z',
    },
  };

  const blockedMainOct = isTransactionDateLockedByPolicy({
    date: '2026-10-15',
    campusId: 'campus-main',
    locks: lockMap,
  });
  assert.equal(blockedMainOct.locked, true);

  const openSouthOct = isTransactionDateLockedByPolicy({
    date: '2026-10-15',
    campusId: 'campus-south',
    locks: lockMap,
  });
  assert.equal(openSouthOct.locked, false);

  const blockedConsolidatedSep = isTransactionDateLockedByPolicy({
    date: '2026-09-20',
    campusId: 'campus-south',
    locks: lockMap,
  });
  assert.equal(blockedConsolidatedSep.locked, true);

  const blockedLegacyClosed = isTransactionDateLockedByPolicy({
    date: '2025-05-10',
    campusId: 'campus-south',
    locks: {},
    periods: [{ id: 'p-1', name: 'FY 2024-25', startDate: '2024-07-01', endDate: '2025-06-30', status: 'Closed' }],
  });
  assert.equal(blockedLegacyClosed.locked, true);

  // Engine AST parse & window hooks wiring
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__APLUS_IS_DATE_LOCKED__'));
  assert.ok(engineSrc.includes('__APLUS_FISCAL_PERIODS__'));
  assert.ok(engineSrc.includes('__APLUS_BANK_RECONCILIATION__'));

  const editModalSrc = readSource('src/components/VoucherEditModal.tsx');
  assert.ok(editModalSrc.includes('isTransactionDateLockedByPolicy'));
  assert.ok(editModalSrc.includes('isPeriodLocked'));
  assert.ok(editModalSrc.includes('disabled={isSaving || isReadOnlyUser || isPeriodLocked}'));
});

test('Update 40B: Bank Statement CSV parser and 1-to-1 greedy auto-matcher against BPV/BRV vouchers', () => {
  assert.equal(normalizeBankStatementDate('14-Dec-2026'), '2026-12-14');
  assert.equal(normalizeBankStatementDate('05/12/2026'), '2026-12-05');

  const sampleCsv = [
    'Date,Description,Reference,Debit,Credit,Balance',
    '14-Dec-2026,"Cheque Paid Utility Board CHQ-88412",CHQ-88412,"45,000",0,555000',
    '16-Dec-2026,"Tuition Bank Deposit BRV-502",BRV-502,0,"125,000",680000',
    '18-Dec-2026,"Unidentified Bank Service Charges",FEE-901,750,0,679250',
  ].join('\n');

  const { lines: parsed, errors } = parseBankStatementCsv(sampleCsv);
  assert.equal(errors.length, 0);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].debit, 45000);
  assert.equal(parsed[1].credit, 125000);
  assert.equal(parsed[2].debit, 750);

  const summary = matchBankStatementLines({
    statementLines: parsed,
    bookVouchers: [
      {
        id: 'tx-bpv-1',
        voucherNo: 'BPV-410',
        voucherType: 'BPV',
        date: '2026-12-13',
        chequeNo: 'CHQ-88412',
        narration: 'IESCO Electricity Bill',
        campusId: 'campus-main',
        bankAmount: 45000,
        side: 'payment',
      },
      {
        id: 'tx-brv-1',
        voucherNo: 'BRV-502',
        voucherType: 'BRV',
        date: '2026-12-16',
        narration: 'Fee Collection Deposit',
        campusId: 'campus-main',
        bankAmount: 125000,
        side: 'receipt',
      },
      {
        id: 'tx-bpv-unpresented',
        voucherNo: 'BPV-499',
        voucherType: 'BPV',
        date: '2026-12-19',
        chequeNo: 'CHQ-99900',
        narration: 'Vendor Stationery Payment',
        campusId: 'campus-main',
        bankAmount: 12000,
        side: 'payment',
      },
    ],
    reconciledBankTxIds: {},
  });

  assert.deepEqual(summary.matchedReadyIds, ['tx-bpv-1', 'tx-brv-1']);
  assert.equal(summary.unmatchedStatementLines.length, 1);
  assert.equal(summary.unmatchedStatementLines[0].reference, 'FEE-901');
  assert.equal(summary.unmatchedBookVouchers.length, 1);
  assert.equal(summary.unmatchedBookVouchers[0].voucherNo, 'BPV-499');
  assert.equal(summary.matchedAmountTotal, 170000);
  assert.equal(summary.unmatchedBankAmountTotal, 750);

  const notePrefill = buildBankDiscrepancyQuickNotePrefill({
    campusId: 'campus-main',
    line: summary.unmatchedStatementLines[0],
  });
  assert.equal(notePrefill.category, 'reconciliation');
  assert.equal(notePrefill.priority, 'high');
  assert.equal(notePrefill.amount, 750);

  const bankHubSrc = readSource('src/components/BankReconciliationHub.tsx');
  assert.ok(bankHubSrc.includes('matchBankStatementLines'));
  assert.ok(bankHubSrc.includes('setMultipleBankTxReconciled'));
  assert.ok(bankHubSrc.includes('saveBankReconciliationBatchesToCloud'));
  assert.equal(bankHubSrc.includes('style={{'), false);
});

test('Update 40C: Voucher Approval Matrix enforcement, SoD blocking, and inline rejection UI', () => {
  // SoD self-approval check
  const selfEval = evaluateVoucherApprovalAuthorization({
    amount: 5000,
    voucherType: 'CPV',
    userRole: 'Senior Accountant',
    permissionLevel: 'level_4_sub_campus_admin',
    voucherCreator: 'ayesha.acc',
    currentUserUsername: 'ayesha.acc',
  });
  assert.equal(selfEval.isAuthorized, false);
  assert.ok(selfEval.reason.includes('Segregation of Duties'));

  // Sub-campus ceiling (Rs. 150,000) exceeded -> escalates to Main Campus Administrator
  const subCampusExceeded = evaluateVoucherApprovalAuthorization({
    amount: 225000,
    voucherType: 'BPV',
    userRole: 'Sub-Campus Principal',
    permissionLevel: 'level_4_sub_campus_admin',
    voucherCreator: 'cashier1',
    currentUserUsername: 'principal1',
  });
  assert.equal(subCampusExceeded.isAuthorized, false);
  assert.equal(subCampusExceeded.requiresEscalation, true);
  assert.equal(subCampusExceeded.escalationTarget, 'Main Campus Administrator');

  // Dual sign-off required when amount > Rs. 50,000 within ceiling
  const dualRequired = evaluateVoucherApprovalAuthorization({
    amount: 85000,
    voucherType: 'BPV',
    userRole: 'Main Campus Director',
    permissionLevel: 'level_3_main_campus_admin',
    voucherCreator: 'accountant1',
    currentUserUsername: 'director1',
  });
  assert.equal(dualRequired.isAuthorized, true);
  assert.equal(dualRequired.requiresDualApproval, true);

  // Branch Cashier restricted from JV
  const cashierRestricted = evaluateVoucherApprovalAuthorization({
    amount: 4000,
    voucherType: 'JV',
    userRole: 'Branch Cashier',
    permissionLevel: 'level_5_departmental',
    voucherCreator: 'other1',
    currentUserUsername: 'cashier1',
  });
  assert.equal(cashierRestricted.isAuthorized, false);

  const bulkHubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(bulkHubSrc.includes('evaluateVoucherApprovalAuthorization'));
  assert.ok(bulkHubSrc.includes('rejectionPromptState'));
  assert.equal(bulkHubSrc.includes('window.prompt'), false);
  assert.equal(bulkHubSrc.includes('window.alert'), false);

  const detailModalSrc = readSource('src/components/VoucherDetailModal.tsx');
  assert.ok(detailModalSrc.includes('data-testid="voucher-detail-approval-auth"'));
  assert.ok(detailModalSrc.includes('Escalate in Quick Notes'));
});

test('Update 40D: MultiFormatReportsHub drill-down modal and overdue cash / month-close proactive alerts', () => {
  const reportsHubSrc = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.ok(reportsHubSrc.includes('ReportAccountDrilldownModal'));
  assert.ok(reportsHubSrc.includes('setDrilldownAccountRow'));

  const drilldownSrc = readSource('src/components/ReportAccountDrilldownModal.tsx');
  assert.ok(drilldownSrc.includes('data-testid="report-account-drilldown-modal"'));
  assert.ok(drilldownSrc.includes('<VoucherDetailModal'));

  const now = new Date('2026-12-17T10:00:00Z');
  const campus = {
    id: 'campus-alpha',
    name: 'Alpha Campus',
    code: 'ALP',
    pettyCashFloat: 50000,
    currentPettyCash: 45000,
    status: 'active' as const,
  };

  // Overdue cash count + shortage alert
  const cashShortageAlert = evaluateOverdueCashCountAlert({
    campus,
    transactions: [],
    cashRecords: [
      {
        id: 'cr-a1',
        certificateNo: 'CSH-881',
        campusId: 'campus-alpha',
        date: '2026-12-05',
        createdAt: '2026-12-05T09:00:00Z',
        status: 'Shortage',
        varianceAmount: -2200,
      },
    ],
    now,
    readMap: {},
  });
  assert.ok(cashShortageAlert);
  assert.equal(cashShortageAlert?.type, 'OVERDUE_CASH_COUNT');
  assert.equal(cashShortageAlert?.severity, 'critical');

  // Month-end open previous month alert & suppression when locked
  const openNovTx = [
    {
      id: 'tx-nov-1',
      voucherNo: 'BPV-901',
      voucherType: 'BPV' as const,
      campusId: 'campus-alpha',
      date: '2026-11-22',
      narration: 'Vendor Nov',
      status: 'Pending' as const,
      totalDebit: 15000,
      totalCredit: 15000,
      entries: [],
      createdBy: 'usr-1',
      createdAt: '2026-11-22T10:00:00Z',
    },
  ];
  const openMonthAlert = evaluateMonthClosePendingAlert({
    campus,
    transactions: openNovTx,
    reconciledBankTxIds: {},
    periodLocks: {},
    now,
    readMap: {},
  });
  assert.ok(openMonthAlert);
  assert.equal(openMonthAlert?.type, 'MONTH_CLOSE_BLOCKER');
  assert.equal(openMonthAlert?.metadata.yearMonth, '2026-11');

  const lockedMonthAlert = evaluateMonthClosePendingAlert({
    campus,
    transactions: openNovTx,
    reconciledBankTxIds: {},
    periodLocks: {
      [buildPeriodLockKey('campus-alpha', '2026-11')]: {
        id: buildPeriodLockKey('campus-alpha', '2026-11'),
        key: buildPeriodLockKey('campus-alpha', '2026-11'),
        campusId: 'campus-alpha',
        campusName: 'Alpha Campus',
        yearMonth: '2026-11',
        monthLabel: 'November 2026',
        status: 'Locked',
        updatedAt: '2026-12-01T10:00:00Z',
      },
    },
    now,
    readMap: {},
  });
  assert.equal(lockedMonthAlert, null);
});

test('Update 41: Year-End Closing & Balance Rollover engine, Surplus/Deficit JV equilibrium, hard blocks, and focused modal integrity', () => {
  // Next fiscal period date rollover (July–June and Jan–Dec)
  const nextPkFy = resolveNextFiscalPeriodDates({
    id: 'fy-26-27',
    name: 'FY 2026-27',
    startDate: '2026-07-01',
    endDate: '2027-06-30',
  });
  assert.deepEqual(nextPkFy, {
    name: 'FY 2027-28',
    startDate: '2027-07-01',
    endDate: '2028-06-30',
  });

  const nextCalFy = resolveNextFiscalPeriodDates({
    id: 'fy-2026',
    name: 'FY 2026',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });
  assert.deepEqual(nextCalFy, {
    name: 'FY 2027',
    startDate: '2027-01-01',
    endDate: '2027-12-31',
  });

  const campuses: any[] = [
    { id: 'campus-main', code: 'MAIN', name: 'Main Campus', status: 'active', pettyCashFloat: 50000, currentPettyCash: 50000 },
    { id: 'campus-west', code: 'WEST', name: 'West Campus', status: 'active', pettyCashFloat: 30000, currentPettyCash: 30000 },
  ];

  const accountHeads: any[] = [
    {
      id: 'acc-cash',
      code: '100-4-01',
      name: 'Cash in Hand',
      category: 'Asset',
      type: 'Asset',
      mainCode: '100',
      mainAccount: 'Assets',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      balance: 100000,
      campusDebitBalances: { 'campus-main': 100000, 'campus-west': 50000 },
      campusCreditBalances: { 'campus-main': 0, 'campus-west': 0 },
    },
    {
      id: 'acc-cap',
      code: '200-1-01',
      name: 'Capital Funds',
      category: 'Equity',
      type: 'Equity',
      mainCode: '200',
      mainAccount: 'Equity',
      groupCode: '200-1',
      groupName: 'Capital',
      balance: 100000,
      campusDebitBalances: { 'campus-main': 0, 'campus-west': 0 },
      campusCreditBalances: { 'campus-main': 100000, 'campus-west': 50000 },
    },
    {
      id: 'acc-re',
      code: '200-1-02',
      name: 'Retained Earnings / Accumulated Surplus',
      category: 'Equity',
      type: 'Equity',
      mainCode: '200',
      mainAccount: 'Equity',
      groupCode: '200-1',
      groupName: 'Capital',
      balance: 0,
      campusDebitBalances: { 'campus-main': 0, 'campus-west': 0 },
      campusCreditBalances: { 'campus-main': 0, 'campus-west': 0 },
    },
    {
      id: 'acc-rev',
      code: '400-1-01',
      name: 'Tuition Fee Income',
      category: 'Revenue',
      type: 'Revenue',
      mainCode: '400',
      mainAccount: 'Revenue',
      groupCode: '400-1',
      groupName: 'Fee Income',
      balance: 0,
      campusDebitBalances: { 'campus-main': 0, 'campus-west': 0 },
      campusCreditBalances: { 'campus-main': 0, 'campus-west': 0 },
    },
    {
      id: 'acc-exp',
      code: '500-1-01',
      name: 'Faculty Salaries',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: 'Expense',
      groupCode: '500-1',
      groupName: 'Salaries',
      balance: 0,
      campusDebitBalances: { 'campus-main': 0, 'campus-west': 0 },
      campusCreditBalances: { 'campus-main': 0, 'campus-west': 0 },
    },
  ];

  // Auto-selects Retained Earnings over Capital Funds
  assert.equal(findRetainedEarningsAccount(accountHeads)?.id, 'acc-re');

  const fyPeriod = { id: 'fy-26-27', name: 'FY 2026-27', startDate: '2026-07-01', endDate: '2027-06-30' };

  // 1. Net Surplus Scenario (Main Campus: Revenue 300k - Expense 180k = +120k Surplus)
  // West Campus transaction should remain completely isolated
  const surplusTxs: any[] = [
    {
      id: 'tx-rev-m',
      voucherNo: 'BRV-001',
      voucherType: 'BRV',
      campusId: 'campus-main',
      date: '2026-09-10',
      narration: 'Fee receipts',
      status: 'Approved',
      totalDebit: 300000,
      totalCredit: 300000,
      entries: [
        { id: 'e1', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: '', debit: 300000, credit: 0 },
        { id: 'e2', accountId: 'acc-rev', accountCode: '400-1-01', accountName: 'Tuition Fee Income', description: '', debit: 0, credit: 300000 },
      ],
    },
    {
      id: 'tx-exp-m',
      voucherNo: 'BPV-002',
      voucherType: 'BPV',
      campusId: 'campus-main',
      date: '2026-10-15',
      narration: 'Salaries paid',
      status: 'Pending',
      totalDebit: 180000,
      totalCredit: 180000,
      entries: [
        { id: 'e3', accountId: 'acc-exp', accountCode: '500-1-01', accountName: 'Faculty Salaries', description: '', debit: 180000, credit: 0 },
        { id: 'e4', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: '', debit: 0, credit: 180000 },
      ],
    },
    {
      id: 'tx-rev-west',
      voucherNo: 'BRV-W01',
      voucherType: 'BRV',
      campusId: 'campus-west',
      date: '2026-09-10',
      narration: 'West campus fee',
      status: 'Approved',
      totalDebit: 90000,
      totalCredit: 90000,
      entries: [
        { id: 'e5', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: '', debit: 90000, credit: 0 },
        { id: 'e6', accountId: 'acc-rev', accountCode: '400-1-01', accountName: 'Tuition Fee Income', description: '', debit: 0, credit: 90000 },
      ],
    },
  ];

  const surplusPreview = computeYearEndRolloverPreview({
    campusId: 'campus-main',
    campuses,
    accountHeads,
    transactions: surplusTxs,
    period: fyPeriod,
  });

  assert.equal(surplusPreview.totalRevenue, 300000);
  assert.equal(surplusPreview.totalExpense, 180000);
  assert.equal(surplusPreview.netSurplus, 120000);
  assert.equal(surplusPreview.closingJournalBalanced, true);
  assert.equal(surplusPreview.closingJournalTotalDr, 300000);
  assert.equal(surplusPreview.closingJournalTotalCr, 300000);
  assert.equal(surplusPreview.nextOpeningBalanced, true);
  assert.equal(surplusPreview.nextOpeningTotalDr, 220000); // Cash: 100k + 300k - 180k = 220k
  assert.equal(surplusPreview.nextOpeningTotalCr, 220000); // Capital 100k + Retained Earnings 120k

  const reRow = surplusPreview.permanentAccounts.find((r) => r.head.id === 'acc-re');
  assert.equal(reRow?.nextOpeningCr, 120000);
  assert.equal(reRow?.nextOpeningDr, 0);

  // Readiness flags unlocked months, pending voucher, unreconciled bank lines, high-priority note
  const readiness = evaluateFiscalYearClosingReadiness({
    campusId: 'campus-main',
    campusName: 'Main Campus',
    period: fyPeriod,
    transactions: surplusTxs,
    reconciledBankTxIds: {},
    locksMap: {},
    quickNotes: [
      { id: 'qn-1', campusId: 'campus-main', category: 'audit_followup', priority: 'high', completed: false, text: 'Audit sign-off pending' },
    ],
    preview: surplusPreview,
  });
  assert.equal(readiness.readyToClose, false);
  assert.equal(readiness.hasHardMathBlock, false);
  assert.equal(readiness.overridableBlockers, 4);
  assert.equal(readiness.stats.pendingVouchers, 1);
  assert.equal(readiness.stats.unreconciledBankCount, 2);
  assert.equal(readiness.stats.openHighNotesCount, 1);

  // 2. Net Deficit Scenario (Expense 140k > Revenue 80k = -60k Deficit)
  const deficitTxs: any[] = [
    {
      id: 'tx-d1',
      voucherNo: 'CRV-01',
      voucherType: 'CRV',
      campusId: 'campus-main',
      date: '2026-08-01',
      narration: 'Income',
      status: 'Approved',
      totalDebit: 80000,
      totalCredit: 80000,
      entries: [
        { id: 'd1', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: '', debit: 80000, credit: 0 },
        { id: 'd2', accountId: 'acc-rev', accountCode: '400-1-01', accountName: 'Tuition Fee Income', description: '', debit: 0, credit: 80000 },
      ],
    },
    {
      id: 'tx-d2',
      voucherNo: 'CPV-01',
      voucherType: 'CPV',
      campusId: 'campus-main',
      date: '2026-09-01',
      narration: 'Expense',
      status: 'Approved',
      totalDebit: 140000,
      totalCredit: 140000,
      entries: [
        { id: 'd3', accountId: 'acc-exp', accountCode: '500-1-01', accountName: 'Faculty Salaries', description: '', debit: 140000, credit: 0 },
        { id: 'd4', accountId: 'acc-cash', accountCode: '100-4-01', accountName: 'Cash in Hand', description: '', debit: 0, credit: 140000 },
      ],
    },
  ];

  const deficitPreview = computeYearEndRolloverPreview({
    campusId: 'campus-main',
    campuses,
    accountHeads,
    transactions: deficitTxs,
    period: fyPeriod,
  });
  assert.equal(deficitPreview.netSurplus, -60000);
  assert.equal(deficitPreview.closingJournalBalanced, true);
  assert.equal(deficitPreview.nextOpeningBalanced, true);
  const reDeficitRow = deficitPreview.permanentAccounts.find((r) => r.head.id === 'acc-re');
  assert.equal(reDeficitRow?.nextOpeningDr, 60000);
  assert.equal(reDeficitRow?.nextOpeningCr, 0);

  // 3. Hard math block when no Equity head exists
  const noEquityPreview = computeYearEndRolloverPreview({
    campusId: 'campus-main',
    campuses,
    accountHeads: accountHeads.filter((h) => h.category !== 'Equity'),
    transactions: surplusTxs,
    period: fyPeriod,
  });
  const blockedReadiness = evaluateFiscalYearClosingReadiness({
    campusId: 'campus-main',
    campusName: 'Main Campus',
    period: fyPeriod,
    transactions: surplusTxs,
    reconciledBankTxIds: {},
    locksMap: {},
    preview: noEquityPreview,
  });
  assert.equal(blockedReadiness.hasHardMathBlock, true);

  // 4. Focused modal & hub integration integrity
  const modalSrc = readSource('src/components/YearEndClosingModal.tsx');
  assert.ok(modalSrc.includes('data-testid="year-end-closing-modal"'));
  assert.ok(modalSrc.includes('data-testid="year-end-override-checkbox"'));
  assert.ok(modalSrc.includes('data-testid="year-end-override-reason"'));
  assert.ok(modalSrc.includes('overrideReason.trim().length >= 15'));
  assert.ok(modalSrc.includes('saveFiscalYearClosingsToCloud'));
  assert.ok(modalSrc.includes('generateYearEndClosingPdf'));
  assert.equal(modalSrc.includes('style={{'), false);
  assert.equal(modalSrc.includes('window.alert'), false);
  assert.equal(modalSrc.includes('window.prompt'), false);

  const hubSrc = readSource('src/components/FiscalPeriodClosingHub.tsx');
  assert.ok(hubSrc.includes('data-testid="open-year-end-close-modal-btn"'));
  assert.ok(hubSrc.includes('<YearEndClosingModal'));
});

test('Update 42: live 500-series budget guardrails detect near-limit/overruns, avoid double-counting edits, auto-build linked Quick Notes, and wire PDF export', () => {
  // 1. Group code resolution across COA formats
  assert.equal(resolveExpenseDeptGroupCode({ groupCode: '500-2' }), '500-2');
  assert.equal(resolveExpenseDeptGroupCode({ code: '500-5-01' }), '500-5');
  assert.equal(resolveExpenseDeptGroupCode({ accountId: '5003' }), '500-1');
  assert.equal(resolveExpenseDeptGroupCode({ accountId: '5008' }), '500-2');
  assert.equal(resolveExpenseDeptGroupCode({ accountId: '5065' }), '500-9');
  assert.equal(resolveExpenseDeptGroupCode({ name: 'Misc Expense' }), '500-4');

  const campuses: any[] = [
    { id: 'c-main', code: 'MAIN', name: 'Main Campus' },
    { id: 'c-branch', code: 'BR2', name: 'Branch Two' },
  ];
  const accountHeads: any[] = [
    {
      id: 'exp-util',
      code: '500-2-01',
      name: 'Electricity & Utilities',
      category: 'Expense',
      mainCode: '500',
      groupCode: '500-2',
      balance: 0,
      campusBalances: { 'c-main': 0, 'c-branch': 0 },
    },
    {
      id: 'exp-mkt',
      code: '500-5-01',
      name: 'Admissions Marketing',
      category: 'Expense',
      mainCode: '500',
      groupCode: '500-5',
      balance: 0,
      campusBalances: { 'c-main': 0, 'c-branch': 0 },
    },
  ];
  const transactions: any[] = [
    {
      id: 'tx-util-1',
      voucherNo: 'CPV-101',
      campusId: 'c-main',
      status: 'Posted',
      entries: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 80000, credit: 0 }],
    },
    {
      id: 'tx-util-other-campus',
      voucherNo: 'CPV-202',
      campusId: 'c-branch',
      status: 'Posted',
      entries: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 500000, credit: 0 }],
    },
  ];
  // 2 campuses => campusScale = 0.5, so 200,000 annual budget => 100,000 campus budget
  const annualBudgets = { '500-2': 200000, '500-5': 200000 };

  // 2. OK status (<85%) — ignores other campus spend (500,000)
  const okImpact = evaluateVoucherBudgetImpact({
    campusId: 'c-main',
    campuses,
    accountHeads,
    transactions,
    annualBudgets,
    draftLines: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 4000, credit: 0 }],
  });
  assert.equal(okImpact.hasWarnings, false);
  assert.equal(okImpact.hasOverruns, false);
  assert.equal(okImpact.affectedDepartments[0].currentActual, 80000);
  assert.equal(okImpact.affectedDepartments[0].projectedUtilizationPct, 84);

  // 3. Near-limit (>=85% and <=100%)
  const warnImpact = evaluateVoucherBudgetImpact({
    campusId: 'c-main',
    campuses,
    accountHeads,
    transactions,
    annualBudgets,
    draftLines: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 10000, credit: 0 }],
  });
  assert.equal(warnImpact.hasWarnings, true);
  assert.equal(warnImpact.hasOverruns, false);
  assert.equal(warnImpact.flaggedDepartments[0].status, 'near_limit');
  assert.equal(warnImpact.flaggedDepartments[0].projectedUtilizationPct, 90);

  const warnNote = buildBudgetExceptionQuickNotePayload({
    clientId: 'client-aplus',
    campusId: 'c-main',
    campusName: 'Main Campus',
    voucherId: 'v-warn',
    voucherNo: 'CPV-102',
    authorName: 'Ali Raza',
    impact: warnImpact,
  });
  assert.equal(warnNote.category, 'audit_followup');
  assert.equal(warnNote.priority, 'medium');
  assert.equal(warnNote.pinned, false);
  assert.equal(warnNote.voucherId, 'v-warn');
  assert.equal(warnNote.voucherRef, 'CPV-102');
  assert.ok(warnNote.text.includes('[Budget Threshold]'));

  // 4. Over budget (>100%)
  const overImpact = evaluateVoucherBudgetImpact({
    campusId: 'c-main',
    campuses,
    accountHeads,
    transactions,
    annualBudgets,
    draftLines: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 35000, credit: 0 }],
  });
  assert.equal(overImpact.hasWarnings, true);
  assert.equal(overImpact.hasOverruns, true);
  assert.equal(overImpact.flaggedDepartments[0].status, 'over_budget');
  assert.equal(overImpact.flaggedDepartments[0].overrunAmount, 15000);

  const overNote = buildBudgetExceptionQuickNotePayload({
    clientId: 'client-aplus',
    campusId: 'c-main',
    campusName: 'Main Campus',
    voucherId: 'v-over',
    voucherNo: 'CPV-103',
    impact: overImpact,
  });
  assert.equal(overNote.priority, 'high');
  assert.equal(overNote.pinned, true);
  assert.equal(overNote.amount, 15000);
  assert.ok(overNote.text.includes('[Budget Overrun]'));

  // 5. Editing existing voucher excludes its own prior spend to avoid double-counting
  const editImpact = evaluateVoucherBudgetImpact({
    campusId: 'c-main',
    campuses,
    accountHeads,
    transactions,
    annualBudgets,
    draftLines: [{ accountId: 'exp-util', accountCode: '500-2-01', debit: 80000, credit: 0 }],
    excludeVoucherId: 'tx-util-1',
  });
  assert.equal(editImpact.affectedDepartments[0].currentActual, 0);
  assert.equal(editImpact.affectedDepartments[0].projectedActual, 80000);
  assert.equal(editImpact.hasWarnings, false);

  // 6. PDF filename formatting
  const pdfFile = buildBudgetVariancePdfFilename('MAIN CAMPUS', 'quarterly');
  assert.ok(pdfFile.startsWith('Budget_Variance_Exceptions_MAIN_CAMPUS_QUARTERLY_'));
  assert.ok(pdfFile.endsWith('.pdf'));

  // 7. UI integration & clean-code guardrails
  const expressSrc = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(expressSrc.includes('evaluateVoucherBudgetImpact'));
  assert.ok(expressSrc.includes('buildBudgetExceptionQuickNotePayload'));
  assert.ok(expressSrc.includes('saveAccountantQuickNote'));
  assert.ok(expressSrc.includes('Live Budget Overrun Notice'));
  assert.equal(expressSrc.includes('style={{'), false);
  assert.equal(expressSrc.includes('window.alert'), false);

  const editSrc = readSource('src/components/VoucherEditModal.tsx');
  assert.ok(editSrc.includes('evaluateVoucherBudgetImpact'));
  assert.ok(editSrc.includes('excludeVoucherId: voucher.id'));
  assert.ok(editSrc.includes('buildBudgetExceptionQuickNotePayload'));
  assert.ok(editSrc.includes('saveAccountantQuickNote'));
  assert.equal(editSrc.includes('style={{'), false);
  assert.equal(editSrc.includes('window.alert'), false);

  const budgetSrc = readSource('src/components/BudgetVarianceWidget.tsx');
  assert.ok(budgetSrc.includes('export const INSTITUTIONAL_DEPARTMENTS'));
  assert.ok(budgetSrc.includes('generateBudgetVariancePdf'));
  assert.ok(budgetSrc.includes('DEPARTMENT_BUDGETS_UPDATED_EVENT'));
  assert.ok(budgetSrc.includes('Export PDF'));
  assert.equal(budgetSrc.includes('window.alert'), false);
});

test('Update 43: canonical campus-alias matching, login binding, and bulk campus allotment', () => {
  const campuses: any[] = [
    { id: 'campus-khl', code: 'KHL-01', name: 'Khiali Campus', clientId: 'org-1', status: 'active', pettyCashFloat: 50000, currentPettyCash: 50000 },
    { id: 'campus-cvt', code: 'CVT-02', name: 'Civil Lines Branch', clientId: 'org-1', status: 'active', pettyCashFloat: 50000, currentPettyCash: 50000 },
  ];

  // 1. Canonical resolution across id, code, name, casing, whitespace, and 'all'
  assert.equal(resolveCanonicalCampusId('campus-khl', campuses), 'campus-khl');
  assert.equal(resolveCanonicalCampusId('  khl-01 ', campuses), 'campus-khl');
  assert.equal(resolveCanonicalCampusId('CIVIL LINES BRANCH', campuses), 'campus-cvt');
  assert.equal(resolveCanonicalCampusId('all', campuses), 'all');
  assert.equal(resolveCanonicalCampusId('unknown-campus', campuses), 'unknown-campus');
  assert.equal(resolveCanonicalCampusId('', campuses), '');

  // 2. Alias-aware record matching
  assert.equal(doesRecordMatchCampus('KHL-01', 'campus-khl', campuses), true);
  assert.equal(doesRecordMatchCampus('khiali campus', 'campus-khl', campuses), true);
  assert.equal(doesRecordMatchCampus('campus-cvt', 'campus-khl', campuses), false);
  assert.equal(doesRecordMatchCampus('', 'campus-khl', campuses), false);
  assert.equal(doesRecordMatchCampus('campus-cvt', 'all', campuses), true);

  // 3. filterRecordsByCampusScope returns alias-tagged entries for branch-locked users
  const branchUser: any = {
    id: 'u-khl',
    role: 'campus_accountant',
    campusId: 'KHL-01',
    permittedCampusIds: ['khiali campus'],
    clientId: 'org-1',
  };
  const scope = resolveEffectiveCampusScope({
    campuses,
    currentUser: branchUser,
    isSuperAdmin: false,
    currentCampusId: 'all',
  });
  assert.equal(scope.activeCampusId, 'campus-khl');

  const mixedEntries = [
    { id: 'v1', campusId: 'campus-khl', voucherNo: 'CPV-1' },
    { id: 'v2', campusId: 'khl-01', voucherNo: 'CPV-2' },
    { id: 'v3', campusId: 'Khiali Campus', voucherNo: 'CPV-3' },
    { id: 'v4', campusId: 'campus-cvt', voucherNo: 'CPV-4' },
  ];
  const visibleToKhl = filterRecordsByCampusScope(mixedEntries, scope, branchUser);
  assert.deepEqual(visibleToKhl.map((v) => v.id), ['v1', 'v2', 'v3']);

  // 4. Core engine AST validity and campus-alias helper wiring
  const engineSrc = readSource('src/core/aplusEngine.js');
  parseAst(engineSrc);
  assert.ok(engineSrc.includes('__resolveCanonicalCampusId'));
  assert.ok(engineSrc.includes('__doesRecordMatchCampus'));
  assert.ok(engineSrc.includes('},[a,t]);'));
  assert.ok(engineSrc.includes('_mwAllCampuses'));
  assert.ok(engineSrc.includes('_pwAllCampuses'));

  // 5. BulkVoucherAndAccessManager bulk allotment & alias matching wiring
  const bulkSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(bulkSrc.includes('handleBulkAllotToCampus'));
  assert.ok(bulkSrc.includes('doesRecordMatchCampus'));
  assert.ok(bulkSrc.includes('unassignedVouchers'));
  assert.ok(bulkSrc.includes('Allot to campus...'));
  assert.equal(bulkSrc.includes('window.alert'), false);

  // 6. Top bar & Approval Hub use alias-aware matching
  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('doesRecordMatchCampus'));
  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('doesRecordMatchCampus'));
});

test('Update 44: petty cash alias filtering, sync safety, and bulk campus allotment panel', () => {
  // 1. buildOrgScopedStateSlices preserves & canonicalizes alias-tagged entries for non-super-admin sessions
  const state = {
    campuses: [
      { id: 'campus-khl', code: 'ASS-KH-01', name: 'A + School System Khiali', clientId: 'client-aplus' },
    ],
    transactions: [
      { id: 'v-alias', campusId: 'ASS-KH-01', clientId: 'client-aplus', voucherNo: 'CPV-10' },
    ],
    pettyCashTransactions: [
      { id: 'pc-alias', campusId: 'a + school system khiali', clientId: 'client-aplus', amount: 1160 },
      { id: 'pc-code', campusId: 'ass-kh-01', clientId: 'client-aplus', amount: 300 },
    ],
  };
  const slices = buildOrgScopedStateSlices(state, 'client-aplus', false, []);
  const orgSlice = slices.get('client-aplus');
  assert.ok(orgSlice);
  assert.equal(orgSlice.transactions.length, 1);
  assert.equal(orgSlice.transactions[0].campusId, 'campus-khl');
  assert.equal(orgSlice.pettyCashTransactions.length, 2);
  assert.equal(orgSlice.pettyCashTransactions[0].campusId, 'campus-khl');
  assert.equal(orgSlice.pettyCashTransactions[1].campusId, 'campus-khl');

  // 2. Core engine parses cleanly and wires alias-aware matching across Nw, Pw, lt, Be, sT, ete
  const engineSrc = readSource('src/core/aplusEngine.js');
  parseAst(engineSrc);
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(tx.campusId,o,t)'));
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(e.campusId,g,_pwAllCampuses)'));
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(x.campusId,g,_pwAllCampuses)'));
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(tx.campusId,e.id,_eteOwnCampuses)'));
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(tx.campusId,t.id,_stCampuses)'));
  assert.ok(engineSrc.includes('__APLUS_PETTY_CASH_ALLOTMENT_PANEL__'));

  // 3. PettyCashCampusAllotmentPanel & analytics clean-code guardrails
  const panelSrc = readSource('src/components/PettyCashCampusAllotmentPanel.tsx');
  assert.ok(panelSrc.includes('Allot Entries to Campus'));
  assert.ok(panelSrc.includes('syncPettyCashBatch'));
  assert.ok(panelSrc.includes('doesRecordMatchCampus'));
  assert.equal(panelSrc.includes('style={{'), false);
  assert.equal(panelSrc.includes('window.alert'), false);

  const catSrc = readSource('src/components/PettyCashCategoryAnalytics.tsx');
  assert.ok(catSrc.includes('doesRecordMatchCampus'));
  const compSrc = readSource('src/components/PettyCashUtilizationComparativeChart.tsx');
  assert.ok(compSrc.includes('doesRecordMatchCampus'));

  // 4. firebaseSync delta pull preserves existing records when remote arrays are empty without reset epoch
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('const nextPettyCash = hasNewResetEpoch'));
  assert.ok(syncSrc.includes('const nextTransactions = hasNewResetEpoch'));
});

test('Update 45: full multi-org sub-campus sync engine, cloud batch binding, and remaining alias-aware filters', () => {
  // 1. firebaseSync exports & registers syncAllRemainingSubCampusData and attaches multi-org listeners
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('export async function syncAllRemainingSubCampusData'));
  assert.ok(syncSrc.includes('syncAllRemainingSubCampusData,'));
  assert.ok(syncSrc.includes('collectAuthorizedOrgIds'));
  assert.ok(syncSrc.includes('const allDatasets = [primaryOrgData, ...extraOrgDatasets]'));
  assert.ok(syncSrc.includes('for (const listenOrgId of listenOrgIds)'));
  assert.ok(syncSrc.includes('normalizeListenerItem'));
  assert.ok(syncSrc.includes('normMasterRef'));
  assert.ok(syncSrc.includes('aplus-subcampus-sync-complete'));

  // 2. PettyCashCampusAllotmentPanel uses window.__APLUS_CLOUD_SYNC__ (not __APLUS_FIRESTORE_API__) and exposes Sync All Sub-Campuses
  const panelSrc = readSource('src/components/PettyCashCampusAllotmentPanel.tsx');
  assert.equal(panelSrc.includes('__APLUS_FIRESTORE_API__'), false);
  assert.ok(panelSrc.includes('__APLUS_CLOUD_SYNC__'));
  assert.ok(panelSrc.includes('syncPettyCashBatch'));
  assert.ok(panelSrc.includes('syncAllRemainingSubCampusData'));
  assert.ok(panelSrc.includes('Sync All Sub-Campuses'));

  // 3. BulkVoucherAndAccessManager exposes Sync All Sub-Campuses
  const bulkSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(bulkSrc.includes('syncAllRemainingSubCampusData'));
  assert.ok(bulkSrc.includes('handleSyncAllSubCampuses'));
  assert.ok(bulkSrc.includes('Sync All Sub-Campuses'));

  // 4. All remaining reporting, dashboard, approval, and utility modules use doesRecordMatchCampus
  for (const relPath of [
    'src/components/MultiFormatReportsHub.tsx',
    'src/components/FullTransactionLedgerPdfExport.tsx',
    'src/components/DailyCashSummary.tsx',
    'src/components/PlatformSiteAdminHub.tsx',
    'src/components/BulkVoucherApprovalHub.tsx',
    'src/components/CampusMonthlyBudgetExpenditureChart.tsx',
    'src/components/SmartCommandBar.tsx',
    'src/utils/campusOverviewMetrics.ts',
    'src/utils/budgetGuardrails.ts',
    'src/utils/campusNotifications.ts',
  ]) {
    const src = readSource(relPath);
    assert.ok(src.includes('doesRecordMatchCampus'), `${relPath} must use doesRecordMatchCampus`);
  }
});

test('Update 46: one-click petty cash replenishment vouchers, controller approval governance, PDF export, and all UI surfaces', () => {
  const campuses: any[] = [
    {
      id: 'campus-khl',
      code: 'ASS-KH-01',
      name: 'A + School System Khiali',
      clientId: 'client-aplus',
      pettyCashFloat: 80000,
      currentPettyCash: 5590,
      status: 'active',
    },
  ];
  const slips: any[] = [
    {
      id: 'pc-1',
      trNo: '9',
      date: '2026-12-07',
      campusId: 'ASS-KH-01', // alias matched
      type: 'Disbursement',
      category: 'Entertainment Expense',
      narration: 'Coordinator Lunch',
      amount: 1160,
    },
    {
      id: 'pc-2',
      trNo: '16',
      date: '2026-12-14',
      campusId: 'campus-khl',
      type: 'Disbursement',
      category: 'Sports Gala Expenses',
      narration: 'Medals',
      amount: 35000,
    },
    {
      id: 'pc-3',
      trNo: '19',
      date: '2026-12-15',
      campusId: 'campus-khl',
      type: 'Disbursement',
      category: 'R & M Building Expense',
      narration: 'Bath Taps',
      amount: 500,
      replenishmentStatus: 'replenished',
    },
  ];

  // 1. Snapshot groups unreplenished slips (alias-aware) and excludes already replenished slips
  const snap = computeCampusReplenishmentSnapshot({
    campus: campuses[0],
    allCampuses: campuses,
    pettyCashTransactions: slips,
    transactions: [],
  });
  assert.equal(snap.unreplenishedSlips.length, 2);
  assert.equal(snap.unreplenishedTotal, 36160);
  assert.equal(snap.health, 'critical');
  assert.equal(snap.categoryBreakdown[0].category, 'Sports Gala Expenses');
  assert.equal(snap.categoryBreakdown[0].amount, 35000);

  // 2. Balanced double-entry voucher builder always enters Pending status for controller approval
  const payload = buildReplenishmentVoucherPayload({
    campus: campuses[0],
    allCampuses: campuses,
    selectedSlips: snap.unreplenishedSlips,
    fundingSource: 'BPV',
    debitAccount: { id: 'acc-pc', code: '100-4-02', name: 'Petty Cash Imprest', category: 'Asset' },
    creditAccount: { id: 'acc-bk', code: '100-3-01', name: 'Main Bank Account', category: 'Asset' },
    voucherDate: '2026-12-20',
    chequeNo: 'CHQ-4041',
    remarks: 'December sports gala & admin refill',
    requestedBy: 'Khiali Accountant',
    existingTransactions: [],
  });
  assert.equal(payload.status, 'Pending');
  assert.equal(payload.voucherType, 'BPV');
  assert.equal(payload.campusId, 'campus-khl');
  assert.equal(payload.totalDebit, 36160);
  assert.equal(payload.totalCredit, 36160);
  assert.equal(payload.entries.length, 2);
  assert.equal(isReplenishmentVoucher(payload as any), true);
  assert.deepEqual(payload.metadata.coveredSlipIds, ['pc-1', 'pc-2']);
  assert.equal(
    generateReplenishmentVoucherNo('ASS-KH-01', '2026-12-20', [payload as any]),
    'PC-REP-ASSKH0-20261220-002'
  );

  // 3. Once Pending voucher exists, covered slips move from unreplenished -> pending
  const afterSubmit = computeNetworkReplenishmentSummary({
    campuses,
    pettyCashTransactions: slips,
    transactions: [payload as any],
  });
  assert.equal(afterSubmit.totalUnreplenishedSlips, 0);
  assert.equal(afterSubmit.totalPendingVouchers, 1);
  assert.equal(afterSubmit.totalPendingAmount, 36160);

  // 4. Controller approval permission gating
  assert.equal(canUserApproveReplenishment({ role: 'campus_accountant', permissionLevel: 'level_4_branch_user' } as any, false), false);
  assert.equal(canUserApproveReplenishment({ role: 'read_only', readOnly: true } as any, false), false);
  assert.equal(canUserApproveReplenishment({ role: 'finance_controller', permissionLevel: 'level_3_main_campus_admin' } as any, false), true);
  assert.equal(canUserApproveReplenishment({ role: 'level_2_client_super_admin' } as any, false), true);
  assert.equal(canUserApproveReplenishment({ role: 'campus_accountant' } as any, true), true);

  // 5. PDF filename builder
  assert.equal(
    buildReplenishmentPdfFilename('ASS-KH-01', '2026-12-20'),
    'Petty_Cash_Replenishment_ASS-KH-01_2026-12-20.pdf'
  );

  // 6. All 4 UI surfaces wired cleanly with zero style={{}} or window.alert
  for (const relPath of [
    'src/components/PettyCashReplenishmentModal.tsx',
    'src/components/PettyCashReplenishmentCard.tsx',
  ]) {
    const src = readSource(relPath);
    assert.equal(src.includes('style={{'), false, `${relPath} must avoid inline styles`);
    assert.equal(src.includes('window.alert'), false, `${relPath} must avoid window.alert`);
  }
  assert.ok(readSource('src/LegacyApp.tsx').includes('<PettyCashReplenishmentModal globalListener />'));
  assert.ok(readSource('src/components/PettyCashCampusAllotmentPanel.tsx').includes('Replenish Float'));
  assert.ok(readSource('src/components/CampusDashboardOverview.tsx').includes('<PettyCashReplenishmentCard />'));
  assert.ok(readSource('src/components/AplusTopBar.tsx').includes('openPettyCashReplenishmentModal'));
});

test('Update 47: Inter-campus fund transfers generate paired Pending Due-To / Due-From entries with reconciliation and controller approval gating', () => {
  const campuses = [
    { id: 'camp-main', name: 'Main Campus', code: 'ASS-MN-01', clientId: 'org-1' },
    { id: 'camp-kh', name: 'Khiali Campus', code: 'ASS-KH-01', clientId: 'org-1' },
    { id: 'camp-other', name: 'Other Org Campus', code: 'OTH-01', clientId: 'org-2' },
  ] as any[];

  const accountHeads = [
    { id: 'a-due-from', code: '100-5-01', name: 'Inter-Campus Receivable (Due From Branches)', category: 'Asset' },
    { id: 'a-due-to', code: '200-5-01', name: 'Inter-Campus Payable (Due To Branches)', category: 'Liability' },
    { id: 'a-cash', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' },
    { id: 'a-bank', code: '100-3-01', name: 'Meezan Bank Main', category: 'Asset' },
  ] as any[];

  const { dueFrom, dueTo } = resolveInterCampusControlAccounts(accountHeads);
  assert.equal(dueFrom.code, '100-5-01');
  assert.equal(dueTo.code, '200-5-01');

  const bankAccounts = resolveTransferMethodAccounts(accountHeads, 'Bank');
  assert.equal(bankAccounts[0].code, '100-3-01');
  const cashAccounts = resolveTransferMethodAccounts(accountHeads, 'Cash');
  assert.equal(cashAccounts[0].code, '100-4-01');

  // 1. Guardrails reject invalid amount, same campus, and cross-organization transfers
  assert.throws(() =>
    buildPairedInterCampusTransferVouchers({
      fromCampus: campuses[0],
      toCampus: campuses[1],
      allCampuses: campuses,
      method: 'Bank',
      fromAccount: bankAccounts[0],
      toAccount: bankAccounts[0],
      dueFromAccount: dueFrom,
      dueToAccount: dueTo,
      amount: 0,
      date: '2026-12-21',
      requestedBy: 'Main Controller',
      existingTransactions: [],
    })
  );

  assert.throws(() =>
    buildPairedInterCampusTransferVouchers({
      fromCampus: campuses[0],
      toCampus: campuses[0],
      allCampuses: campuses,
      method: 'Cash',
      fromAccount: cashAccounts[0],
      toAccount: cashAccounts[0],
      dueFromAccount: dueFrom,
      dueToAccount: dueTo,
      amount: 25000,
      date: '2026-12-21',
      requestedBy: 'Main Controller',
      existingTransactions: [],
    })
  );

  assert.throws(() =>
    buildPairedInterCampusTransferVouchers({
      fromCampus: campuses[0],
      toCampus: campuses[2],
      allCampuses: campuses,
      method: 'Bank',
      fromAccount: bankAccounts[0],
      toAccount: bankAccounts[0],
      dueFromAccount: dueFrom,
      dueToAccount: dueTo,
      amount: 50000,
      date: '2026-12-21',
      requestedBy: 'Main Controller',
      existingTransactions: [],
    })
  );

  // 2. Generates paired Pending vouchers with balanced Due-From / Due-To legs
  const built = buildPairedInterCampusTransferVouchers({
    fromCampus: campuses[0],
    toCampus: campuses[1],
    allCampuses: campuses,
    method: 'Bank',
    fromAccount: bankAccounts[0],
    toAccount: bankAccounts[0],
    dueFromAccount: dueFrom,
    dueToAccount: dueTo,
    amount: 75000,
    date: '2026-12-21',
    referenceNo: 'FT-8841',
    remarks: 'Monthly operational funding',
    requestedBy: 'Main Controller',
    existingTransactions: [],
  });

  assert.equal(built.transferRef, 'ICT-20261221-001');
  assert.equal(built.senderVoucher.voucherNo, 'ICT-20261221-001-OUT');
  assert.equal(built.receiverVoucher.voucherNo, 'ICT-20261221-001-IN');
  assert.equal(built.senderVoucher.voucherType, 'BPV');
  assert.equal(built.receiverVoucher.voucherType, 'BRV');
  assert.equal(built.senderVoucher.status, 'Pending');
  assert.equal(built.receiverVoucher.status, 'Pending');
  assert.equal(built.senderVoucher.campusId, 'camp-main');
  assert.equal(built.receiverVoucher.campusId, 'camp-kh');
  assert.equal(built.senderVoucher.clientId, 'org-1');
  assert.equal(built.receiverVoucher.clientId, 'org-1');
  assert.equal(built.senderVoucher.totalDebit, 75000);
  assert.equal(built.senderVoucher.totalCredit, 75000);
  assert.equal(built.receiverVoucher.totalDebit, 75000);
  assert.equal(built.receiverVoucher.totalCredit, 75000);
  assert.equal(built.senderVoucher.entries[0].accountCode, '100-5-01');
  assert.equal(built.senderVoucher.entries[0].debit, 75000);
  assert.equal(built.senderVoucher.entries[1].accountCode, '100-3-01');
  assert.equal(built.senderVoucher.entries[1].credit, 75000);
  assert.equal(built.receiverVoucher.entries[0].accountCode, '100-3-01');
  assert.equal(built.receiverVoucher.entries[0].debit, 75000);
  assert.equal(built.receiverVoucher.entries[1].accountCode, '200-5-01');
  assert.equal(built.receiverVoucher.entries[1].credit, 75000);
  assert.equal(built.senderVoucher.metadata.transferGroupId, built.receiverVoucher.metadata.transferGroupId);
  assert.equal(isInterCampusTransferVoucher(built.senderVoucher as any), true);
  assert.equal(isInterCampusTransferVoucher(built.receiverVoucher as any), true);

  // 3. Sequential reference code increments cleanly
  assert.equal(
    generateTransferRefCode('2026-12-21', [built.senderVoucher as any, built.receiverVoucher as any]),
    'ICT-20261221-002'
  );

  // 4. Reconciliation lifecycle: Pending -> Partial -> Approved Balanced
  const orgCampuses = campuses.slice(0, 2);
  const pendingRec = computeInterCampusReconciliation({
    campuses: orgCampuses,
    transactions: [built.senderVoucher as any, built.receiverVoucher as any],
  });
  assert.equal(pendingRec.pendingGroups.length, 1);
  assert.equal(pendingRec.approvedGroups.length, 0);
  assert.equal(pendingRec.totalPendingAmount, 75000);
  assert.equal(pendingRec.isBalanced, true);

  const partialRec = computeInterCampusReconciliation({
    campuses: orgCampuses,
    transactions: [
      { ...built.senderVoucher, status: 'Approved' } as any,
      built.receiverVoucher as any,
    ],
  });
  assert.equal(partialRec.groups[0].status, 'Partial');
  assert.equal(partialRec.pendingGroups.length, 1);
  assert.equal(partialRec.isBalanced, false);
  assert.equal(partialRec.imbalance, 75000);

  const approvedRec = computeInterCampusReconciliation({
    campuses: orgCampuses,
    transactions: [
      { ...built.senderVoucher, status: 'Approved' } as any,
      { ...built.receiverVoucher, status: 'Approved' } as any,
    ],
  });
  assert.equal(approvedRec.approvedGroups.length, 1);
  assert.equal(approvedRec.pendingGroups.length, 0);
  assert.equal(approvedRec.totalApprovedDueFrom, 75000);
  assert.equal(approvedRec.totalApprovedDueTo, 75000);
  assert.equal(approvedRec.imbalance, 0);
  assert.equal(approvedRec.isBalanced, true);

  const mainPos = approvedRec.campusPositions.find((p) => p.campusId === 'camp-main')!;
  const khPos = approvedRec.campusPositions.find((p) => p.campusId === 'camp-kh')!;
  assert.equal(mainPos.dueFrom, 75000);
  assert.equal(mainPos.dueTo, 0);
  assert.equal(mainPos.netPosition, 75000);
  assert.equal(khPos.dueFrom, 0);
  assert.equal(khPos.dueTo, 75000);
  assert.equal(khPos.netPosition, -75000);

  // 5. Controller approval permission gating
  assert.equal(
    canUserApproveInterCampusTransfer({ role: 'campus_accountant', permissionLevel: 'level_4_branch_user' } as any, false),
    false
  );
  assert.equal(
    canUserApproveInterCampusTransfer({ role: 'read_only', readOnly: true } as any, false),
    false
  );
  assert.equal(
    canUserApproveInterCampusTransfer({ role: 'finance_controller', permissionLevel: 'level_3_main_campus_admin' } as any, false),
    true
  );
  assert.equal(
    canUserApproveInterCampusTransfer({ role: 'level_2_client_super_admin' } as any, false),
    true
  );
  assert.equal(
    canUserApproveInterCampusTransfer({ role: 'campus_accountant' } as any, true),
    true
  );

  // 6. UI wiring and hygiene checks
  const modalSrc = readSource('src/components/InterCampusTransferModal.tsx');
  assert.equal(modalSrc.includes('style={{'), false, 'InterCampusTransferModal must avoid inline styles');
  assert.equal(modalSrc.includes('window.alert'), false, 'InterCampusTransferModal must avoid window.alert');
  assert.ok(readSource('src/LegacyApp.tsx').includes('<InterCampusTransferModal globalListener />'));
  assert.ok(readSource('src/components/AplusTopBar.tsx').includes('openInterCampusTransferModal'));
});

test('Update 48: Cross-device cloud sync prevents 1 MiB snapshot overflow, routes campus entries to owning org, hashes past index 250, and resets cursors across logins', () => {
  // 1. Bounded live_state snapshot prevents Firestore 1 MiB overflow while preserving counts & updatedAt
  const smallSnap = buildBoundedLiveStateSnapshot({
    orgId: 'org-a',
    updatedAt: '2026-12-21T12:00:00.000Z',
    updatedBy: 'admin',
    transactions: [{ id: 'v1', totalDebit: 5000 }],
    campuses: [{ id: 'c1', name: 'Main' }],
    pettyCashTransactions: [{ id: 'p1', amount: 300 }],
    accountHeads: [{ id: 'a1', code: '100-1-01' }],
    orgSettings: { schoolName: 'Alpha School', schoolLogo: 'small' },
    periods: [],
    maxBytes: 10_000,
  });
  assert.equal(smallSnap.snapshotOverflow, false);
  assert.equal(smallSnap.transactions.length, 1);
  assert.equal(smallSnap.orgSettings.schoolLogo, 'small');

  const bigTx = Array.from({ length: 40 }, (_, i) => ({
    id: `v-${i}`,
    narration: 'X'.repeat(400),
    totalDebit: 1000 + i,
  }));
  const overflowSnap = buildBoundedLiveStateSnapshot({
    orgId: 'org-a',
    updatedAt: '2026-12-21T12:05:00.000Z',
    updatedBy: 'admin',
    transactions: bigTx,
    campuses: [{ id: 'c1', name: 'Main' }],
    pettyCashTransactions: [{ id: 'p1', amount: 300 }],
    accountHeads: [{ id: 'a1', code: '100-1-01' }],
    orgSettings: { schoolName: 'Alpha School', schoolLogo: 'L'.repeat(120_000) },
    periods: [],
    maxBytes: 2_000,
  });
  assert.equal(overflowSnap.snapshotOverflow, true);
  assert.equal(overflowSnap.voucherCount, 40);
  assert.equal(overflowSnap.pettyCashCount, 1);
  assert.equal(overflowSnap.transactions.length, 0);
  assert.equal(overflowSnap.campuses.length, 1);
  assert.equal(overflowSnap.updatedAt, '2026-12-21T12:05:00.000Z');
  assert.equal(overflowSnap.orgSettings.schoolLogo, undefined);

  // 2. Super-admin slicing routes entries with stale 'client-aplus' tag to the campus's real owning org
  const slices = buildOrgScopedStateSlices(
    {
      campuses: [
        { id: 'c-aplus', code: 'APL-1', clientId: 'client-aplus', name: 'Aplus Main' },
        { id: 'c-beta', code: 'BET-1', clientId: 'org-beta', name: 'Beta Campus' },
      ],
      transactions: [
        { id: 'tx-misrouted', campusId: 'c-beta', clientId: 'client-aplus', totalDebit: 9000 },
        { id: 'tx-missing-org', campusId: 'BET-1', totalDebit: 4000 },
        { id: 'tx-aplus', campusId: 'c-aplus', clientId: 'client-aplus', totalDebit: 2500 },
      ],
      pettyCashTransactions: [
        { id: 'pc-misrouted', campusId: 'c-beta', clientId: 'client-aplus', amount: 700 },
      ],
    },
    'client-aplus',
    true,
    [{ id: 'client-aplus' }, { id: 'org-beta' }]
  );
  assert.deepEqual(
    slices.get('org-beta')?.transactions.map((t: any) => t.id),
    ['tx-misrouted', 'tx-missing-org']
  );
  assert.equal(slices.get('org-beta')?.transactions[0].clientId, 'org-beta');
  assert.equal(slices.get('org-beta')?.transactions[1].campusId, 'c-beta');
  assert.equal(slices.get('org-beta')?.pettyCashTransactions[0].id, 'pc-misrouted');
  assert.deepEqual(
    slices.get('client-aplus')?.transactions.map((t: any) => t.id),
    ['tx-aplus']
  );

  // 3. Record signature detects field mutations cleanly
  const sA = computeRecordSyncSignature({ id: 'v1', status: 'Pending', totalDebit: 1000, revision: 1 });
  const sB = computeRecordSyncSignature({ id: 'v1', status: 'Approved', totalDebit: 1000, revision: 1 });
  assert.notEqual(sA, sB);

  // 4. computeSyncFingerprint detects edits past index 250 (no 250-item blind spot)
  const manyTx = Array.from({ length: 300 }, (_, i) => ({
    id: `tx-${i}`,
    voucherNo: `V-${i}`,
    status: 'Pending',
    totalDebit: 100,
    updatedAt: '2026-12-20T00:00:00.000Z',
    revision: 1,
    entries: [],
  }));
  const fpBefore = computeSyncFingerprint({ transactions: manyTx });
  const mutatedTx = manyTx.map((t, i) => (i === 299 ? { ...t, status: 'Approved', revision: 2 } : t));
  const fpAfter = computeSyncFingerprint({ transactions: mutatedTx });
  assert.notEqual(fpBefore, fpAfter);

  // 5. firebaseSync.ts resilience wiring checks
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('Promise.allSettled'));
  assert.ok(syncSrc.includes('buildBoundedLiveStateSnapshot'));
  assert.ok(syncSrc.includes('resetSessionSyncCursors'));
  assert.ok(syncSrc.includes('bumpLiveStateHeartbeat'));
  assert.ok(syncSrc.includes('lastSyncedRecordSigs'));
  assert.ok(syncSrc.includes('snapshotOverflow'));
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);
});

test('Update 49: Cross-browser locked campus logins preserve campusName, await membership sync, retry permission-denied reads, and resolve canonical campus', () => {
  // 1. secureAuthentication.ts awaits membership sync before returning & preserves campusName everywhere
  const authSrc = readSource('src/services/secureAuthentication.ts');
  assert.ok(
    authSrc.includes('await setDoc(mRef, syncedMembership, { merge: true })'),
    'Membership write must be awaited before triggering org cloud reads'
  );
  const campusNameCount = (authSrc.match(/campusName/g) || []).length;
  assert.ok(
    campusNameCount >= 6,
    `Expected campusName preserved across globalMembership, syncedMembership, verifiedProfile, and cache (found ${campusNameCount})`
  );

  // 2. firebaseSync.ts detects permission-denied, refreshes token & retries, avoids empty hydration, and checks campus_credentials fallback
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('hadPermissionError'));
  assert.ok(syncSrc.includes('getIdToken(true)'));
  assert.ok(syncSrc.includes("doc(db, 'campus_credentials', targetCid)"));
  assert.ok(syncSrc.includes('Waiting for campus access authorization'));
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);
  assert.equal(syncSrc.includes('.slice(0, 25)'), false);
  assert.equal(syncSrc.includes('.slice(0, 20)'), false);
  assert.equal(syncSrc.includes('.slice(0, 30)'), false);

  // 3. App.tsx & LegacyApp.tsx forward campusName; LegacyApp re-canonicalizes locked campusId when campuses hydrate
  const appSrc = readSource('src/App.tsx');
  const legacySrc = readSource('src/LegacyApp.tsx');
  assert.ok(appSrc.includes('campusName: profile.campusName'));
  assert.ok(legacySrc.includes('campusName: profile.campusName'));
  assert.ok(legacySrc.includes('resolveCanonicalCampusId'));
  assert.ok(legacySrc.includes('(!bridge.currentUser?.campusName && resolvedUserObj.campusName)'));

  // 4. AplusTopBar.tsx uses resolveCanonicalCampusId and falls back to campusName for chip and 7-day cash alert
  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('resolveCanonicalCampusId'));
  assert.ok(topBarSrc.includes('(currentUser as any)?.campusName'));

  // 5. PhysicalCashReconciliation.tsx resolves campus canonically and accepts fallbackCampusName
  const cashRecSrc = readSource('src/components/PhysicalCashReconciliation.tsx');
  assert.ok(cashRecSrc.includes('resolveCanonicalCampusId'));
  assert.ok(cashRecSrc.includes('fallbackCampusName'));

  // 6. aplusEngine.js parses cleanly, uses __resolveCanonicalCampusId for currentCampus (et), and falls back to campusName
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__resolveCanonicalCampusId(d,t)'));
  assert.ok(engineSrc.includes('f?.name||g?.campusName||`Local Campus`'));
  assert.ok(engineSrc.includes('s?.name||m?.campusName||`Branch`'));
});

test('Update 50: Active App.tsx entry, empty-overwrite protection, local-to-cloud backfill, and tenant-safe membership self-sync', () => {
  // 1. Active App.tsx entry (mounted by main.tsx) resolves canonical campus & re-canonicalizes on cloud hydration
  const mainSrc = readSource('src/main.tsx');
  assert.ok(mainSrc.includes("import App from './App.tsx';"));
  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('resolveCanonicalCampusId'));
  assert.ok(appSrc.includes('(!bridge.currentUser?.campusName && resolvedUserObj.campusName)'));
  assert.ok(appSrc.includes('(resolvedUserObj.campusId && bridge.currentUser?.campusId !== resolvedUserObj.campusId)'));
  assert.ok(appSrc.includes('canonCid !== currentCampusId'));

  // 2. DynamicCampusLoginPortal forwards campusName on sign-in
  const portalSrc = readSource('src/components/DynamicCampusLoginPortal.tsx');
  assert.ok(portalSrc.includes('campusName: profile.campusName || targetUser?.campusName'));

  // 3. firebaseSync.ts blocks empty fresh-browser flushes, recovers onSnapshot permission errors, and backfills local-only records
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('if (!auth.currentUser || !cloudHydrated) return;'));
  assert.ok(syncSrc.includes('if (!autoSyncEnabled || !cloudHydrated) return false;'));
  assert.ok(syncSrc.includes('schedulePermissionRecovery'));
  assert.ok(syncSrc.includes('_isCredentialFallback: true'));
  assert.ok(syncSrc.includes('if (!item?.id || item?._isCredentialFallback) return;'));
  assert.ok(syncSrc.includes('const localSlices = buildOrgScopedStateSlices('));
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);

  // 4. secureAuthentication.ts pulls campusName from campus_credentials and keeps server-confirmed tenant on sync failure
  const authSrc = readSource('src/services/secureAuthentication.ts');
  assert.ok(authSrc.includes('credentialCampusName'));
  assert.ok(authSrc.includes("console.warn('[Auth] Membership self-sync deferred:'"));

  // 5. firestore.rules verifies identity ownership in isProvisionedMembershipForSelf and allows active membership self-sync on update
  const rulesSrc = readSource('firestore.rules');
  assert.ok(rulesSrc.includes('.data.uid == request.auth.uid ||'));
  assert.ok(rulesSrc.includes('(existing().status == \'active\' && isProvisionedMembershipForSelf(uid))'));
});

test('Update 51: Server membership clientId recovery, legacy collection fallback, local-cloud merge preservation, stale default tag rescue, and Retry Sync banner', () => {
  // 1. Non-super buildOrgScopedStateSlices rescues entries tagged with stale default 'client-aplus' when their campus belongs to primaryClientId
  const branchSlices = buildOrgScopedStateSlices(
    {
      campuses: [
        { id: 'campus-asskh01-5139', code: 'ASS-KH-01', name: 'A + School System Khiali', clientId: 'org-aplus-live' },
        { id: 'campus-other', code: 'OTH-01', name: 'Other Org Campus', clientId: 'org-other' },
      ],
      transactions: [
        { id: 'v-stale', campusId: 'ASS-KH-01', clientId: 'client-aplus', totalDebit: 1200 },
        { id: 'v-foreign', campusId: 'campus-other', clientId: 'org-other', totalDebit: 9999 },
        { id: 'v-foreign-spoof', campusId: 'campus-other', clientId: 'client-aplus', totalDebit: 8888 },
      ],
      pettyCashTransactions: [
        { id: 'pc-stale', campusId: 'campus-asskh01-5139', clientId: 'client-aplus', amount: 500 },
        { id: 'pc-foreign', campusId: 'campus-other', clientId: 'org-other', amount: 400 },
      ],
    },
    'org-aplus-live',
    false,
    []
  );
  assert.deepEqual(
    branchSlices.get('org-aplus-live')?.transactions.map((t: any) => t.id),
    ['v-stale']
  );
  assert.equal(branchSlices.get('org-aplus-live')?.transactions[0].clientId, 'org-aplus-live');
  assert.equal(branchSlices.get('org-aplus-live')?.transactions[0].campusId, 'campus-asskh01-5139');
  assert.deepEqual(
    branchSlices.get('org-aplus-live')?.pettyCashTransactions.map((p: any) => p.id),
    ['pc-stale']
  );
  assert.equal(branchSlices.get('org-aplus-live')?.pettyCashTransactions[0].clientId, 'org-aplus-live');

  // 2. campusAuthSync.ts includes clientId on CampusCredential & createDynamicCampusCredential
  const campAuthSrc = readSource('src/services/campusAuthSync.ts');
  assert.ok(campAuthSrc.includes('clientId?: string;'));
  assert.ok(campAuthSrc.includes('const resolvedClientId = (campus as any).clientId || existingCred?.clientId;'));

  // 3. firebaseSync.ts checks server membership clientId on permission error, falls back to legacy collections, merges local+cloud, and surfaces backfill failures
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes("doc(db, 'memberships', auth.currentUser.uid)"));
  assert.ok(syncSrc.includes("getDocs(query(collection(db, 'petty_cash'), where('clientId', '==', orgId)))"));
  assert.ok(syncSrc.includes("getDocs(query(collection(db, 'vouchers'), where('clientId', '==', orgId)))"));
  assert.ok(syncSrc.includes('hydrateLockedCampusFallback'));
  assert.ok(syncSrc.includes('hasNewResetEpoch'));
  assert.ok(syncSrc.includes('Local-to-cloud backfill failed:'));
  assert.ok(syncSrc.includes('if (auth.currentUser && !cloudHydrated &&'));
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);
  assert.equal(syncSrc.includes('.slice(0, 25)'), false);
  assert.equal(syncSrc.includes('.slice(0, 20)'), false);
  assert.equal(syncSrc.includes('.slice(0, 30)'), false);

  // 4. AplusTopBar.tsx displays an actionable Sync Issue banner with Retry Sync only on sync_failed
  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes("syncStats.status === 'sync_failed'"));
  assert.ok(topBarSrc.includes('Retry Sync'));
  assert.ok(topBarSrc.includes('triggerInstantCloudSyncAndLoad()'));
  assert.equal(topBarSrc.includes('Auto-Synced'), false);
  assert.equal(topBarSrc.includes('Pending Sync'), false);
});

test('Update 52: Level 2 campus visibility, canonical alias matching, force-refresh cloud sync, readOnly guards, and one-click manual Sync buttons', () => {
  // 1. Level 2 users identified by permissionLevel (even with custom display role) see all own org campuses & block foreign tenants
  const campuses: any[] = [
    { id: 'campus-hq', code: 'ASS-HQ', name: 'A + Main Campus', clientId: 'org-aplus-live', isMainCampus: true, status: 'active' },
    { id: 'campus-asskh01-5139', code: 'ASS-KH-01', name: 'A + School System Khiali', clientId: 'org-aplus-live', status: 'active' },
    { id: 'campus-sub-02', code: 'ASS-MT-02', name: 'Model Town Branch', clientId: 'org-aplus-live', parentCampusId: 'ASS-HQ', status: 'active' },
    { id: 'campus-foreign', code: 'OTH-99', name: 'Other Tenant Campus', clientId: 'org-other', isMainCampus: true, status: 'active' },
  ];

  const level2CustomRole: any = {
    id: 'u-l2',
    role: 'Director',
    permissionLevel: 'level_2_client_super_admin',
    clientId: 'org-aplus-live',
    campusId: 'ASS-HQ',
    permittedCampusIds: ['ASS-HQ'],
    status: 'active',
  };
  assert.equal(isClientOwnerUser(level2CustomRole), true);
  assert.equal(
    isClientOwnerUser({ id: 'u-l2a', role: 'level_2_client_admin', clientId: 'org-aplus-live' } as any),
    true
  );

  const visibleL2 = filterCampusesForUser(campuses, level2CustomRole);
  assert.deepEqual(visibleL2.map((c) => c.id), ['campus-hq', 'campus-sub-02']);

  const level2All: any = {
    id: 'u-l2-all',
    role: 'Owner',
    permissionLevel: 'level_2_client_admin',
    clientId: 'org-aplus-live',
    permittedCampusIds: ['all'],
    status: 'active',
  };
  assert.deepEqual(
    filterCampusesForUser(campuses, level2All).map((c) => c.id),
    ['campus-hq', 'campus-asskh01-5139', 'campus-sub-02']
  );

  // 2. Canonical alias matching in transactions & petty cash filters (code or name instead of exact id)
  const branchUser: any = {
    id: 'u-kh',
    role: 'Accountant',
    clientId: 'org-aplus-live',
    campusId: 'ASS-KH-01',
    status: 'active',
  };
  assert.deepEqual(
    filterCampusesForUser(campuses, branchUser).map((c) => c.id),
    ['campus-asskh01-5139']
  );
  const txs: any[] = [
    { id: 'v-by-code', campusId: 'ASS-KH-01', clientId: 'org-aplus-live', totalDebit: 500 },
    { id: 'v-by-id', campusId: 'campus-asskh01-5139', clientId: 'org-aplus-live', totalDebit: 600 },
    { id: 'v-foreign', campusId: 'OTH-99', clientId: 'org-other', totalDebit: 999 },
  ];
  assert.deepEqual(
    filterTransactionsForUser(txs, branchUser, campuses).map((t) => t.id),
    ['v-by-code', 'v-by-id']
  );
  const pcs: any[] = [
    { id: 'pc-by-code', campusId: 'ASS-KH-01', clientId: 'org-aplus-live', amount: 150 },
    { id: 'pc-by-name', campusId: 'A + School System Khiali', clientId: 'org-aplus-live', amount: 250 },
    { id: 'pc-other-campus', campusId: 'campus-sub-02', clientId: 'org-aplus-live', amount: 300 },
  ];
  assert.deepEqual(
    filterPettyCashForUser(pcs, branchUser, campuses).map((p) => p.id),
    ['pc-by-code', 'pc-by-name']
  );

  // 3. firebaseSync.ts force-refresh, server membership check, Level 2 credential fallback, readOnly guard & real error status
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('export interface SyncRefreshOptions'));
  assert.ok(syncSrc.includes('resolveCampusMetadataFromCredentials'));
  assert.ok(syncSrc.includes('isLevel2OwnerProfile'));
  assert.ok(syncSrc.includes('const canWriteCloud = Boolean(auth.currentUser && !profile?.readOnly && !hasFatalPermError);'));
  assert.ok(syncSrc.includes("status: summary.hadPermissionError ? 'sync_failed' : 'saved_to_cloud'"));
  assert.ok(syncSrc.includes("where('clientId', '==', targetOrgId)"));
  assert.ok(syncSrc.includes('triggerInstantCloudSyncAndLoad,'));
  assert.equal(syncSrc.includes('.slice(0, 40)'), false);
  assert.equal(syncSrc.includes('.slice(0, 30)'), false);
  assert.equal(syncSrc.includes('.slice(0, 25)'), false);
  assert.equal(syncSrc.includes('.slice(0, 20)'), false);

  // 4. One-click manual Sync Now buttons & locked campus fallback labels
  const approvalHubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(approvalHubSrc.includes('data-testid="manual-ledger-sync-btn"'));
  assert.ok(approvalHubSrc.includes('triggerInstantCloudSyncAndLoad({ forceRefresh: true })'));

  const orgHubSrc = readSource('src/components/ClientOwnerManagementHub.tsx');
  assert.ok(orgHubSrc.includes('data-testid="org-hub-sync-btn"'));
  assert.ok(orgHubSrc.includes('triggerInstantCloudSyncAndLoad({ forceRefresh: true })'));
  assert.ok(orgHubSrc.includes('Sync Campuses'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('_?.name||o?.campusName||o?.campusId||`Assigned Branch`'));
  assert.ok(engineSrc.includes('J?.code?`${J.code} — ${J.name||u?.campusName||J.code}`:J?.name||u?.campusName||u?.campusId||`Assigned Campus`'));
  assert.ok(engineSrc.includes('window.__APLUS_CLOUD_SYNC__?.triggerInstantCloudSyncAndLoad'));
  assert.ok(engineSrc.includes('forceRefresh:!0'));
});

test('Update 53: Quota-safe 10-second auto-sync with cross-view toggle on Petty Cash, Voucher Entry, and Voucher Approval Hub', () => {
  // 1. firebaseSync.ts supports deltaOnly mode with periodic 10s subcollection sync pulls
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('deltaOnly?: boolean;'));
  assert.ok(syncSrc.includes('const deltaOnly = Boolean(options?.deltaOnly) && !forceRefresh;'));
  assert.ok(syncSrc.includes('await pullDeltaCloudUpdate({ forceSubPull: true });'));
  assert.ok(syncSrc.includes('let lastServerMembershipDelegatedCampusIds: string[] | undefined;'));
  assert.ok(syncSrc.includes('async function fetchAndCacheServerMembershipScope()'));
  assert.ok(syncSrc.includes('function canWriteRecordForCurrentUser('));
  assert.ok(syncSrc.includes("console.warn(`[CloudSync] Heartbeat update skipped (${orgId}):`"));
  assert.ok(
    syncSrc.includes('fetchOrgCollectionsFromFirestore(clientId, lastServerMembershipCampusId || serverMembershipCampusId)')
  );

  // 2. secureAuthentication.ts keeps server-confirmed campus/delegated/role/readOnly on deferred self-sync
  const authSrc = readSource('src/services/secureAuthentication.ts');
  assert.ok(authSrc.includes('campusId: membership?.campusId ?? syncedMembership.campusId'));
  assert.ok(
    authSrc.includes('delegatedCampusIds: membership?.delegatedCampusIds ?? syncedMembership.delegatedCampusIds')
  );

  // 3. BulkVoucherApprovalHub.tsx & AplusTopBar.tsx auto-sync every 10s with toggle, visibility/online guards, and deltaOnly mode
  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('data-testid="ledger-auto-sync-toggle"'));
  assert.ok(hubSrc.includes('triggerInstantCloudSyncAndLoad({ deltaOnly: true })'));
  assert.ok(hubSrc.includes('aplus_auto_sync_10s_enabled'));
  assert.ok(hubSrc.includes('aplus-auto-sync-10s-changed'));
  assert.ok(hubSrc.includes('}, 10000);'));

  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('data-testid="topbar-sync-now-btn"'));
  assert.ok(topBarSrc.includes('data-testid="topbar-auto-sync-toggle"'));
  assert.ok(topBarSrc.includes('}, 10000);'));

  // 4. aplusEngine.js Petty Cash & Voucher Entry auto-sync every 10s with toggle and parse cleanly
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('_pcAuto10s'));
  assert.ok(engineSrc.includes('_veAuto10s'));
  assert.ok(engineSrc.includes('fn({deltaOnly:!0})'));
  assert.equal(engineSrc.split('aplus-auto-sync-10s-changed').length - 1, 6);
  assert.ok(engineSrc.includes('Auto 10s'));
  assert.ok(engineSrc.includes('Auto Off'));
});

test('Update 54: Petty Cash Expense Report selective account filter, styled Excel (.xlsx), and vector A4 PDF export', () => {
  const sampleItems = [
    {
      id: 'tx-1',
      date: '2026-12-07',
      receiptNo: 'TR-9',
      category: 'Sports Gala Expenses',
      narration: 'Balls + Spoons',
      amount: 710,
      type: 'Disbursement',
      campusId: 'campus-khiali',
    },
    {
      id: 'tx-2',
      date: '2026-12-09',
      receiptNo: 'TR-13',
      category: 'Sports Gala Expenses',
      narration: 'Petrol For Generator',
      amount: 150,
      type: 'Disbursement',
      campusId: 'campus-khiali',
    },
    {
      id: 'tx-3',
      date: '2026-12-10',
      receiptNo: 'TR-14',
      category: 'Entertainment',
      narration: 'Staff Tea',
      amount: 1200,
      type: 'Disbursement',
      campusId: 'campus-khiali',
    },
  ];

  // 1. Date display formatting matches screenshot (07-Dec-2026)
  assert.equal(formatReportDisplayDate('2026-12-07'), '07-Dec-2026');
  assert.equal(formatReportDisplayDate('23/12/2026'), '23-Dec-2026');

  // 2. Category extraction includes counts and totals
  const cats = extractAvailableExpenseCategories(sampleItems);
  assert.equal(cats.length, 2);
  const ent = cats.find((c) => c.category === 'Entertainment');
  const sports = cats.find((c) => c.category === 'Sports Gala Expenses');
  assert.equal(ent?.count, 1);
  assert.equal(ent?.total, 1200);
  assert.equal(sports?.count, 2);
  assert.equal(sports?.total, 860);

  // 3. Full report vs selective single-account report renumbers Sr# and recalculates totals
  const full = filterAndGroupPettyCashExpenses(sampleItems, []);
  assert.equal(full.groups.length, 2);
  assert.equal(full.grandTotal, 2060);

  const selective = filterAndGroupPettyCashExpenses(sampleItems, ['Sports Gala Expenses']);
  assert.equal(selective.groups.length, 1);
  assert.equal(selective.groups[0].srNo, '1');
  assert.equal(selective.groups[0].category, 'Sports Gala Expenses');
  assert.equal(selective.groups[0].subtotal, 860);
  assert.equal(selective.grandTotal, 860);

  assert.equal(buildAccountFilterSummaryLabel([]), '');
  assert.equal(buildAccountFilterSummaryLabel(['Sports Gala Expenses']), 'Sports Gala Expenses');
  const pdfFile = buildPettyCashReportFileName(
    'ASS-KH-01',
    '2026-12-01',
    '2026-12-23',
    ['Sports Gala Expenses'],
    'pdf'
  );
  assert.ok(pdfFile.includes('Sports_Gala_Expenses'));
  assert.ok(pdfFile.endsWith('.pdf'));

  // 4. Styled Excel (.xlsx) is a valid ZIP archive matching screenshot palette and structure
  const payload = {
    organizationName: 'A+ School System',
    campusName: 'A + School System Khiali',
    campusCode: 'ASS-KH-01',
    subTitle: 'Accounts & Finance Department',
    tagline: 'INSTITUTIONAL MULTI-CAMPUS FINANCIAL MANAGEMENT SYSTEM',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-23',
    selectedCategories: ['Sports Gala Expenses'],
    groups: selective.groups,
    grandTotal: selective.grandTotal,
    signatures: {
      preparedBy: 'Campus Accountant',
      preparedByTitle: 'Accountant / Cash Custodian',
      checkedBy: 'Internal Auditor',
      checkedByTitle: 'Internal Auditor / Compliance Officer',
      approvedBy: 'Sir Naveed / Sir Nadeem',
      approvedByTitle: 'Director / Authorized Signatory',
    },
  };
  const xlsxBytes = buildStyledPettyCashExpenseXlsx(payload);
  assert.equal(xlsxBytes[0], 0x50); // 'P'
  assert.equal(xlsxBytes[1], 0x4b); // 'K'
  const xlsxText = new TextDecoder('latin1').decode(xlsxBytes);
  assert.ok(xlsxText.includes('FF94B83D'), 'Expected olive green EXPENSES banner color');
  assert.ok(xlsxText.includes('FFEDF6B6'), 'Expected lime-yellow subtotal/total highlight color');
  assert.ok(xlsxText.includes('mergeCells'));
  assert.ok(xlsxText.includes('Print_Titles'));
  assert.ok(xlsxText.includes('Sports Gala Expenses'));
  assert.ok(xlsxText.includes('Balls + Spoons'));
  assert.equal(xlsxText.includes('Staff Tea'), false, 'Filtered-out account must be excluded from Excel');

  // 5. Vector A4 PDF generates valid non-empty PDF bytes with filtered content
  const doc = buildPettyCashExpensePdfDoc(payload, null);
  const pdfOut = doc.output('arraybuffer');
  assert.ok(pdfOut.byteLength > 1000);
  const pdfHeader = new TextDecoder('latin1').decode(new Uint8Array(pdfOut).slice(0, 5));
  assert.equal(pdfHeader, '%PDF-');

  // 6. Component and engine wiring checks
  const filterSrc = readSource('src/components/PettyCashAccountFilter.tsx');
  assert.ok(filterSrc.includes('data-testid="petty-cash-account-filter-btn"'));
  assert.ok(filterSrc.includes('Show All Accounts'));
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__PettyCashAccountFilter'));
  assert.ok(engineSrc.includes('__downloadPcExpenseExcel'));
  assert.ok(engineSrc.includes('__downloadPcExpensePdf'));
  assert.ok(engineSrc.includes('Download Excel'));
  assert.ok(engineSrc.includes('Filtered Account(s): '));
});

test('Update 55: Fix _delPcId ReferenceError in Petty Cash (Pw) and auto-clear stale browser caches with hard refresh', () => {
  // 1. Pw component keeps x.._delPcId inside a valid let declaration chain after [_pcAuto10s]
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.equal(
    engineSrc.includes('return()=>clearInterval(e)},[_pcAuto10s]);[x,S]='),
    false,
    'Broken let chain before [x,S] must not exist'
  );
  assert.ok(
    engineSrc.includes('return()=>clearInterval(e)},[_pcAuto10s]);let [x,S]='),
    'Missing let keyword restored before [x,S] and _delPcId'
  );

  // 2. Cache-refresh helper purges CacheStorage, unregisters old SWs, strips _cb, and guards reload loops
  const cacheSrc = readSource('src/utils/cacheRefresh.ts');
  assert.ok(cacheSrc.includes('window.caches.delete'));
  assert.ok(cacheSrc.includes('navigator.serviceWorker.getRegistrations'));
  assert.ok(cacheSrc.includes('HARD_REFRESH_GUARD_KEY'));
  assert.ok(cacheSrc.includes('/version.json?_t='));

  // 3. Boot, Vite PWA, Vercel headers, and ErrorBoundary wire automatic cache clearing
  const mainSrc = readSource('src/main.tsx');
  assert.ok(mainSrc.includes('runStartupCacheBustAndHardRefresh'));
  assert.ok(mainSrc.includes('__APLUS_CLEAR_CACHE_AND_RELOAD__'));
  assert.ok(mainSrc.includes('onNeedRefresh()'));

  const viteSrc = readSource('vite.config.ts');
  assert.ok(viteSrc.includes('__APP_BUILD_ID__'));
  assert.ok(viteSrc.includes("fileName: 'version.json'"));
  assert.ok(viteSrc.includes('cleanupOutdatedCaches: true'));
  assert.ok(viteSrc.includes('skipWaiting: true'));
  assert.ok(viteSrc.includes('clientsClaim: true'));

  const vercelSrc = readSource('vercel.json');
  assert.ok(vercelSrc.includes('/index.html'));
  assert.ok(vercelSrc.includes('/sw.js'));
  assert.ok(vercelSrc.includes('/version.json'));
  assert.ok(vercelSrc.includes('no-store, no-cache, must-revalidate'));

  const ebSrc = readSource('src/components/ErrorBoundary.tsx');
  assert.ok(ebSrc.includes('clearCacheAndHardReload'));
});

test('Update 56: Petty Cash Expense Report locks accountant campus, removes Institutional Multi-Campus tagline, and makes signatures optional (default off)', () => {
  const sampleItems = [
    {
      id: 'tx-1',
      date: '2026-12-07',
      receiptNo: 'TR-9',
      category: 'Sports Gala Expenses',
      narration: 'Balls + Spoons',
      amount: 710,
      type: 'Disbursement',
      campusId: 'campus-khiali',
    },
  ];
  const grouped = filterAndGroupPettyCashExpenses(sampleItems, []);
  const basePayload = {
    organizationName: 'A+ School System',
    campusName: 'A + School System Khiali',
    campusCode: 'ASS-KH-01',
    subTitle: 'Accounts & Finance Department',
    tagline: 'INSTITUTIONAL MULTI-CAMPUS FINANCIAL MANAGEMENT SYSTEM',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-23',
    selectedCategories: [],
    groups: grouped.groups,
    grandTotal: grouped.grandTotal,
    signatures: {
      preparedBy: 'Campus Accountant',
      preparedByTitle: 'Accountant / Cash Custodian',
      checkedBy: 'Internal Auditor',
      checkedByTitle: 'Internal Auditor / Compliance Officer',
      approvedBy: 'Sir Naveed / Sir Nadeem',
      approvedByTitle: 'Director / Authorized Signatory',
    },
  };

  // 1. Default Excel omits tagline and omits bottom signatures
  const xlsxNoSign = new TextDecoder('latin1').decode(
    buildStyledPettyCashExpenseXlsx({ ...basePayload, showSignatures: false })
  );
  assert.equal(xlsxNoSign.includes('INSTITUTIONAL MULTI-CAMPUS'), false);
  assert.equal(xlsxNoSign.includes('Accountant / Cash Custodian'), false);
  assert.equal(xlsxNoSign.includes('Sir Naveed / Sir Nadeem'), false);

  // 2. When showSignatures: true, Excel includes bottom signatures (still without tagline)
  const xlsxWithSign = new TextDecoder('latin1').decode(
    buildStyledPettyCashExpenseXlsx({ ...basePayload, showSignatures: true })
  );
  assert.equal(xlsxWithSign.includes('INSTITUTIONAL MULTI-CAMPUS'), false);
  assert.ok(xlsxWithSign.includes('Accountant / Cash Custodian'));
  assert.ok(xlsxWithSign.includes('Sir Naveed / Sir Nadeem'));

  // 3. PDF builds cleanly both without and with signatures
  const pdfOff = buildPettyCashExpensePdfDoc({ ...basePayload, showSignatures: false }, null).output('arraybuffer');
  const pdfOn = buildPettyCashExpensePdfDoc({ ...basePayload, showSignatures: true }, null).output('arraybuffer');
  assert.ok(pdfOff.byteLength > 1000);
  assert.ok(pdfOn.byteLength >= pdfOff.byteLength);

  // 4. Engine enforces accountant campus lock, removes tagline line, and defaults signatures toggle OFF
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('_nwRawO=(!_nwCanAll&&_nwResolvedOwn)?_nwResolvedOwn:'));
  assert.ok(engineSrc.includes('petty-cash-report-locked-campus'));
  assert.ok(engineSrc.includes('[_showSigns,_setShowSigns]=(0,v.useState)(!1)'));
  assert.ok(engineSrc.includes('petty-cash-show-signatures-toggle'));
  assert.ok(engineSrc.includes('Show Signatures'));
  assert.ok(engineSrc.includes('showSignatures:_showSigns'));
  assert.equal(engineSrc.includes('children:a.tagline||`Detail of Petty Cash Expenses`'), false);
  assert.ok(engineSrc.includes('_showSigns&&(0,K.jsxs)(`div`,{className:`signatures grid grid-cols-3'));
});

test('Update 57: Styled olive-green Excel/PDF exports & Account filter across Voucher Ledger & Financial Reports, per-campus branding, sync status badge, and dismissible alerts', () => {
  const sampleVouchers = [
    {
      id: 'v-1',
      voucherNo: 'CPV-001',
      voucherType: 'CPV',
      date: '2026-12-10',
      campusId: 'campus-khiali',
      status: 'Approved',
      narration: 'Generator fuel',
      entries: [
        { accountCode: '5001', accountName: 'Fuel Expenses', debit: 1500, credit: 0 },
        { accountCode: '1001', accountName: 'Cash in Hand', debit: 0, credit: 1500 },
      ],
    },
    {
      id: 'v-2',
      voucherNo: 'BPV-002',
      voucherType: 'BPV',
      date: '2026-12-12',
      campusId: 'campus-khiali',
      status: 'Pending',
      narration: 'Stationery purchase',
      entries: [
        { accountCode: '5002', accountName: 'Stationery Expenses', debit: 3000, credit: 0 },
        { accountCode: '1002', accountName: 'Bank Account', debit: 0, credit: 3000 },
      ],
    },
  ];

  // 1. Account extraction & selective voucher filtering
  const opts = extractVoucherAccountOptions(sampleVouchers);
  assert.equal(opts.length, 4);
  const filtered = filterTransactionsBySelectedAccounts(sampleVouchers, ['5001 - Fuel Expenses']);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].voucherNo, 'CPV-001');

  // 2. Styled Voucher Ledger Excel & PDF match olive-green palette without tagline and optional signatures
  const payload = buildVoucherLedgerStyledPayload({
    transactions: filtered,
    campuses: [{ id: 'campus-khiali', name: 'A + School System Khiali', code: 'ASS-KH-01' }],
    organizationName: 'Khiali Campus Finance',
    campusName: 'A + School System Khiali',
    campusCode: 'ASS-KH-01',
    subTitle: 'Accounts Office',
    periodLabel: 'Dated: 01-Dec-2026 to 23-Dec-2026',
    selectedAccounts: ['5001 - Fuel Expenses'],
    showSignatures: false,
  });
  const xlsx = buildStyledInstitutionalXlsx(payload);
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  const xlsxText = new TextDecoder('latin1').decode(xlsx);
  assert.ok(xlsxText.includes('FF94B83D'));
  assert.ok(xlsxText.includes('FFEDF6B6'));
  assert.equal(xlsxText.includes('INSTITUTIONAL MULTI-CAMPUS'), false);
  assert.ok(xlsxText.includes('Fuel Expenses'));
  assert.equal(xlsxText.includes('Stationery'), false);

  const pdfBytes = buildStyledInstitutionalPdfDoc(payload, null).output('arraybuffer');
  assert.ok(pdfBytes.byteLength > 1000);

  // 3. Wiring checks across Voucher Ledger, Financial Reports, TopBar, and Petty Cash
  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(hubSrc.includes('voucher-styled-excel-btn'));
  assert.ok(hubSrc.includes('voucher-styled-pdf-btn'));
  assert.ok(hubSrc.includes('ledger-sync-status-badge'));
  assert.ok(hubSrc.includes('CampusReportBrandingButton'));
  assert.ok(hubSrc.includes('PettyCashAccountFilter'));

  const frSrc = readSource('src/components/MultiFormatReportsHub.tsx');
  assert.ok(frSrc.includes('financial-report-styled-excel-btn'));
  assert.ok(frSrc.includes('financial-report-styled-pdf-btn'));
  assert.ok(frSrc.includes('CampusReportBrandingButton'));
  assert.ok(frSrc.includes('PettyCashAccountFilter'));

  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('aplus_cash_toast_dismissed_v1'));

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.doesNotThrow(() => parseAst(engineSrc));
  assert.ok(engineSrc.includes('__CampusReportBrandingBtn'));
  assert.ok(engineSrc.includes('Overdrawn'));
});

test('Petty Cash Code column displays account code across Expense Report, PDF, Excel, and Audit exports, and global 10s auto-sync button is wired', () => {
  const items = [
    {
      id: 'pc-code-1',
      date: '2026-12-10',
      accountCode: '500-2-05',
      receiptNo: 'TR-99',
      voucherNo: 'PCV-99-1',
      category: 'Entertainment',
      narration: 'Guest Tea',
      amount: 750,
    },
    {
      id: 'pc-code-2',
      date: '2026-12-11',
      receiptNo: 'TR-100',
      voucherNo: 'PCV-100-1',
      category: 'Entertainment',
      narration: 'Fallback Row',
      amount: 250,
    },
  ];
  const grouped = filterAndGroupPettyCashExpenses(items, []);
  const firstGroup = grouped.groups[0];
  assert.equal(firstGroup.accountCode, '500-2-05', 'Group head row should carry the account code');
  assert.equal(firstGroup.items[0].accountCode, '500-2-05');
  assert.equal(firstGroup.items[0].receiptNo, 'TR-99', 'Item receiptNo should stay receiptNo rather than accountCode');
  assert.equal(firstGroup.items[1].receiptNo, 'TR-100', 'Fallback receiptNo preserved');

  const xlsxBytes = buildStyledPettyCashExpenseXlsx({
    organizationName: 'A+ School System',
    campusName: 'Khiali Campus',
    campusCode: 'ASS-KH-01',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    selectedCategories: [],
    groups: grouped.groups,
    grandTotal: grouped.grandTotal,
  });
  const xlsxText = new TextDecoder('latin1').decode(xlsxBytes);
  const codeOccurrences = xlsxText.split('500-2-05').length - 1;
  assert.equal(codeOccurrences, 1, 'Styled Petty Cash Excel must show account code ONLY on the head row, not repeated on item rows');
  assert.ok(xlsxText.includes('TR-99'), 'Styled Petty Cash Excel must show TR receipt code on expense rows');
  assert.ok(xlsxText.includes('TR-100'), 'Styled Petty Cash Excel must show TR receipt code on fallback expense rows');

  const pcCsv = buildPettyCashAuditCsv({
    items: [
      {
        id: 'pc-audit-1',
        voucherNo: 'PC-201',
        campusId: 'campus-kh',
        date: '2026-12-10',
        type: 'Disbursement',
        payee: 'Vendor',
        category: 'Entertainment',
        accountCode: '500-2-05',
        amount: 750,
        narration: 'Guest Tea',
        receiptNo: 'TR-99',
        approvedBy: 'Accountant',
        balanceAfter: 10000,
      },
    ],
    campuses: [{ id: 'campus-kh', name: 'Khiali', code: 'KH-01', address: '', phone: '', email: '', principal: '', accountantName: '', openingBalance: 0, pettyCashFloat: 50000, currentPettyCash: 10000, isMainCampus: true, status: 'active' } as any],
    organizationName: 'A+ School System',
    campusScopeLabel: 'Khiali',
    floatLimit: 50000,
    currentBalance: 10000,
  });
  assert.ok(pcCsv.csv.includes('Account Code'), 'Petty Cash Audit CSV must include Account Code header');
  assert.ok(pcCsv.csv.includes('500-2-05'), 'Petty Cash Audit CSV must include account code value');

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.equal(
    engineSrc.split('children:e.accountCode||e.items?.find(x=>x.accountCode)?.accountCode||``').length - 1,
    2,
    'Nw Petty Cash report must render accountCode on the head row in both on-screen and printable views'
  );
  assert.equal(
    engineSrc.split('(0,K.jsx)(`td`,{className:`py-0.5 px-2 text-center font-sans text-black`,children:e.receiptNo||``})').length - 1,
    2,
    'Nw Petty Cash item rows must render TR receiptNo in both on-screen and printable views'
  );
  assert.ok(!engineSrc.includes('children:e.accountCode||e.receiptNo||``'), 'Nw Petty Cash item rows must not repeat accountCode');
  assert.ok(engineSrc.includes('`Auto 10s`'), 'Voucher Entry and Petty Cash auto-sync labels should show Auto 10s');
  assert.ok(!engineSrc.includes('`Auto 5s`'), 'Old Auto 5s label should be replaced with Auto 10s');

  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('data-testid="topbar-sync-now-btn"'), 'TopBar should expose global Sync Now button');
  assert.ok(topBarSrc.includes('data-testid="topbar-auto-sync-toggle"'), 'TopBar should expose global Auto 10s toggle');
  assert.ok(topBarSrc.includes('}, 10000);'), 'TopBar auto-sync interval should run every 10 seconds');
  assert.ok(
    topBarSrc.includes('`Sync ${searchScopeLabel} vouchers and petty cash now`'),
    'TopBar Sync Now tooltip must show only assigned campus for branch-locked users'
  );

  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('function getAllowedCampusIdsForCurrentUser('), 'firebaseSync must define getAllowedCampusIdsForCurrentUser');
  assert.ok(syncSrc.includes('function isCampusInAllowedSet('), 'firebaseSync must filter campuses by allowed set');
  assert.ok(syncSrc.includes('function isRecordInAllowedCampuses('), 'firebaseSync must filter vouchers and petty cash from live_state by allowed set');
  assert.ok(syncSrc.includes('function formatCampusSyncScopeLabel('), 'firebaseSync must format campus-scoped sync status messages');
  assert.ok(syncSrc.includes('const allowedSyncCampusSet = getAllowedCampusIdsForCurrentUser('), 'syncAllRemainingSubCampusData must isolate branch-locked users');
  assert.ok(syncSrc.includes('const allowedDeltaSet = getAllowedCampusIdsForCurrentUser('), 'pullDeltaCloudUpdate must isolate branch-locked users');
  assert.ok(syncSrc.includes('const allowedMasterSet = getAllowedCampusIdsForCurrentUser('), 'unsubMaster live_state listener must isolate branch-locked users');

  const hubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(
    hubSrc.includes('Force-refresh your assigned campus vouchers and petty cash entries from cloud'),
    'BulkVoucherApprovalHub Sync Now tooltip must be scoped for branch-locked users'
  );
  assert.ok(
    hubSrc.includes('summary.campusScopeLabel'),
    'BulkVoucherApprovalHub sync toast must use summary.campusScopeLabel'
  );
});

test('Petty Cash delete permanently removes entries without auto-recovery across syncs and reloads', () => {
  // 1. Runtime unit test: soft-deleted subcollection record MUST evict live master/local copy
  const masterPetty = [
    { id: 'pc-keep', voucherNo: 'PC-1', amount: 500, campusId: 'campus-wc' },
    { id: 'pc-del', voucherNo: 'PC-2', amount: 1200, campusId: 'campus-wc' },
  ];
  const subPetty = [
    { id: 'pc-del', voucherNo: 'PC-2', amount: 1200, campusId: 'campus-wc', deletedAt: '2027-01-02T10:00:00.000Z' },
  ];
  const mergedAfterSoftDelete = mergeCloudCollections(masterPetty, subPetty);
  assert.deepEqual(
    mergedAfterSoftDelete.map((p) => p.id),
    ['pc-keep'],
    'mergeCloudCollections must evict live master petty cash record when subcollection doc has deletedAt'
  );

  const mergedWithRemovedId = mergeCloudCollections(masterPetty, [], new Set(), new Set(['pc-del']));
  assert.deepEqual(
    mergedWithRemovedId.map((p) => p.id),
    ['pc-keep'],
    'mergeCloudCollections must drop IDs in removedIds even when absent from subcollection'
  );

  const mergedWithTrashId = mergeCloudCollections(masterPetty, [{ id: 'pc-del', amount: 1200 } as any], new Set(['pc-del']));
  assert.deepEqual(
    mergedWithTrashId.map((p) => p.id),
    ['pc-keep'],
    'mergeCloudCollections must drop IDs present in trashIds from both master and subcollection'
  );

  // 2. Source guards: persistent tombstones, soft-delete fallback, live_state cleanup, and no overwrites
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('aplus_deleted_record_ids_v1:'), 'firebaseSync must persist deleted record tombstones per org');
  assert.ok(syncSrc.includes('function addPersistentTrashIds('), 'firebaseSync must define addPersistentTrashIds');
  assert.ok(syncSrc.includes('function mergeTrashSets('), 'firebaseSync must define mergeTrashSets');
  assert.ok(syncSrc.includes('function isRecordTrashed('), 'firebaseSync must define isRecordTrashed');
  assert.ok(
    !syncSrc.includes('activeTrashIds = new Set(subData.trashIds);'),
    'pullDeltaCloudUpdate must not overwrite local/persistent tombstones'
  );
  assert.ok(
    !syncSrc.includes('activeTrashIds = allTrashIds;'),
    'syncAllRemainingSubCampusData must not overwrite local/persistent tombstones'
  );
  assert.ok(
    !syncSrc.includes('activeTrashIds = new Set(primaryOrgData.trashIds);'),
    'runCrossBrowserRealtimeSyncInternal must not overwrite local/persistent tombstones'
  );
  assert.ok(
    !syncSrc.includes('activeTrashIds = new Set(snap.docs.map((d) => d.id));'),
    'unsubTrash must not overwrite local/persistent tombstones'
  );
  assert.ok(
    !syncSrc.includes('activeTrashIds = new Set(fresh.trashIds);'),
    'unsubMaster overflow pull must not overwrite local/persistent tombstones'
  );
  assert.ok(syncSrc.includes('deletedAt: nowIso,'), 'deletePettyCash must support non-admin soft-delete via updateDoc');
  assert.ok(syncSrc.includes('pettyCashTransactions: prunedPc,'), 'deletePettyCash must prune deleted ID from live_state');
  assert.ok(syncSrc.includes('const softDeletedIds = rawDocs'), 'onSnapshot listeners must detect soft-deleted docs before filtering');
  assert.ok(syncSrc.includes('if (isRecordTrashed(item, idStr)) continue;'), 'flushMasterSnapshotToCloud must skip trashed records');
  assert.ok(syncSrc.includes('if (isRecordTrashed(p, pDocId)) continue;'), 'syncAllRemainingSubCampusData must skip trashed petty cash');
  assert.ok(syncSrc.includes('if (isRecordTrashed(item, docId)) return;'), 'backfillOps must skip trashed records');

  // 3. Engine guards: synchronous localStorage write & delete outside React state updater
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(
    engineSrc.includes('let _pcList=hRef.current||h,i=_pcList.find(t=>t.id===e);if(!i)return;let a=_pcList.filter(t=>t.id!==e);hRef.current=a;g(a);__safeStorageSet(q.PETTY_CASH,JSON.stringify(a));'),
    'deletePettyCashTransaction (dt) must update hRef and persist filtered petty cash synchronously to localStorage'
  );
  assert.ok(
    engineSrc.includes('U(e,i)'),
    'deletePettyCashTransaction (dt) must invoke cloud delete outside the React state updater with record hint'
  );
});

test('Cross-IP auto-sync preserves pending edits, syncs petty cash metadata & batch edits, and prunes remote deletions', async () => {
  const { computeRecordSyncSignature } = await import('../src/utils/cloudCollectionMerge');
  const { RealtimeAutoSyncScheduler } = await import('../src/services/realtimeSyncScheduler');

  // 1. Petty cash metadata changes MUST alter sync signature
  const basePc = {
    id: 'pc-10',
    clientId: 'client-aplus',
    campusId: 'campus-wc',
    voucherNo: 'PC-10',
    date: '2027-01-02',
    type: 'Disbursement',
    amount: 500,
    accountId: 'acc-1',
    accountCode: '500-4-08',
    receiptNo: 'TR-1',
    trNo: '1',
    balanceAfter: 49500,
  };
  assert.notEqual(
    computeRecordSyncSignature(basePc),
    computeRecordSyncSignature({ ...basePc, receiptNo: 'TR-2' }),
    'Editing receiptNo must change computeRecordSyncSignature'
  );
  assert.notEqual(
    computeRecordSyncSignature(basePc),
    computeRecordSyncSignature({ ...basePc, trNo: '2' }),
    'Editing trNo must change computeRecordSyncSignature'
  );
  assert.notEqual(
    computeRecordSyncSignature(basePc),
    computeRecordSyncSignature({ ...basePc, accountId: 'acc-2' }),
    'Editing accountId must change computeRecordSyncSignature'
  );
  assert.notEqual(
    computeRecordSyncSignature(basePc),
    computeRecordSyncSignature({ ...basePc, balanceAfter: 48000 }),
    'Editing balanceAfter must change computeRecordSyncSignature'
  );

  // 2. markAppliedFromCloud MUST NOT clear pending dirty local writes
  let flushed = 0;
  let stateSnap: any = { pettyCashTransactions: [basePc] };
  const scheduler = new RealtimeAutoSyncScheduler({
    tickIntervalMs: 60000,
    debounceMs: 60000,
    maxWaitMs: 60000,
    cloudLoadIntervalMs: 60000,
    getSnapshot: () => stateSnap,
    canSyncNetwork: () => true,
    onFlushChanges: async () => {
      flushed += 1;
    },
    onPullLatest: async () => {},
  });
  scheduler.markHydratedFromCloud(stateSnap);
  stateSnap = { pettyCashTransactions: [{ ...basePc, amount: 750 }] };
  scheduler.markDirty(stateSnap);
  // Incoming cloud snapshot arrives before flush completes
  scheduler.markAppliedFromCloud({ pettyCashTransactions: [basePc, { ...basePc, id: 'pc-remote' }] });
  assert.equal(scheduler.getDebugState().dirty, true, 'markAppliedFromCloud must preserve dirty flag when local edit is pending');
  const didFlush = await scheduler.flushIfDirty();
  assert.equal(didFlush, true, 'Pending local edit must still flush after incoming cloud snapshot');
  assert.equal(flushed, 1, 'onFlushChanges must run once for pending local edit');
  scheduler.stop();

  // 3. Source guards in firebaseSync.ts
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('markAppliedFromCloud('), 'firebaseSync must use markAppliedFromCloud on background snapshot merges');
  assert.ok(syncSrc.includes('const canPruneMissingFromCloud = Boolean('), 'pullDeltaCloudUpdate must prune remotely hard-deleted records');
  assert.ok(syncSrc.includes('let extraDeltaDatasets:'), 'pullDeltaCloudUpdate must also refresh secondary orgs for Level 1 Super Admin');
  assert.ok(syncSrc.includes('canWriteRecordForCurrentUser(item, isAdmin, profile, cleanCamp)'), 'flushMasterSnapshotToCloud must match campus aliases canonically');
  assert.ok(syncSrc.includes("seedRecordSyncSigs(clientId, 'vouchers', scopedDataTx);"), 'unsubMaster must seed signatures only from cloud records');
  assert.ok(syncSrc.includes("Petty cash sync failure after token refresh:"), 'syncPettyCash must refresh token and retry on permission-denied');

  // 4. Source guards in aplusEngine.js for ct, ctBatch, lt, ut, dt
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(
    engineSrc.includes('_removed.forEach(x=>U(x.id,x));c.length>0&&HBatch(c)'),
    'updatePettyCashBatch (ut) must delete removed TR lines and batch-sync updated lines to Firestore'
  );
  assert.ok(
    engineSrc.includes('let _pcList=hRef.current||h,a=_pcList.find(t=>t.id===e);if(!a)return;'),
    'updatePettyCashTransaction (lt) must read hRef.current and avoid stale closures'
  );
  assert.ok(
    engineSrc.includes('cm.id===r.id?{...cm,currentPettyCash:_bal}:cm'),
    'addPettyCashTransaction (ct) must update campus balance using canonical campus id r.id'
  );
});

test('Authoritative cloud subcollections prune stale deleted local records across browsers without resurrecting them and keep Safe balances synced', () => {
  const syncSrc = readSource('src/services/firebaseSync.ts');

  // 1. Outbox protection helper & recent write grace check exist
  assert.ok(
    syncSrc.includes('async function getPendingOutboxTargetIds(): Promise<Set<string>>'),
    'firebaseSync must expose getPendingOutboxTargetIds to protect queued offline writes during stale cache pruning'
  );
  assert.ok(
    syncSrc.includes('function isRecentlyModifiedLocalRecord(rec: any, nowMs: number): boolean'),
    'firebaseSync must protect brand-new in-flight local writes during stale cache pruning'
  );

  // 2. Fulfilled subcollections take precedence over stale live_state snapshot arrays
  assert.ok(
    syncSrc.includes('const vouchersSubAuthoritative =') &&
      syncSrc.includes('const pettySubAuthoritative ='),
    'fetchOrgCollectionsFromFirestore must treat fulfilled subcollections as authoritative over live_state'
  );

  // 3. Sync Now, login/reload boot, pullDeltaCloudUpdate, and unsubMaster overflow pull all prune stale local records
  assert.ok(
    syncSrc.includes('const keepLocalIfAuthoritative = ('),
    'syncAllRemainingSubCampusData must prune stale non-outbox local records missing from authoritative cloud'
  );
  assert.ok(
    syncSrc.includes('const keepBootLocalRecord = ('),
    'runCrossBrowserRealtimeSyncInternal must prune stale non-outbox local records instead of re-uploading them in backfillOps'
  );
  assert.ok(
    syncSrc.includes('const pendingOutboxIds = await getPendingOutboxTargetIds();'),
    'pullDeltaCloudUpdate and Sync Now must consult pendingOutboxIds before pruning'
  );
  assert.ok(
    syncSrc.includes('const bootPendingOutboxIds = await getPendingOutboxTargetIds();'),
    'runCrossBrowserRealtimeSyncInternal must consult bootPendingOutboxIds before pruning'
  );
  assert.ok(
    syncSrc.includes('if (pushedCount > 0) {\n    lastOwnWriteStamp = Date.now();\n  }'),
    'syncAllRemainingSubCampusData must only bump lastOwnWriteStamp when records were actually pushed'
  );
  assert.ok(
    syncSrc.includes('removedFreshP'),
    'unsubMaster overflow pull must prune stale local petty cash records missing from fresh authoritative cloud fetch'
  );

  // 4. Campus Safe balance is recomputed consistently on all sync & realtime listener paths
  const recomputeCalls = syncSrc.match(/recomputeCampusPettyBalances\(/g) || [];
  assert.ok(
    recomputeCalls.length >= 6,
    `recomputeCampusPettyBalances must be defined and called across pullDeltaCloudUpdate, Sync Now, boot sync, unsubMaster, and unsubPetty (found ${recomputeCalls.length})`
  );
  assert.ok(
    syncSrc.includes('!snap.metadata.fromCache'),
    'unsubPetty must recompute Safe balance cleanly against non-cached server snapshots'
  );
});
