import type { Campus, PettyCashTransaction, Transaction } from '../core/aplusEngine';
import { AccountingPeriodLike, normalizeToIsoDate } from './fiscalPeriodDateRange';

export type FiscalCalendarMode = 'jul_jun' | 'jan_dec';
export type TrendMetricMode = 'utilization' | 'spend' | 'cumulative_burn';

export const CAMPUS_MONTHLY_BUDGET_STORAGE_KEY = 'aplus_campus_monthly_budget_limits_v1';

export const DEFAULT_CAMPUS_MONTHLY_BUDGETS: Record<string, number> = {
  'campus-main': 1250000,
  'campus-khiali': 680000,
  'campus-c2': 550000,
  'campus-c3': 480000,
  'campus-apex-main': 1150000,
  'campus-apex-c2': 580000,
  'campus-apex-c3': 520000,
};

export interface CampusLineColor {
  light: string;
  dark: string;
}

export const CAMPUS_TREND_PALETTE: CampusLineColor[] = [
  { light: '#4f46e5', dark: '#818cf8' }, // Indigo
  { light: '#059669', dark: '#34d399' }, // Emerald
  { light: '#d97706', dark: '#fbbf24' }, // Amber
  { light: '#e11d48', dark: '#fb7185' }, // Rose
  { light: '#0891b2', dark: '#22d3ee' }, // Cyan
  { light: '#7c3aed', dark: '#a78bfa' }, // Violet
  { light: '#0d9488', dark: '#2dd4bf' }, // Teal
  { light: '#ea580c', dark: '#fb923c' }, // Orange
];

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface FiscalYearOption {
  startYear: number;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  hasActivity: boolean;
  isCurrent: boolean;
}

export interface CampusSeriesMeta {
  campusId: string;
  campusCode: string;
  campusName: string;
  shortName: string;
  isMainCampus: boolean;
  clientId?: string;
  monthlyBudget: number;
  annualBudget: number;
  ytdSpend: number;
  annualUtilizationPct: number;
  avgMonthlyUtilizationPct: number;
  peakMonthLabel: string;
  peakMonthSpend: number;
  peakUtilizationPct: number;
  overBudgetMonthsCount: number;
  nearLimitMonthsCount: number;
  voucherCount: number;
  color: CampusLineColor;
}

export interface FiscalExpenditureMonthPoint {
  monthIndex: number; // 0..11
  monthKey: string; // YYYY-MM
  shortMonth: string; // Jul
  monthLabel: string; // Jul 26
  fullMonthLabel: string; // Jul 2026
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  pacedBurnPct: number; // 8.3 .. 100 linear annual budget pace
  totalNetworkSpend: number;
  networkUtilizationPct: number;
  [dynamicMetricKey: string]: string | number;
}

export interface FiscalExpenditureTrendResult {
  fiscalYearLabel: string;
  fiscalYearShortLabel: string;
  calendarMode: FiscalCalendarMode;
  startYear: number;
  points: FiscalExpenditureMonthPoint[];
  campusSeries: CampusSeriesMeta[];
  totalFySpend: number;
  totalAnnualBudget: number;
  totalMonthlyBudget: number;
  networkAnnualUtilizationPct: number;
  overBudgetCampusMonths: number;
  nearLimitCampusMonths: number;
  activeMonthsCount: number;
  totalTransactionsCount: number;
  peakCampusMonth: {
    campusName: string;
    campusCode: string;
    monthLabel: string;
    utilizationPct: number;
    spend: number;
  } | null;
}

export function readStoredCampusBudgetLimits(): Record<string, number> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CAMPUS_MONTHLY_BUDGETS };
  }
  try {
    const raw = window.localStorage.getItem(CAMPUS_MONTHLY_BUDGET_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CAMPUS_MONTHLY_BUDGETS };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...DEFAULT_CAMPUS_MONTHLY_BUDGETS, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_CAMPUS_MONTHLY_BUDGETS };
}

export function resolveCampusMonthlyBudget(
  campus: Partial<Campus> & { id: string; isMainCampus?: boolean },
  budgetLimits: Record<string, number> = DEFAULT_CAMPUS_MONTHLY_BUDGETS
): number {
  const custom = Number(budgetLimits?.[campus.id]);
  if (Number.isFinite(custom) && custom > 0) return custom;
  const fallback = Number(DEFAULT_CAMPUS_MONTHLY_BUDGETS[campus.id]);
  if (Number.isFinite(fallback) && fallback > 0) return fallback;
  return campus.isMainCampus ? 1200000 : 550000;
}

