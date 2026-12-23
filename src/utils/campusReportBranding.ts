import type { PettyCashExpenseReportSignatures } from './pettyCashExpenseReportExport';
import {
  loadCampusReportBrandingFromCloud,
  saveCampusReportBrandingToCloud,
} from '../services/firebaseSync';

export const CAMPUS_REPORT_BRANDING_STORAGE_KEY = 'aplus_campus_report_branding_v1';
export const CAMPUS_REPORT_BRANDING_EVENT = 'aplus-campus-report-branding-changed';

export interface CampusReportBranding {
  organizationName?: string;
  subTitle?: string;
  logoUrl?: string;
  signatures?: PettyCashExpenseReportSignatures;
  updatedAt?: string;
}

export type CampusReportBrandingMap = Record<string, CampusReportBranding>;

export function readCampusReportBrandingMap(): CampusReportBrandingMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CAMPUS_REPORT_BRANDING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CampusReportBrandingMap) : {};
  } catch {
    return {};
  }
}

export function getCampusReportBranding(campusId?: string): CampusReportBranding | null {
  const key = String(campusId || '').trim();
  if (!key) return null;
  const map = readCampusReportBrandingMap();
  return map[key] || null;
}

export function saveCampusReportBranding(
  campusId: string,
  branding: CampusReportBranding | null
): CampusReportBrandingMap {
  const key = String(campusId || '').trim();
  const current = readCampusReportBrandingMap();
  const next: CampusReportBrandingMap = { ...current };
  if (key) {
    if (!branding) {
      delete next[key];
    } else {
      next[key] = {
        organizationName: branding.organizationName?.trim() || '',
        subTitle: branding.subTitle?.trim() || '',
        logoUrl: branding.logoUrl?.trim() || '',
        signatures: {
          preparedBy: branding.signatures?.preparedBy?.trim() || '',
          preparedByTitle: branding.signatures?.preparedByTitle?.trim() || '',
          checkedBy: branding.signatures?.checkedBy?.trim() || '',
          checkedByTitle: branding.signatures?.checkedByTitle?.trim() || '',
          approvedBy: branding.signatures?.approvedBy?.trim() || '',
          approvedByTitle: branding.signatures?.approvedByTitle?.trim() || '',
        },
        updatedAt: new Date().toISOString(),
      };
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CAMPUS_REPORT_BRANDING_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    try {
      window.dispatchEvent(new CustomEvent(CAMPUS_REPORT_BRANDING_EVENT, { detail: next }));
    } catch {}
  }

  void saveCampusReportBrandingToCloud(next);
  return next;
}

let cloudFetchStarted = false;

export async function syncCampusReportBrandingFromCloud(): Promise<CampusReportBrandingMap> {
  const local = readCampusReportBrandingMap();
  try {
    const remote = await loadCampusReportBrandingFromCloud();
    if (!remote || typeof remote !== 'object') return local;
    const merged: CampusReportBrandingMap = { ...local };
    for (const [campusId, entry] of Object.entries(remote)) {
      if (!entry || typeof entry !== 'object') continue;
      const existing = merged[campusId];
      const remoteTs = Date.parse(String((entry as CampusReportBranding).updatedAt || '')) || 0;
      const localTs = Date.parse(String(existing?.updatedAt || '')) || 0;
      if (!existing || remoteTs >= localTs) {
        merged[campusId] = entry as CampusReportBranding;
      }
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(CAMPUS_REPORT_BRANDING_STORAGE_KEY, JSON.stringify(merged));
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent(CAMPUS_REPORT_BRANDING_EVENT, { detail: merged }));
      } catch {}
    }
    return merged;
  } catch {
    return local;
  }
}

export function ensureCampusReportBrandingLoadedOnce(): void {
  if (cloudFetchStarted || typeof window === 'undefined') return;
  cloudFetchStarted = true;
  void syncCampusReportBrandingFromCloud();
}

export function resolveEffectiveCampusReportBranding(params: {
  campusId?: string;
  fallbackOrgName?: string;
  fallbackSubTitle?: string;
  fallbackLogoUrl?: string;
  fallbackSignatures?: PettyCashExpenseReportSignatures;
  brandingMap?: CampusReportBrandingMap;
}): {
  organizationName: string;
  subTitle: string;
  logoUrl: string;
  signatures: Required<PettyCashExpenseReportSignatures>;
  isCustomized: boolean;
} {
  const map = params.brandingMap || readCampusReportBrandingMap();
  const custom = params.campusId ? map[params.campusId] : undefined;
  const fbSig = params.fallbackSignatures || {};
  const cSig = custom?.signatures || {};

  const organizationName =
    custom?.organizationName?.trim() || params.fallbackOrgName?.trim() || 'A+ School System';
  const subTitle =
    custom?.subTitle?.trim() || params.fallbackSubTitle?.trim() || 'Accounts & Finance Department';
  const logoUrl = custom?.logoUrl?.trim() || params.fallbackLogoUrl?.trim() || '';

  return {
    organizationName,
    subTitle,
    logoUrl,
    signatures: {
      preparedBy: cSig.preparedBy?.trim() || fbSig.preparedBy?.trim() || 'Campus Accountant',
      preparedByTitle:
        cSig.preparedByTitle?.trim() || fbSig.preparedByTitle?.trim() || 'Accountant / Cash Custodian',
      checkedBy: cSig.checkedBy?.trim() || fbSig.checkedBy?.trim() || 'Internal Auditor',
      checkedByTitle:
        cSig.checkedByTitle?.trim() || fbSig.checkedByTitle?.trim() || 'Internal Auditor / Compliance Officer',
      approvedBy: cSig.approvedBy?.trim() || fbSig.approvedBy?.trim() || 'Director / Authorized Signatory',
      approvedByTitle:
        cSig.approvedByTitle?.trim() || fbSig.approvedByTitle?.trim() || 'Director / Authorized Signatory',
    },
    isCustomized: Boolean(custom),
  };
}
