import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  RotateCcw,
  ArrowLeftRight,
  Check,
  CalendarRange,
} from 'lucide-react';
import {
  AccountingPeriodLike,
  deriveFiscalQuarters,
  detectMatchingSelection,
  formatReadableDate,
  getActiveOrFallbackPeriod,
  normalizeDateBounds,
  resolveDateRangeSelection,
} from '../utils/fiscalPeriodDateRange';

export interface FiscalDateRangeChange {
  startDate: string;
  endDate: string;
  selectionId: string;
  periodId?: string;
}

export interface FiscalDateRangePickerProps {
  periods?: AccountingPeriodLike[];
  activePeriod?: AccountingPeriodLike | null;
  startDate?: string;
  endDate?: string;
  onChange: (next: FiscalDateRangeChange) => void;
  matchedCount?: number;
  totalAmount?: number;
  currencyPrefix?: string;
  compact?: boolean;
  className?: string;
}

export const FiscalDateRangePicker: React.FC<FiscalDateRangePickerProps> = ({
  periods = [],
  activePeriod = null,
  startDate = '',
  endDate = '',
  onChange,
  matchedCount,
  totalAmount,
  currencyPrefix = 'PKR',
  compact = false,
  className = '',
}) => {
  const safeStart = typeof startDate === 'string' ? startDate : '';
  const safeEnd = typeof endDate === 'string' ? endDate : '';

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const effectiveActive = useMemo(
    () => getActiveOrFallbackPeriod(periods, activePeriod),
    [periods, activePeriod]
  );

  const quarters = useMemo(
    () => deriveFiscalQuarters(effectiveActive),
    [effectiveActive]
  );

  const matched = useMemo(
    () => detectMatchingSelection(safeStart, safeEnd, periods, effectiveActive),
    [safeStart, safeEnd, periods, effectiveActive]
  );

  const boundsCheck = useMemo(
    () => normalizeDateBounds(safeStart, safeEnd),
    [safeStart, safeEnd]
  );

  const isFiltered = Boolean(safeStart || safeEnd);

  const handleSelectId = (selectionId: string) => {
    const resolved = resolveDateRangeSelection(selectionId, periods, effectiveActive);
    onChange({
      startDate: resolved.startDate,
      endDate: resolved.endDate,
      selectionId: resolved.selectionId,
      periodId: resolved.periodId,
    });
  };

  const handleSwapDates = () => {
    if (!safeStart || !safeEnd) return;
    const det = detectMatchingSelection(safeEnd, safeStart, periods, effectiveActive);
    onChange({
      startDate: safeEnd,
      endDate: safeStart,
      selectionId: det.selectionId,
      periodId: det.period?.id,
    });
  };

  const handleReset = () => {
    onChange({
      startDate: '',
      endDate: '',
      selectionId: 'all',
    });
  };

  const buttonSummaryText = useMemo(() => {
    if (!safeStart && !safeEnd) {
      return 'All Fiscal Periods';
    }
    if (matched.selectionId !== 'custom') {
      return matched.label;
    }
    if (safeStart && safeEnd) {
      return `${formatReadableDate(safeStart)} – ${formatReadableDate(safeEnd)}`;
    }
    if (safeStart) {
      return `From ${formatReadableDate(safeStart)}`;
    }
    return `Up to ${formatReadableDate(safeEnd)}`;
  }, [safeStart, safeEnd, matched]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Dropdown Selector for Fiscal Periods, Quarters & Quick Presets */}
        <div
          className={`flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border rounded-xl px-2.5 ${
            compact ? 'py-1.5' : 'py-2'
          } transition-colors ${
            isFiltered
              ? 'border-indigo-400 dark:border-indigo-600'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <select
            aria-label="Filter transactions by fiscal period"
            value={matched.selectionId}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'custom') {
                setIsOpen(true);
                return;
              }
              handleSelectId(val);
            }}
            className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[230px]"
          >
            <option value="all" className="dark:bg-slate-900">
              All Recorded Dates
            </option>

            {periods.length > 0 && (
              <optgroup label="Fiscal Periods" className="dark:bg-slate-900">
                {periods.map((p) => (
                  <option
                    key={p.id}
                    value={`period:${p.id}`}
                    className="dark:bg-slate-900"
                  >
                    {p.name} ({p.startDate} to {p.endDate})
                    {effectiveActive?.id === p.id ? ' ★ Active' : ''}
                  </option>
                ))}
              </optgroup>
            )}

            <optgroup
              label={`Fiscal Quarters (${quarters[0]?.fiscalYear || 'Active FY'})`}
              className="dark:bg-slate-900"
            >
              {quarters.map((q) => (
                <option key={q.id} value={q.id} className="dark:bg-slate-900">
                  {q.label}
                </option>
              ))}
            </optgroup>

            <optgroup label="Quick Windows" className="dark:bg-slate-900">
              <option value="today" className="dark:bg-slate-900">
                Today Only
              </option>
              <option value="last_7_days" className="dark:bg-slate-900">
                Last 7 Days
              </option>
              <option value="this_month" className="dark:bg-slate-900">
                This Month
              </option>
              <option value="last_month" className="dark:bg-slate-900">
                Last Month
              </option>
            </optgroup>

            {matched.selectionId === 'custom' && (
              <option value="custom" className="dark:bg-slate-900">
                Custom Range ({safeStart || '...'} to {safeEnd || '...'})
              </option>
            )}
          </select>
        </div>

        {/* Interactive Date-Range Popover Trigger */}
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-label="Open fiscal date range picker"
          className={`flex items-center gap-1.5 rounded-xl border px-3 ${
            compact ? 'py-1.5' : 'py-2'
          } text-xs font-semibold transition-colors cursor-pointer ${
            isOpen || isFiltered
              ? 'bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200'
              : 'bg-slate-50 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <CalendarRange className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="truncate max-w-[200px] tabular-nums">{buttonSummaryText}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {/* Inline Quick Custom Date Inputs for immediate 1-click access on desktop */}
        <div className="hidden xl:flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            From
          </span>
          <input
            type="date"
            aria-label="Ledger filter start date"
            value={safeStart}
            onChange={(e) => {
              const nextStart = e.target.value;
              const det = detectMatchingSelection(nextStart, safeEnd, periods, effectiveActive);
              onChange({
                startDate: nextStart,
                endDate: safeEnd,
                selectionId: det.selectionId,
                periodId: det.period?.id,
              });
            }}
            className="bg-transparent text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden tabular-nums cursor-pointer"
          />
          <span className="text-slate-400 text-xs">–</span>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            To
          </span>
          <input
            type="date"
            aria-label="Ledger filter end date"
            value={safeEnd}
            onChange={(e) => {
              const nextEnd = e.target.value;
              const det = detectMatchingSelection(safeStart, nextEnd, periods, effectiveActive);
              onChange({
                startDate: safeStart,
                endDate: nextEnd,
                selectionId: det.selectionId,
                periodId: det.period?.id,
              });
            }}
            className="bg-transparent text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden tabular-nums cursor-pointer"
          />
        </div>

        {/* Reset button when any date filter is active */}
        {isFiltered && (
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset fiscal date range filter"
            title="Clear date filter & show all recorded dates"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}

        {/* Inverted date bound notice (when Start > End) */}
        {boundsCheck.wasSwapped && (
          <button
            type="button"
            onClick={handleSwapDates}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-[11px] font-semibold cursor-pointer"
            title="Start date is after End date. Click to normalize date order."
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>Swap inverted dates</span>
          </button>
        )}
      </div>

      {/* Inline Fiscal Period Summary Strip when filtered or metadata provided */}
      {(isFiltered || typeof matchedCount === 'number') && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            Scope:{' '}
            <strong className="text-slate-700 dark:text-slate-200 font-semibold">
              {isFiltered
                ? `${boundsCheck.startDate || 'Beginning'} to ${boundsCheck.endDate || 'Latest'}`
                : 'All Fiscal Periods'}
            </strong>
          </span>
          {typeof matchedCount === 'number' && (
            <span>
              · <strong className="text-slate-700 dark:text-slate-200">{matchedCount}</strong>{' '}
              {matchedCount === 1 ? 'transaction' : 'transactions'}
            </span>
          )}
          {typeof totalAmount === 'number' && (
            <span>
              · Volume:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {currencyPrefix} {totalAmount.toLocaleString('en-PK')}
              </strong>
            </span>
          )}
        </div>
      )}

      {/* Popover Panel: Fiscal Years, Quarters, Quick Presets & Custom Range */}
      {isOpen && (
        <div className="absolute left-0 sm:right-0 sm:left-auto top-full mt-2 z-50 w-[min(94vw,430px)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Filter Ledger by Fiscal Period
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Select an accounting fiscal year, quarter, or custom calendar bounds
              </p>
            </div>
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  handleReset();
                  setIsOpen(false);
                }}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Show All
              </button>
            )}
          </div>

          {/* Accounting Periods List */}
          {periods.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Configured Fiscal Years
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                {periods.map((p) => {
                  const selected = matched.selectionId === `period:${p.id}`;
                  const isOpenStatus = String(p.status || '').toLowerCase() === 'open';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        handleSelectId(`period:${p.id}`);
                        setIsOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        selected
                          ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-400 dark:border-indigo-600 text-indigo-900 dark:text-indigo-100'
                          : 'bg-slate-50/70 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {p.startDate} to {p.endDate} · {isOpenStatus ? 'Open' : p.status || 'Closed'}
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Fiscal Quarters */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Fiscal Quarters ({quarters[0]?.fiscalYear || 'Current FY'})
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {quarters.map((q) => {
                const selected = matched.selectionId === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      handleSelectId(q.id);
                      setIsOpen(false);
                    }}
                    className={`px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold">{q.label}</div>
                    <div
                      className={`text-[10px] font-mono tabular-nums ${
                        selected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {q.startDate} – {q.endDate}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Calendar Presets */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick Calendar Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Dates' },
                  { id: 'today', label: 'Today' },
                  { id: 'last_7_days', label: 'Last 7 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_month', label: 'Last Month' },
                ] as const
              ).map((preset) => {
                const active = matched.selectionId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      handleSelectId(preset.id);
                      setIsOpen(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-indigo-600 border-slate-900 dark:border-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Date Range Inputs */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Custom Calendar Bounds
              </span>
              {boundsCheck.wasSwapped && (
                <button
                  type="button"
                  onClick={handleSwapDates}
                  className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>Normalize Order</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  From Date
                </span>
                <input
                  type="date"
                  value={safeStart}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    const det = detectMatchingSelection(
                      nextStart,
                      safeEnd,
                      periods,
                      effectiveActive
                    );
                    onChange({
                      startDate: nextStart,
                      endDate: safeEnd,
                      selectionId: det.selectionId,
                      periodId: det.period?.id,
                    });
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  To Date
                </span>
                <input
                  type="date"
                  value={safeEnd}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    const det = detectMatchingSelection(
                      safeStart,
                      nextEnd,
                      periods,
                      effectiveActive
                    );
                    onChange({
                      startDate: safeStart,
                      endDate: nextEnd,
                      selectionId: det.selectionId,
                      periodId: det.period?.id,
                    });
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 tabular-nums"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
