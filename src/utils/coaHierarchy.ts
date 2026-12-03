import type { AccountHead } from '../core/aplusEngine';
import { formatAccountingNumber } from './accountingFormat';

export interface MainCategoryDef {
  mainCode: string;
  category: AccountHead['category'];
  label: string;
  shortLabel: string;
  description: string;
  normalSide: 'Debit' | 'Credit';
}

export interface SubGroupDef {
  groupCode: string;
  groupName: string;
  pdfAccountType: string;
  mainCode: string;
  mainAccount: string;
  category: AccountHead['category'];
  defaultType: string;
}

export const COA_MAIN_CATEGORIES: MainCategoryDef[] = [
  {
    mainCode: '100',
    category: 'Asset',
    label: '100 · Assets',
    shortLabel: 'Assets',
    description: 'Fixed assets, depreciation, receivables, and cash/bank balances',
    normalSide: 'Debit',
  },
  {
    mainCode: '200',
    category: 'Equity',
    label: '200 · Equity & Capital',
    shortLabel: 'Equity',
    description: 'Capital funds, retained earnings, drawings, and equity reserves',
    normalSide: 'Credit',
  },
  {
    mainCode: '300',
    category: 'Liability',
    label: '300 · Liabilities',
    shortLabel: 'Liabilities',
    description: 'Payables, tax obligations, salaries payable, and financing',
    normalSide: 'Credit',
  },
  {
    mainCode: '400',
    category: 'Revenue',
    label: '400 · Income & Revenue',
    shortLabel: 'Income',
    description: 'Tuition fees, transport, publications, and institutional income',
    normalSide: 'Credit',
  },
  {
    mainCode: '500',
    category: 'Expense',
    label: '500 · Expenses',
    shortLabel: 'Expenses',
    description: 'Direct academic costs, utilities, administrative, and depreciation',
    normalSide: 'Debit',
  },
];

