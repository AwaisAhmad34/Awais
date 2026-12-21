import type { AccountHead, Campus, PettyCashTransaction, Transaction } from '../core/aplusEngine';
import { formatAccountingInteger } from './accountingFormat';
import type { AccountantQuickNote } from './accountantQuickNotes';
import { doesRecordMatchCampus } from './campusBinding';

export const DEPARTMENT_BUDGET_STORAGE_KEY = 'aplus_department_budgets_v1';
export const DEPARTMENT_BUDGETS_UPDATED_EVENT = 'aplus-department-budgets-updated';

export const BUDGET_WARNING_THRESHOLD_PCT = 85;
export const BUDGET_OVERRUN_THRESHOLD_PCT = 100;

export interface BudgetDeptMeta {
  deptCode: string;
  groupCode: string;
  departmentName: string;
  groupName: string;
  headRange: string;
  defaultAnnualBudget: number;
}

export const BUDGET_DEPARTMENTS_CATALOG: BudgetDeptMeta[] = [
  {
    deptCode: 'DEPT-01',
    groupCode: '500-1',
    departmentName: 'Human Resources & Faculty Payroll',
    groupName: 'Salaries & Staff Benefits Expenses',
    headRange: '5001 – 5004',
    defaultAnnualBudget: 6500000,
  },
  {
    deptCode: 'DEPT-02',
    groupCode: '500-2',
    departmentName: 'Campus Facilities & Utilities',
    groupName: 'Utilities & Communication Expenses',
    headRange: '5005 – 5009',
    defaultAnnualBudget: 1450000,
  },
  {
    deptCode: 'DEPT-03',
    groupCode: '500-3',
    departmentName: 'Estates, Building & Campus Leases',
    groupName: 'Rent, Rates & Building Occupancy',
    headRange: '5010 – 5012',
    defaultAnnualBudget: 2400000,
  },
  {
    deptCode: 'DEPT-04',
    groupCode: '500-4',
    departmentName: 'Academic Operations & Administration',
    groupName: 'General Administrative & Operational Expenses',
    headRange: '5013 – 5030',
    defaultAnnualBudget: 1850000,
  },
  {
    deptCode: 'DEPT-05',
    groupCode: '500-5',
    departmentName: 'Admissions, Marketing & Events',
    groupName: 'Marketing, Advertising & Student Events',
    headRange: '5031 – 5042',
    defaultAnnualBudget: 950000,
  },
  {
    deptCode: 'DEPT-06',
    groupCode: '500-6',
    departmentName: 'Maintenance, IT & Transport Fleet',
    groupName: 'Repairs, Maintenance & Lab Consumables',
    headRange: '5043 – 5053',
    defaultAnnualBudget: 1100000,
  },
  {
    deptCode: 'DEPT-07',
    groupCode: '500-7',
    departmentName: 'Student Welfare, Financial Aid & Banking',
    groupName: 'Financial, Fee Concessions & Welfare Charges',
    headRange: '5054 – 5058',
    defaultAnnualBudget: 650000,
  },
  {
    deptCode: 'DEPT-08',
    groupCode: '500-8',
    departmentName: 'Capital Assets & Depreciation Control',
    groupName: 'Depreciation & Amortization Expenses',
    headRange: '5059 – 5063',
    defaultAnnualBudget: 750000,
  },
  {
    deptCode: 'DEPT-09',
    groupCode: '500-9',
    departmentName: 'Taxation, Legal & Statutory Compliance',
    groupName: 'Taxation & Statutory Levies',
    headRange: '5064 – 5065',
    defaultAnnualBudget: 450000,
  },
];

export function resolveExpenseDeptGroupCode(head?: Partial<AccountHead> | null): string {
  if (head?.groupCode && String(head.groupCode).startsWith('500-')) {
    return String(head.groupCode);
  }
  if (head?.code && String(head.code).startsWith('500-')) {
    const parts = String(head.code).split('-');
    if (parts.length >= 2) return `${parts[0]}-${parts[1]}`;
  }
  const numId = parseInt(String(head?.accountId || head?.code || '').replace(/\D/g, ''), 10);
  if (numId >= 5001 && numId <= 5004) return '500-1';
  if (numId >= 5005 && numId <= 5009) return '500-2';
  if (numId >= 5010 && numId <= 5012) return '500-3';
  if (numId >= 5013 && numId <= 5030) return '500-4';
  if (numId >= 5031 && numId <= 5042) return '500-5';
  if (numId >= 5043 && numId <= 5053) return '500-6';
  if (numId >= 5054 && numId <= 5058) return '500-7';
  if (numId >= 5059 && numId <= 5063) return '500-8';
  if (numId >= 5064 && numId <= 5065) return '500-9';
  return '500-4';
}

export function getDefaultDepartmentBudgets(): Record<string, number> {
  const defaults: Record<string, number> = {};
  for (const d of BUDGET_DEPARTMENTS_CATALOG) {
    defaults[d.groupCode] = d.defaultAnnualBudget;
  }
  return defaults;
}

