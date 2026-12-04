import type { AccountHead } from '../core/aplusEngine';
import { OFFICIAL_157_CHART_OF_ACCOUNTS } from '../data/officialChartOfAccounts157';
import { COA_MAIN_CATEGORIES, resolveAccountMainCode } from './coaHierarchy';

export interface CoaTemplateAccountItem {
  code: string;
  accountId?: string;
  name: string;
  category: AccountHead['category'];
  type: string;
  mainCode: string;
  mainAccount: string;
  groupCode: string;
  groupName: string;
  accountType: string;
  parentAccountCode?: string;
  description?: string;
  defaultOpeningBalance?: number;
}

export interface CoaCampusTemplate {
  id: string;
  name: string;
  shortTag: string;
  subtitle: string;
  recommendedFor: string;
  accentTheme: 'indigo' | 'emerald' | 'violet' | 'amber';
  accounts: CoaTemplateAccountItem[];
}

export interface CoaTemplatePreviewRow {
  item: CoaTemplateAccountItem;
  status: 'new' | 'needs_campus_init' | 'already_ready';
  existingHeadId?: string;
  hasParentInBatch: boolean;
}

export interface CoaTemplateAnalysis {
  rows: CoaTemplatePreviewRow[];
  newCount: number;
  needsCampusInitCount: number;
  alreadyReadyCount: number;
  categoryCounts: Record<AccountHead['category'], number>;
}

function mapOfficialToTemplateItem(acc: AccountHead): CoaTemplateAccountItem {
  return {
    code: acc.code,
    accountId: acc.accountId || acc.code,
    name: acc.name,
    category: acc.category,
    type: acc.type,
    mainCode: acc.mainCode || resolveAccountMainCode(acc),
    mainAccount: acc.mainAccount || '',
    groupCode: acc.groupCode,
    groupName: acc.groupName,
    accountType: acc.accountType || acc.groupName,
    parentAccountCode: acc.parentAccountCode,
    description: acc.description,
    defaultOpeningBalance: 0,
  };
}

const NEW_CAMPUS_CORE_CODES = new Set([
  // Assets
  '100-1-01', // Office Equipment
  '100-1-02', // Library Books
  '100-1-03', // Furniture & Fixtures
  '100-1-04', // Laboratory Equipment
  '100-1-06', // Computers & Printers
  '100-1-07', // Electric Equipments
  '100-1-09', // Generators
  '100-1-10', // Surveillance Cameras & Equipment
  '100-1-12', // Building
  '100-1-15', // Solar Panel Electric System
  '100-3-02', // Advance to Staff
  '100-3-04', // Advance Security Deposit
  '100-4-01', // Cash In Hand
  '100-4-02', // Primary Bank
  // Equity
  '200-1-01', // Capital Funds
  '200-2-01', // Accumulated Profit / Loss
  '200-4-01', // Suspense Account
  // Liabilities
  '300-1-05', // Electric Bill Payable
  '300-1-06', // Sui Gas Bill Payable
  '300-1-07', // Telephone Bill Payable
  '300-1-10', // Suppliers Bill Payable
  '300-2-01', // W.H Tax Staff Payable
  '300-2-03', // W.H Tax Suppliers Payable
  '300-4-01', // Accrued Income (Advance Fee)
  '300-4-02', // Student Security Payable
  '300-4-03', // Building Rent Payable
  '300-5-01', // Salary Payable
  // Revenue
  '400-1-01', // Tuition Fee
  '400-1-02', // Annual Dues
  '400-1-03', // Admission Fee
  '400-1-04', // Tuition Fee (Finance Relief)
  '400-5-01', // Other Income
  // Expenses (pick essential cost & overhead codes if present)
  '500-1-01',
  '500-1-02',
  '500-2-01',
  '500-4-01',
]);

