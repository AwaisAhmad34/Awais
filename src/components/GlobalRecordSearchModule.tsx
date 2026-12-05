import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  FileText,
  Building2,
  Users,
  Layers,
  RotateCcw,
  Eye,
  X,
  CreditCard,
  Lock,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { getStoredRecycleBinRecords } from '../services/globalRecoveryService';
import {
  resolveEffectiveCampusScope,
  sortRecentRecordsDesc,
} from '../utils/campusBinding';

export const GlobalRecordSearchModule: React.FC = () => {
  const {
    transactions,
    pettyCashTransactions,
    accountHeads,
    campuses,
    users,
    currentUser,
    isSuperAdmin,
    currentCampusId,
  } = useAccounting();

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

  const authorizedCampuses = campusScope.authorizedCampuses;
  const canSwitchCampuses = campusScope.canSwitchCampuses && authorizedCampuses.length > 1;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntityCategory, setSelectedEntityCategory] = useState<string>('all');
  const [selectedCampusId, setSelectedCampusId] = useState<string>(() =>
    campusScope.isBranchLocked
      ? campusScope.lockedCampusId || authorizedCampuses[0]?.id || ''
      : campusScope.activeCampusId || 'all'
  );
  const [inspectedItem, setInspectedItem] = useState<{ type: string; payload: any } | null>(null);

  useEffect(() => {
    if (campusScope.isBranchLocked) {
      setSelectedCampusId(campusScope.lockedCampusId || authorizedCampuses[0]?.id || '');
    }
  }, [campusScope.isBranchLocked, campusScope.lockedCampusId, authorizedCampuses]);

  const effectiveCampusFilter = campusScope.isBranchLocked
    ? campusScope.lockedCampusId || authorizedCampuses[0]?.id || ''
    : selectedCampusId;

  const recycleBinRecords = useMemo(() => getStoredRecycleBinRecords(), []);

  const isCampusAllowed = (cid?: string, clientId?: string) => {
    if (!campusScope.isSuperAdmin && currentUser?.clientId && clientId && clientId !== currentUser.clientId) {
      return false;
    }
    if (campusScope.isBranchLocked) {
      return Boolean(cid) && (campusScope.allowedCampusIds.has(String(cid)) || cid === effectiveCampusFilter);
    }
    if (effectiveCampusFilter !== 'all') {
      return cid === effectiveCampusFilter && (campusScope.isSuperAdmin || campusScope.allowedCampusIds.has(String(cid)));
    }
    return campusScope.isSuperAdmin || campusScope.allowedCampusIds.has(String(cid));
  };

  // Aggregate multi-source index strictly inside effective campus/org scope
  const searchResults = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q && selectedEntityCategory === 'all' && effectiveCampusFilter === 'all') {
      return [];
    }

    const results: Array<{
      id: string;
      category: 'Voucher' | 'PettyCash' | 'AccountHead' | 'Campus' | 'User' | 'RecycleBin' | 'AuditLog';
      identifier: string;
      title: string;
      subtitle: string;
      campusName: string;
      campusId: string;
      dateOrTime: string;
      amount?: number;
      payload: any;
    }> = [];

    // 1. Transactions (GL Vouchers)
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'Voucher') {
      sortRecentRecordsDesc(transactions || []).forEach((tx) => {
        if (!isCampusAllowed(tx.campusId, tx.clientId)) return;
        const c = campuses.find((cmp) => cmp.id === tx.campusId);
        const match =
          !q ||
          tx.voucherNo?.toLowerCase().includes(q) ||
          tx.narration?.toLowerCase().includes(q) ||
          tx.chequeNo?.toLowerCase().includes(q) ||
          tx.entries?.some(
            (e) =>
              e.accountName?.toLowerCase().includes(q) ||
              e.accountCode?.toLowerCase().includes(q) ||
              e.description?.toLowerCase().includes(q)
          );

        if (match) {
          results.push({
            id: `tx-${tx.id}`,
            category: 'Voucher',
            identifier: tx.voucherNo,
            title: `${tx.voucherType} - ${tx.narration || 'Journal Voucher'}`,
            subtitle: `${tx.entries?.length || 0} entry lines · Status: ${tx.status}`,
            campusName: c?.name || tx.campusId,
            campusId: tx.campusId,
            dateOrTime: tx.date,
            amount: tx.totalDebit,
            payload: tx,
          });
        }
      });
    }

    // 2. Petty Cash
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'PettyCash') {
      sortRecentRecordsDesc(pettyCashTransactions || []).forEach((pc) => {
        if (!isCampusAllowed(pc.campusId, pc.clientId)) return;
        const c = campuses.find((cmp) => cmp.id === pc.campusId);
        const match =
          !q ||
          pc.voucherNo?.toLowerCase().includes(q) ||
          pc.payee?.toLowerCase().includes(q) ||
          pc.narration?.toLowerCase().includes(q) ||
          pc.category?.toLowerCase().includes(q) ||
          pc.receiptNo?.toLowerCase().includes(q);

        if (match) {
          results.push({
            id: `pc-${pc.id}`,
            category: 'PettyCash',
            identifier: pc.voucherNo,
            title: `${pc.type} to ${pc.payee || 'Payee'}`,
            subtitle: `${pc.category || 'General'} · Receipt: ${pc.receiptNo || 'N/A'}`,
            campusName: c?.name || pc.campusId,
            campusId: pc.campusId,
            dateOrTime: pc.date,
            amount: pc.amount,
            payload: pc,
          });
        }
      });
    }

    // 3. Chart of Accounts Heads
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'AccountHead') {
      accountHeads.forEach((head) => {
        const match =
          !q ||
          head.code?.toLowerCase().includes(q) ||
          head.name?.toLowerCase().includes(q) ||
          head.groupName?.toLowerCase().includes(q) ||
          head.mainAccount?.toLowerCase().includes(q);

        if (match) {
          results.push({
            id: `head-${head.id}`,
            category: 'AccountHead',
            identifier: head.code,
            title: head.name,
            subtitle: `${head.category} · Group: ${head.groupName} (${head.groupCode})`,
            campusName: 'Chart of Accounts',
            campusId: 'all',
            dateOrTime: 'Active Master',
            amount: head.balance,
            payload: head,
          });
        }
      });
    }

    // 4. Campuses (strictly authorizedCampuses)
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'Campus') {
      authorizedCampuses.forEach((cmp) => {
        if (effectiveCampusFilter !== 'all' && cmp.id !== effectiveCampusFilter) return;
        const match =
          !q ||
          cmp.name?.toLowerCase().includes(q) ||
          cmp.code?.toLowerCase().includes(q) ||
          cmp.city?.toLowerCase().includes(q) ||
          cmp.accountantName?.toLowerCase().includes(q);

        if (match) {
          results.push({
            id: `cmp-${cmp.id}`,
            category: 'Campus',
            identifier: cmp.code,
            title: cmp.name,
            subtitle: `${cmp.city || 'Punjab'} · Float: PKR ${(cmp.pettyCashFloat || 0).toLocaleString()}`,
            campusName: cmp.name,
            campusId: cmp.id,
            dateOrTime: cmp.status === 'active' ? 'Active' : 'Inactive',
            payload: cmp,
          });
        }
      });
    }

    // 5. Users (strictly scoped to authorizedCampuses / client)
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'User') {
      users.forEach((u) => {
        if (!campusScope.isSuperAdmin && currentUser?.clientId && u.clientId && u.clientId !== currentUser.clientId) {
          return;
        }
        if (campusScope.isBranchLocked && u.campusId !== effectiveCampusFilter) return;
        if (!campusScope.isSuperAdmin && u.campusId && u.campusId !== 'all' && !campusScope.allowedCampusIds.has(u.campusId)) {
          return;
        }
        if (effectiveCampusFilter !== 'all' && u.campusId !== effectiveCampusFilter) return;

        const c = campuses.find((cmp) => cmp.id === u.campusId);
        const match =
          !q ||
          u.name?.toLowerCase().includes(q) ||
          u.username?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.role?.toLowerCase().includes(q);

        if (match) {
          results.push({
            id: `usr-${u.id}`,
            category: 'User',
            identifier: u.username || u.name,
            title: u.name || u.username,
            subtitle: `Role: ${u.role} · Access: ${u.campusAccess || 'Campus'}`,
            campusName: c?.name || 'All Campuses',
            campusId: u.campusId || 'all',
            dateOrTime: u.status || 'Active',
            payload: u,
          });
        }
      });
    }

    // 6. Recycle Bin Records (strictly scoped)
    if (selectedEntityCategory === 'all' || selectedEntityCategory === 'RecycleBin') {
      recycleBinRecords.forEach((rb) => {
        if (!isCampusAllowed(rb.campusId)) return;
        const match =
          !q ||
          rb.identifier?.toLowerCase().includes(q) ||
          rb.title?.toLowerCase().includes(q) ||
          rb.deletionReason?.toLowerCase().includes(q);

        if (match) {
          results.push({
            id: `rb-${rb.id}`,
            category: 'RecycleBin',
            identifier: rb.identifier,
            title: `[In Recycle Bin] ${rb.title}`,
            subtitle: `Reason: ${rb.deletionReason} · Status: ${rb.status}`,
            campusName: rb.campusName,
            campusId: rb.campusId,
            dateOrTime: rb.deletedAt.slice(0, 10),
            amount: rb.financialImpact?.totalAmount,
            payload: rb,
          });
        }
      });
    }

    return results.slice(0, 80);
  }, [
    searchQuery,
    selectedEntityCategory,
    effectiveCampusFilter,
    transactions,
    pettyCashTransactions,
    accountHeads,
    campuses,
    authorizedCampuses,
    users,
    recycleBinRecords,
    campusScope,
    currentUser,
  ]);

  const lockedCampusObj =
    authorizedCampuses.find((c) => c.id === effectiveCampusFilter) ||
    campuses.find((c) => c.id === effectiveCampusFilter);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Banner */}
      <div className="aurora-card bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl p-6 space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <Search className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>
              {campusScope.isBranchLocked
                ? `${lockedCampusObj?.name || 'Campus'} Record Search & Explorer`
                : 'Record Search & Explorer'}
            </span>
          </h3>
          {campusScope.isBranchLocked && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200">
              <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
              <span>{lockedCampusObj?.name || 'Assigned Campus'}</span>
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
          Query vouchers, petty cash entries, chart of accounts heads, and audit records strictly within your authorized branch scope.
        </p>
      </div>

      {/* Query Bar */}
      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {/* Search Query Input */}
          <div className="md:col-span-1">
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Search Keywords
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Voucher #, code, payee, narration..."
                className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          {/* Entity Category Filter */}
          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Entity Category
            </label>
            <select
              value={selectedEntityCategory}
              onChange={(e) => setSelectedEntityCategory(e.target.value)}
              className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              <option value="all">All Entity Categories</option>
              <option value="Voucher">General Ledger Vouchers (BPV, BRV, CPV, CRV, JV)</option>
              <option value="PettyCash">Petty Cash Vouchers & Disbursements</option>
              <option value="AccountHead">Chart of Accounts Heads & Codes</option>
              <option value="Campus">Authorized Campuses</option>
              <option value="User">User Accounts & Credentials</option>
              <option value="RecycleBin">Recycle Bin Soft-Deleted Items</option>
            </select>
          </div>

          {/* Campus Scope Filter (Locked for Campus Accounts) */}
          <div>
            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Campus Scope
            </label>
            {canSwitchCampuses ? (
              <select
                value={selectedCampusId}
                onChange={(e) => setSelectedCampusId(e.target.value)}
                className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">
                  {campusScope.isSuperAdmin
                    ? 'All Campuses (Consolidated)'
                    : `Own Organization (${authorizedCampuses.length} Campuses)`}
                </option>
                {authorizedCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            ) : (
              <div className="w-full bg-emerald-50/70 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2 text-xs font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300 shrink-0" />
                <span className="truncate">
                  {lockedCampusObj?.name || effectiveCampusFilter || 'Assigned Campus'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Results Feed */}
      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider tabular-nums">
            Search Results ({searchResults.length})
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {searchQuery
              ? `Filtered by query: "${searchQuery}"`
              : 'Enter keywords or choose category filters to search'}
          </span>
        </div>

        {searchResults.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Search className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {searchQuery
                ? 'No records found matching your search criteria in this campus scope.'
                : 'Type any voucher number, account head, payee or keyword above to search.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
            {searchResults.map((item) => (
              <div
                key={item.id}
                className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      item.category === 'Voucher'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800'
                        : item.category === 'PettyCash'
                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 border border-amber-200 dark:border-amber-800'
                        : item.category === 'AccountHead'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                        : item.category === 'Campus'
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-600 border border-sky-200'
                        : item.category === 'RecycleBin'
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                        : 'bg-purple-50 dark:bg-purple-950/50 text-purple-600 border border-purple-200'
                    }`}
                  >
                    {item.category === 'Voucher' && <FileText className="w-4 h-4" />}
                    {item.category === 'PettyCash' && <CreditCard className="w-4 h-4" />}
                    {item.category === 'AccountHead' && <Layers className="w-4 h-4" />}
                    {item.category === 'Campus' && <Building2 className="w-4 h-4" />}
                    {item.category === 'User' && <Users className="w-4 h-4" />}
                    {item.category === 'RecycleBin' && <RotateCcw className="w-4 h-4" />}
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                        {item.identifier}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {item.category}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {item.dateOrTime}
                      </span>
                    </div>

                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {item.title}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.subtitle} · <span className="text-indigo-700 dark:text-indigo-300">{item.campusName}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  {item.amount !== undefined && (
                    <span className="font-mono tabular-nums font-bold text-xs text-emerald-700 dark:text-emerald-300">
                      PKR {item.amount.toLocaleString()}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setInspectedItem({ type: item.category, payload: item.payload })}
                    className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer border border-[#E2E8F0] dark:border-slate-700"
                    title="Inspect complete payload"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* JSON / Entity Inspection Modal */}
      {inspectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden text-slate-900 dark:text-white">
            <div className="px-6 py-4 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between bg-[#F8FAFC] dark:bg-slate-950">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 uppercase">
                  {inspectedItem.type} Details
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">Record Payload Inspector</span>
              </div>
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 font-mono text-xs">
              <pre className="bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 text-emerald-700 dark:text-emerald-300 overflow-x-auto">
                {JSON.stringify(inspectedItem.payload, null, 2)}
              </pre>
            </div>

            <div className="px-6 py-3 border-t border-[#E8ECF4] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
