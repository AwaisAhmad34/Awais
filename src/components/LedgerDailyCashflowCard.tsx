import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AreaChart as AreaChartIcon,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Filter,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  AccountHeadLike,
  DailyCashflowPoint,
  LedgerTransactionLike,
  buildDailyCashflowSeries,
} from '../utils/ledgerDailyCashflow';

export interface LedgerDailyCashflowCardProps {
  transactions: LedgerTransactionLike[];
  accountHeads?: AccountHeadLike[];
  startDate?: string;
  endDate?: string;
  periodLabel?: string;
  campusLabel?: string;
  onFilterToDay?: (isoDate: string) => void;
  onResetDateRange?: () => void;
}

type ChartMode = 'bar' | 'area';

function formatPkr(amount: number): string {
  return `PKR ${Math.round(amount || 0).toLocaleString('en-PK')}`;
}

function formatSignedPkr(amount: number): string {
  const rounded = Math.round(amount || 0);
  const absFormatted = Math.abs(rounded).toLocaleString('en-PK');
  if (rounded > 0) return `+PKR ${absFormatted}`;
  if (rounded < 0) return `-PKR ${absFormatted}`;
  return 'PKR 0';
}

function formatAxisCompact(value: number): string {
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

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: DailyCashflowPoint }>;
}

const CashflowTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || !payload.length || !payload[0]?.payload) {
    return null;
  }

  const point = payload[0].payload;

  return (
    <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 min-w-[230px]">
      <div className="flex items-center justify-between gap-4 pb-1.5 mb-1.5 border-b border-slate-200 dark:border-slate-800">
        <span className="font-bold text-slate-900 dark:text-white">{point.fullDateLabel}</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
          {point.voucherCount} {point.voucherCount === 1 ? 'voucher' : 'vouchers'}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 dark:text-slate-300 font-medium">Cash Inflow</span>
          <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
            {formatPkr(point.inflow)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 dark:text-slate-300 font-medium">Cash Outflow</span>
          <span className="font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400">
            {formatPkr(point.outflow)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Daily Net Flow</span>
          <span
            className={`font-mono tabular-nums font-bold ${
              point.net >= 0
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-rose-700 dark:text-rose-300'
            }`}
          >
            {formatSignedPkr(point.net)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const LedgerDailyCashflowCard: React.FC<LedgerDailyCashflowCardProps> = ({
  transactions = [],
  accountHeads = [],
  startDate = '',
  endDate = '',
  periodLabel = 'All Recorded Periods',
  campusLabel,
  onFilterToDay,
  onResetDateRange,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('bar');
  const [showInflow, setShowInflow] = useState(true);
  const [showOutflow, setShowOutflow] = useState(true);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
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

  const summary = useMemo(
    () =>
      buildDailyCashflowSeries({
        transactions,
        accountHeads,
        startDate,
        endDate,
        excludeRejected: true,
      }),
    [transactions, accountHeads, startDate, endDate]
  );

  useEffect(() => {
    if (focusedDate && !summary.points.some((p) => p.date === focusedDate)) {
      setFocusedDate(null);
    }
  }, [focusedDate, summary.points]);

  const focusedPoint = useMemo(
    () => (focusedDate ? summary.points.find((p) => p.date === focusedDate) || null : null),
    [focusedDate, summary.points]
  );

  const hasDateBound = Boolean(startDate || endDate);
  const isSingleDayBound = Boolean(startDate && endDate && startDate === endDate);

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const cursorColor = isDark ? 'rgba(129, 140, 248, 0.14)' : 'rgba(99, 102, 241, 0.08)';
  const refLineColor = isDark ? '#334155' : '#cbd5e1';

  const inflowColor = isDark ? '#34d399' : '#059669';
  const outflowColor = isDark ? '#fb7185' : '#e11d48';

  const handleToggleSeries = (series: 'inflow' | 'outflow') => {
    if (series === 'inflow') {
      if (showInflow && !showOutflow) return;
      setShowInflow((prev) => !prev);
    } else {
      if (showOutflow && !showInflow) return;
      setShowOutflow((prev) => !prev);
    }
  };

  const handleChartClick = (state: any) => {
    const clickedPoint: DailyCashflowPoint | undefined = state?.activePayload?.[0]?.payload;
    if (!clickedPoint?.date) return;
    setFocusedDate((prev) => (prev === clickedPoint.date ? null : clickedPoint.date));
  };

  return (
    <section
      data-testid="ledger-daily-cashflow-card"
      aria-label="Daily cash inflows versus outflows summary"
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-colors"
    >
      {/* Header Row */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
            Daily Cash Inflows vs. Outflows
          </h3>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">{periodLabel}</span>
            {campusLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{campusLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {summary.activeDays} active {summary.activeDays === 1 ? 'day' : 'days'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {summary.voucherCount} cash {summary.voucherCount === 1 ? 'voucher' : 'vouchers'}
            </span>
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Series Interactive Filters */}
          <div
            role="group"
            aria-label="Toggle cash flow series"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              data-testid="cashflow-toggle-inflow"
              onClick={() => handleToggleSeries('inflow')}
              aria-pressed={showInflow}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                showInflow
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-xs ${
                  showInflow ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-slate-400'
                }`}
              />
              <span>Inflows</span>
            </button>
            <button
              type="button"
              data-testid="cashflow-toggle-outflow"
              onClick={() => handleToggleSeries('outflow')}
              aria-pressed={showOutflow}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                showOutflow
                  ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-xs ${
                  showOutflow ? 'bg-rose-600 dark:bg-rose-400' : 'bg-slate-400'
                }`}
              />
              <span>Outflows</span>
            </button>
          </div>

          {/* Chart Visualization Switch */}
          <div
            role="group"
            aria-label="Chart visualization mode"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              data-testid="cashflow-mode-bar"
              onClick={() => setChartMode('bar')}
              aria-pressed={chartMode === 'bar'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                chartMode === 'bar'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Bars</span>
            </button>
            <button
              type="button"
              data-testid="cashflow-mode-area"
              onClick={() => setChartMode('area')}
              aria-pressed={chartMode === 'area'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                chartMode === 'area'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <AreaChartIcon className="w-3.5 h-3.5" />
              <span>Trend</span>
            </button>
          </div>

          {isSingleDayBound && onResetDateRange && (
            <button
              type="button"
              onClick={onResetDateRange}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>All Dates</span>
            </button>
          )}

          <button
            type="button"
            data-testid="cashflow-collapse-btn"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Expand cashflow chart' : 'Collapse cashflow chart'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show Chart</span>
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

      {/* Period Summary Strip (Hairline Divided, Single Elevation) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
        <div className="px-4 sm:px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Period Cash Inflows
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summary.peakInflowDay
                ? `Peak ${summary.peakInflowDay.label}: ${formatAxisCompact(summary.peakInflowDay.inflow)}`
                : 'No receipts in range'}
            </div>
          </div>
          <div
            data-testid="cashflow-summary-inflow"
            className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400"
          >
            {formatPkr(summary.totalInflow)}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Period Cash Outflows
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summary.peakOutflowDay
                ? `Peak ${summary.peakOutflowDay.label}: ${formatAxisCompact(summary.peakOutflowDay.outflow)}`
                : 'No payments in range'}
            </div>
          </div>
          <div
            data-testid="cashflow-summary-outflow"
            className="text-base sm:text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400"
          >
            {formatPkr(summary.totalOutflow)}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 flex items-baseline justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Net Daily Variance
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summary.netCashflow >= 0 ? 'Net cash inflow surplus' : 'Net cash outflow deficit'}
            </div>
          </div>
          <div
            data-testid="cashflow-summary-net"
            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
              summary.netCashflow >= 0
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-rose-700 dark:text-rose-300'
            }`}
          >
            {formatSignedPkr(summary.netCashflow)}
          </div>
        </div>
      </div>

      {/* Interactive Recharts Canvas */}
      {!isCollapsed && (
        <div className="p-4 sm:p-5">
          {summary.voucherCount === 0 ? (
            <div
              data-testid="cashflow-empty-state"
              className="h-52 flex flex-col items-center justify-center text-center px-4"
            >
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No cash inflows or outflows in the selected fiscal date range
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Bank and Cash receipts or payments recorded within {periodLabel} will chart automatically here.
              </p>
              {hasDateBound && onResetDateRange && (
                <button
                  type="button"
                  onClick={onResetDateRange}
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Fiscal Date Filter</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="h-56 w-full" data-testid="cashflow-chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  {chartMode === 'bar' ? (
                    <BarChart
                      data={summary.points}
                      margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                      barGap={4}
                      barCategoryGap="24%"
                      onClick={handleChartClick}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 500 }}
                        axisLine={{ stroke: gridColor }}
                        tickLine={false}
                        minTickGap={16}
                      />
                      <YAxis
                        tickFormatter={formatAxisCompact}
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={64}
                      />
                      <ReferenceLine y={0} stroke={refLineColor} />
                      <Tooltip
                        cursor={{ fill: cursorColor }}
                        content={<CashflowTooltip />}
                      />
                      {showInflow && (
                        <Bar
                          dataKey="inflow"
                          name="Cash Inflow"
                          fill={inflowColor}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                          className="cursor-pointer"
                        >
                          {summary.points.map((entry) => (
                            <Cell
                              key={`inflow-${entry.date}`}
                              fill={inflowColor}
                              fillOpacity={!focusedDate || focusedDate === entry.date ? 0.92 : 0.35}
                            />
                          ))}
                        </Bar>
                      )}
                      {showOutflow && (
                        <Bar
                          dataKey="outflow"
                          name="Cash Outflow"
                          fill={outflowColor}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                          className="cursor-pointer"
                        >
                          {summary.points.map((entry) => (
                            <Cell
                              key={`outflow-${entry.date}`}
                              fill={outflowColor}
                              fillOpacity={!focusedDate || focusedDate === entry.date ? 0.92 : 0.35}
                            />
                          ))}
                        </Bar>
                      )}
                    </BarChart>
                  ) : (
                    <AreaChart
                      data={summary.points}
                      margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                      onClick={handleChartClick}
                    >
                      <defs>
                        <linearGradient id="cashflowInflowGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={inflowColor} stopOpacity={0.32} />
                          <stop offset="95%" stopColor={inflowColor} stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="cashflowOutflowGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={outflowColor} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={outflowColor} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickColor, fontSize: 11, fontWeight: 500 }}
                        axisLine={{ stroke: gridColor }}
                        tickLine={false}
                        minTickGap={16}
                      />
                      <YAxis
                        tickFormatter={formatAxisCompact}
                        tick={{ fill: axisTickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={64}
                      />
                      <ReferenceLine y={0} stroke={refLineColor} />
                      <Tooltip content={<CashflowTooltip />} />
                      {showInflow && (
                        <Area
                          type="monotone"
                          dataKey="inflow"
                          name="Cash Inflow"
                          stroke={inflowColor}
                          strokeWidth={2}
                          fill="url(#cashflowInflowGrad)"
                          activeDot={{ r: 5, strokeWidth: 0, fill: inflowColor }}
                        />
                      )}
                      {showOutflow && (
                        <Area
                          type="monotone"
                          dataKey="outflow"
                          name="Cash Outflow"
                          stroke={outflowColor}
                          strokeWidth={2}
                          fill="url(#cashflowOutflowGrad)"
                          activeDot={{ r: 5, strokeWidth: 0, fill: outflowColor }}
                        />
                      )}
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>

              {/* Focused Day Inspection Bar or Subtle Interaction Hint */}
              <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                {focusedPoint ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {focusedPoint.fullDateLabel}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                        Inflow {formatPkr(focusedPoint.inflow)}
                      </span>
                      <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400 font-semibold">
                        Outflow {formatPkr(focusedPoint.outflow)}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          focusedPoint.net >= 0
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        Net {formatSignedPkr(focusedPoint.net)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {onFilterToDay && (
                        <button
                          type="button"
                          onClick={() => onFilterToDay(focusedPoint.date)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                        >
                          <Filter className="w-3 h-3" />
                          <span>Filter Ledger to Day</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setFocusedDate(null)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center justify-between w-full gap-2 text-slate-500 dark:text-slate-400">
                    <span>Click any day column or point to inspect daily cash totals and filter the ledger.</span>
                    <span className="font-mono tabular-nums">
                      {summary.continuousDailyAxis
                        ? `${summary.totalDaysInSeries}-day calendar axis`
                        : `${summary.activeDays} transaction days`}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