function buildNewCampusCoreAccounts(): CoaTemplateAccountItem[] {
  const officialSelected = OFFICIAL_157_CHART_OF_ACCOUNTS.filter((a) =>
    NEW_CAMPUS_CORE_CODES.has(a.code)
  ).map(mapOfficialToTemplateItem);

  const existingCodes = new Set(officialSelected.map((a) => a.code));

  // Ensure new branch always receives essential operating expense & imprest control heads even if codes differ in 157 table
  const rawSupplementalHeads: CoaTemplateAccountItem[] = [
    {
      code: '100-4-10',
      accountId: '10410',
      name: 'Campus Petty Cash Imprest Control',
      category: 'Asset',
      type: 'Bank',
      mainCode: '100',
      mainAccount: '100 — ASSETS',
      groupCode: '100-4',
      groupName: 'Cash & Bank',
      accountType: 'Cash & Bank',
      description: 'Branch petty cash imprest float safe ledger control account',
    },
    {
      code: '500-2-01',
      accountId: '5201',
      name: 'Electricity & WAPDA Charges',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-2',
      groupName: 'Utilities Expense',
      accountType: 'Utilities Expense',
      description: 'Monthly campus electricity and WAPDA billing expense',
    },
    {
      code: '500-2-02',
      accountId: '5202',
      name: 'Internet, PTCL & Broadband',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-3',
      groupName: 'Telephone & Mobile Expenses',
      accountType: 'Telephone & Mobile Expenses',
      description: 'Campus fiber internet and landline telecommunications',
    },
    {
      code: '500-4-01',
      accountId: '5401',
      name: 'Printing, Stationery & Exam Papers',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-4',
      groupName: 'Genral & Administrative Expenses',
      accountType: 'Genral & Administrative Expenses',
      description: 'Classroom stationery, register books, and assessment printing',
    },
    {
      code: '500-5-01',
      accountId: '5501',
      name: 'Campus Building Repair & Maintenance',
      category: 'Expense',
      type: 'Expense',
      mainCode: '500',
      mainAccount: '500 — EXPENSES',
      groupCode: '500-5',
      groupName: 'Repair & Maintenance Expense',
      accountType: 'Repair & Maintenance Expense',
      description: 'General campus civil, plumbing, and classroom upkeep expenses',
    },
  ];
  const supplementalBranchHeads = rawSupplementalHeads.filter(
    (item) => !existingCodes.has(item.code)
  );

  return [...officialSelected, ...supplementalBranchHeads];
}

const STEM_AND_LAB_WING_ACCOUNTS: CoaTemplateAccountItem[] = [
  {
    code: '100-1-20',
    accountId: '1120',
    name: 'STEM & Robotics Lab Assets Control',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    description: 'Parent control account for campus science, ICT, and robotics laboratories',
  },
  {
    code: '100-1-20-01',
    accountId: '11201',
    name: 'Physics & Chemistry Apparatus Set',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    parentAccountCode: '100-1-20',
    description: 'Laboratory glassware, microscopes, oscilloscopes, and balances',
  },
  {
    code: '100-1-20-02',
    accountId: '11202',
    name: 'Smart Classroom Displays & Projectors',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    parentAccountCode: '100-1-20',
    description: 'Interactive flat panels, multimedia projectors, and audio pods',
  },
  {
    code: '100-1-20-03',
    accountId: '11203',
    name: 'Robotics & Coding Workstations',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    parentAccountCode: '100-1-20',
    description: 'Microcontrollers, 3D printers, and dedicated STEM coding PCs',
  },
  {
    code: '400-1-20',
    accountId: '4120',
    name: 'Science & Computer Lab Fee Income',
    category: 'Revenue',
    type: 'Revenue',
    mainCode: '400',
    mainAccount: '400 — REVENUE / INCOME',
    groupCode: '400-1',
    groupName: 'Educational & Tuition Fees',
    accountType: 'Revenue',
    description: 'Term-wise science practical and computer lab fee receipts',
  },
  {
    code: '400-1-20-01',
    accountId: '41201',
    name: 'STEM / Robotics Workshop Charges',
    category: 'Revenue',
    type: 'Revenue',
    mainCode: '400',
    mainAccount: '400 — REVENUE / INCOME',
    groupCode: '400-1',
    groupName: 'Educational & Tuition Fees',
    accountType: 'Revenue',
    parentAccountCode: '400-1-20',
    description: 'Co-curricular robotics and coding boot-camp registrations',
  },
  {
    code: '500-4-20',
    accountId: '5420',
    name: 'Laboratory Consumables & Chemicals Control',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-4',
    groupName: 'Genral & Administrative Expenses',
    accountType: 'Genral & Administrative Expenses',
    description: 'Parent control for lab reagents, glassware replacements, and IT licenses',
  },
  {
    code: '500-4-20-01',
    accountId: '54201',
    name: 'Chemistry & Biology Lab Reagents',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-4',
    groupName: 'Genral & Administrative Expenses',
    accountType: 'Genral & Administrative Expenses',
    parentAccountCode: '500-4-20',
    description: 'Consumable chemical solutions, slides, and test kits',
  },
  {
    code: '500-4-20-02',
    accountId: '54202',
    name: 'LMS, Software & Cloud Subscriptions',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-4',
    groupName: 'Genral & Administrative Expenses',
    accountType: 'Genral & Administrative Expenses',
    parentAccountCode: '500-4-20',
    description: 'Annual educational software, LMS portal, and campus Wi-Fi licensing',
  },
];