export const COA_STANDARD_GROUPS: SubGroupDef[] = [
  { groupCode: '100-1', groupName: 'Fixed Assets', pdfAccountType: 'Fixed Assets', mainCode: '100', mainAccount: '100 — ASSETS', category: 'Asset', defaultType: 'FixedAsset' },
  { groupCode: '100-2', groupName: 'Asset Depreciation', pdfAccountType: 'Asset Depreciation', mainCode: '100', mainAccount: '100 — ASSETS', category: 'Asset', defaultType: 'Asset' },
  { groupCode: '100-3', groupName: 'Accounts Receivable', pdfAccountType: 'Accounts Receivable', mainCode: '100', mainAccount: '100 — ASSETS', category: 'Asset', defaultType: 'Receivable' },
  { groupCode: '100-4', groupName: 'Cash & Bank', pdfAccountType: 'Cash & Bank', mainCode: '100', mainAccount: '100 — ASSETS', category: 'Asset', defaultType: 'Bank' },
  { groupCode: '200-1', groupName: 'Capital Funds', pdfAccountType: 'Capital', mainCode: '200', mainAccount: '200 — EQUITY / CAPITAL', category: 'Equity', defaultType: 'Equity' },
  { groupCode: '200-2', groupName: 'Retained Earnings', pdfAccountType: 'Capital', mainCode: '200', mainAccount: '200 — EQUITY / CAPITAL', category: 'Equity', defaultType: 'Equity' },
  { groupCode: '200-3', groupName: 'Partner / Director Drawings', pdfAccountType: 'Capital', mainCode: '200', mainAccount: '200 — EQUITY / CAPITAL', category: 'Equity', defaultType: 'Equity' },
  { groupCode: '200-4', groupName: 'Suspense & Other Equity', pdfAccountType: 'Capital', mainCode: '200', mainAccount: '200 — EQUITY / CAPITAL', category: 'Equity', defaultType: 'Equity' },
  { groupCode: '300-1', groupName: 'Accounts Payable', pdfAccountType: 'Accounts Payable', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Payable' },
  { groupCode: '300-2', groupName: 'Taxes Payable', pdfAccountType: 'Taxes Payable', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Payable' },
  { groupCode: '300-3', groupName: 'Statutory & Social Payables', pdfAccountType: 'Accounts Payable', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Payable' },
  { groupCode: '300-4', groupName: 'Accrued & Security Payables', pdfAccountType: 'Accounts Payable', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Payable' },
  { groupCode: '300-5', groupName: 'Salaries Payable', pdfAccountType: 'Salaries Payable', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Payable' },
  { groupCode: '300-6', groupName: 'Mortgage Loan & Bank Limits', pdfAccountType: 'Mortgage Loan', mainCode: '300', mainAccount: '300 — LIABILITIES', category: 'Liability', defaultType: 'Liability' },
  { groupCode: '400-1', groupName: 'Educational & Tuition Fees', pdfAccountType: 'Revenue', mainCode: '400', mainAccount: '400 — REVENUE / INCOME', category: 'Revenue', defaultType: 'Revenue' },
  { groupCode: '400-2', groupName: 'Transportation & Bus Income', pdfAccountType: 'Revenue', mainCode: '400', mainAccount: '400 — REVENUE / INCOME', category: 'Revenue', defaultType: 'Revenue' },
  { groupCode: '400-3', groupName: 'Publication & Photocopy Income', pdfAccountType: 'Revenue', mainCode: '400', mainAccount: '400 — REVENUE / INCOME', category: 'Revenue', defaultType: 'Revenue' },
  { groupCode: '400-4', groupName: 'Staff & Student Welfare Funds', pdfAccountType: 'Revenue', mainCode: '400', mainAccount: '400 — REVENUE / INCOME', category: 'Revenue', defaultType: 'Revenue' },
  { groupCode: '400-5', groupName: 'Other Institutional Income', pdfAccountType: 'Revenue', mainCode: '400', mainAccount: '400 — REVENUE / INCOME', category: 'Revenue', defaultType: 'Revenue' },
  { groupCode: '500-1', groupName: 'Cost Of Revenue Expenses', pdfAccountType: 'Cost Of Revenue Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-2', groupName: 'Utilities Expense', pdfAccountType: 'Utilities Expense', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-3', groupName: 'Telephone & Mobile Expenses', pdfAccountType: 'Telephone & Mobile Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-4', groupName: 'Genral & Administrative Expenses', pdfAccountType: 'Genral & Administrative Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-5', groupName: 'Repair & Maintenance Expense', pdfAccountType: 'Repair & Maintenance Expense', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-6', groupName: 'Legal & Professional Expenses', pdfAccountType: 'Legal & Professional Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-7', groupName: 'Machinery & Vehicles Maintenance Expense', pdfAccountType: 'Machinery & Vehicles Maintenance Expense', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-8', groupName: 'Markup Charges Expenses', pdfAccountType: 'Markup Charges Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
  { groupCode: '500-9', groupName: 'Depreciation Expenses', pdfAccountType: 'Depreciation Expenses', mainCode: '500', mainAccount: '500 — EXPENSES', category: 'Expense', defaultType: 'Expense' },
];

export interface CoaAccountTreeNode {
  account: AccountHead;
  depth: number;
  ownBalance: number;
  rollupBalance: number;
  ownVoucherCount: number;
  rollupVoucherCount: number;
  totalDescendantCount: number;
  isDirectMatch: boolean;
  hasMatchingDescendant: boolean;
  ancestorPathCodes: string[];
  ancestorPathNames: string[];
  children: CoaAccountTreeNode[];
}

export interface CoaGroupTreeNode {
  groupCode: string;
  groupName: string;
  mainCode: string;
  category: AccountHead['category'];
  accounts: CoaAccountTreeNode[];
  accountCount: number;
  rollupBalance: number;
  rollupVoucherCount: number;
}

export interface CoaCategoryTreeNode {
  def: MainCategoryDef;
  groups: CoaGroupTreeNode[];
  accountCount: number;
  rollupBalance: number;
  rollupVoucherCount: number;
}

export type CoaTreeModeFilter = 'all' | 'nested_only' | 'custom_only' | 'active_only';

export function splitTextForHighlight(
  text: string,
  query: string
): Array<{ text: string; match: boolean }> {
  const raw = String(text ?? '');
  const q = String(query ?? '').trim();
  if (!raw || !q) return [{ text: raw, match: false }];

  const lowerRaw = raw.toLowerCase();
  const lowerQ = q.toLowerCase();
  const segments: Array<{ text: string; match: boolean }> = [];
  let cursor = 0;

  while (cursor < raw.length) {
    const idx = lowerRaw.indexOf(lowerQ, cursor);
    if (idx === -1) {
      segments.push({ text: raw.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      segments.push({ text: raw.slice(cursor, idx), match: false });
    }
    segments.push({ text: raw.slice(idx, idx + q.length), match: true });
    cursor = idx + q.length;
  }

  return segments.length > 0 ? segments : [{ text: raw, match: false }];
}

export function resolveAccountMainCode(account: Partial<AccountHead>): string {
  if (account.mainCode && COA_MAIN_CATEGORIES.some((c) => c.mainCode === account.mainCode)) {
    return account.mainCode;
  }
  const codePrefix = String(account.code || '').split('-')[0];
  if (COA_MAIN_CATEGORIES.some((c) => c.mainCode === codePrefix)) {
    return codePrefix;
  }
  const byCategory = COA_MAIN_CATEGORIES.find((c) => c.category === account.category);
  return byCategory ? byCategory.mainCode : '500';
}

export function resolveAccountGroupCode(account: Partial<AccountHead>): string {
  if (account.groupCode && String(account.groupCode).trim()) {
    return String(account.groupCode).trim();
  }
  const parts = String(account.code || '').split('-');
  if (parts.length >= 2) {
    return `${parts[0]}-${parts[1]}`;
  }
  return `${resolveAccountMainCode(account)}-1`;
}

export function resolveAccountGroupName(account: Partial<AccountHead>): string {
  const groupCode = resolveAccountGroupCode(account);
  const std = COA_STANDARD_GROUPS.find((g) => g.groupCode === groupCode);
  return (
    String(account.groupName || '').trim() ||
    std?.groupName ||
    String(account.accountType || '').trim() ||
    'General Sub-Accounts'
  );
}

/**
 * Merges standard 3-level sub-groups with any custom groups created in active accountHeads.
 */
export function collectAvailableSubGroups(accountHeads: AccountHead[]): SubGroupDef[] {
  const map = new Map<string, SubGroupDef>();
  for (const g of COA_STANDARD_GROUPS) {
    map.set(g.groupCode, g);
  }
  for (const acc of accountHeads || []) {
    const groupCode = resolveAccountGroupCode(acc);
    if (!groupCode || map.has(groupCode)) continue;
    const mainCode = resolveAccountMainCode(acc);
    const mainDef = COA_MAIN_CATEGORIES.find((c) => c.mainCode === mainCode);
    map.set(groupCode, {
      groupCode,
      groupName: resolveAccountGroupName(acc),
      pdfAccountType: acc.accountType || resolveAccountGroupName(acc),
      mainCode,
      mainAccount: acc.mainAccount || mainDef?.label || mainCode,
      category: acc.category || mainDef?.category || 'Expense',
      defaultType: acc.type || acc.category || 'Expense',
    });
  }
  return Array.from(map.values()).sort((a, b) =>
    a.groupCode.localeCompare(b.groupCode, undefined, { numeric: true })
  );
}

/**
 * Prevents linking an account to itself or any of its descendants.
 */
export function getDescendantAccountIds(
  accountHeads: AccountHead[],
  rootAccountId: string
): Set<string> {
  const descendants = new Set<string>();
  const idToCode = new Map<string, string>();
  accountHeads.forEach((a) => idToCode.set(a.id, a.code));

  const queue: string[] = [rootAccountId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentCode = idToCode.get(currentId);
    for (const acc of accountHeads) {
      if (acc.id === currentId || descendants.has(acc.id)) continue;
      const matchesParentId = acc.parentAccountId && acc.parentAccountId === currentId;
      const matchesParentCode =
        !acc.parentAccountId &&
        acc.parentAccountCode &&
        currentCode &&
        acc.parentAccountCode === currentCode;
      if (matchesParentId || matchesParentCode) {
        descendants.add(acc.id);
        queue.push(acc.id);
      }
    }
  }
  return descendants;
}

export function wouldCreateParentCycle(
  accountHeads: AccountHead[],
  accountId: string,
  candidateParentId?: string | null
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === accountId) return true;
  const descendants = getDescendantAccountIds(accountHeads, accountId);
  return descendants.has(candidateParentId);
}

/**
 * Resolves the direct parent AccountHead if present and valid.
 */
export function findParentAccount(
  account: AccountHead,
  byId: Map<string, AccountHead>,
  byCode: Map<string, AccountHead>
): AccountHead | undefined {
  if (account.parentAccountId && account.parentAccountId !== account.id) {
    const p = byId.get(account.parentAccountId);
    if (p) return p;
  }
  if (account.parentAccountCode && account.parentAccountCode !== account.code) {
    const p = byCode.get(account.parentAccountCode);
    if (p && p.id !== account.id) return p;
  }
  return undefined;
}

/**
 * Suggests next sequential child code under either a parent account (e.g. `100-4-01-01`)
 * or a group code (e.g. `100-4-01`).
 */
export function suggestNextHierarchyCode(
  accountHeads: Pick<AccountHead, 'id' | 'code' | 'parentAccountId' | 'parentAccountCode'>[],
  prefix: string,
  parentAccountId?: string
): string {
  const cleanPrefix = String(prefix || '').trim();
  if (!cleanPrefix) return '';

  let maxNum = 0;
  for (const acc of accountHeads || []) {
    const c = String(acc.code || '').trim();
    const matchesChildRelation =
      parentAccountId &&
      (acc.parentAccountId === parentAccountId || acc.parentAccountCode === cleanPrefix);

    if (c.startsWith(`${cleanPrefix}-`)) {
      const rest = c.slice(cleanPrefix.length + 1);
      if (!rest.includes('-')) {
        const parsed = parseInt(rest, 10);
        if (!Number.isNaN(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      } else if (matchesChildRelation) {
        const parts = rest.split('-');
        const parsed = parseInt(parts[parts.length - 1], 10);
        if (!Number.isNaN(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }
  return `${cleanPrefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export function buildChartOfAccountsTree(
  accountHeads: AccountHead[],
  options: {
    getBalance: (head: AccountHead) => number;
    getVoucherCount: (head: AccountHead) => number;
    categoryFilter?: string;
    groupFilter?: string;
    searchQuery?: string;
    treeModeFilter?: CoaTreeModeFilter;
    includeDescendantsOfDirectMatch?: boolean;
  }
): CoaCategoryTreeNode[] {
  const byId = new Map<string, AccountHead>();
  const byCode = new Map<string, AccountHead>();
  for (const head of accountHeads || []) {
    byId.set(head.id, head);
    byCode.set(head.code, head);
  }

  const childrenMap = new Map<string, AccountHead[]>();
  const rootAccounts: AccountHead[] = [];

  for (const head of accountHeads || []) {
    const parent = findParentAccount(head, byId, byCode);
    if (parent) {
      const list = childrenMap.get(parent.id) || [];
      list.push(head);
      childrenMap.set(parent.id, list);
    } else {
      rootAccounts.push(head);
    }
  }

  const sortAccounts = (list: AccountHead[]) =>
    [...list].sort((a, b) =>
      String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true })
    );

  const q = String(options.searchQuery || '').trim().toLowerCase();
  const modeFilter: CoaTreeModeFilter = options.treeModeFilter || 'all';
  const keepDirectMatchSubtree = options.includeDescendantsOfDirectMatch !== false;

  const matchesSearch = (acc: AccountHead): boolean => {
    if (!q) return true;
    return (
      String(acc.code || '').toLowerCase().includes(q) ||
      String(acc.accountId || '').toLowerCase().includes(q) ||
      String(acc.name || '').toLowerCase().includes(q) ||
      String(acc.groupName || '').toLowerCase().includes(q) ||
      String(acc.groupCode || '').toLowerCase().includes(q) ||
      String(acc.accountType || '').toLowerCase().includes(q) ||
      String(acc.description || '').toLowerCase().includes(q) ||
      String(acc.parentAccountCode || '').toLowerCase().includes(q)
    );
  };

  interface FullMetrics {
    ownBalance: number;
    rollupBalance: number;
    ownVoucherCount: number;
    rollupVoucherCount: number;
    totalDescendantCount: number;
  }

  // First pass computes exact, unfiltered subtree totals so rollups stay mathematically accurate during search/filter.
  const fullMetricsMap = new Map<string, FullMetrics>();
  const computeFullMetrics = (acc: AccountHead, visited: Set<string>): FullMetrics => {
    const cached = fullMetricsMap.get(acc.id);
    if (cached) return cached;
    if (visited.has(acc.id)) {
      return {
        ownBalance: 0,
        rollupBalance: 0,
        ownVoucherCount: 0,
        rollupVoucherCount: 0,
        totalDescendantCount: 0,
      };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(acc.id);

    const ownBalance = Number(options.getBalance(acc)) || 0;
    const ownVoucherCount = Number(options.getVoucherCount(acc)) || 0;
    const rawChildren = childrenMap.get(acc.id) || [];

    let rollupBalance = ownBalance;
    let rollupVoucherCount = ownVoucherCount;
    let totalDescendantCount = 0;

    for (const child of rawChildren) {
      const childMetrics = computeFullMetrics(child, nextVisited);
      rollupBalance += childMetrics.rollupBalance;
      rollupVoucherCount += childMetrics.rollupVoucherCount;
      totalDescendantCount += 1 + childMetrics.totalDescendantCount;
    }

    const metrics: FullMetrics = {
      ownBalance,
      rollupBalance,
      ownVoucherCount,
      rollupVoucherCount,
      totalDescendantCount,
    };
    fullMetricsMap.set(acc.id, metrics);
    return metrics;
  };

  for (const root of rootAccounts) {
    computeFullMetrics(root, new Set());
  }

  const matchesMode = (acc: AccountHead, depth: number, metrics: FullMetrics): boolean => {
    if (modeFilter === 'all') return true;
    if (modeFilter === 'nested_only') {
      return depth > 0 || metrics.totalDescendantCount > 0;
    }
    if (modeFilter === 'custom_only') {
      return Boolean(acc.isCustom);
    }
    if (modeFilter === 'active_only') {
      return Math.abs(metrics.ownBalance) > 0 || metrics.ownVoucherCount > 0;
    }
    return true;
  };

  const buildNode = (
    acc: AccountHead,
    depth: number,
    visited: Set<string>,
    ancestorPathCodes: string[],
    ancestorPathNames: string[],
    ancestorDirectMatched: boolean
  ): CoaAccountTreeNode | null => {
    if (visited.has(acc.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(acc.id);

    const metrics = fullMetricsMap.get(acc.id) || computeFullMetrics(acc, visited);
    const selfQueryMatch = matchesSearch(acc);
    const selfModeMatch = matchesMode(acc, depth, metrics);
    const isDirectMatch = q
      ? selfQueryMatch && selfModeMatch
      : modeFilter === 'all'
      ? true
      : selfModeMatch;

    const rawChildren = sortAccounts(childrenMap.get(acc.id) || []);
    const nextCodes = [...ancestorPathCodes, acc.code];
    const nextNames = [...ancestorPathNames, acc.name];

    const builtChildren: CoaAccountTreeNode[] = [];
    for (const child of rawChildren) {
      const childNode = buildNode(
        child,
        depth + 1,
        nextVisited,
        nextCodes,
        nextNames,
        ancestorDirectMatched || (q.length > 0 && isDirectMatch && keepDirectMatchSubtree)
      );
      if (childNode) builtChildren.push(childNode);
    }

    const hasMatchingDescendant = builtChildren.some(
      (c) => c.isDirectMatch || c.hasMatchingDescendant
    );

    const includeNode =
      q.length > 0
        ? isDirectMatch ||
          hasMatchingDescendant ||
          (ancestorDirectMatched && keepDirectMatchSubtree && selfModeMatch)
        : modeFilter === 'all'
        ? true
        : isDirectMatch || hasMatchingDescendant;

    if (!includeNode) {
      return null;
    }

    return {
      account: acc,
      depth,
      ownBalance: metrics.ownBalance,
      rollupBalance: metrics.rollupBalance,
      ownVoucherCount: metrics.ownVoucherCount,
      rollupVoucherCount: metrics.rollupVoucherCount,
      totalDescendantCount: metrics.totalDescendantCount,
      isDirectMatch,
      hasMatchingDescendant,
      ancestorPathCodes,
      ancestorPathNames,
      children: builtChildren,
    };
  };

  const countTreeNodes = (nodes: CoaAccountTreeNode[]): number =>
    nodes.reduce((sum, n) => sum + 1 + countTreeNodes(n.children), 0);

  const catFilter = options.categoryFilter && options.categoryFilter !== 'ALL' ? options.categoryFilter : null;
  const grpFilter = options.groupFilter && options.groupFilter !== 'ALL' ? options.groupFilter : null;

  const result: CoaCategoryTreeNode[] = [];

  for (const catDef of COA_MAIN_CATEGORIES) {
    if (catFilter && catDef.category !== catFilter && catDef.mainCode !== catFilter) {
      continue;
    }

    const catRoots = sortAccounts(
      rootAccounts.filter((acc) => resolveAccountMainCode(acc) === catDef.mainCode)
    );

    const groupBucket = new Map<string, { groupName: string; nodes: CoaAccountTreeNode[] }>();

    for (const rootAcc of catRoots) {
      const gCode = resolveAccountGroupCode(rootAcc);
      if (grpFilter && gCode !== grpFilter) continue;
      const gName = resolveAccountGroupName(rootAcc);
      const node = buildNode(rootAcc, 0, new Set(), [], [], false);
      if (!node) continue;

      const entry = groupBucket.get(gCode) || { groupName: gName, nodes: [] };
      entry.nodes.push(node);
      groupBucket.set(gCode, entry);
    }

    const groups: CoaGroupTreeNode[] = Array.from(groupBucket.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([groupCode, data]) => ({
        groupCode,
        groupName: data.groupName,
        mainCode: catDef.mainCode,
        category: catDef.category,
        accounts: data.nodes,
        accountCount: countTreeNodes(data.nodes),
        rollupBalance: data.nodes.reduce((s, n) => s + n.rollupBalance, 0),
        rollupVoucherCount: data.nodes.reduce((s, n) => s + n.rollupVoucherCount, 0),
      }));

    if (groups.length === 0 && (q || grpFilter || modeFilter !== 'all')) {
      continue;
    }

    result.push({
      def: catDef,
      groups,
      accountCount: groups.reduce((s, g) => s + g.accountCount, 0),
      rollupBalance: groups.reduce((s, g) => s + g.rollupBalance, 0),
      rollupVoucherCount: groups.reduce((s, g) => s + g.rollupVoucherCount, 0),
    });
  }

  return result;
}

export function getTreeStats(categories: CoaCategoryTreeNode[]): {
  totalNodes: number;
  directMatchCount: number;
  parentNodeCount: number;
  nestedChildCount: number;
  maxDepth: number;
} {
  let totalNodes = 0;
  let directMatchCount = 0;
  let parentNodeCount = 0;
  let nestedChildCount = 0;
  let maxDepth = 0;

  const walk = (node: CoaAccountTreeNode) => {
    totalNodes += 1;
    if (node.isDirectMatch) directMatchCount += 1;
    if (node.children.length > 0) parentNodeCount += 1;
    if (node.depth > 0) nestedChildCount += 1;
    if (node.depth > maxDepth) maxDepth = node.depth;
    node.children.forEach(walk);
  };

  for (const cat of categories) {
    for (const grp of cat.groups) {
      grp.accounts.forEach(walk);
    }
  }

  return {
    totalNodes,
    directMatchCount,
    parentNodeCount,
    nestedChildCount,
    maxDepth,
  };
}

export function collectExpandableTreeKeys(categories: CoaCategoryTreeNode[]): {
  categoryCodes: string[];
  groupCodes: string[];
  parentAccountIds: string[];
} {
  const categoryCodes: string[] = [];
  const groupCodes: string[] = [];
  const parentAccountIds: string[] = [];

  const walk = (node: CoaAccountTreeNode) => {
    if (node.children.length > 0) {
      parentAccountIds.push(node.account.id);
      node.children.forEach(walk);
    }
  };

  for (const cat of categories) {
    categoryCodes.push(cat.def.mainCode);
    for (const grp of cat.groups) {
      groupCodes.push(grp.groupCode);
      grp.accounts.forEach(walk);
    }
  }

  return { categoryCodes, groupCodes, parentAccountIds };
}

export function buildChartOfAccountsCsv(
  accountHeads: AccountHead[],
  options: {
    orgName: string;
    scopeLabel: string;
    getBalance: (head: AccountHead) => number;
    getVoucherCount: (head: AccountHead) => number;
  }
): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const byId = new Map(accountHeads.map((a) => [a.id, a]));
  const header = [
    'Sr#',
    'Ledger Code',
    'Short ID',
    'Account Title',
    'Category',
    'Main Code',
    'Group Code',
    'Group Name',
    'Parent Account Code',
    'Parent Account Name',
    'Sub-Type',
    `Balance (PKR) [${options.scopeLabel}]`,
    'Vouchers',
    'Description',
  ].join(',');

  const sorted = [...accountHeads].sort((a, b) =>
    String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true })
  );

  const rows = sorted.map((acc, idx) => {
    const parent =
      (acc.parentAccountId && byId.get(acc.parentAccountId)) ||
      accountHeads.find((x) => acc.parentAccountCode && x.code === acc.parentAccountCode);
    const bal = options.getBalance(acc);
    const vouchers = options.getVoucherCount(acc);
    return [
      idx + 1,
      esc(acc.code),
      esc(acc.accountId || acc.code),
      esc(acc.name),
      esc(acc.category),
      esc(resolveAccountMainCode(acc)),
      esc(resolveAccountGroupCode(acc)),
      esc(resolveAccountGroupName(acc)),
      esc(parent?.code || acc.parentAccountCode || ''),
      esc(parent?.name || ''),
      esc(acc.accountType || acc.type),
      esc(formatAccountingNumber(bal)),
      vouchers,
      esc(acc.description || ''),
    ].join(',');
  });

  return [
    `${esc(options.orgName)} — Chart of Accounts (${esc(options.scopeLabel)})`,
    `Exported: ${new Date().toISOString().slice(0, 10)}`,
    '',
    header,
    ...rows,
  ].join('\n');
}
