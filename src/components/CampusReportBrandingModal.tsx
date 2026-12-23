import React, { useEffect, useState } from 'react';
import { Building2, ImagePlus, RotateCcw, Save, Settings2, Trash2, X } from 'lucide-react';
import {
  ensureCampusReportBrandingLoadedOnce,
  getCampusReportBranding,
  resolveEffectiveCampusReportBranding,
  saveCampusReportBranding,
} from '../utils/campusReportBranding';
import type { PettyCashExpenseReportSignatures } from '../utils/pettyCashExpenseReportExport';

export interface CampusReportBrandingModalProps {
  campusId: string;
  campusName?: string;
  campuses?: Array<{ id: string; name: string; code?: string }>;
  canSwitchCampus?: boolean;
  fallbackOrgName?: string;
  fallbackSubTitle?: string;
  fallbackLogoUrl?: string;
  fallbackSignatures?: PettyCashExpenseReportSignatures;
  onSaved?: () => void;
  buttonClassName?: string;
  compact?: boolean;
}

export const CampusReportBrandingButton: React.FC<CampusReportBrandingModalProps> = ({
  campusId,
  campusName,
  campuses = [],
  canSwitchCampus = false,
  fallbackOrgName,
  fallbackSubTitle,
  fallbackLogoUrl,
  fallbackSignatures,
  onSaved,
  buttonClassName = '',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [targetCampusId, setTargetCampusId] = useState(campusId);
  const [orgName, setOrgName] = useState('');
  const [subTitle, setSubTitle] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [preparedBy, setPreparedBy] = useState('');
  const [preparedByTitle, setPreparedByTitle] = useState('');
  const [checkedBy, setCheckedBy] = useState('');
  const [checkedByTitle, setCheckedByTitle] = useState('');
  const [approvedBy, setApprovedBy] = useState('');
  const [approvedByTitle, setApprovedByTitle] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    ensureCampusReportBrandingLoadedOnce();
  }, []);

  useEffect(() => {
    if (!open) return;
    const nextId = campusId && campusId !== 'all' ? campusId : campuses[0]?.id || campusId;
    setTargetCampusId(nextId);
  }, [open, campusId, campuses]);

  useEffect(() => {
    if (!open || !targetCampusId) return;
    const effective = resolveEffectiveCampusReportBranding({
      campusId: targetCampusId,
      fallbackOrgName,
      fallbackSubTitle,
      fallbackLogoUrl,
      fallbackSignatures,
    });
    setOrgName(effective.organizationName);
    setSubTitle(effective.subTitle);
    setLogoUrl(effective.logoUrl);
    setPreparedBy(effective.signatures.preparedBy);
    setPreparedByTitle(effective.signatures.preparedByTitle);
    setCheckedBy(effective.signatures.checkedBy);
    setCheckedByTitle(effective.signatures.checkedByTitle);
    setApprovedBy(effective.signatures.approvedBy);
    setApprovedByTitle(effective.signatures.approvedByTitle);
    setSavedNotice('');
  }, [open, targetCampusId, fallbackOrgName, fallbackSubTitle, fallbackLogoUrl, fallbackSignatures]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setSavedNotice('Please select a logo image smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (!targetCampusId || targetCampusId === 'all') return;
    saveCampusReportBranding(targetCampusId, {
      organizationName: orgName,
      subTitle,
      logoUrl,
      signatures: {
        preparedBy,
        preparedByTitle,
        checkedBy,
        checkedByTitle,
        approvedBy,
        approvedByTitle,
      },
    });
    setSavedNotice('Saved for this campus and synced to cloud.');
    onSaved?.();
    setTimeout(() => {
      setOpen(false);
    }, 650);
  };

  const handleReset = () => {
    if (!targetCampusId || targetCampusId === 'all') return;
    saveCampusReportBranding(targetCampusId, null);
    setSavedNotice('Reset to organization defaults.');
    onSaved?.();
    setTimeout(() => {
      setOpen(false);
    }, 550);
  };

  const activeCampusObj = campuses.find((c) => c.id === targetCampusId);
  const displayCampusName =
    activeCampusObj?.name || campusName || targetCampusId || 'Assigned Campus';
  const hasCustom = Boolean(getCampusReportBranding(campusId));

  return (
    <>
      <button
        type="button"
        data-testid="campus-report-branding-btn"
        onClick={() => setOpen(true)}
        title="Customize this campus report header, logo, and default signatures"
        className={
          buttonClassName ||
          `inline-flex items-center gap-1.5 rounded border font-bold transition-colors cursor-pointer ${
            hasCustom
              ? 'bg-[#edf6b6]/70 dark:bg-lime-950/50 border-[#94b83d] text-slate-900 dark:text-lime-200 hover:bg-[#edf6b6]'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
          } ${compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'}`
        }
      >
        <Settings2 className="w-3.5 h-3.5 shrink-0" />
        <span>Report Branding</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setOpen(false)}
        >
          <div
            data-testid="campus-report-branding-modal"
            className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold">Campus Report Header &amp; Signatures</h3>
                <p className="text-[11px] text-slate-300">
                  Applies to Petty Cash, Voucher Ledger, and Financial Report PDF &amp; Excel exports
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <Building2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-bold text-slate-700 dark:text-slate-200">Campus:</span>
                {canSwitchCampus && campuses.length > 0 ? (
                  <select
                    value={targetCampusId}
                    onChange={(e) => setTargetCampusId(e.target.value)}
                    className="flex-1 min-w-[200px] px-2.5 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold"
                  >
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.code ? `(${c.code})` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="font-bold text-emerald-800 dark:text-emerald-300">
                    {displayCampusName}
                  </span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Report Header Title
                  </label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g. A+ School System"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Department / Subtitle
                  </label>
                  <input
                    type="text"
                    value={subTitle}
                    onChange={(e) => setSubTitle(e.target.value)}
                    placeholder="e.g. Accounts & Finance Department"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-700 dark:text-slate-200">
                    Campus Report Logo (URL or Upload)
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload Logo</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl('')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {logoUrl && (
                    <img
                      src={logoUrl}
                      alt="Campus logo preview"
                      className="w-12 h-12 rounded-full object-contain border border-slate-300 bg-white p-0.5 shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://... or upload an image above"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-slate-700 dark:text-slate-200">
                  Default Signatures (shown only when Show Signatures is turned on)
                </div>
                <div className="grid sm:grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">Slot 1 · Prepared By</div>
                    <input
                      type="text"
                      value={preparedBy}
                      onChange={(e) => setPreparedBy(e.target.value)}
                      placeholder="Name"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                    />
                    <input
                      type="text"
                      value={preparedByTitle}
                      onChange={(e) => setPreparedByTitle(e.target.value)}
                      placeholder="Title"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px]"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">Slot 2 · Checked By</div>
                    <input
                      type="text"
                      value={checkedBy}
                      onChange={(e) => setCheckedBy(e.target.value)}
                      placeholder="Name"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                    />
                    <input
                      type="text"
                      value={checkedByTitle}
                      onChange={(e) => setCheckedByTitle(e.target.value)}
                      placeholder="Title"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px]"
                    />
                  </div>
                  <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">Slot 3 · Approved By</div>
                    <input
                      type="text"
                      value={approvedBy}
                      onChange={(e) => setApprovedBy(e.target.value)}
                      placeholder="Name"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                    />
                    <input
                      type="text"
                      value={approvedByTitle}
                      onChange={(e) => setApprovedByTitle(e.target.value)}
                      placeholder="Title"
                      className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px]"
                    />
                  </div>
                </div>
              </div>

              {savedNotice && (
                <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 text-emerald-800 dark:text-emerald-200 font-bold">
                  {savedNotice}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="save-campus-report-branding-btn"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#7ca22a] hover:bg-[#6a8c22] text-white font-bold text-xs shadow-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Campus Branding</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