const TRANSPORT_AND_BOARDING_ACCOUNTS: CoaTemplateAccountItem[] = [
  {
    code: '100-1-30',
    accountId: '1130',
    name: 'Campus Transport Fleet Control',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    description: 'Parent asset account covering student buses, vans, and GPS trackers',
  },
  {
    code: '100-1-30-01',
    accountId: '11301',
    name: 'Student Transport Buses & Coasters',
    category: 'Asset',
    type: 'FixedAsset',
    mainCode: '100',
    mainAccount: '100 — ASSETS',
    groupCode: '100-1',
    groupName: 'Fixed Assets',
    accountType: 'Fixed Assets',
    parentAccountCode: '100-1-30',
    description: 'School route buses and institutional shuttle vans',
  },
  {
    code: '300-4-30',
    accountId: '3430',
    name: 'Hostel & Transport Security Deposits',
    category: 'Liability',
    type: 'Payable',
    mainCode: '300',
    mainAccount: '300 — LIABILITIES',
    groupCode: '300-4',
    groupName: 'Accrued & Security Payables',
    accountType: 'Accounts Payable',
    description: 'Refundable student boarding and transport security deposits',
  },
  {
    code: '400-2-02',
    accountId: '4202',
    name: 'Pick & Drop Shuttle Route Passes',
    category: 'Revenue',
    type: 'Revenue',
    mainCode: '400',
    mainAccount: '400 — REVENUE / INCOME',
    groupCode: '400-2',
    groupName: 'Transportation & Bus Income',
    accountType: 'Revenue',
    description: 'Monthly route passes and excursion transport recoveries',
  },
  {
    code: '400-5-10',
    accountId: '4510',
    name: 'Campus Tuck Shop & Cafeteria Rent Income',
    category: 'Revenue',
    type: 'Revenue',
    mainCode: '400',
    mainAccount: '400 — REVENUE / INCOME',
    groupCode: '400-5',
    groupName: 'Other Institutional Income',
    accountType: 'Revenue',
    description: 'Monthly cafeteria concession and tuck shop rental income',
  },
  {
    code: '500-7-20',
    accountId: '5720',
    name: 'Fleet Fuel, POL & Servicing Control',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-7',
    groupName: 'Machinery & Vehicles Maintenance Expense',
    accountType: 'Machinery & Vehicles Maintenance Expense',
    description: 'Parent control for transport diesel, CNG, lubricants, and vehicle repair',
  },
  {
    code: '500-7-20-01',
    accountId: '57201',
    name: 'School Bus Diesel & Fuel Charges',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-7',
    groupName: 'Machinery & Vehicles Maintenance Expense',
    accountType: 'Machinery & Vehicles Maintenance Expense',
    parentAccountCode: '500-7-20',
    description: 'Daily fuel fills for active student pick-and-drop buses',
  },
  {
    code: '500-7-20-02',
    accountId: '57202',
    name: 'Fleet Tyres, Tuning & Fitness Inspection',
    category: 'Expense',
    type: 'Expense',
    mainCode: '500',
    mainAccount: '500 — EXPENSES',
    groupCode: '500-7',
    groupName: 'Machinery & Vehicles Maintenance Expense',
    accountType: 'Machinery & Vehicles Maintenance Expense',
    parentAccountCode: '500-7-20',
    description: 'Periodic mechanical servicing, tyres, and route permit renewals',
  },
];