export function readStoredDepartmentBudgets(): Record<string, number> {
  const defaults = getDefaultDepartmentBudgets();
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(DEPARTMENT_BUDGET_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...defaults, ...parsed } : defaults;
  } catch {
    return defaults;
  }
}

export interface DraftExpenseLineLike {
  accountId?: string;
  accountCode?: string;
  debit?: number;
  credit?: number;
}

export type BudgetGuardrailStatus = 'ok' | 'near_limit' | 'over_budget';

export interface DeptBudgetImpact {
  groupCode: string;
  deptCode: string;
  departmentName: string;
  budgetAmount: number;
  currentActual: number;
  draftDelta: number;
  projectedActual: number;
  remainingAfter: number;
  overrunAmount: number;
  currentUtilizationPct: number;
  projectedUtilizationPct: number;
  status: BudgetGuardrailStatus;
}

export interface VoucherBudgetImpactSummary {
  campusId: string;
  affectedDepartments: DeptBudgetImpact[];
  flaggedDepartments: DeptBudgetImpact[];
  hasWarnings: boolean;
  hasOverruns: boolean;
}

export function evaluateVoucherBudgetImpact(params: {
  campusId: string;
  campuses: Campus[];
  accountHeads: AccountHead[];
  transactions: Transaction[];
  pettyCashTransactions?: PettyCashTransaction[];
  annualBudgets?: Record<string, number>;
  draftLines: DraftExpenseLineLike[];
  excludeVoucherId?: string | null;
}): VoucherBudgetImpactSummary {
  const {
    campusId,
    campuses = [],
    accountHeads = [],
    transactions = [],
    pettyCashTransactions = [],
    draftLines = [],
    excludeVoucherId,
  } = params;

  const budgetsMap = params.annualBudgets ?? readStoredDepartmentBudgets();
  const isAll = !campusId || campusId === 'all';
  const campusCount = Math.max(1, campuses.length || 1);
  const campusScale = isAll ? 1 : 1 / campusCount;

  const expenseHeads = (accountHeads || []).filter(
    (h) => h && (h.category === 'Expense' || String(h.mainCode) === '500')
  );

  const headByKey = new Map<string, AccountHead>();
  for (const h of expenseHeads) {
    if (h.id) headByKey.set(h.id, h);
    if (h.code) headByKey.set(h.code, h);
    if (h.accountId) headByKey.set(h.accountId, h);
  }

  // First check which departments are touched by the draft lines
  const draftDeltaByGroup = new Map<string, number>();
  for (const line of draftLines) {
    const matched =
      (line.accountId ? headByKey.get(line.accountId) : undefined) ||
      (line.accountCode ? headByKey.get(line.accountCode) : undefined);
    if (!matched) continue;
    const net = (Number(line.debit) || 0) - (Number(line.credit) || 0);
    if (net <= 0) continue;
    const grp = resolveExpenseDeptGroupCode(matched);
    draftDeltaByGroup.set(grp, (draftDeltaByGroup.get(grp) || 0) + net);
  }

  if (draftDeltaByGroup.size === 0) {
    return {
      campusId,
      affectedDepartments: [],
      flaggedDepartments: [],
      hasWarnings: false,
      hasOverruns: false,
    };
  }

  // Compute current spend per touched group
  const actualByGroup = new Map<string, number>();
  for (const h of expenseHeads) {
    const grp = resolveExpenseDeptGroupCode(h);
    if (!draftDeltaByGroup.has(grp)) continue;
    const explicitCampus =
      !isAll && h.campusBalances && h.campusBalances[campusId] !== undefined
        ? Number(h.campusBalances[campusId]) || 0
        : isAll
        ? Number(h.balance) || 0
        : Math.round((Number(h.balance) || 0) * campusScale);
    if (explicitCampus > 0) {
      actualByGroup.set(grp, (actualByGroup.get(grp) || 0) + explicitCampus);
    }
  }

  for (const tx of transactions || []) {
    if (!tx) continue;
    if (excludeVoucherId && tx.id === excludeVoucherId) continue;
    const st = String(tx.status || '').toLowerCase();
    if (st.includes('reject') || st.includes('cancel')) continue;
    if (!isAll && tx.campusId && !doesRecordMatchCampus(tx.campusId, campusId, campuses)) continue;

    for (const ent of tx.entries || []) {
      const matched =
        (ent.accountId ? headByKey.get(ent.accountId) : undefined) ||
        (ent.accountCode ? headByKey.get(ent.accountCode) : undefined);
      if (!matched) continue;
      const grp = resolveExpenseDeptGroupCode(matched);
      if (!draftDeltaByGroup.has(grp)) continue;
      const net = (Number(ent.debit) || 0) - (Number(ent.credit) || 0);
      if (net !== 0) {
        actualByGroup.set(grp, Math.max(0, (actualByGroup.get(grp) || 0) + net));
      }
    }
  }

  for (const pc of pettyCashTransactions || []) {
    if (!pc || pc.type !== 'Disbursement') continue;
    if (!isAll && pc.campusId && !doesRecordMatchCampus(pc.campusId, campusId, campuses)) continue;
    const matched =
      (pc.accountId ? headByKey.get(pc.accountId) : undefined) ||
      (pc.accountCode ? headByKey.get(pc.accountCode) : undefined);
    if (!matched) continue;
    const grp = resolveExpenseDeptGroupCode(matched);
    if (!draftDeltaByGroup.has(grp)) continue;
    actualByGroup.set(grp, (actualByGroup.get(grp) || 0) + (Number(pc.amount) || 0));
  }

  const affectedDepartments: DeptBudgetImpact[] = [];
  for (const [groupCode, draftDelta] of draftDeltaByGroup.entries()) {
    const meta =
      BUDGET_DEPARTMENTS_CATALOG.find((d) => d.groupCode === groupCode) ||
      BUDGET_DEPARTMENTS_CATALOG[3];
    const rawAnnual = Number(budgetsMap[groupCode] ?? meta.defaultAnnualBudget) || meta.defaultAnnualBudget;
    const budgetAmount = Math.max(1, Math.round(rawAnnual * campusScale));
    const currentActual = Math.max(0, Math.round(actualByGroup.get(groupCode) || 0));
    const projectedActual = Math.round(currentActual + draftDelta);
    const remainingAfter = budgetAmount - projectedActual;
    const overrunAmount = projectedActual > budgetAmount ? projectedActual - budgetAmount : 0;
    const currentUtilizationPct = Number(((currentActual / budgetAmount) * 100).toFixed(1));
    const projectedUtilizationPct = Number(((projectedActual / budgetAmount) * 100).toFixed(1));

    let status: BudgetGuardrailStatus = 'ok';
    if (projectedUtilizationPct > BUDGET_OVERRUN_THRESHOLD_PCT) {
      status = 'over_budget';
    } else if (projectedUtilizationPct >= BUDGET_WARNING_THRESHOLD_PCT) {
      status = 'near_limit';
    }

    affectedDepartments.push({
      groupCode,
      deptCode: meta.deptCode,
      departmentName: meta.departmentName,
      budgetAmount,
      currentActual,
      draftDelta: Math.round(draftDelta),
      projectedActual,
      remainingAfter,
      overrunAmount,
      currentUtilizationPct,
      projectedUtilizationPct,
      status,
    });
  }

  // Sort most severe first
  const severityRank: Record<BudgetGuardrailStatus, number> = {
    over_budget: 0,
    near_limit: 1,
    ok: 2,
  };
  affectedDepartments.sort(
    (a, b) =>
      severityRank[a.status] - severityRank[b.status] ||
      b.projectedUtilizationPct - a.projectedUtilizationPct
  );

  const flaggedDepartments = affectedDepartments.filter((d) => d.status !== 'ok');

  return {
    campusId,
    affectedDepartments,
    flaggedDepartments,
    hasWarnings: flaggedDepartments.length > 0,
    hasOverruns: flaggedDepartments.some((d) => d.status === 'over_budget'),
  };
}