export function getFiscalYearStartYearForDate(
  isoDate: string,
  calendarMode: FiscalCalendarMode = 'jul_jun'
): number | null {
  const norm = normalizeToIsoDate(isoDate);
  if (!norm) return null;
  const [yStr, mStr] = norm.split('-');
  const year = Number(yStr);
  const month1 = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month1)) return null;
  if (calendarMode === 'jan_dec') return year;
  return month1 >= 7 ? year : year - 1;
}

export function formatFiscalYearLabel(
  startYear: number,
  calendarMode: FiscalCalendarMode = 'jul_jun'
): { label: string; shortLabel: string; startDate: string; endDate: string } {
  if (calendarMode === 'jan_dec') {
    return {
      label: `Calendar Year ${startYear} (Jan–Dec)`,
      shortLabel: `CY ${startYear}`,
      startDate: `${startYear}-01-01`,
      endDate: `${startYear}-12-31`,
    };
  }
  const nextShort = String(startYear + 1).slice(-2);
  return {
    label: `FY ${startYear}–${nextShort} (Jul–Jun)`,
    shortLabel: `FY ${startYear}–${nextShort}`,
    startDate: `${startYear}-07-01`,
    endDate: `${startYear + 1}-06-30`,
  };
}

export function computeVoucherExpenditureAmount(tx: Partial<Transaction> | any): number {
  if (!tx) return 0;
  const status = String(tx.status || '');
  if (status === 'Rejected' || status === 'Cancelled') return 0;

  const vType = String(tx.voucherType || '').toUpperCase();
  const isPaymentVoucher = vType === 'CPV' || vType === 'BPV';
  const entries = Array.isArray(tx.entries) ? tx.entries : [];

  if (entries.length > 0) {
    let entrySum = 0;
    for (const e of entries) {
      if (!e) continue;
      const code = String(e.accountCode || '').trim();
      const name = String(e.accountName || '').toLowerCase();
      const isExpenseHead =
        code.startsWith('5') || name.includes('expense') || isPaymentVoucher;
      const debit = Number(e.debit) || 0;
      if (isExpenseHead && debit > 0) {
        entrySum += debit;
      }
    }
    if (entrySum > 0) return entrySum;
    if (isPaymentVoucher) {
      return Math.max(0, Number(tx.totalDebit || tx.totalCredit || 0));
    }
    return 0;
  }

  if (isPaymentVoucher) {
    return Math.max(0, Number(tx.totalDebit || tx.totalCredit || 0));
  }
  return 0;
}

export function listAvailableFiscalYearStarts(params: {
  transactions?: Partial<Transaction>[];
  pettyCashTransactions?: Partial<PettyCashTransaction>[];
  activePeriod?: Partial<AccountingPeriodLike> | null;
  calendarMode?: FiscalCalendarMode;
  referenceDate?: Date;
}): FiscalYearOption[] {
  const {
    transactions = [],
    pettyCashTransactions = [],
    activePeriod = null,
    calendarMode = 'jul_jun',
    referenceDate = new Date(),
  } = params;

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth() + 1;
  const currentStartYear =
    calendarMode === 'jan_dec' ? refYear : refMonth >= 7 ? refYear : refYear - 1;

  const activeYears = new Set<number>();
  const allYears = new Set<number>([currentStartYear]);

  if (activePeriod?.startDate) {
    const pStart = getFiscalYearStartYearForDate(activePeriod.startDate, calendarMode);
    if (pStart !== null) allYears.add(pStart);
  }

  for (const tx of transactions) {
    const exp = computeVoucherExpenditureAmount(tx);
    if (exp <= 0 || !tx?.date) continue;
    const fy = getFiscalYearStartYearForDate(tx.date, calendarMode);
    if (fy !== null) {
      allYears.add(fy);
      activeYears.add(fy);
    }
  }

  for (const pt of pettyCashTransactions) {
    if (!pt || pt.type !== 'Disbursement' || Number(pt.amount || 0) <= 0 || !pt.date) {
      continue;
    }
    const fy = getFiscalYearStartYearForDate(pt.date, calendarMode);
    if (fy !== null) {
      allYears.add(fy);
      activeYears.add(fy);
    }
  }

  return Array.from(allYears)
    .sort((a, b) => b - a)
    .map((startYear) => {
      const meta = formatFiscalYearLabel(startYear, calendarMode);
      return {
        startYear,
        ...meta,
        hasActivity: activeYears.has(startYear),
        isCurrent: startYear === currentStartYear,
      };
    });
}

