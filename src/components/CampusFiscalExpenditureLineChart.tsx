import React, { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  RotateCcw,
  Save,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Campus,
  PettyCashTransaction,
  Transaction,
  useAccounting,
} from '../core/aplusEngine';
import { resolveEffectiveCampusScope } from '../utils/campusBinding';
import { kpiTiltHandlers } from '../utils/kpiCardTilt';
import {
  CAMPUS_MONTHLY_BUDGET_STORAGE_KEY,
  CampusSeriesMeta,
  DEFAULT_CAMPUS_MONTHLY_BUDGETS,
  FiscalCalendarMode,
  FiscalExpenditureMonthPoint,
  TrendMetricMode,
  buildCampusFiscalExpenditureTrendSeries,
  buildFiscalExpenditureTrendCsv,
  listAvailableFiscalYearStarts,
  pickDefaultFiscalYearStart,
  readStoredCampusBudgetLimits,
  resolveCampusMonthlyBudget,
} from '../utils/campusFiscalExpenditureTrends';

export interface CampusFiscalExpenditureLineChartProps {
  campuses?: Campus[];
  transactions?: Transaction[];
  pettyCashTransactions?: PettyCashTransaction[];
  onNavigate?: (tab: string) => void;
  onCampusSelect?: (campusId: string) => void;
  defaultCollapsed?: boolean;
  className?: string;
}

const SWATCH_BG_CLASSES = [
  'bg-indigo-600 dark:bg-indigo-400',
  'bg-emerald-600 dark:bg-emerald-400',
  'bg-amber-600 dark:bg-amber-400',
  'bg-rose-600 dark:bg-rose-400',
  'bg-cyan-600 dark:bg-cyan-400',
  'bg-violet-600 dark:bg-violet-400',
  'bg-teal-600 dark:bg-teal-400',
  'bg-orange-600 dark:bg-orange-400',
];

function formatPkr(amount: number): string {
  return `PKR ${Math.round(amount || 0).toLocaleString('en-PK')}`;
}

