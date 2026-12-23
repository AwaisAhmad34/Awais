import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FilePlus2,
  Wallet,
  CheckSquare,
  Menu,
} from 'lucide-react';
import { resolveModuleTabFromPath } from '../utils/appRoutes';

interface NavTabItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  isDrawerTrigger?: boolean;
}

const MOBILE_NAV_ITEMS: NavTabItem[] = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'transaction', label: 'Voucher', icon: FilePlus2 },
  { id: 'pettycash', label: 'Petty Cash', icon: Wallet },
  { id: 'alltransactions', label: 'Audit', icon: CheckSquare },
  { id: '__menu__', label: 'More', icon: Menu, isDrawerTrigger: true },
];

export const MobileBottomNav: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    return resolveModuleTabFromPath(window.location.pathname) || 'dashboard';
  });

  useEffect(() => {
    const syncFromPath = () => {
      const resolved = resolveModuleTabFromPath(window.location.pathname);
      if (resolved) setActiveTab(resolved);
    };
    const handleTabEvent = (ev: Event) => {
      const tab = (ev as CustomEvent<{ tab?: string }>).detail?.tab;
      if (tab) setActiveTab(tab);
    };

    window.addEventListener('popstate', syncFromPath);
    window.addEventListener('aplus-navigate-tab', handleTabEvent);
    window.addEventListener('aplus-active-tab-changed', handleTabEvent);
    return () => {
      window.removeEventListener('popstate', syncFromPath);
      window.removeEventListener('aplus-navigate-tab', handleTabEvent);
      window.removeEventListener('aplus-active-tab-changed', handleTabEvent);
    };
  }, []);

  const handlePress = (item: NavTabItem) => {
    if (item.isDrawerTrigger) {
      window.dispatchEvent(new CustomEvent('aplus-open-mobile-drawer'));
      return;
    }
    setActiveTab(item.id);
    window.dispatchEvent(new CustomEvent('aplus-navigate-tab', { detail: { tab: item.id } }));
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  return (
    <nav
      aria-label="Mobile Navigation"
      data-testid="mobile-bottom-nav"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-[#E8ECF4] dark:border-slate-800 pb-safe print:hidden"
    >
      <div className="grid grid-cols-5 h-16 max-w-xl mx-auto px-1">
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = !item.isDrawerTrigger && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handlePress(item)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer select-none active:scale-95 ${
                isActive
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <div
                className={`flex items-center justify-center w-10 h-7 rounded-full transition-colors ${
                  isActive ? 'bg-indigo-50 dark:bg-indigo-950/70' : 'bg-transparent'
                }`}
              >
                <Icon className="w-[19px] h-[19px]" />
              </div>
              <span
                className={`text-[10px] leading-tight tracking-tight whitespace-nowrap ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