export const STANDARDIZED_CAMPUS_COA_TEMPLATES: CoaCampusTemplate[] = [
  {
    id: 'new_campus_core_starter',
    name: 'New Campus Core Starter Pack',
    shortTag: 'New Branch',
    subtitle: 'Clean starter ledger covering cash, primary bank, student fees, payroll, and core campus expenses.',
    recommendedFor: 'Newly opened school branches & satellite campuses',
    accentTheme: 'emerald',
    accounts: buildNewCampusCoreAccounts(),
  },
  {
    id: 'official_157_standard',
    name: 'Official Institutional Standard COA',
    shortTag: '157 Heads',
    subtitle: 'Complete standardized multi-campus General Ledger covering all 157 institutional accounts (100–500).',
    recommendedFor: 'Full-scale campuses & consolidated head office audits',
    accentTheme: 'indigo',
    accounts: OFFICIAL_157_CHART_OF_ACCOUNTS.map(mapOfficialToTemplateItem),
  },
  {
    id: 'stem_science_labs_wing',
    name: 'STEM, Science & Computer Labs Add-On',
    shortTag: 'Parent/Child',
    subtitle: 'Hierarchical parent/child accounts for laboratory equipment, smart classrooms, LMS, and STEM revenue.',
    recommendedFor: 'High school wings, colleges & science academies',
    accentTheme: 'violet',
    accounts: STEM_AND_LAB_WING_ACCOUNTS,
  },
  {
    id: 'transport_hostel_wing',
    name: 'Transport Fleet & Campus Canteen Add-On',
    shortTag: 'Operations',
    subtitle: 'Parent/child accounts for buses, fuel POL, fleet maintenance, shuttle passes, and cafeteria rentals.',
    recommendedFor: 'Campuses operating route buses or tuck shops',
    accentTheme: 'amber',
    accounts: TRANSPORT_AND_BOARDING_ACCOUNTS,
  },
];

export function summarizeTemplateAccounts(
  accounts: CoaTemplateAccountItem[]
): Record<AccountHead['category'], number> {
  const counts: Record<AccountHead['category'], number> = {
    Asset: 0,
    Equity: 0,
    Liability: 0,
    Revenue: 0,
    Expense: 0,
  };
  for (const acc of accounts) {
    if (acc.category in counts) {
      counts[acc.category] += 1;
    }
  }
  return counts;
}