export function pickDefaultFiscalYearStart(options: FiscalYearOption[]): number {
  if (!options || options.length === 0) {
    const now = new Date();
    return now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  }
  const currentActive = options.find((o) => o.isCurrent && o.hasActivity);
  if (currentActive) return currentActive.startYear;
  const latestWithActivity = options.find((o) => o.hasActivity);
  if (latestWithActivity) return latestWithActivity.startYear;
  const current = options.find((o) => o.isCurrent);
  return (current || options[0]).startYear;
}

export function buildFiscalMonthsAxis(
  startYear: number,
  calendarMode: FiscalCalendarMode = 'jul_jun'
): Array<{
  monthIndex: number;
  monthKey: string;
  shortMonth: string;
  monthLabel: string;
  fullMonthLabel: string;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
}> {
  const startMonth0 = calendarMode === 'jan_dec' ? 0 : 6; // Jan (0) or Jul (6)
  const months: Array<{
    monthIndex: number;
    monthKey: string;
    shortMonth: string;
    monthLabel: string;
    fullMonthLabel: string;
    quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  }> = [];

  for (let i = 0; i < 12; i += 1) {
    const total = startYear * 12 + startMonth0 + i;
    const y = Math.floor(total / 12);
    const m0 = total % 12;
    const monthKey = `${y}-${String(m0 + 1).padStart(2, '0')}`;
    const shortMonth = MONTH_SHORT[m0];
    const quarterNum = (Math.floor(i / 3) + 1) as 1 | 2 | 3 | 4;
    months.push({
      monthIndex: i,
      monthKey,
      shortMonth,
      monthLabel: `${shortMonth} ${String(y).slice(-2)}`,
      fullMonthLabel: `${shortMonth} ${y}`,
      quarter: `Q${quarterNum}`,
    });
  }

  return months;
}