export function buildBudgetExceptionQuickNotePayload(params: {
  clientId: string;
  campusId: string;
  campusName?: string;
  voucherId?: string;
  voucherNo: string;
  authorId?: string;
  authorName?: string;
  impact: VoucherBudgetImpactSummary;
}): Partial<AccountantQuickNote> & { text: string; clientId: string } {
  const {
    clientId,
    campusId,
    campusName,
    voucherId,
    voucherNo,
    authorId,
    authorName,
    impact,
  } = params;

  const flagged = impact.flaggedDepartments;
  const highestAmount = Math.max(
    ...flagged.map((f) => (f.overrunAmount > 0 ? f.overrunAmount : f.draftDelta)),
    0
  );
  const summaryParts = flagged.slice(0, 2).map((f) =>
    f.status === 'over_budget'
      ? `${f.departmentName} (${f.groupCode}) reached ${f.projectedUtilizationPct}% (over budget by PKR ${formatAccountingInteger(f.overrunAmount)})`
      : `${f.departmentName} (${f.groupCode}) reached ${f.projectedUtilizationPct}% of budget`
  );

  const prefix = impact.hasOverruns ? '[Budget Overrun]' : '[Budget Threshold]';
  const text = `${prefix} Voucher ${voucherNo}: ${summaryParts.join('; ')}. Review allocation or approve variance.`.slice(
    0,
    580
  );

  return {
    clientId,
    campusId: campusId || 'all',
    campusName: campusName || campusId,
    authorId: authorId || 'accountant',
    authorName: authorName || 'Branch Accountant',
    category: 'audit_followup',
    priority: impact.hasOverruns ? 'high' : 'medium',
    voucherId: voucherId || undefined,
    voucherRef: voucherNo,
    amount: highestAmount > 0 ? highestAmount : undefined,
    text,
    pinned: impact.hasOverruns,
    completed: false,
  };
}
