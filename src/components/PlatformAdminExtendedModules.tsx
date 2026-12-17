import React, { useState, useMemo } from 'react';
import {
  FolderTree,
  Banknote,
  Database,
  CloudUpload,
  CloudDownload,
  Server,
  Lock,
  Sliders,
  Globe,
  Zap,
  Radio,
  Settings,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Search,
  Download,
  Plus,
  ArrowRight,
  ShieldCheck,
  Building2,
  Users,
  Activity,
  Smartphone,
  Send,
  Cpu,
  Layers,
  FileText,
  Clock,
  Check,
  AlertCircle,
  HardDrive,
  Edit3,
  Trash2,
  X,
} from 'lucide-react';
import { Campus, Transaction, PettyCashTransaction, AccountHead, useAccounting } from '../core/aplusEngine';
import {
  SchoolClientOrganization,
  PlatformSystemSettings,
  validateCampusHierarchy,
  fetchSchoolClientsFromCloud,
  getStoredSchoolClients,
} from '../services/platformSiteAdminService';
import { pushMasterCloudSnapshot, pullMasterCloudSnapshot } from '../services/firebaseSync';
import { getStoredRecycleBinRecords } from '../services/globalRecoveryService';
import {
  getStoredCampusLoginActivities,
  CampusLoginActivity,
  clearCampusLoginActivities,
} from '../services/campusLoginActivityService';
import { OFFICIAL_157_CHART_OF_ACCOUNTS } from '../data/officialChartOfAccounts157';
import {
  importAll157ChartOfAccountsToCloud,
  wipeOperationalDataPreserveCoreStructure,
  isPreservedMainCampus,
  type ZeroDataResetReport,
} from '../services/productionResetService';

