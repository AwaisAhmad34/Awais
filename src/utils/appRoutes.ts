// ============================================================================
// DEDICATED MODULE URL ROUTING & HIDDEN OWNER/CLIENT SETUP ROUTE REGISTRY
// ============================================================================

export const OWNER_SETUP_PATHS = [
  '/owner-setup',
  '/owner-client-setup',
  '/setup/owner',
  '/setup/owner-client',
] as const;

export const MODULE_TAB_TO_PATH: Record<string, string> = {
  dashboard: '/dashboard',
  transaction: '/voucher-entry',
  voucher_bpv: '/voucher-entry/bpv',
  voucher_brv: '/voucher-entry/brv',
  voucher_cpv: '/voucher-entry/cpv',
  voucher_crv: '/voucher-entry/crv',
  voucher_jv: '/voucher-entry/jv',
  recurringvouchers: '/recurring-vouchers',
  pettycash: '/petty-cash',
  alltransactions: '/voucher-audit',
  cashreconciliation: '/cash-reconciliation',
  gl_single: '/general-ledger/single-account',
  gl_all: '/general-ledger/all-accounts',
  reports: '/reports',
  signatures: '/signatures',
  accounts: '/chart-of-accounts',
  reconciliation: '/bank-reconciliation',
  openingbalance: '/opening-balances',
  periods: '/accounting-periods',
  depreciation: '/asset-depreciation',
  campuses: '/campuses',
  multischool_admin: '/multi-school-admin',
  activity: '/audit-trail',
  docs: '/manual',
  erp_overview: '/erp',
  erp_fees: '/erp/fees',
  erp_payroll: '/erp/payroll',
  erp_procurement: '/erp/procurement',
  erp_inventory: '/erp/inventory',
  erp_budgeting: '/erp/budgeting',
};

export const PATH_TO_MODULE_TAB: Record<string, string> = Object.fromEntries(
  Object.entries(MODULE_TAB_TO_PATH).map(([tab, path]) => [path, tab])
);

export function normalizePathname(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0].split('#')[0].trim().toLowerCase();
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

export function isOwnerSetupLocation(loc?: {
  pathname?: string;
  hash?: string;
  search?: string;
}): boolean {
  const target =
    loc ||
    (typeof window !== 'undefined'
      ? {
          pathname: window.location.pathname,
          hash: window.location.hash,
          search: window.location.search,
        }
      : { pathname: '/', hash: '', search: '' });

  const path = normalizePathname(target.pathname || '/');
  if ((OWNER_SETUP_PATHS as readonly string[]).includes(path)) {
    return true;
  }

  const hashPath = normalizePathname((target.hash || '').replace(/^#/, ''));
  if ((OWNER_SETUP_PATHS as readonly string[]).includes(hashPath)) {
    return true;
  }

  if (target.search) {
    try {
      const params = new URLSearchParams(target.search);
      const setupParam = (params.get('setup') || params.get('route') || '').toLowerCase();
      if (
        setupParam === 'owner' ||
        setupParam === 'owner-setup' ||
        setupParam === 'owner-client' ||
        setupParam === 'owner-client-setup'
      ) {
        return true;
      }
    } catch {
      // Ignore invalid search params
    }
  }

  return false;
}

export function getPathForModuleTab(tabId: string): string {
  return MODULE_TAB_TO_PATH[tabId] || `/${String(tabId || 'dashboard').replace(/_/g, '-')}`;
}

export function resolveModuleTabFromPath(rawPath?: string): string | null {
  const path = normalizePathname(
    rawPath ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
  );
  if (PATH_TO_MODULE_TAB[path]) {
    return PATH_TO_MODULE_TAB[path];
  }
  return null;
}

export function pushBrowserPath(nextPath: string, replace = false): void {
  if (typeof window === 'undefined' || !window.history) return;
  const normalizedTarget = normalizePathname(nextPath);
  const current = normalizePathname(window.location.pathname);
  if (current === normalizedTarget) return;
  try {
    if (replace) {
      window.history.replaceState({ path: normalizedTarget }, '', normalizedTarget);
    } else {
      window.history.pushState({ path: normalizedTarget }, '', normalizedTarget);
    }
  } catch {
    // Ignore history API restrictions
  }
}

export function installWindowRouteBridge(): void {
  if (typeof window === 'undefined') return;
  (window as any).__APLUS_ROUTES__ = {
    getPathForModuleTab,
    resolveModuleTabFromPath,
    syncModuleUrl: (tabId: string, replace = false) => {
      if (isOwnerSetupLocation()) return;
      pushBrowserPath(getPathForModuleTab(tabId), replace);
    },
    pushBrowserPath,
    isOwnerSetupLocation,
  };
}
