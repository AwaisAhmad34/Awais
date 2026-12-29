import React, { useState, useEffect } from 'react';
import {
  Zap,
  Plus,
  Wallet,
  Search,
  BarChart3,
  PanelLeftOpen,
  PanelLeftClose,
  X,
  Coins,
  FileText,
  Building2,
  CheckCircle2,
  CheckSquare,
  Sparkles,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { ExpressVoucherModal } from './ExpressVoucherModal';
import { ExpressPettyCashModal } from './ExpressPettyCashModal';

interface FloatingQuickActionMenuProps {
  isSidebarMinimized: boolean;
  onToggleSidebar?: () => void;
  onOpenSmartSearch?: () => void;
  onNavigate?: (tab: string) => void;
}

export const FloatingQuickActionMenu: React.FC<FloatingQuickActionMenuProps> = ({
  isSidebarMinimized,
  onToggleSidebar,
  onOpenSmartSearch,
  onNavigate,
}) => {
  const {
    campuses,
    currentCampusId,
    transactions,
    pettyCashTransactions,
    accountHeads,
    currentUser,
  } = useAccounting();

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isExpressVoucherOpen, setIsExpressVoucherOpen] = useState(false);
  const [isExpressPettyCashOpen, setIsExpressPettyCashOpen] = useState(false);
  const [showSnapshotCard, setShowSnapshotCard] = useState(false);

  // Keyboard shortcut Alt+Q to toggle quick action menu
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setIsMenuOpen((prev) => !prev);
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setIsExpressVoucherOpen(true);
      } else if (e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setIsExpressPettyCashOpen(true);
      } else if (e.key === 'Escape' && isMenuOpen) {
        setIsMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMenuOpen]);

  // Active campus calculations
  const campus = campuses.find((c) => c.id === currentCampusId) || campuses[0];
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayVouchers = (transactions || []).filter(
    (tx) => tx.date === todayStr && (currentCampusId === 'all' || tx.campusId === currentCampusId)
  );
  const todayVolume = todayVouchers.reduce((sum, tx) => sum + Number(tx.totalDebit || 0), 0);

  const cashInHandHead = accountHeads.find((a) => a.code === '100-4-01');
  const availablePettyCash = Number(campus?.currentPettyCash || campus?.pettyCashFloat || 25000);

  // If sidebar is NOT minimized, we can still render if opened or keep minimal, but the prompt says:
  // "Create a floating 'Quick Action' menu button that appears when the sidebar is minimized, allowing immediate access to common actions like 'New Voucher' or 'Record Petty Cash' without expanding the full navigation."
  if (!isSidebarMinimized) {
    return (
      <>
        <ExpressVoucherModal
          isOpen={isExpressVoucherOpen}
          onClose={() => setIsExpressVoucherOpen(false)}
        />
        <ExpressPettyCashModal
          isOpen={isExpressPettyCashOpen}
          onClose={() => setIsExpressPettyCashOpen(false)}
        />
      </>
    );
  }

  return (
    <>
      {/* Floating Speed-Dial Container pinned at bottom-left */}
      <div className="fixed bottom-5 left-5 z-50 print:hidden flex flex-col items-start gap-2.5">
        {/* Expanded Speed-Dial Action Fan */}
        {isMenuOpen && (
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-2.5 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.18)] w-64 space-y-1.5 text-slate-800 dark:text-slate-100 animate-in slide-in-from-bottom-3 fade-in duration-150">
            <div className="px-2 py-1 flex items-center justify-between border-b border-[#E8ECF4] dark:border-slate-800 text-[10px] text-slate-400 font-mono">
              <span className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100">
                <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" /> Quick Actions
              </span>
              <span>Alt+Q</span>
            </div>

            {/* Action 1: Voucher Entry */}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                if (onNavigate) {
                  onNavigate('transaction');
                } else {
                  window.dispatchEvent(new CustomEvent('aplus-navigate-tab', { detail: { tab: 'transaction' } }));
                }
              }}
              className="w-full text-left px-3 py-2 rounded-xl aurora-sidebar-active text-white font-semibold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer group"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded-lg bg-white/20 text-white font-bold">
                  <Zap className="w-3.5 h-3.5 fill-current" />
                </div>
                <div>
                  <div className="leading-tight">Voucher Entry</div>
                  <div className="text-[10px] text-indigo-100 font-normal">
                    Create BPV, BRV, CPV, CRV, JV
                  </div>
                </div>
              </div>
              <kbd className="text-[9px] font-mono bg-white/20 px-1.5 py-0.5 rounded text-white">
                New
              </kbd>
            </button>

            {/* Action 2: Petty Cash Ledger */}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                if (onNavigate) {
                  onNavigate('pettycash');
                } else {
                  window.dispatchEvent(new CustomEvent('aplus-navigate-tab', { detail: { tab: 'pettycash' } }));
                }
              }}
              className="w-full text-left px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-[#E8ECF4] dark:border-slate-800 hover:border-emerald-200 dark:hover:border-emerald-800 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded-lg bg-emerald-100 text-emerald-700 dark:text-emerald-300">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="leading-tight">Petty Cash Ledger</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                    Imprest float & expenses
                  </div>
                </div>
              </div>
              <kbd className="text-[9px] font-mono bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 px-1.5 py-0.5 rounded text-emerald-700 dark:text-emerald-300">
                Cash
              </kbd>
            </button>

            {/* Action 3: Bulk Voucher Approval */}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                if (onNavigate) {
                  onNavigate('alltransactions');
                } else {
                  window.dispatchEvent(new CustomEvent('aplus-navigate-tab', { detail: { tab: 'alltransactions' } }));
                }
              }}
              className="w-full text-left px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 border border-[#E8ECF4] dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded-lg bg-indigo-100 text-indigo-700 dark:text-indigo-300">
                  <CheckSquare className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="leading-tight">Bulk Voucher Approval</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                    Approve/Reject batch pending
                  </div>
                </div>
              </div>
              <span className="text-[9px] font-mono bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded">
                Batch
              </span>
            </button>

            {/* Action 3: Smart Command Search Trigger */}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                onOpenSmartSearch?.();
              }}
              className="w-full text-left px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E8ECF4] dark:border-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded-lg bg-amber-100 text-amber-700 dark:text-amber-300">
                  <Search className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="leading-tight">Smart Search / Jump</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                    Find voucher by ID/date
                  </div>
                </div>
              </div>
              <kbd className="text-[9px] font-mono bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 px-1.5 py-0.5 rounded text-slate-500 dark:text-slate-400">
                Ctrl+K
              </kbd>
            </button>

            {/* Action 4: Quick Campus Balance Mini-Snapshot */}
            <button
              type="button"
              onClick={() => setShowSnapshotCard((prev) => !prev)}
              className="w-full text-left px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E8ECF4] dark:border-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-between gap-2 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <div className="p-1 rounded-lg bg-sky-100 text-sky-700">
                  <BarChart3 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="leading-tight">Campus Quick Snapshot</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                    Today&apos;s float &amp; volume
                  </div>
                </div>
              </div>
              <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono font-semibold">
                {showSnapshotCard ? 'Hide' : 'View'}
              </span>
            </button>

            {/* Snapshot Mini-Card */}
            {showSnapshotCard && (
              <div className="p-2.5 bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-xl space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-100">
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                    {campus?.name || 'Active Campus'}
                  </span>
                  <span className="font-mono text-indigo-600 dark:text-indigo-400 text-[10px]">{campus?.code}</span>
                </div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Today&apos;s Vouchers:</span>
                  <strong className="text-slate-900 dark:text-white font-mono tabular-nums">
                    {todayVouchers.length} (Rs. {todayVolume.toLocaleString('en-PK')})
                  </strong>
                </div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Petty Cash Float:</span>
                  <strong className="text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                    Rs. {availablePettyCash.toLocaleString('en-PK')}
                  </strong>
                </div>
              </div>
            )}

            {/* Action 5: Restore / Expand Sidebar Navigation */}
            {onToggleSidebar && (
              <div className="pt-1 border-t border-[#E8ECF4] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onToggleSidebar();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-semibold flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <PanelLeftOpen className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                    <span>Expand Full Sidebar</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">Toggle</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Floating Quick Action Trigger Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMenuOpen((prev) => !prev)}
            className="px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer aurora-sidebar-active text-white"
            title="Quick Action Menu (Sidebar Minimized) — Alt+Q"
            aria-label="Toggle Quick Action Menu"
          >
            <div className="p-1 rounded-lg bg-white/20 text-white shrink-0">
              <Zap className="w-3.5 h-3.5 fill-current" />
            </div>
            <span>Quick Actions</span>
          </button>

          {/* Quick Expand Button Beside Trigger */}
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 border border-[#E8ECF4] dark:border-slate-800 shadow-lg transition-all cursor-pointer"
              title="Expand side navigation bar"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </button>
          )}
        </div>
      </div>

      {/* Modals */}
      <ExpressVoucherModal
        isOpen={isExpressVoucherOpen}
        onClose={() => setIsExpressVoucherOpen(false)}
      />
      <ExpressPettyCashModal
        isOpen={isExpressPettyCashOpen}
        onClose={() => setIsExpressPettyCashOpen(false)}
      />
    </>
  );
};