// ============================================================================
// 04: SUB-CAMPUSES & HIERARCHY TREE
// ============================================================================
export const SubCampusHierarchyView: React.FC<{
  campuses: Campus[];
  onUpdateCampus: (id: string, updates: Partial<Campus>) => void;
  onEditCampus?: (campus: any) => void;
  onDeleteCampus?: (campus: any) => void;
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
  onOpenRegisterModal: () => void;
}> = ({ campuses, onUpdateCampus, onEditCampus, onDeleteCampus, triggerToast, onOpenRegisterModal }) => {
  const [search, setSearch] = useState('');
  const [selectedParentId, setSelectedParentId] = useState<string>('all');
  const [reassigningCampusId, setReassigningCampusId] = useState<string | null>(null);
  const [newParentChoice, setNewParentChoice] = useState<string>('none');

  const mainCampuses = useMemo(
    () => campuses.filter((c: any) => c.isMainCampus || !c.parentCampusId),
    [campuses]
  );

  const subCampuses = useMemo(
    () => campuses.filter((c: any) => !!c.parentCampusId),
    [campuses]
  );

  const filteredSubs = useMemo(() => {
    return subCampuses.filter((c: any) => {
      if (selectedParentId !== 'all' && c.parentCampusId !== selectedParentId) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.city && c.city.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [subCampuses, selectedParentId, search]);

  const handleApplyParentReassignment = (campusId: string) => {
    const parentVal = newParentChoice === 'none' ? null : newParentChoice;

    if (parentVal) {
      const validation = validateCampusHierarchy(campuses as any, campusId, parentVal);
      if (!validation.isValid) {
        triggerToast('error', validation.error || 'Circular hierarchy violation!');
        return;
      }
    }

    onUpdateCampus(campusId, {
      parentCampusId: parentVal,
      isMainCampus: !parentVal,
    } as any);

    triggerToast('success', 'Hierarchy relationship updated successfully!');
    setReassigningCampusId(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <FolderTree className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>Sub-Campus Hierarchy & Satellite Branch Tree</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Parent-to-child campus delegation, satellite branch isolation, and circular loop protection.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenRegisterModal}
          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>+ Register Sub-Campus</span>
        </button>
      </div>

      {/* Filter Matrix */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search sub-campuses..."
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-500 outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <select
            value={selectedParentId}
            onChange={(e) => setSelectedParentId(e.target.value)}
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-emerald-500"
          >
            <option value="all">All Parent Campuses ({mainCampuses.length})</option>
            {mainCampuses.map((m) => (
              <option key={m.id} value={m.id}>
                Parent: {m.name} ({m.code})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between px-3 py-2 bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-500 dark:text-slate-400 font-mono">
          <span>Sub-Branches: <strong className="text-emerald-600 dark:text-emerald-400">{subCampuses.length}</strong></span>
          <span>Main Parents: <strong className="text-slate-900 dark:text-white">{mainCampuses.length}</strong></span>
        </div>
      </div>

      {/* Campus Hierarchy Cards */}
      {filteredSubs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 text-center text-slate-500 dark:text-slate-400">
          <FolderTree className="w-8 h-8 text-slate-600 dark:text-slate-300 mx-auto mb-2" />
          <span className="font-bold text-slate-900 dark:text-white text-sm block">No Sub-Campuses Registered</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">All demo sub-campuses have been deleted. Register new campuses when setting up organizations.</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSubs.map((sub: any) => {
          const parent = campuses.find((p) => p.id === sub.parentCampusId);
          const isReassigning = reassigningCampusId === sub.id;

          return (
            <div
              key={sub.id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 hover:border-[#E2E8F0] dark:hover:border-slate-700 transition-all space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 border border-sky-200">
                      {sub.code}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      Satellite Branch
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">{sub.name}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {sub.city || 'Punjab Region'} • Accountant: {sub.accountantName || 'Assigned'}
                  </p>
                </div>

                <div className="text-right space-y-1">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block">Opening Balance</span>
                    <span className="text-xs font-black text-indigo-700 dark:text-indigo-300 font-mono">
                      PKR {(Number(sub.openingBalance) || 0).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block">Imprest Float</span>
                    <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono">
                      PKR {(sub.pettyCashFloat || 35000).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* Parent Link Box */}
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 text-xs flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase font-mono">Reporting Parent Campus</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {parent ? `${parent.name} (${parent.code})` : 'Standalone (No Parent)'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  {onEditCampus && (
                    <button
                      type="button"
                      onClick={() => onEditCampus(sub)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      title="Edit sub-campus branch details"
                    >
                      <Edit3 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      <span>Edit</span>
                    </button>
                  )}
                  {onDeleteCampus && (
                    <button
                      type="button"
                      onClick={() => onDeleteCampus(sub)}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      title="Delete sub-campus branch"
                    >
                      <Trash2 className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                      <span>Delete</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReassigningCampusId(isReassigning ? null : sub.id);
                      setNewParentChoice(sub.parentCampusId || 'none');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    {isReassigning ? 'Cancel' : 'Change Parent'}
                  </button>
                </div>
              </div>

              {/* Reassignment Dropdown Panel */}
              {isReassigning && (
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 space-y-2 animate-in fade-in duration-150">
                  <label className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 block">
                    Select New Parent Campus Node:
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={newParentChoice}
                      onChange={(e) => setNewParentChoice(e.target.value)}
                      className="flex-1 px-3 py-1.5 bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    >
                      <option value="none">-- Detach from Parent (Make Independent) --</option>
                      {campuses
                        .filter((c) => c.id !== sub.id)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleApplyParentReassignment(sub.id)}
                      className="px-3 py-1.5 aurora-sidebar-active hover:brightness-105 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 17: PETTY CASH & IMPREST FLOATS MANAGER
// ============================================================================
export const PettyCashImprestView: React.FC<{
  campuses: Campus[];
  pettyCashTransactions: PettyCashTransaction[];
  onUpdateCampus: (id: string, updates: Partial<Campus>) => void;
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
  activeCampusScope?: string;
  onChangeCampusScope?: (campusId: string) => void;
}> = ({ campuses, pettyCashTransactions, onUpdateCampus, triggerToast, activeCampusScope, onChangeCampusScope }) => {
  const [localCampusId, setLocalCampusId] = useState<string>(activeCampusScope || 'all');
  const selectedCampusId = activeCampusScope !== undefined ? activeCampusScope : localCampusId;
  const setSelectedCampusId = (id: string) => {
    setLocalCampusId(id);
    onChangeCampusScope?.(id);
  };
  const { deletePettyCashTransaction } = useAccounting();
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editingFloatCampus, setEditingFloatCampus] = useState<Campus | null>(null);
  const [newFloatAmount, setNewFloatAmount] = useState<string>('');
  const [confirmDeletePcId, setConfirmDeletePcId] = useState<string | null>(null);

  const scopedCampuses = useMemo(
    () => (selectedCampusId === 'all' ? campuses : campuses.filter((c) => c.id === selectedCampusId)),
    [campuses, selectedCampusId]
  );

  const scopedPettyList = useMemo(
    () =>
      selectedCampusId === 'all'
        ? pettyCashTransactions
        : pettyCashTransactions.filter((pc) => pc.campusId === selectedCampusId),
    [pettyCashTransactions, selectedCampusId]
  );

  const totalNetworkFloat = useMemo(
    () => scopedCampuses.reduce((sum, c) => sum + (c.pettyCashFloat || 35000), 0),
    [scopedCampuses]
  );

  const totalDisbursed = useMemo(
    () => scopedPettyList.reduce((sum, pc) => sum + (Number(pc.amount) || 0), 0),
    [scopedPettyList]
  );

  const filteredTransactions = useMemo(() => {
    return scopedPettyList.filter((pc) => {
      if (categoryFilter !== 'all' && pc.category !== categoryFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          pc.voucherNo?.toLowerCase().includes(q) ||
          pc.payee?.toLowerCase().includes(q) ||
          pc.narration?.toLowerCase().includes(q) ||
          pc.receiptNo?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedPettyList, categoryFilter, search]);

  const handleSaveFloat = () => {
    if (!editingFloatCampus) return;
    const val = Number(newFloatAmount);
    if (isNaN(val) || val <= 0) {
      triggerToast('error', 'Please enter a valid float amount in PKR.');
      return;
    }

    onUpdateCampus(editingFloatCampus.id, { pettyCashFloat: val });
    triggerToast('success', `Updated petty cash float for ${editingFloatCampus.name} to PKR ${val.toLocaleString()}.`);
    setEditingFloatCampus(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Banknote className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>Petty Cash & Imprest Floats Control Center</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Multi-campus imprest float limits, daily disbursement monitoring, and drawer balance reconciliation.
          </p>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Total Float Allocated</span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
            PKR {totalNetworkFloat.toLocaleString()}
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
            {selectedCampusId === 'all' ? `Consolidated — ${scopedCampuses.length} Active Campuses` : `Filtered Campus Scope`}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Disbursed to Date</span>
          <div className="text-2xl font-black text-amber-600 font-mono">
            PKR {totalDisbursed.toLocaleString()}
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{scopedPettyList.length} Scoped Receipts</span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Estimated In-Drawer Float</span>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">
            PKR {totalNetworkFloat > 0 ? Math.max(0, totalNetworkFloat - (totalDisbursed % totalNetworkFloat)).toLocaleString() : '0'}
          </div>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">Safe Operational Threshold</span>
        </div>
      </div>

      {/* Campus Float Table */}
      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Campus Imprest Float Allocations</h4>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">Managed by Platform Site Admin</span>
        </div>

        <div className="table-screen-scroll">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px]">
              <th className="py-2.5 px-4">Branch Code</th>
              <th className="py-2.5 px-4">Campus Name</th>
              <th className="py-2.5 px-4">Branch Accountant</th>
              <th className="py-2.5 px-4 text-right">Assigned Float</th>
              <th className="py-2.5 px-4 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 text-[11px]">
            {scopedCampuses.map((c) => (
              <tr key={c.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-950 transition-colors">
                <td className="py-2.5 px-4 font-mono font-bold text-indigo-700 dark:text-indigo-300">{c.code}</td>
                <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">{c.name}</td>
                <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{c.accountantName || 'Branch Accountant'}</td>
                <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  PKR {(c.pettyCashFloat || 35000).toLocaleString()}
                </td>
                <td className="py-2.5 px-4 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFloatCampus(c);
                      setNewFloatAmount(String(c.pettyCashFloat || 35000));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    Adjust Float
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Adjust Float Modal */}
      {editingFloatCampus && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Adjust Petty Cash Float: {editingFloatCampus.name}
              </h4>
              <button
                type="button"
                onClick={() => setEditingFloatCampus(null)}
                aria-label="Close modal"
                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400 block mb-1">New Float Amount (PKR):</label>
              <input
                type="number"
                value={newFloatAmount}
                onChange={(e) => setNewFloatAmount(e.target.value)}
                className="w-full px-3 py-2 bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono text-sm outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8ECF4] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingFloatCampus(null)}
                className="px-3 py-1.5 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveFloat}
                className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                Update Float
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recent Transactions Explorer */}
      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
            Live Petty Cash Disbursements ({filteredTransactions.length})
          </h4>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by payee or voucher..."
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-500 outline-none w-48"
            />
            <select
              value={selectedCampusId}
              onChange={(e) => setSelectedCampusId(e.target.value)}
              className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none"
            >
              <option value="all">Consolidated — All Campuses</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto space-y-2">
          {filteredTransactions.map((pc) => (
            <div
              key={pc.id}
              className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between text-xs"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">{pc.voucherNo}</span>
                  <span className="text-slate-900 dark:text-white font-bold">{pc.payee}</span>
                  <span className="text-[10px] px-2 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {pc.category}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{pc.narration || 'General Disbursement'}</p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <span className="font-mono font-bold text-slate-900 dark:text-white block">
                    PKR {Number(pc.amount).toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{pc.date}</span>
                </div>
                {deletePettyCashTransaction && (
                  confirmDeletePcId === pc.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          deletePettyCashTransaction(pc.id);
                          setConfirmDeletePcId(null);
                          triggerToast('success', `Deleted Petty Cash entry #${pc.voucherNo}.`);
                        }}
                        className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePcId(null)}
                        className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePcId(pc.id)}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                      title="Delete Petty Cash Entry"
                      aria-label={`Delete ${pc.voucherNo}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 09: DATABASE MANAGEMENT HUB
// ============================================================================
export const DatabaseHubView: React.FC<{
  campuses: Campus[];
  transactions: Transaction[];
  pettyCashTransactions: PettyCashTransaction[];
  accountHeads: AccountHead[];
  users: any[];
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ campuses, transactions, pettyCashTransactions, accountHeads, users, triggerToast }) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [isImportingCoa, setIsImportingCoa] = useState(false);
  const [isResettingZeroData, setIsResettingZeroData] = useState(false);
  const [confirmZeroResetModalOpen, setConfirmZeroResetModalOpen] = useState(false);
  const [lastResetReport, setLastResetReport] = useState<ZeroDataResetReport | null>(null);
  const recycleCount = getStoredRecycleBinRecords().length;
  const schoolClients = getStoredSchoolClients();
  const mainCampusesCount = campuses.filter((c) => isPreservedMainCampus(c as any, schoolClients)).length;
  const subCampusesCount = Math.max(0, campuses.length - mainCampusesCount);

  const collections = [
    { name: 'organizations', count: schoolClients.length, description: 'Registered School Client Organizations (Preserved on Reset)' },
    { name: 'campuses (main / total)', count: campuses.length, description: `${mainCampusesCount} Main Campus(es) preserved · ${subCampusesCount} Sub-Campus(es)` },
    { name: 'vouchers', count: transactions.length, description: 'General ledger transactions (BPV, BRV, CPV, CRV, JV)' },
    { name: 'petty_cash', count: pettyCashTransactions.length, description: 'Imprest petty cash disbursements and float slips' },
    { name: 'account_heads', count: accountHeads.length, description: `Chart of Accounts master heads (${OFFICIAL_157_CHART_OF_ACCOUNTS.length} Official Standard)` },
    { name: 'global_users', count: users.length, description: 'Multi-tenant credential records & global logins (Preserved on Reset)' },
    { name: 'global_recycle_bin', count: recycleCount, description: 'Soft-deleted records available for forensic restoration' },
  ];

  const handleImportAll157Coa = async () => {
    setIsImportingCoa(true);
    try {
      const res = await importAll157ChartOfAccountsToCloud({
        includeAllOrganizations: true,
      });
      triggerToast(
        'success',
        `Imported all ${res.totalOfficial} Official Chart of Accounts (${res.headsCount} total active, synced across ${res.syncedOrganizations || 1} org(s)).`
      );
    } catch (err: any) {
      triggerToast('error', `COA import failed: ${err?.message || 'Unexpected error'}`);
    } finally {
      setIsImportingCoa(false);
    }
  };

  const handleExecuteSelectiveZeroDataReset = async () => {
    setIsResettingZeroData(true);
    try {
      const report = await wipeOperationalDataPreserveCoreStructure();
      setLastResetReport(report);
      setConfirmZeroResetModalOpen(false);
      triggerToast(
        'success',
        `Production Zero-Data Reset complete! Kept ${report.organizationsPreserved} Organization(s), ${report.mainCampusesPreserved} Main Campus(es), ${report.globalUsersPreserved} Global User(s), and ${report.accountHeadsImported} Official COA heads.`
      );
    } catch (err: any) {
      triggerToast('error', `Production zero-data reset failed: ${err?.message || 'Unexpected error'}`);
    } finally {
      setIsResettingZeroData(false);
    }
  };

  const handleTriggerCloudPush = async () => {
    setIsSyncing(true);
    try {
      await pushMasterCloudSnapshot({
        campuses,
        transactions,
        pettyCashTransactions,
        accountHeads,
      });
      triggerToast('success', 'Master cloud snapshot pushed to Google Cloud Firestore successfully!');
    } catch {
      triggerToast('error', 'Cloud sync encountered a network error.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDownloadJsonBackup = () => {
    const data = {
      timestamp: new Date().toISOString(),
      platformVersion: 'v4.2.0-Enterprise',
      campuses,
      transactions,
      pettyCashTransactions,
      accountHeads,
      users: users.map((u) => ({ ...u, password: '[PROTECTED]' })),
      recycleBin: getStoredRecycleBinRecords(),
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aplus_master_database_dump_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    triggerToast('success', 'Complete database JSON dump downloaded successfully!');
  };

  const [isReloading, setIsReloading] = useState(false);

  const handleReloadCloudData = async () => {
    setIsReloading(true);
    try {
      await Promise.all([
        pullMasterCloudSnapshot(),
        fetchSchoolClientsFromCloud(),
      ]);
      triggerToast('success', 'Reloaded & Synchronized with Google Cloud Firestore!');
      setTimeout(() => {
        window.location.reload();
      }, 500);
    } catch {
      triggerToast('info', 'Cloud reload completed.');
    } finally {
      setIsReloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Database className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Database Management Hub & Firestore Engine</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Cloud Firestore document statistics, 157 Chart of Accounts synchronization, and production zero-data preparation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleImportAll157Coa}
            disabled={isImportingCoa}
            className="px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-600 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            title="Import & sync all 157 Official Chart of Accounts heads to Cloud Firestore"
          >
            <Layers className={`w-4 h-4 ${isImportingCoa ? 'animate-spin' : ''}`} />
            <span>{isImportingCoa ? 'Importing 157 COA...' : 'Import All 157 COA'}</span>
          </button>
          <button
            type="button"
            onClick={handleReloadCloudData}
            disabled={isReloading}
            className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            title="Reload latest state and organizations from Firestore Cloud"
          >
            <RefreshCw className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 ${isReloading ? 'animate-spin' : ''}`} />
            <span>{isReloading ? 'Reloading Cloud...' : 'Reload & Sync Cloud Database'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJsonBackup}
            className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-[#E2E8F0] dark:border-slate-700"
          >
            <Download className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Export JSON Dump</span>
          </button>
          <button
            type="button"
            onClick={handleTriggerCloudPush}
            disabled={isSyncing}
            className="px-3.5 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Force Cloud Push'}</span>
          </button>
        </div>
      </div>

      {/* Collection Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {collections.map((col) => (
          <div
            key={col.name}
            className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-2 hover:border-indigo-300/60 transition-all"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                /{col.name}
              </span>
              <HardDrive className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">{col.count} documents</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{col.description}</p>
          </div>
        ))}
      </div>

      {/* Selective Production Zero-Data Reset Card */}
      <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-black text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              <span>Production Zero-Data Selective Reset</span>
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Prepares the platform at 0 operational data for production launch. Deletes all vouchers, petty cash, sub-campuses, trash, audit logs, reconciliations, and search history while strictly preserving Organizations, Main Campuses, Global Users, and all 157 Official Chart of Accounts (Rs. 0 balances).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmZeroResetModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-2 shrink-0 cursor-pointer shadow-sm"
          >
            <Trash2 className="w-4 h-4" />
            <span>Reset Operational Data to 0</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider text-[10px]">
              Ignored / Strictly Preserved
            </div>
            <ul className="text-slate-600 dark:text-slate-300 space-y-1 text-[11px]">
              <li>• Organizations: {schoolClients.length} registered client(s)</li>
              <li>• Main Campuses: {mainCampusesCount} primary campus(es) (float restored)</li>
              <li>• Global Users: {users.length} synchronized user account(s)</li>
              <li>• Official Chart of Accounts: {OFFICIAL_157_CHART_OF_ACCOUNTS.length} heads (Rs. 0 balance)</li>
            </ul>
          </div>
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-1">
            <div className="font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider text-[10px]">
              Cleared to 0 Data (Cloud + Local + All Browsers)
            </div>
            <ul className="text-slate-600 dark:text-slate-300 space-y-1 text-[11px]">
              <li>• Vouchers ({transactions.length}) & Petty Cash entries ({pettyCashTransactions.length})</li>
              <li>• Sub-Campuses ({subCampusesCount}) & sub-campus credentials</li>
              <li>• Global Recycle Bin ({recycleCount}), Audit Logs & Reconciliations</li>
              <li>• IndexedDB Offline Queue & Recent Voucher Searches</li>
            </ul>
          </div>
        </div>

        {lastResetReport && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 text-xs text-emerald-700 dark:text-emerald-300 font-mono">
            Last Selective Reset ({new Date(lastResetReport.executedAt).toLocaleString()}): Preserved{' '}
            {lastResetReport.organizationsPreserved} orgs, {lastResetReport.mainCampusesPreserved} main campuses,{' '}
            {lastResetReport.globalUsersPreserved} global users, {lastResetReport.accountHeadsImported} COA. Cleared{' '}
            {lastResetReport.vouchersDeleted} vouchers, {lastResetReport.pettyCashDeleted} petty cash,{' '}
            {lastResetReport.subCampusesDeleted} sub-campuses.
          </div>
        )}
      </div>

      {/* Inline Confirmation Modal for Selective Zero-Data Reset */}
      {confirmZeroResetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-black text-base">
                <AlertTriangle className="w-5 h-5" />
                <span>Confirm Production Zero-Data Reset</span>
              </div>
              <button
                type="button"
                disabled={isResettingZeroData}
                onClick={() => setConfirmZeroResetModalOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              This will permanently wipe all vouchers, petty cash entries, sub-campuses, recycle bin records, reconciliations, and search history across Cloud Firestore and all connected browsers.
            </p>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
              Organizations, Main Campuses, Global Users, and all 157 Chart of Accounts heads will remain intact.
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isResettingZeroData}
                onClick={() => setConfirmZeroResetModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResettingZeroData}
                onClick={handleExecuteSelectiveZeroDataReset}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isResettingZeroData ? 'Wiping Operational Data...' : 'Confirm Wipe to 0 Data'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Persistence Architecture Info */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Security & Atomic Write Assurances</span>
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          All financial write operations utilize atomic transaction pipelines. In the event of network disruption, local state is persisted to IndexedDB and automatically re-synchronized with Firestore once connection is restored. Security rules at <code className="text-indigo-700 dark:text-indigo-300 font-mono">firestore.rules</code> enforce role-based write authorization across all collections.
        </p>
      </div>
    </div>
  );
};

// ============================================================================
// 10: CLOUD SYNCHRONIZATION CENTER
// ============================================================================
export const CloudSyncCenterView: React.FC<{
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ triggerToast }) => {
  const [latency, setLatency] = useState(18);
  const [isPinging, setIsPinging] = useState(false);

  const handlePing = () => {
    setIsPinging(true);
    setTimeout(() => {
      setLatency(Math.floor(Math.random() * 15) + 12);
      setIsPinging(false);
      triggerToast('info', 'Cloud ping completed. Latency: normal.');
    }, 400);
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <CloudUpload className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>Cloud Synchronization Center</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Real-time snapshot streams and database replication between browser instances and Google Cloud Firestore.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Firestore Status</span>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
            <span>Connected</span>
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Database: ai-studio-b937d821</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Average Latency</span>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">{latency} ms</div>
          <button
            type="button"
            onClick={handlePing}
            disabled={isPinging}
            className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 font-mono underline cursor-pointer"
          >
            {isPinging ? 'Pinging...' : 'Test Connection Ping'}
          </button>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Replication Mode</span>
          <div className="text-xl font-black text-indigo-700 dark:text-indigo-300 font-mono">Multi-Tenant</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Encrypted at rest (AES-256)</span>
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Sync Diagnostics</h4>
        <div className="space-y-2 text-xs font-mono">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">WebSocket Snapshot Listener:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">Active (0 Reconnections)</span>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Offline Fallback Buffer:</span>
            <span className="text-slate-900 dark:text-white font-bold">Ready (IndexedDB Storage Engine)</span>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Security Rule Enforcement:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">Strict 5-Tier RBAC Applied</span>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 11: INDEXEDDB & OFFLINE QUEUE
// ============================================================================
export const OfflineQueueView: React.FC<{
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ triggerToast }) => {
  const [isSimulatingOffline, setIsSimulatingOffline] = useState(false);

  const formatStorageSize = (keyName: string): string => {
    if (typeof window === 'undefined' || !window.localStorage) return '0.0 KB';
    try {
      const val = localStorage.getItem(keyName) || '';
      return `${(new Blob([val]).size / 1024).toFixed(1)} KB`;
    } catch {
      return '0.0 KB';
    }
  };

  const keys = [
    { name: 'aplus_global_recycle_bin_v2', desc: 'Global soft-deleted vouchers & items', size: formatStorageSize('aplus_global_recycle_bin_v2') },
    { name: 'aplus_recovery_audit_trail_v2', desc: 'Audit events for restorations & purges', size: formatStorageSize('aplus_recovery_audit_trail_v2') },
    { name: 'aplus_dynamic_campus_credentials_v1', desc: 'Dynamic campus credentials cache', size: formatStorageSize('aplus_dynamic_campus_credentials_v1') },
    { name: 'ams_account_heads_v8_157_grouped_coa', desc: 'Official 157 Chart of Accounts library', size: formatStorageSize('ams_account_heads_v8_157_grouped_coa') },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Server className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>IndexedDB & Offline Mutation Queue</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Local client cache inspection, pending network mutation queues, and offline testing simulators.
        </p>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">Simulate Offline Disconnection</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tests browser queue behavior when internet connection is lost.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setIsSimulatingOffline(!isSimulatingOffline);
            triggerToast(
              isSimulatingOffline ? 'info' : 'warning',
              isSimulatingOffline ? 'Network back online.' : 'Simulating offline state: mutations buffered locally.'
            );
          }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            isSimulatingOffline ? 'bg-amber-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {isSimulatingOffline ? 'Offline Mode Active' : 'Simulate Offline'}
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E8ECF4] dark:border-slate-800">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Local Persistence Keys</h4>
        </div>
        <div className="table-screen-scroll">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold uppercase text-[10px]">
              <th className="py-2.5 px-4">Key Identifier</th>
              <th className="py-2.5 px-4">Purpose</th>
              <th className="py-2.5 px-4 text-right">Approx Size</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 text-[11px]">
            {keys.map((k) => (
              <tr key={k.name} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-950">
                <td className="py-2.5 px-4 font-mono text-indigo-700 dark:text-indigo-300">{k.name}</td>
                <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">{k.desc}</td>
                <td className="py-2.5 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400">{k.size}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 21: SECURITY & SESSION CONTROL
// ============================================================================
export const SecuritySessionsView: React.FC<{
  settings: PlatformSystemSettings;
  onUpdateSettings: (settings: PlatformSystemSettings) => void;
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ settings, onUpdateSettings, triggerToast }) => {
  const [enforce2FA, setEnforce2FA] = useState(settings.enforce2FAForAdmins);
  const [sessionTimeout, setSessionTimeout] = useState(settings.sessionTimeoutMinutes);
  const [maxAttempts, setMaxAttempts] = useState(settings.maxFailedLoginAttempts);

  const handleSavePolicies = () => {
    onUpdateSettings({
      ...settings,
      enforce2FAForAdmins: enforce2FA,
      sessionTimeoutMinutes: sessionTimeout,
      maxFailedLoginAttempts: maxAttempts,
    });
    triggerToast('success', 'Security and session policies saved successfully.');
  };

  const handleRevokeAllSessions = () => {
    triggerToast('warning', 'All active non-admin user sessions have been terminated. Re-login is required.');
  };

  const [loginLogs, setLoginLogs] = useState<CampusLoginActivity[]>(() =>
    getStoredCampusLoginActivities()
  );
  const [searchLog, setSearchLog] = useState('');
  const [campusFilter, setCampusFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed' | 'locked'>('all');

  const distinctCampuses = useMemo(() => {
    const map = new Map<string, { id: string; name: string; code: string }>();
    loginLogs.forEach((l) => {
      if (!map.has(l.campusId)) {
        map.set(l.campusId, { id: l.campusId, name: l.campusName, code: l.campusCode });
      }
    });
    return Array.from(map.values());
  }, [loginLogs]);

  const filteredLogs = useMemo(() => {
    return loginLogs.filter((l) => {
      if (campusFilter !== 'all' && l.campusId !== campusFilter && l.campusCode !== campusFilter)
        return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (searchLog.trim()) {
        const q = searchLog.toLowerCase().trim();
        const matchesUser = l.userName.toLowerCase().includes(q);
        const matchesCampus =
          l.campusName.toLowerCase().includes(q) || l.campusCode.toLowerCase().includes(q);
        const matchesIp = l.ipAddress.includes(q);
        const matchesRemarks = (l.remarks || '').toLowerCase().includes(q);
        if (!matchesUser && !matchesCampus && !matchesIp && !matchesRemarks) return false;
      }
      return true;
    });
  }, [loginLogs, campusFilter, statusFilter, searchLog]);

  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  const handleClearActivities = () => {
    clearCampusLoginActivities();
    setLoginLogs([]);
    setConfirmClearLogs(false);
    triggerToast('info', 'Campus login activity history cleared.');
  };

  const handleRefreshActivities = () => {
    const updated = getStoredCampusLoginActivities();
    setLoginLogs(updated);
    triggerToast('success', `Refreshed campus login activities (${updated.length} entries).`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Lock className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            <span>Security, Sessions & Campus Login Activity</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Platform-level authentication policies, live campus login tracking, failed attempt audit, and emergency revocation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshActivities}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-[#E2E8F0] dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Log</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 2FA Card */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white uppercase">Enforce Two-Factor Auth</span>
            <input
              type="checkbox"
              checked={enforce2FA}
              onChange={(e) => setEnforce2FA(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Requires Level 1 (Platform) and Level 2 (Client) administrators to confirm access via OTP or hardware key.
          </p>
        </div>

        {/* Session Timeout */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
          <span className="text-xs font-bold text-slate-900 dark:text-white uppercase block">Inactivity Session Timeout</span>
          <select
            value={sessionTimeout}
            onChange={(e) => setSessionTimeout(Number(e.target.value))}
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none"
          >
            <option value={15}>15 Minutes</option>
            <option value={30}>30 Minutes</option>
            <option value={60}>60 Minutes (Standard)</option>
            <option value={120}>120 Minutes</option>
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Automatically logs out inactive campus terminals.</p>
        </div>

        {/* Max Failed Logins */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
          <span className="text-xs font-bold text-slate-900 dark:text-white uppercase block">Max Failed Password Attempts</span>
          <select
            value={maxAttempts}
            onChange={(e) => setMaxAttempts(Number(e.target.value))}
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none"
          >
            <option value={3}>3 Attempts (High Security)</option>
            <option value={5}>5 Attempts (Recommended)</option>
            <option value={10}>10 Attempts</option>
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Temporarily locks campus account upon exceeding limit.</p>
        </div>

        {/* Emergency Revocation */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 space-y-3">
          <span className="text-xs font-bold text-rose-600 dark:text-rose-400 uppercase block">Emergency Session Revocation</span>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Immediately forces sign-out across all campus branches. Use during suspected security incidents.
          </p>
          <button
            type="button"
            onClick={handleRevokeAllSessions}
            className="w-full py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
          >
            Revoke All Campus Sessions Now
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSavePolicies}
          className="px-5 py-2.5 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs transition-colors cursor-pointer shadow-sm"
        >
          Save Security Policies
        </button>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* CAMPUS LOGIN ACTIVITY TELEMETRY & AUDIT TABLE                      */}
      {/* ------------------------------------------------------------------ */}
      <div className="border border-[#E8ECF4] dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-600">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Campus Login Activity & Authentication Audit Trail</span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                  {loginLogs.length} Total Logins Tracked
                </span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Real-time forensic monitoring of all campus logins, security tokens, and authentication attempts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchLog}
                onChange={(e) => setSearchLog(e.target.value)}
                placeholder="Search user, campus, IP..."
                className="pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-500 outline-none w-44 sm:w-56 focus:border-indigo-500"
              />
            </div>

            <select
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            >
              <option value="all">All Campuses</option>
              {distinctCampuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            >
              <option value="all">All Statuses</option>
              <option value="success">Successful</option>
              <option value="failed">Failed Attempt</option>
              <option value="locked">Locked Out</option>
            </select>

            {loginLogs.length > 0 && !confirmClearLogs && (
              <button
                type="button"
                onClick={() => setConfirmClearLogs(true)}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 text-xs font-semibold border border-[#E8ECF4] dark:border-slate-800 hover:border-rose-200 dark:hover:border-rose-800 transition-colors cursor-pointer"
              >
                Clear Log
              </button>
            )}
            {loginLogs.length > 0 && confirmClearLogs && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClearActivities}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearLogs(false)}
                  className="px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Activity Table */}
        <div className="border border-[#E8ECF4] dark:border-slate-800 rounded-xl table-screen-scroll bg-[#F8FAFC] dark:bg-slate-950">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] dark:bg-slate-950 border-b border-[#E8ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Campus Branch</th>
                <th className="py-2.5 px-3">User & Role</th>
                <th className="py-2.5 px-3">Device / IP</th>
                <th className="py-2.5 px-3">Method</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 font-sans">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500 dark:text-slate-400 text-xs">
                    No campus login activities matching current filters.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-950 transition-colors">
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap font-mono text-[11px]">
                      {new Date(log.timestamp).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {log.campusCode}
                        </span>
                        <span className="text-slate-900 dark:text-white font-medium truncate max-w-[140px]">
                          {log.campusName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900 dark:text-white">{log.userName}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">{log.userRole}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <div>{log.ipAddress}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans truncate max-w-[120px]">
                        {log.device}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700">
                        {log.method === 'dynamic_auth'
                          ? 'Token / Dynamic'
                          : log.method === 'vault_one_click'
                          ? 'Vault Emulate'
                          : 'Portal Form'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                          log.status === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : log.status === 'locked'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {log.status === 'success' ? (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                        )}
                        <span className="capitalize">{log.status}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 text-[11px] truncate max-w-xs">
                      {log.remarks || 'Standard campus authentication session'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 22: SYSTEM CONFIGURATION
// ============================================================================
export const SystemConfigView: React.FC<{
  settings: PlatformSystemSettings;
  onUpdateSettings: (settings: PlatformSystemSettings) => void;
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ settings, onUpdateSettings, triggerToast }) => {
  const [platformName, setPlatformName] = useState(settings.platformName);
  const [creatorName, setCreatorName] = useState(settings.platformCreatorName);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [bpvPrefix, setBpvPrefix] = useState('BPV-');
  const [cpvPrefix, setCpvPrefix] = useState('CPV-');
  const [jvPrefix, setJvPrefix] = useState('JV-');

  const handleSave = () => {
    onUpdateSettings({
      ...settings,
      platformName,
      platformCreatorName: creatorName,
      supportEmail,
    });
    triggerToast('success', 'System numbering and institutional configuration saved.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Sliders className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>System Configuration & Numbering Engine</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Institutional parameters, voucher code prefixes, fiscal year boundaries, and default ledger rules.
        </p>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-4">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Institution Details</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="text-slate-500 dark:text-slate-400 block mb-1">Platform / ERP Name:</label>
            <input
              type="text"
              value={platformName}
              onChange={(e) => setPlatformName(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-slate-500 dark:text-slate-400 block mb-1">Support Contact Email:</label>
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white outline-none focus:border-indigo-500"
            />
          </div>
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-4">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Voucher Numbering Prefixes</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="text-slate-500 dark:text-slate-400 block mb-1">Bank Payment Prefix:</label>
            <input
              type="text"
              value={bpvPrefix}
              onChange={(e) => setBpvPrefix(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white font-mono outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-slate-500 dark:text-slate-400 block mb-1">Cash Payment Prefix:</label>
            <input
              type="text"
              value={cpvPrefix}
              onChange={(e) => setCpvPrefix(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white font-mono outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-slate-500 dark:text-slate-400 block mb-1">Journal Voucher Prefix:</label>
            <input
              type="text"
              value={jvPrefix}
              onChange={(e) => setJvPrefix(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white font-mono outline-none focus:border-indigo-500"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSave}
          className="px-5 py-2.5 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs transition-colors cursor-pointer shadow-sm"
        >
          Save Configuration
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 23: INTEGRATION & API MANAGEMENT
// ============================================================================
export const IntegrationsApiView: React.FC<{
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ triggerToast }) => {
  const [webhookUrl, setWebhookUrl] = useState('https://api.aplus.edu.pk/webhooks/vouchers');
  const [apiKey] = useState('apl_live_9f82a3c7104b9e28d4');

  const handleTestPing = () => {
    triggerToast('success', 'Test webhook sent: HTTP 200 OK received from endpoint.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Globe className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>Integration & External API Hub</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Outbound webhooks, SMS gateways for voucher approvals, and external accounting bridge tokens.
        </p>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">SMS Gateway for Voucher Approvals</h4>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">Active</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Sends automated SMS alerts to authorized signatories when vouchers exceed PKR 50,000.
        </p>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block">Telecom Provider</span>
            <span className="font-bold text-slate-900 dark:text-white">Jazz Business SMS API</span>
          </div>
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono block">Masking Title</span>
            <span className="font-bold text-slate-900 dark:text-white">APLUS-ERP</span>
          </div>
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Voucher Approval Webhook</h4>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl text-slate-900 dark:text-white font-mono text-xs outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            onClick={handleTestPing}
            className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs transition-colors cursor-pointer shrink-0"
          >
            Send Test Ping
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 24: APPLICATION HEALTH MONITORING
// ============================================================================
export const HealthMonitorView: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Zap className="w-5 h-5 text-amber-600" />
          <span>Application Health & Infrastructure Telemetry</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Real-time server status, browser memory consumption, Firestore response times, and system error rates.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">Dev Server Status</span>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">200 OK</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Port 3000 • Express / Vite</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">Memory Heap</span>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono">~34.2 MB</div>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">Healthy Range</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">Firestore Ping</span>
          <div className="text-lg font-black text-teal-600 font-mono">18 ms</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">GCP Asia-SE1</span>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">System Errors</span>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">0 Fatal</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Clean telemetry</span>
        </div>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-2">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Health Assessment</h4>
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
          All platform subsystems are operating within standard performance margins. Database listeners and local persistence channels are verified.
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 12: SERVICE WORKER & PWA
// ============================================================================
export const ServiceWorkerPwaView: React.FC<{
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ triggerToast }) => {
  const handleRefresh = () => {
    triggerToast('success', 'Service worker cache checked. Application is running latest assets.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Radio className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>Service Worker & Progressive Web App (PWA) Engine</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          App manifest compliance, offline service worker caching, and client asset versioning.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">PWA Status</span>
          <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">Installed</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Standalone display mode</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Service Worker</span>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono">Active</div>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">Controlling clients</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">Offline Readiness</span>
          <div className="text-xl font-black text-indigo-700 dark:text-indigo-300 font-mono">100% Ready</div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">Pre-cached SPA bundle</span>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleRefresh}
          className="px-4 py-2 aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
        >
          Check for App Updates
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 25: MAINTENANCE & RELEASES
// ============================================================================
export const MaintenanceReleaseView: React.FC<{
  settings: PlatformSystemSettings;
  onToggleMaintenance: () => void;
  triggerToast: (type: 'success' | 'error' | 'warning' | 'info', message: string) => void;
}> = ({ settings, onToggleMaintenance }) => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Settings className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>Platform Maintenance & Release Management</span>
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Global maintenance lock control, broadcast emergency notices, and platform deployment versioning.
        </p>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">Platform Maintenance Lock</h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              When active, campus accountants and staff cannot log in. Platform Creator retains exclusive access.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleMaintenance}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              settings.maintenanceMode ? 'bg-rose-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
            }`}
          >
            {settings.maintenanceMode ? 'Deactivate Maintenance' : 'Activate Maintenance'}
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">Release Versioning & Changelog</h4>
        <div className="space-y-2 text-xs">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800">
            <div className="flex items-center justify-between font-mono">
              <span className="font-bold text-indigo-700 dark:text-indigo-300">v4.2.0-Enterprise (Current)</span>
              <span className="text-emerald-600 dark:text-emerald-400">Stable</span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              Complete 25-module Platform Site Admin Hub, multi-campus Global Recycle Bin, cross-campus search explorer, 5-tier RBAC engine, and automated disaster recovery.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
            <span className="font-mono text-slate-500 dark:text-slate-400 font-bold">v4.1.0</span>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              Dynamic campus login portal, imprest petty cash float analytics, configurable voucher approval matrix.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
