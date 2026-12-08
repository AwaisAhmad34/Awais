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
} from '../src/utils/cloudCollectionMerge';
import {
  resolveEffectiveCampusScope,
  getAuthorizedCampusesForUser,
  filterRecordsByCampusScope,
  sortRecentRecordsDesc,
} from '../src/utils/campusBinding';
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
  const pwEnd = engine.indexOf('Yw=()=>{');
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
  assert.ok(vwCode.includes('report-top-org-header'));
  assert.ok(vwCode.includes('Campus: '));
  assert.ok(hub.includes('report-top-org-header'));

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
  assert.ok(engine.includes('no-scrollbar'));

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
  assert.ok(reportsHub.includes('!authorizedCampusIdSet.has(tx.campusId)'));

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
  assert.ok(engine.includes('targetCid=e.campusId||d'));
  assert.ok(engine.includes('[w,y,txList]'));
  assert.ok(engine.includes('_prevPwG=(0,v.useRef)(g)'));
  assert.ok(engine.includes('let switched=_prevPwG.current!==g'));
  assert.ok(engine.includes('Safe Ledger & Float Replenishment (`,r.filter(x=>g===`all`||x.campusId===g).length,`)'));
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