function formatCompactPkr(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const num = value / 1_000_000;
    return `Rs.${Number.isInteger(num) ? num : num.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const num = value / 1_000;
    return `Rs.${Math.abs(num) >= 10 || Number.isInteger(num) ? Math.round(num) : num.toFixed(1)}k`;
  }
  return `Rs.${Math.round(value)}`;
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FiscalExpenditureMonthPoint }>;
  visibleSeries: CampusSeriesMeta[];
  seriesColorIndex: Map<string, number>;
  metricMode: TrendMetricMode;
}

const CampusTrendTooltip: React.FC<TrendTooltipProps> = ({
  active,
  payload,
  visibleSeries,
  seriesColorIndex,
  metricMode,
}) => {
  if (!active || !payload || !payload.length || !payload[0]?.payload) {
    return null;
  }

  const point = payload[0].payload;

  const rankedCampuses = [...visibleSeries].sort((a, b) => {
    const aKey =
      metricMode === 'spend'
        ? `spend_${a.campusId}`
        : metricMode === 'cumulative_burn'
        ? `cumBurn_${a.campusId}`
        : `util_${a.campusId}`;
    const bKey =
      metricMode === 'spend'
        ? `spend_${b.campusId}`
        : metricMode === 'cumulative_burn'
        ? `cumBurn_${b.campusId}`
        : `util_${b.campusId}`;
    return Number(point[bKey] || 0) - Number(point[aKey] || 0);
  });

  return (
    <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 min-w-[265px]">
      <div className="flex items-center justify-between gap-4 pb-1.5 mb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <span className="font-bold text-slate-900 dark:text-white">{point.fullMonthLabel}</span>
          <span className="ml-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            ({point.quarter})
          </span>
        </div>
        <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          Net {formatCompactPkr(point.totalNetworkSpend)}
        </span>
      </div>

      <div className="space-y-1.5">
        {rankedCampuses.map((campus) => {
          const spend = Number(point[`spend_${campus.campusId}`] || 0);
          const util = Number(point[`util_${campus.campusId}`] || 0);
          const cumSpend = Number(point[`cumSpend_${campus.campusId}`] || 0);
          const cumBurn = Number(point[`cumBurn_${campus.campusId}`] || 0);
          const idx = seriesColorIndex.get(campus.campusId) ?? 0;
          const swatchClass = SWATCH_BG_CLASSES[idx % SWATCH_BG_CLASSES.length];

          const isOver = metricMode === 'cumulative_burn' ? cumBurn > 100 : util > 100;
          const isWarn =
            metricMode === 'cumulative_burn'
              ? cumBurn >= 85 && cumBurn <= 100
              : util >= 85 && util <= 100;

          return (
            <div key={campus.campusId} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${swatchClass}`} />
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[130px]">
                  {campus.shortName || campus.campusCode}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                {metricMode === 'cumulative_burn' ? (
                  <>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      YTD {formatCompactPkr(cumSpend)}
                    </span>
                    <span
                      className={`font-bold ${
                        isOver
                          ? 'text-rose-600 dark:text-rose-400'
                          : isWarn
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {cumBurn}%
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-slate-900 dark:text-white font-semibold">
                      {formatCompactPkr(spend)}
                    </span>
                    <span
                      className={`text-[11px] font-bold ${
                        isOver
                          ? 'text-rose-600 dark:text-rose-400'
                          : isWarn
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {util}%
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {metricMode === 'cumulative_burn' && (
          <div className="pt-1 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Linear Fiscal Pace Benchmark</span>
            <span className="font-mono tabular-nums font-semibold">{point.pacedBurnPct}%</span>
          </div>
        )}
      </div>
    </div>
  );
};

export const CampusFiscalExpenditureLineChart: React.FC<
  CampusFiscalExpenditureLineChartProps
> = ({
  campuses: propCampuses,
  transactions: propTransactions,
  pettyCashTransactions: propPettyCash,
  onNavigate,
  onCampusSelect,
  defaultCollapsed = false,
  className = '',
}) => {
  const accounting = useAccounting() as any;
  const allCampuses: Campus[] = propCampuses || accounting.campuses || [];
  const allTransactions: Transaction[] = propTransactions || accounting.transactions || [];
  const allPettyCash: PettyCashTransaction[] =
    propPettyCash || accounting.pettyCashTransactions || [];
  const currentUser = accounting.currentUser;
  const isSuperAdmin = Boolean(accounting.isSuperAdmin);
  const currentCampusId = accounting.currentCampusId || 'all';
  const activePeriod = accounting.activePeriod || null;

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses: allCampuses,
        currentUser,
        isSuperAdmin,
        currentCampusId,
      }),
    [allCampuses, currentUser, isSuperAdmin, currentCampusId]
  );

  // Authorized campuses available for comparative multi-campus analysis
  const comparativeCampuses = useMemo(() => {
    if (propCampuses) {
      if (currentUser && !campusScope.isSuperAdmin) {
        return propCampuses.filter((c) => campusScope.allowedCampusIds.has(c.id));
      }
      return propCampuses;
    }
    return campusScope.authorizedCampuses;
  }, [propCampuses, currentUser, campusScope]);

  const allowedIdSet = useMemo(
    () => new Set(comparativeCampuses.map((c) => c.id)),
    [comparativeCampuses]
  );

  const scopedTransactions = useMemo(
    () =>
      (allTransactions || []).filter(
        (tx) => Boolean(tx?.campusId) && allowedIdSet.has(String(tx.campusId))
      ),
    [allTransactions, allowedIdSet]
  );

  const scopedPettyCash = useMemo(
    () =>
      (allPettyCash || []).filter(
        (pt) => Boolean(pt?.campusId) && allowedIdSet.has(String(pt.campusId))
      ),
    [allPettyCash, allowedIdSet]
  );

  const [calendarMode, setCalendarMode] = useState<FiscalCalendarMode>('jul_jun');
  const [metricMode, setMetricMode] = useState<TrendMetricMode>('utilization');
  const [includePettyCash, setIncludePettyCash] = useState<boolean>(true);
  const [hiddenCampusIds, setHiddenCampusIds] = useState<Set<string>>(() => new Set());
  const [isCollapsed, setIsCollapsed] = useState<boolean>(defaultCollapsed);

  const [budgetLimits, setBudgetLimits] = useState<Record<string, number>>(() =>
    readStoredCampusBudgetLimits()
  );
  const [isEditingBudgets, setIsEditingBudgets] = useState<boolean>(false);
  const [draftBudgets, setDraftBudgets] = useState<Record<string, number>>({});

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const el = document.documentElement;
    const syncTheme = () => setIsDark(el.classList.contains('dark'));
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncBudgets = () => setBudgetLimits(readStoredCampusBudgetLimits());
    window.addEventListener('aplus-campus-budgets-updated', syncBudgets);
    window.addEventListener('storage', syncBudgets);
    return () => {
      window.removeEventListener('aplus-campus-budgets-updated', syncBudgets);
      window.removeEventListener('storage', syncBudgets);
    };
  }, []);

  const fiscalYearOptions = useMemo(
    () =>
      listAvailableFiscalYearStarts({
        transactions: scopedTransactions,
        pettyCashTransactions: includePettyCash ? scopedPettyCash : [],
        activePeriod,
        calendarMode,
      }),
    [scopedTransactions, scopedPettyCash, includePettyCash, activePeriod, calendarMode]
  );

  const [selectedStartYear, setSelectedStartYear] = useState<number>(() =>
    pickDefaultFiscalYearStart(fiscalYearOptions)
  );

  useEffect(() => {
    const exists = fiscalYearOptions.some((o) => o.startYear === selectedStartYear);
    if (!exists) {
      setSelectedStartYear(pickDefaultFiscalYearStart(fiscalYearOptions));
    }
  }, [fiscalYearOptions, selectedStartYear]);

  const trend = useMemo(
    () =>
      buildCampusFiscalExpenditureTrendSeries({
        campuses: comparativeCampuses,
        transactions: scopedTransactions,
        pettyCashTransactions: scopedPettyCash,
        budgetLimits,
        startYear: selectedStartYear,
        calendarMode,
        includePettyCash,
      }),
    [
      comparativeCampuses,
      scopedTransactions,
      scopedPettyCash,
      budgetLimits,
      selectedStartYear,
      calendarMode,
      includePettyCash,
    ]
  );

  // Clean up hidden campus IDs that are no longer in the current tenant list
  useEffect(() => {
    setHiddenCampusIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(trend.campusSeries.map((c) => c.campusId));
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [trend.campusSeries]);

  const seriesColorIndex = useMemo(() => {
    const map = new Map<string, number>();
    trend.campusSeries.forEach((c, idx) => map.set(c.campusId, idx));
    return map;
  }, [trend.campusSeries]);

  const visibleSeries = useMemo(
    () => trend.campusSeries.filter((c) => !hiddenCampusIds.has(c.campusId)),
    [trend.campusSeries, hiddenCampusIds]
  );

  const toggleCampusLine = (campusId: string) => {
    setHiddenCampusIds((prev) => {
      const isHidden = prev.has(campusId);
      // Keep at least one campus visible so chart never blanks unexpectedly
      if (!isHidden && visibleSeries.length <= 1) {
        return prev;
      }
      const next = new Set(prev);
      if (isHidden) {
        next.delete(campusId);
      } else {
        next.add(campusId);
      }
      return next;
    });
  };

  const handleSaveBudgets = () => {
    const updated = { ...budgetLimits, ...draftBudgets };
    setBudgetLimits(updated);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CAMPUS_MONTHLY_BUDGET_STORAGE_KEY, JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('aplus-campus-budgets-updated'));
      }
    } catch {
      // ignore storage failure
    }
    setIsEditingBudgets(false);
  };

  const handleExportCsv = () => {
    const csv = buildFiscalExpenditureTrendCsv(trend);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `APLUS_Campus_Fiscal_Expenditure_Trends_${trend.fiscalYearShortLabel.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const alternateActiveFy = useMemo(
    () => fiscalYearOptions.find((o) => o.hasActivity && o.startYear !== selectedStartYear) || null,
    [fiscalYearOptions, selectedStartYear]
  );

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const paceLineColor = isDark ? '#64748b' : '#94a3b8';

  const singleVisibleCampusMonthlyBudget =
    visibleSeries.length === 1 ? visibleSeries[0].monthlyBudget : null;

  return (
    <section
      data-testid="campus-fiscal-expenditure-line-chart"
      aria-label="Comparative monthly expenditure and budget utilization trends across campuses"
      className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-colors ${className}`}
    >
      {/* Header Toolbar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Multi-Campus Monthly Expenditure &amp; Budget Utilization Trends
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {trend.fiscalYearLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {trend.campusSeries.length}{' '}
              {trend.campusSeries.length === 1 ? 'campus' : 'campuses'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {trend.activeMonthsCount}/12 active months
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {trend.totalTransactionsCount} vouchers
            </span>
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Metric Mode Switcher */}
          <div
            role="group"
            aria-label="Select trend metric view"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              data-testid="trend-mode-utilization"
              onClick={() => setMetricMode('utilization')}
              aria-pressed={metricMode === 'utilization'}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                metricMode === 'utilization'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Utilization (%)
            </button>
            <button
              type="button"
              data-testid="trend-mode-spend"
              onClick={() => setMetricMode('spend')}
              aria-pressed={metricMode === 'spend'}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                metricMode === 'spend'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Monthly Spend (PKR)
            </button>
            <button
              type="button"
              data-testid="trend-mode-cumulative"
              onClick={() => setMetricMode('cumulative_burn')}
              aria-pressed={metricMode === 'cumulative_burn'}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                metricMode === 'cumulative_burn'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              YTD Pace (%)
            </button>
          </div>

          {/* Fiscal Year Selector */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <select
              aria-label="Select fiscal year"
              data-testid="trend-fy-select"
              value={selectedStartYear}
              onChange={(e) => setSelectedStartYear(Number(e.target.value))}
              className="bg-transparent font-semibold text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
            >
              {fiscalYearOptions.map((opt) => (
                <option
                  key={opt.startYear}
                  value={opt.startYear}
                  className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  {opt.shortLabel}
                  {opt.hasActivity ? ' • Active' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Calendar Cycle Toggle */}
          <button
            type="button"
            data-testid="trend-calendar-toggle"
            onClick={() =>
              setCalendarMode((prev) => (prev === 'jul_jun' ? 'jan_dec' : 'jul_jun'))
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            title="Switch between Jul–Jun Fiscal Year and Jan–Dec Calendar Year"
          >
            {calendarMode === 'jul_jun' ? 'Jul–Jun FY' : 'Jan–Dec CY'}
          </button>

          {/* Monthly Caps Modal Trigger */}
          {comparativeCampuses.length > 0 && (
            <button
              type="button"
              data-testid="trend-edit-caps-btn"
              onClick={() => {
                setDraftBudgets({ ...budgetLimits });
                setIsEditingBudgets(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Budget Caps</span>
            </button>
          )}

          <button
            type="button"
            data-testid="trend-export-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            data-testid="trend-collapse-btn"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Hairline-Divided Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
        <div className="px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {trend.fiscalYearShortLabel} Total Spend
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {trend.networkAnnualUtilizationPct}% of {formatCompactPkr(trend.totalAnnualBudget)} cap
            </div>
          </div>
          <div
            data-testid="trend-summary-total-spend"
            className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white"
          >
            {formatPkr(trend.totalFySpend)}
          </div>
        </div>

        <div className="px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Peak Monthly Burn Rate
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[210px]">
              {trend.peakCampusMonth
                ? `${trend.peakCampusMonth.campusCode} · ${trend.peakCampusMonth.monthLabel}`
                : 'No monthly expenditure yet'}
            </div>
          </div>
          <div
            data-testid="trend-summary-peak-util"
            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
              (trend.peakCampusMonth?.utilizationPct || 0) > 100
                ? 'text-rose-600 dark:text-rose-400'
                : (trend.peakCampusMonth?.utilizationPct || 0) >= 85
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {trend.peakCampusMonth ? `${trend.peakCampusMonth.utilizationPct}%` : '0%'}
          </div>
        </div>

        <div className="px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Monthly Threshold Exceptions
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {trend.nearLimitCampusMonths} near-limit (85–100%)
            </div>
          </div>
          <div
            data-testid="trend-summary-over-months"
            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
              trend.overBudgetCampusMonths > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {trend.overBudgetCampusMonths > 0
              ? `${trend.overBudgetCampusMonths} Over Cap`
              : 'All Within Cap'}
          </div>
        </div>
      </div>

      {/* Main Chart Body */}
      {!isCollapsed && (
        <div className="p-5 space-y-4">
          {trend.campusSeries.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                No campuses available in your current workspace scope
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Configure school campuses and record payment or expense vouchers to track comparative monthly budget utilization trends.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('campuses')}
                  className="mt-3 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Open Campus Directory
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Interactive Campus Series Filter Legend + Petty Cash Switch */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="group"
                  aria-label="Toggle campus trend lines"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {trend.campusSeries.map((campus, idx) => {
                    const isVisible = !hiddenCampusIds.has(campus.campusId);
                    const swatchClass = SWATCH_BG_CLASSES[idx % SWATCH_BG_CLASSES.length];
                    const isScopedHighlight =
                      currentCampusId !== 'all' && currentCampusId === campus.campusId;

                    return (
                      <button
                        key={campus.campusId}
                        type="button"
                        data-testid={`trend-campus-toggle-${campus.campusId}`}
                        aria-pressed={isVisible}
                        onClick={() => toggleCampusLine(campus.campusId)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isVisible
                            ? isScopedHighlight
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-100'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                            : 'bg-slate-100/70 dark:bg-slate-900 border-slate-200/70 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            isVisible ? swatchClass : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        />
                        <span>{campus.shortName || campus.campusCode}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {campus.annualUtilizationPct}%
                        </span>
                      </button>
                    );
                  })}

                  {hiddenCampusIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setHiddenCampusIds(new Set())}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Show All</span>
                    </button>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="trend-include-petty-cash"
                    checked={includePettyCash}
                    onChange={(e) => setIncludePettyCash(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                  />
                  <span>Include Petty Cash Disbursements</span>
                </label>
              </div>

              {trend.totalTransactionsCount === 0 && (
                <div
                  data-testid="trend-empty-fy-notice"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"
                >
                  <span>
                    No expense vouchers or petty cash disbursements recorded in {trend.fiscalYearShortLabel}.
                  </span>
                  {alternateActiveFy && (
                    <button
                      type="button"
                      onClick={() => setSelectedStartYear(alternateActiveFy.startYear)}
                      className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Switch to {alternateActiveFy.shortLabel} (has activity)
                    </button>
                  )}
                </div>
              )}

              {/* Recharts Multi-Campus Comparative Line Chart */}
              <div className="h-72 sm:h-80 w-full" data-testid="trend-line-chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={trend.points}
                    margin={{ top: 14, right: 18, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                    <XAxis
                      dataKey="monthLabel"
                      tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 500 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(val: number) =>
                        metricMode === 'spend' ? formatCompactPkr(val) : `${val}%`
                      }
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={64}
                      domain={
                        metricMode === 'spend'
                          ? [0, 'auto']
                          : [0, (dataMax: number) => Math.max(110, Math.ceil(dataMax / 10) * 10)]
                      }
                    />

                    {(metricMode === 'utilization' || metricMode === 'cumulative_burn') && (
                      <ReferenceLine
                        y={100}
                        stroke={isDark ? '#fb7185' : '#e11d48'}
                        strokeDasharray="4 4"
                        label={{
                          value:
                            metricMode === 'cumulative_burn'
                              ? '100% Annual Budget'
                              : '100% Monthly Cap',
                          fill: isDark ? '#fb7185' : '#e11d48',
                          fontSize: 10,
                          fontWeight: 600,
                          position: 'insideTopRight',
                        }}
                      />
                    )}

                    {metricMode === 'utilization' && (
                      <ReferenceLine
                        y={85}
                        stroke={isDark ? '#fbbf24' : '#d97706'}
                        strokeDasharray="3 3"
                        label={{
                          value: '85% Watch',
                          fill: isDark ? '#fbbf24' : '#d97706',
                          fontSize: 10,
                          position: 'insideTopRight',
                        }}
                      />
                    )}

                    {metricMode === 'spend' && singleVisibleCampusMonthlyBudget !== null && (
                      <ReferenceLine
                        y={singleVisibleCampusMonthlyBudget}
                        stroke={isDark ? '#fb7185' : '#e11d48'}
                        strokeDasharray="4 4"
                        label={{
                          value: `Monthly Cap (${formatCompactPkr(singleVisibleCampusMonthlyBudget)})`,
                          fill: isDark ? '#fb7185' : '#e11d48',
                          fontSize: 10,
                          fontWeight: 600,
                          position: 'insideTopRight',
                        }}
                      />
                    )}

                    <Tooltip
                      content={
                        <CampusTrendTooltip
                          visibleSeries={visibleSeries}
                          seriesColorIndex={seriesColorIndex}
                          metricMode={metricMode}
                        />
                      }
                    />

                    {metricMode === 'cumulative_burn' && (
                      <Line
                        type="linear"
                        dataKey="pacedBurnPct"
                        name="Linear FY Pace"
                        stroke={paceLineColor}
                        strokeWidth={1.5}
                        strokeDasharray="5 5"
                        dot={false}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={400}
                      />
                    )}

                    {visibleSeries.map((campus) => {
                      const strokeColor = isDark ? campus.color.dark : campus.color.light;
                      const dataKey =
                        metricMode === 'spend'
                          ? `spend_${campus.campusId}`
                          : metricMode === 'cumulative_burn'
                          ? `cumBurn_${campus.campusId}`
                          : `util_${campus.campusId}`;

                      return (
                        <Line
                          key={campus.campusId}
                          type="monotone"
                          dataKey={dataKey}
                          name={campus.shortName || campus.campusCode}
                          stroke={strokeColor}
                          strokeWidth={2.25}
                          dot={{ r: 3, strokeWidth: 1.5, fill: isDark ? '#0f172a' : '#ffffff' }}
                          activeDot={{
                            r: 5,
                            strokeWidth: 0,
                            fill: strokeColor,
                            onClick: onCampusSelect
                              ? () => onCampusSelect(campus.campusId)
                              : undefined,
                          }}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={450}
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Per-Campus Fiscal Utilization Micro Summary */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {visibleSeries.map((campus) => {
                  const idx = seriesColorIndex.get(campus.campusId) ?? 0;
                  const swatchClass = SWATCH_BG_CLASSES[idx % SWATCH_BG_CLASSES.length];
                  return (
                    <div
                      key={campus.campusId}
                      {...kpiTiltHandlers}
                      className="campus-kpi-card px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`w-2 h-2 rounded-full shrink-0 ${swatchClass}`}
                          />
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {campus.campusName}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          Peak {campus.peakMonthLabel}: {campus.peakUtilizationPct}%
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatCompactPkr(campus.ytdSpend)}
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${
                            campus.overBudgetMonthsCount > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {campus.annualUtilizationPct}% FY
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Modal: Configure Monthly Campus Budget Thresholds */}
      {isEditingBudgets && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Monthly Campus Budget Thresholds
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingBudgets(false)}
                aria-label="Close budget threshold settings"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              Set approved monthly expense limits (PKR) per campus. Utilization percentages across all fiscal months recalculate immediately.
            </p>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {comparativeCampuses.map((campus) => {
                const value =
                  draftBudgets[campus.id] !== undefined
                    ? draftBudgets[campus.id]
                    : resolveCampusMonthlyBudget(campus, budgetLimits);

                return (
                  <div
                    key={campus.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {campus.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {campus.code} · Annual: {formatCompactPkr(value * 12)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">PKR</span>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        value={value}
                        onChange={(e) => {
                          const next = Math.max(0, Number(e.target.value) || 0);
                          setDraftBudgets((prev) => ({ ...prev, [campus.id]: next }));
                        }}
                        className="w-32 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDraftBudgets({ ...DEFAULT_CAMPUS_MONTHLY_BUDGETS })}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Reset Defaults
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingBudgets(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveBudgets}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Limits</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default CampusFiscalExpenditureLineChart;