export function analyzeCoaTemplateImport(
  templateAccounts: CoaTemplateAccountItem[],
  existingHeads: AccountHead[],
  targetCampusId: string
): CoaTemplateAnalysis {
  const existingByCode = new Map<string, AccountHead>();
  for (const h of existingHeads || []) {
    existingByCode.set(String(h.code || '').trim().toLowerCase(), h);
  }

  const batchCodes = new Set(
    templateAccounts.map((t) => String(t.code || '').trim().toLowerCase())
  );

  let newCount = 0;
  let needsCampusInitCount = 0;
  let alreadyReadyCount = 0;

  const rows: CoaTemplatePreviewRow[] = templateAccounts.map((item) => {
    const cleanCode = String(item.code || '').trim().toLowerCase();
    const match = existingByCode.get(cleanCode);
    const parentClean = String(item.parentAccountCode || '').trim().toLowerCase();
    const hasParentInBatch = Boolean(
      parentClean && (batchCodes.has(parentClean) || existingByCode.has(parentClean))
    );

    if (!match) {
      newCount += 1;
      return {
        item,
        status: 'new',
        hasParentInBatch,
      };
    }

    const hasCampusSlot =
      Boolean(targetCampusId) &&
      targetCampusId !== 'all' &&
      match.campusBalances !== undefined &&
      Object.prototype.hasOwnProperty.call(match.campusBalances, targetCampusId);

    if (targetCampusId && targetCampusId !== 'all' && !hasCampusSlot) {
      needsCampusInitCount += 1;
      return {
        item,
        status: 'needs_campus_init',
        existingHeadId: match.id,
        hasParentInBatch,
      };
    }

    alreadyReadyCount += 1;
    return {
      item,
      status: 'already_ready',
      existingHeadId: match.id,
      hasParentInBatch,
    };
  });

  return {
    rows,
    newCount,
    needsCampusInitCount,
    alreadyReadyCount,
    categoryCounts: summarizeTemplateAccounts(templateAccounts),
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function normalizeCategory(
  rawCat: string | undefined,
  code: string
): AccountHead['category'] {
  const lower = String(rawCat || '').trim().toLowerCase();
  if (lower.startsWith('asset')) return 'Asset';
  if (lower.startsWith('equit') || lower.startsWith('capit')) return 'Equity';
  if (lower.startsWith('liab') || lower.startsWith('payab')) return 'Liability';
  if (lower.startsWith('rev') || lower.startsWith('inc')) return 'Revenue';
  if (lower.startsWith('exp')) return 'Expense';

  const prefix = code.split('-')[0];
  const byMain = COA_MAIN_CATEGORIES.find((m) => m.mainCode === prefix);
  return byMain ? byMain.category : 'Expense';
}

export function parseCustomCoaTemplateText(rawText: string): {
  items: CoaTemplateAccountItem[];
  errors: string[];
} {
  const text = String(rawText || '').trim();
  if (!text) {
    return { items: [], errors: ['Paste CSV or JSON template rows first.'] };
  }

  const errors: string[] = [];
  const rawObjects: Array<Record<string, any>> = [];

  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.accounts)
        ? parsed.accounts
        : Array.isArray(parsed?.accountHeads)
        ? parsed.accountHeads
        : [parsed];
      for (const obj of list) {
        if (obj && typeof obj === 'object') rawObjects.push(obj);
      }
    } catch (e: any) {
      return { items: [], errors: [`Invalid JSON format: ${e?.message || 'parse error'}`] };
    }
  } else {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    // Find header row (supports exported COA CSV with 2 title lines at top or standard CSV with header on line 1)
    let headerIdx = lines.findIndex((l) => {
      const lower = l.toLowerCase();
      return (
        (lower.includes('code') || lower.includes('ledger code')) &&
        (lower.includes('name') || lower.includes('title'))
      );
    });

    if (headerIdx === -1) {
      // Fallback: treat lines as positional code,name,category,groupCode,groupName,parentCode,openingBalance
      headerIdx = -1;
    }

    if (headerIdx >= 0) {
      const headers = splitCsvLine(lines[headerIdx]).map((h) =>
        h.toLowerCase().replace(/[^a-z0-9]/g, '')
      );
      for (let r = headerIdx + 1; r < lines.length; r += 1) {
        const cols = splitCsvLine(lines[r]);
        if (cols.every((c) => !c)) continue;
        const rowObj: Record<string, any> = {};
        headers.forEach((h, idx) => {
          rowObj[h] = cols[idx] ?? '';
        });
        rawObjects.push(rowObj);
      }
    } else {
      lines.forEach((l) => {
        const cols = splitCsvLine(l);
        if (cols.length >= 2 && cols[0] && cols[1]) {
          rawObjects.push({
            code: cols[0],
            name: cols[1],
            category: cols[2] || '',
            groupcode: cols[3] || '',
            groupname: cols[4] || '',
            parentaccountcode: cols[5] || '',
            openingbalance: cols[6] || '0',
          });
        }
      });
    }
  }

  const items: CoaTemplateAccountItem[] = [];
  const seenCodes = new Set<string>();

  rawObjects.forEach((raw, idx) => {
    const code = String(
      raw.code ?? raw.ledgercode ?? raw.accountcode ?? ''
    ).trim();
    const name = String(
      raw.name ?? raw.accounttitle ?? raw.title ?? raw.accountname ?? ''
    ).trim();

    if (!code || !name) {
      errors.push(`Row ${idx + 1}: Skipped because Ledger Code or Account Title is blank.`);
      return;
    }

    const normCode = code.toLowerCase();
    if (seenCodes.has(normCode)) {
      errors.push(`Row ${idx + 1}: Duplicate code "${code}" inside template skipped.`);
      return;
    }
    seenCodes.add(normCode);

    const category = normalizeCategory(raw.category, code);
    const mainDef =
      COA_MAIN_CATEGORIES.find((m) => m.category === category) ||
      COA_MAIN_CATEGORIES[4];
    const parts = code.split('-');
    const groupCode =
      String(raw.groupCode ?? raw.groupcode ?? '').trim() ||
      (parts.length >= 2 ? `${parts[0]}-${parts[1]}` : `${mainDef.mainCode}-1`);
    const groupName =
      String(raw.groupName ?? raw.groupname ?? '').trim() || mainDef.shortLabel;
    const parentAccountCode =
      String(
        raw.parentAccountCode ?? raw.parentaccountcode ?? raw.parentcode ?? ''
      ).trim() || undefined;
    const openingRaw = String(
      raw.openingBalance ?? raw.openingbalance ?? raw.balance ?? '0'
    ).replace(/,/g, '');
    const opening = parseFloat(openingRaw);

    items.push({
      code,
      accountId: String(raw.accountId ?? raw.shortid ?? code).trim() || code,
      name,
      category,
      type: String(raw.type || (category === 'Revenue' ? 'Revenue' : category)).trim(),
      mainCode: String(raw.mainCode ?? raw.maincode ?? mainDef.mainCode).trim() || mainDef.mainCode,
      mainAccount: mainDef.label,
      groupCode,
      groupName,
      accountType: String(raw.accountType ?? raw.subtype ?? groupName).trim() || groupName,
      parentAccountCode,
      description: String(raw.description ?? '').trim() || undefined,
      defaultOpeningBalance: Number.isFinite(opening) ? opening : 0,
    });
  });

  if (items.length === 0 && errors.length === 0) {
    errors.push('No valid Chart of Accounts rows were detected.');
  }

  return { items, errors };
}

/**
 * Sorts selected template accounts topologically so parent accounts are created before child accounts.
 */
export function sortTemplateItemsParentsFirst(
  items: CoaTemplateAccountItem[]
): CoaTemplateAccountItem[] {
  const byCode = new Map(items.map((i) => [i.code.trim().toLowerCase(), i]));
  const depthMemo = new Map<string, number>();

  const getDepth = (code: string, trail: Set<string>): number => {
    const key = code.trim().toLowerCase();
    if (depthMemo.has(key)) return depthMemo.get(key)!;
    if (trail.has(key)) return 0;
    const item = byCode.get(key);
    const parentKey = item?.parentAccountCode?.trim().toLowerCase();
    if (!parentKey || !byCode.has(parentKey)) {
      depthMemo.set(key, 0);
      return 0;
    }
    const nextTrail = new Set(trail);
    nextTrail.add(key);
    const d = 1 + getDepth(parentKey, nextTrail);
    depthMemo.set(key, d);
    return d;
  };

  return [...items].sort((a, b) => {
    const da = getDepth(a.code, new Set());
    const db = getDepth(b.code, new Set());
    if (da !== db) return da - db;
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });
}
