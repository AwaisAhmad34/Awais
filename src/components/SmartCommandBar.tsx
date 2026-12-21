import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Zap,
  Building2,
  Calendar,
  ArrowRight,
  History,
  Clock,
  Sparkles,
  Command,
  X,
} from 'lucide-react';
import {
  useAccounting,
  Transaction,
} from '../core/aplusEngine';
import {
  getRecentVoucherSearches,
  saveRecentVoucherSearch,
  deleteRecentVoucherSearch,
  clearAllRecentVoucherSearches,
  RecentVoucherSearch,
} from '../services/recentSearchesIndexedDb';
import {
  resolveEffectiveCampusScope,
  filterRecordsByCampusScope,
  sortRecentRecordsDesc,
  doesRecordMatchCampus,
} from '../utils/campusBinding';

interface SmartCommandBarProps {
  onNavigate?: (tab: string) => void;
  onOpenExpressVoucher?: () => void;
  onOpenExpressPettyCash?: () => void;
  onSelectVoucher?: (voucher: Transaction) => void;
  className?: string;
}

export const SmartCommandBar: React.FC<SmartCommandBarProps> = ({
  onNavigate,
  onOpenExpressVoucher,
  onOpenExpressPettyCash,
  onSelectVoucher,
  className = '',
}) => {
  const {
    transactions,
    campuses,
    currentCampusId,
    setCurrentCampusId,
    currentUser,
    isSuperAdmin,
  } = useAccounting();

  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<RecentVoucherSearch[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses,
        currentUser,
        isSuperAdmin,
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const scopedCampuses = campusScope.authorizedCampuses;

  const scopedTransactions = useMemo(() => {
    const filtered = filterRecordsByCampusScope(
      transactions || [],
      campusScope,
      currentUser
    );
    return sortRecentRecordsDesc(filtered);
  }, [transactions, campusScope, currentUser]);

  const activeScopeKey = campusScope.isBranchLocked
    ? campusScope.lockedCampusId
    : campusScope.activeCampusId;

  const activeScopeLabel = useMemo(() => {
    if (campusScope.isBranchLocked) {
      const c =
        scopedCampuses.find((x) => x.id === campusScope.lockedCampusId) ||
        campuses.find((x) => x.id === campusScope.lockedCampusId);
      return c ? `${c.name}` : 'Assigned Campus';
    }
    if (campusScope.activeCampusId !== 'all') {
      const c = scopedCampuses.find((x) => x.id === campusScope.activeCampusId);
      return c ? `${c.name}` : 'Selected Campus';
    }
    return campusScope.isSuperAdmin
      ? 'All Campuses'
      : `Own Campuses (${scopedCampuses.length})`;
  }, [campusScope, scopedCampuses, campuses]);

  // Load IndexedDB recent searches scoped to active campus/org
  useEffect(() => {
    getRecentVoucherSearches().then((list) => {
      const filtered = list.filter((rec) => {
        if (!rec.campusId) return !campusScope.isBranchLocked;
        if (campusScope.isBranchLocked) {
          return doesRecordMatchCampus(rec.campusId, campusScope.lockedCampusId, campuses);
        }
        if (campusScope.activeCampusId !== 'all') {
          return doesRecordMatchCampus(rec.campusId, campusScope.activeCampusId, campuses);
        }
        return (
          rec.campusId === 'all' ||
          campusScope.isSuperAdmin ||
          campusScope.allowedCampusIds.has(rec.campusId)
        );
      });
      setRecentSearches(filtered);
    });
  }, [isOpen, campusScope, campuses]);

  // Persist search query to IndexedDB on debounce
  useEffect(() => {
    if (!query || query.trim().length < 2) return;
    const timer = setTimeout(() => {
      saveRecentVoucherSearch({
        query: query.trim(),
        campusId: activeScopeKey || 'all',
      }).then((updated) => {
        const filtered = updated.filter((rec) => {
          if (campusScope.isBranchLocked) {
            return doesRecordMatchCampus(rec.campusId, campusScope.lockedCampusId, campuses);
          }
          if (campusScope.activeCampusId !== 'all') {
            return doesRecordMatchCampus(rec.campusId, campusScope.activeCampusId, campuses);
          }
          return (
            !rec.campusId ||
            rec.campusId === 'all' ||
            campusScope.isSuperAdmin ||
            campusScope.allowedCampusIds.has(rec.campusId)
          );
        });
        setRecentSearches(filtered);
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [query, activeScopeKey, campusScope, campuses]);

  // Global keyboard shortcut: Ctrl+K or Cmd+K to focus command bar, or custom event
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
        inputRef.current?.blur();
      }
    };

    const handleCustomOpen = () => {
      inputRef.current?.focus();
      setIsOpen(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('aplus-open-smart-command', handleCustomOpen);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('aplus-open-smart-command', handleCustomOpen);
    };
  }, [isOpen]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Parse natural language query strictly over scopedTransactions & scopedCampuses
  const parsedResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return {
        vouchers: scopedTransactions.slice(0, 5),
        campuses: [],
        dateFilters: [],
        actions: [
          {
            id: 'act-express-voucher',
            type: 'action',
            title: 'Create Express Voucher',
            description: 'Fast double-entry entry modal for your assigned campus',
            action: () => onOpenExpressVoucher?.(),
          },
          {
            id: 'act-petty-cash',
            type: 'action',
            title: 'Record or Refill Petty Cash',
            description: 'Instant imprest expense or float refill entry',
            action: () => onOpenExpressPettyCash?.(),
          },
          {
            id: 'act-all-vouchers',
            type: 'action',
            title: 'Open Voucher Audit & Ledger',
            description: 'View and filter vouchers within your active scope',
            action: () => onNavigate?.('alltransactions'),
          },
        ],
      };
    }

    // 1. Matched Campuses (ONLY when user can switch campuses & strictly from authorizedCampuses)
    const matchedCampuses =
      campusScope.canSwitchCampuses && scopedCampuses.length > 1
        ? scopedCampuses.filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.code.toLowerCase().includes(q) ||
              (c.city && c.city.toLowerCase().includes(q))
          )
        : [];

    // 2. Date expression detection
    const dateFilters: { label: string; dateQuery: string; description: string }[] = [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const currentMonthPrefix = todayStr.slice(0, 7);

    if (q.includes('today')) {
      dateFilters.push({
        label: `Filter by Date: Today (${todayStr})`,
        dateQuery: todayStr,
        description: `Show vouchers posted on ${todayStr}`,
      });
    }
    if (q.includes('yesterday')) {
      dateFilters.push({
        label: `Filter by Date: Yesterday (${yesterday})`,
        dateQuery: yesterday,
        description: `Show vouchers posted on ${yesterday}`,
      });
    }
    if (q.includes('month') || q.includes('this month')) {
      dateFilters.push({
        label: `Filter by Date: Current Month (${currentMonthPrefix})`,
        dateQuery: currentMonthPrefix,
        description: `Show transactions in ${new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}`,
      });
    }

    // 3. Matched Vouchers (strictly within scopedTransactions)
    const matchedVouchers = scopedTransactions.filter((tx) => {
      const vNo = (tx.voucherNo || '').toLowerCase();
      const vType = (tx.voucherType || '').toLowerCase();
      const narration = (tx.narration || '').toLowerCase();
      const cheque = (tx.chequeNo || '').toLowerCase();
      const amount = String(tx.totalDebit || '');

      return (
        vNo.includes(q) ||
        vType.includes(q) ||
        narration.includes(q) ||
        cheque.includes(q) ||
        amount.includes(q) ||
        (tx.id && tx.id.toLowerCase().includes(q))
      );
    });

    // 4. Quick Actions based on query
    const actions: any[] = [];
    if (q.includes('voucher') || q.includes('new') || q.includes('create') || q.includes('express')) {
      actions.push({
        id: 'act-express-voucher',
        type: 'action',
        title: 'Open Express Voucher Entry',
        description: 'Rapid data entry modal for your active campus',
        action: () => onOpenExpressVoucher?.(),
      });
    }
    if (q.includes('petty') || q.includes('cash') || q.includes('float') || q.includes('refill')) {
      actions.push({
        id: 'act-petty-cash',
        type: 'action',
        title: 'Record or Refill Petty Cash',
        description: 'Instant imprest entry or float refill without page reload',
        action: () => onOpenExpressPettyCash?.(),
      });
    }
    if (q.includes('report') || q.includes('trial') || q.includes('balance') || q.includes('ledger')) {
      actions.push({
        id: 'act-reports',
        type: 'action',
        title: 'Open Financial Reports Suite',
        description: 'Trial Balance, General Ledgers & Financial Position',
        action: () => onNavigate?.('reports'),
      });
    }

    return {
      vouchers: matchedVouchers.slice(0, 8),
      campuses: matchedCampuses.slice(0, 4),
      dateFilters,
      actions,
    };
  }, [
    query,
    scopedTransactions,
    scopedCampuses,
    campusScope.canSwitchCampuses,
    onOpenExpressVoucher,
    onOpenExpressPettyCash,
    onNavigate,
  ]);

  const flatList = useMemo(() => {
    const list: any[] = [];
    parsedResults.vouchers.forEach((v) => list.push({ type: 'voucher', item: v }));
    parsedResults.campuses.forEach((c) => list.push({ type: 'campus', item: c }));
    parsedResults.dateFilters.forEach((d) => list.push({ type: 'date', item: d }));
    parsedResults.actions.forEach((a) => list.push({ type: 'action', item: a }));
    return list;
  }, [parsedResults]);

  const handleSelect = (entry: any) => {
    setIsOpen(false);
    if (!entry) return;

    if (entry.type === 'voucher') {
      onSelectVoucher?.(entry.item);
    } else if (entry.type === 'campus') {
      if (campusScope.canSwitchCampuses && setCurrentCampusId) {
        setCurrentCampusId(entry.item.id);
      }
      onNavigate?.('alltransactions');
    } else if (entry.type === 'date') {
      onNavigate?.('alltransactions');
    } else if (entry.type === 'action') {
      entry.item.action?.();
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, flatList.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + flatList.length) % Math.max(1, flatList.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatList[selectedIndex]) {
        handleSelect(flatList[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative max-w-xl w-full min-w-0 ${className}`}>
      {/* Search Input Box */}
      <div className="relative flex items-center">
        <div className="absolute left-3 pointer-events-none text-slate-400 flex items-center">
          <Search className="w-3.5 h-3.5 text-indigo-500" />
        </div>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setSelectedIndex(0);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder={`Search ${activeScopeLabel} vouchers, ref #, or date...`}
          className="w-full bg-[#F8FAFC] dark:bg-slate-950 hover:bg-white dark:hover:bg-slate-900 focus:bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-xs font-medium pl-9 pr-20 py-1.5 rounded-xl border border-[#E8ECF4] dark:border-slate-800 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 focus:outline-hidden transition-all"
        />

        <div className="absolute right-2 flex items-center gap-1">
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
              title="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          )}

          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 font-mono text-[9px] text-slate-500 dark:text-slate-400 shadow-2xs">
            <Command className="w-2.5 h-2.5" /> K
          </kbd>
        </div>
      </div>

      {/* Smart Command Dropdown Results Palette */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-[0_20px_50px_-12px_rgba(15,23,42,0.16)] overflow-hidden z-50 text-xs max-h-96 flex flex-col animate-in fade-in duration-100">
          <div className="p-2 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 bg-[#F8FAFC] dark:bg-slate-950 px-3 font-mono">
            <span className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 font-bold truncate">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span className="truncate">Scope: {activeScopeLabel}</span>
            </span>
            <span className="shrink-0">↑↓ navigate · Enter select</span>
          </div>

          {recentSearches.length > 0 && (
            <div className="p-2.5 bg-[#F8FAFC]/70 dark:bg-slate-950/70 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-semibold mb-1.5">
                <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-bold">
                  <History className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Recent Searches</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearAllRecentVoucherSearches().then(() => setRecentSearches([]));
                  }}
                  className="text-[10px] text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 font-mono transition-colors cursor-pointer"
                >
                  Clear History
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {recentSearches.slice(0, 6).map((rec) => (
                  <div
                    key={rec.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 border border-[#E8ECF4] dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-medium transition-all group cursor-pointer"
                    onClick={() => {
                      setQuery(rec.query);
                      inputRef.current?.focus();
                    }}
                  >
                    <Clock className="w-2.5 h-2.5 text-slate-400 group-hover:text-indigo-500" />
                    <span>{rec.query}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteRecentVoucherSearch(rec.id).then((upd) => setRecentSearches(upd));
                      }}
                      className="text-slate-400 hover:text-rose-500 ml-0.5"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800 p-1.5">
            {flatList.length === 0 ? (
              <div className="p-4 text-center text-slate-500 dark:text-slate-400 text-xs space-y-1">
                <p>No matching vouchers or commands found in {activeScopeLabel} for &ldquo;{query}&rdquo;.</p>
                <p className="text-[11px] text-slate-400">
                  Try searching by voucher number (e.g. &ldquo;CPV-001&rdquo;), narration, or &ldquo;today&rdquo;.
                </p>
              </div>
            ) : (
              flatList.map((entry, idx) => {
                const isSelected = idx === selectedIndex;

                if (entry.type === 'voucher') {
                  const tx = entry.item;
                  const cObj = campuses.find((c) => c.id === tx.campusId);
                  return (
                    <button
                      key={`v-${tx.id}`}
                      type="button"
                      onClick={() => handleSelect(entry)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'aurora-sidebar-active text-white' : 'hover:bg-[#F8FAFF] dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] shrink-0 ${
                            isSelected ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300' : 'bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                          }`}
                        >
                          {tx.voucherNo}
                        </span>
                        <div className="truncate">
                          <div className="font-bold truncate text-xs">{tx.narration || `${tx.voucherType} Entry`}</div>
                          <div className={`text-[10px] tabular-nums ${isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                            {tx.date} · {cObj?.name || tx.campusId} · {tx.voucherType}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums font-bold text-xs block">
                          PKR {Number(tx.totalDebit || 0).toLocaleString('en-PK')}
                        </span>
                        <span className={`text-[9px] font-semibold ${isSelected ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'}`}>
                          Open &rarr;
                        </span>
                      </div>
                    </button>
                  );
                }

                if (entry.type === 'campus') {
                  const c = entry.item;
                  return (
                    <button
                      key={`c-${c.id}`}
                      type="button"
                      onClick={() => handleSelect(entry)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'aurora-sidebar-active text-white font-bold' : 'hover:bg-[#F8FAFF] dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`p-1.5 rounded-lg ${isSelected ? 'bg-white dark:bg-slate-900/20 text-white' : 'bg-amber-50 dark:bg-amber-950/50 text-amber-600'}`}>
                          <Building2 className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div className="font-bold text-xs">Switch to {c.name} ({c.code})</div>
                          <div className={`text-[10px] ${isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                            Branch ledger · {c.city || 'Punjab'}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] uppercase font-mono font-bold">Filter Campus</span>
                    </button>
                  );
                }

                if (entry.type === 'date') {
                  const d = entry.item;
                  return (
                    <button
                      key={`d-${d.label}`}
                      type="button"
                      onClick={() => handleSelect(entry)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'aurora-sidebar-active text-white font-bold' : 'hover:bg-[#F8FAFF] dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`p-1.5 rounded-lg ${isSelected ? 'bg-white dark:bg-slate-900/20 text-white' : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'}`}>
                          <Calendar className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div className="font-bold text-xs">{d.label}</div>
                          <div className={`text-[10px] ${isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                            {d.description}
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] uppercase font-mono font-bold">Apply Filter</span>
                    </button>
                  );
                }

                if (entry.type === 'action') {
                  const act = entry.item;
                  return (
                    <button
                      key={`a-${act.id}`}
                      type="button"
                      onClick={() => handleSelect(entry)}
                      className={`w-full text-left p-2.5 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'aurora-sidebar-active text-white font-bold' : 'hover:bg-[#F8FAFF] dark:hover:bg-slate-900 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`p-1.5 rounded-lg ${isSelected ? 'bg-white dark:bg-slate-900/20 text-white' : 'bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400'}`}>
                          <Zap className="w-3.5 h-3.5 fill-current" />
                        </div>
                        <div>
                          <div className="font-bold text-xs">{act.title}</div>
                          <div className={`text-[10px] ${isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                            {act.description}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  );
                }

                return null;
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