export function buildCampusFiscalExpenditureTrendSeries(params: {
  campuses: Campus[];
  transactions?: Partial<Transaction>[];
  pettyCashTransactions?: Partial<PettyCashTransaction>[];
  budgetLimits?: Record<string, number>;
  startYear: number;
  calendarMode?: FiscalCalendarMode;
  includePettyCash?: boolean;
}): FiscalExpenditureTrendResult {
  const {
    campuses = [],
    transactions = [],
    pettyCashTransactions = [],
    budgetLimits = DEFAULT_CAMPUS_MONTHLY_BUDGETS,
    startYear,
    calendarMode = 'jul_jun',
    includePettyCash = true,
  } = params;

  const fyMeta = formatFiscalYearLabel(startYear, calendarMode);
  const monthsAxis = buildFiscalMonthsAxis(startYear, calendarMode);
  const monthKeySet = new Set(monthsAxis.map((m) => m.monthKey));

  const orderedCampuses = [...campuses].sort((a, b) => {
    const mainDiff = Number(Boolean(b.isMainCampus)) - Number(Boolean(a.isMainCampus));
    if (mainDiff !== 0) return mainDiff;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  // Aggregate expenditure[campusId][monthKey] -> { spend, count }
  const bucketMap = new Map<string, Map<string, { spend: number; count: number }>>();
  for (const c of orderedCampuses) {
    bucketMap.set(c.id, new Map());
  }

  for (const tx of transactions) {
    if (!tx?.campusId) continue;
    const campusMap = bucketMap.get(tx.campusId);
    if (!campusMap) continue;

    const normDate = normalizeToIsoDate(tx.date);
    if (!normDate) continue;
    const monthKey = normDate.slice(0, 7);
    if (!monthKeySet.has(monthKey)) continue;

    const exp = computeVoucherExpenditureAmount(tx);
    if (exp <= 0) continue;

    const prev = campusMap.get(monthKey) || { spend: 0, count: 0 };
    prev.spend += exp;
    prev.count += 1;
    campusMap.set(monthKey, prev);
  }

  if (includePettyCash) {
    for (const pt of pettyCashTransactions) {
      if (!pt?.campusId || pt.type !== 'Disbursement') continue;
      const campusMap = bucketMap.get(pt.campusId);
      if (!campusMap) continue;

      const normDate = normalizeToIsoDate(pt.date);
      if (!normDate) continue;
      const monthKey = normDate.slice(0, 7);
      if (!monthKeySet.has(monthKey)) continue;

      const amt = Number(pt.amount) || 0;
      if (amt <= 0) continue;

      const prev = campusMap.get(monthKey) || { spend: 0, count: 0 };
      prev.spend += amt;
      prev.count += 1;
      campusMap.set(monthKey, prev);
    }
  }

  const cumulativeByCampus = new Map<string, number>();
  orderedCampuses.forEach((c) => cumulativeByCampus.set(c.id, 0));

  const campusStatsTracker = new Map<
    string,
    {
      ytdSpend: number;
      monthlyBudget: number;
      annualBudget: number;
      peakMonthLabel: string;
      peakMonthSpend: number;
      peakUtilizationPct: number;
      overBudgetMonthsCount: number;
      nearLimitMonthsCount: number;
      voucherCount: number;
    }
  >();

  orderedCampuses.forEach((c) => {
    const monthlyBudget = resolveCampusMonthlyBudget(c, budgetLimits);
    campusStatsTracker.set(c.id, {
      ytdSpend: 0,
      monthlyBudget,
      annualBudget: monthlyBudget * 12,
      peakMonthLabel: monthsAxis[0]?.monthLabel || '',
      peakMonthSpend: 0,
      peakUtilizationPct: 0,
      overBudgetMonthsCount: 0,
      nearLimitMonthsCount: 0,
      voucherCount: 0,
    });
  });

  const totalMonthlyBudget = orderedCampuses.reduce(
    (s, c) => s + resolveCampusMonthlyBudget(c, budgetLimits),
    0
  );
  const totalAnnualBudget = totalMonthlyBudget * 12;

  let activeMonthsCount = 0;
  let totalTransactionsCount = 0;
  let overBudgetCampusMonths = 0;
  let nearLimitCampusMonths = 0;
  let peakCampusMonth: FiscalExpenditureTrendResult['peakCampusMonth'] = null;

  const points: FiscalExpenditureMonthPoint[] = monthsAxis.map((m, idx) => {
    const pacedBurnPct = Number((((idx + 1) / 12) * 100).toFixed(1));
    let totalNetworkSpend = 0;
    let monthHasActivity = false;

    const point: FiscalExpenditureMonthPoint = {
      monthIndex: m.monthIndex,
      monthKey: m.monthKey,
      shortMonth: m.shortMonth,
      monthLabel: m.monthLabel,
      fullMonthLabel: m.fullMonthLabel,
      quarter: m.quarter,
      pacedBurnPct,
      totalNetworkSpend: 0,
      networkUtilizationPct: 0,
    };

    orderedCampuses.forEach((campus) => {
      const tracker = campusStatsTracker.get(campus.id)!;
      const cell = bucketMap.get(campus.id)?.get(m.monthKey) || { spend: 0, count: 0 };
      const spend = Math.round(cell.spend);
      const utilPct =
        tracker.monthlyBudget > 0
          ? Number(((spend / tracker.monthlyBudget) * 100).toFixed(1))
          : 0;

      const prevCum = cumulativeByCampus.get(campus.id) || 0;
      const nextCum = prevCum + spend;
      cumulativeByCampus.set(campus.id, nextCum);

      const cumAnnualUtilPct =
        tracker.annualBudget > 0
          ? Number(((nextCum / tracker.annualBudget) * 100).toFixed(1))
          : 0;

      point[`spend_${campus.id}`] = spend;
      point[`util_${campus.id}`] = utilPct;
      point[`cumSpend_${campus.id}`] = nextCum;
      point[`cumBurn_${campus.id}`] = cumAnnualUtilPct;
      point[`count_${campus.id}`] = cell.count;

      totalNetworkSpend += spend;
      if (spend > 0 || cell.count > 0) {
        monthHasActivity = true;
      }

      tracker.ytdSpend += spend;
      tracker.voucherCount += cell.count;
      totalTransactionsCount += cell.count;

      if (utilPct > 100) {
        tracker.overBudgetMonthsCount += 1;
        overBudgetCampusMonths += 1;
      } else if (utilPct >= 85) {
        tracker.nearLimitMonthsCount += 1;
        nearLimitCampusMonths += 1;
      }

      if (
        spend > tracker.peakMonthSpend ||
        (spend === tracker.peakMonthSpend && utilPct > tracker.peakUtilizationPct)
      ) {
        tracker.peakMonthSpend = spend;
        tracker.peakUtilizationPct = utilPct;
        tracker.peakMonthLabel = m.monthLabel;
      }

      if (
        spend > 0 &&
        (!peakCampusMonth ||
          utilPct > peakCampusMonth.utilizationPct ||
          (utilPct === peakCampusMonth.utilizationPct && spend > peakCampusMonth.spend))
      ) {
        peakCampusMonth = {
          campusName: campus.name,
          campusCode: campus.code,
          monthLabel: m.fullMonthLabel,
          utilizationPct: utilPct,
          spend,
        };
      }
    });

    if (monthHasActivity) activeMonthsCount += 1;

    point.totalNetworkSpend = totalNetworkSpend;
    point.networkUtilizationPct =
      totalMonthlyBudget > 0
        ? Number(((totalNetworkSpend / totalMonthlyBudget) * 100).toFixed(1))
        : 0;

    return point;
  });

  const campusSeries: CampusSeriesMeta[] = orderedCampuses.map((c, index) => {
    const tracker = campusStatsTracker.get(c.id)!;
    const annualUtilizationPct =
      tracker.annualBudget > 0
        ? Number(((tracker.ytdSpend / tracker.annualBudget) * 100).toFixed(1))
        : 0;
    const avgMonthlyUtilizationPct =
      activeMonthsCount > 0 && tracker.monthlyBudget > 0
        ? Number(((tracker.ytdSpend / (tracker.monthlyBudget * activeMonthsCount)) * 100).toFixed(1))
        : 0;

    return {
      campusId: c.id,
      campusCode: c.code || `C${index + 1}`,
      campusName: c.name || c.code || 'Campus',
      shortName: (c as any).shortName || c.code || c.name,
      isMainCampus: Boolean(c.isMainCampus),
      clientId: c.clientId,
      monthlyBudget: tracker.monthlyBudget,
      annualBudget: tracker.annualBudget,
      ytdSpend: tracker.ytdSpend,
      annualUtilizationPct,
      avgMonthlyUtilizationPct,
      peakMonthLabel: tracker.peakMonthLabel,
      peakMonthSpend: tracker.peakMonthSpend,
      peakUtilizationPct: tracker.peakUtilizationPct,
      overBudgetMonthsCount: tracker.overBudgetMonthsCount,
      nearLimitMonthsCount: tracker.nearLimitMonthsCount,
      voucherCount: tracker.voucherCount,
      color: CAMPUS_TREND_PALETTE[index % CAMPUS_TREND_PALETTE.length],
    };
  });

  const totalFySpend = campusSeries.reduce((s, c) => s + c.ytdSpend, 0);
  const networkAnnualUtilizationPct =
    totalAnnualBudget > 0
      ? Number(((totalFySpend / totalAnnualBudget) * 100).toFixed(1))
      : 0;

  return {
    fiscalYearLabel: fyMeta.label,
    fiscalYearShortLabel: fyMeta.shortLabel,
    calendarMode,
    startYear,
    points,
    campusSeries,
    totalFySpend,
    totalAnnualBudget,
    totalMonthlyBudget,
    networkAnnualUtilizationPct,
    overBudgetCampusMonths,
    nearLimitCampusMonths,
    activeMonthsCount,
    totalTransactionsCount,
    peakCampusMonth,
  };
}

export function buildFiscalExpenditureTrendCsv(result: FiscalExpenditureTrendResult): string {
  const headers: string[] = ['Fiscal Month', 'Month Key', 'Quarter'];
  for (const campus of result.campusSeries) {
    headers.push(`${campus.campusCode} Spend (PKR)`);
    headers.push(`${campus.campusCode} Utilization (%)`);
  }
  headers.push('Network Total Spend (PKR)', 'Network Utilization (%)');

  const rows = result.points.map((pt) => {
    const row: Array<string | number> = [`"${pt.fullMonthLabel}"`, `"${pt.monthKey}"`, `"${pt.quarter}"`];
    for (const campus of result.campusSeries) {
      row.push(Number(pt[`spend_${campus.campusId}`] || 0));
      row.push(`${Number(pt[`util_${campus.campusId}`] || 0)}%`);
    }
    row.push(pt.totalNetworkSpend, `${pt.networkUtilizationPct}%`);
    return row.join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}
