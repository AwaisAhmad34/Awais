import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Filter, Search, X } from 'lucide-react';
import type { PettyCashExpenseCategoryOption } from '../utils/pettyCashExpenseReportExport';

interface PettyCashAccountFilterProps {
  options: PettyCashExpenseCategoryOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}

export const PettyCashAccountFilter: React.FC<PettyCashAccountFilterProps> = ({
  options,
  selected,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const selectedSet = useMemo(
    () => new Set((selected || []).map((s) => s.toLowerCase())),
    [selected]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.category.toLowerCase().includes(q));
  }, [options, query]);

  const buttonLabel = useMemo(() => {
    if (selected.length === 0) return `All Accounts (${options.length})`;
    if (selected.length === 1) return selected[0];
    return `${selected.length} Accounts Selected`;
  }, [selected, options.length]);

  const toggleCategory = (cat: string) => {
    const low = cat.toLowerCase();
    if (selectedSet.has(low)) {
      onChange(selected.filter((s) => s.toLowerCase() !== low));
    } else {
      onChange([...selected, cat]);
    }
  };

  const fmtAmount = (val: number) =>
    Number(val || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div
      ref={containerRef}
      className="relative flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-slate-800"
    >
      <Filter className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
      <span className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
        Account:
      </span>
      <button
        type="button"
        data-testid="petty-cash-account-filter-btn"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-bold transition-colors cursor-pointer max-w-[230px] ${
          selected.length > 0
            ? 'bg-[#edf6b6] dark:bg-lime-950/60 border-[#94b83d] text-slate-900 dark:text-lime-200'
            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
        title="Filter report, Excel, and PDF by selective account head(s)"
      >
        <span className="truncate">{buttonLabel}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </button>

      {selected.length > 0 && (
        <button
          type="button"
          onClick={() => onChange([])}
          title="Clear account filter"
          className="p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {open && (
        <div
          data-testid="petty-cash-account-filter-menu"
          className="absolute left-0 top-full mt-1.5 z-40 w-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-xl p-2.5 space-y-2"
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search account head..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#94b83d]"
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-bold px-1">
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[#5e7c1c] dark:text-lime-400 hover:underline cursor-pointer"
            >
              Show All Accounts ({options.length})
            </button>
            <button
              type="button"
              onClick={() => onChange(filteredOptions.map((o) => o.category))}
              className="text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
            >
              Select Visible
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {filteredOptions.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-400">
                No matching account heads in this period.
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = selectedSet.has(opt.category.toLowerCase());
                return (
                  <button
                    key={opt.category}
                    type="button"
                    onClick={() => toggleCategory(opt.category)}
                    className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                      isChecked
                        ? 'bg-[#edf6b6]/60 dark:bg-lime-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isChecked
                            ? 'bg-[#94b83d] border-[#7b9a2f] text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3" />}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {opt.category}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {opt.count} {opt.count === 1 ? 'entry' : 'entries'}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                      {fmtAmount(opt.total)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
