import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ShieldAlert, RefreshCw, Home } from 'lucide-react';
import { clearCacheAndHardReload } from '../utils/cacheRefresh';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled rendering error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    void clearCacheAndHardReload();
  };

  private handleClearAndRecover = () => {
    try {
      localStorage.removeItem('aplus_current_campus');
    } catch {}
    this.setState({ hasError: false, error: null, errorInfo: null });
    void clearCacheAndHardReload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex items-center justify-center p-4 selection:bg-indigo-600 selection:text-white">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-[0_20px_50px_-15px_rgba(99,102,241,0.12)] relative overflow-hidden space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>

            <div className="text-center space-y-1.5">
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {this.props.fallbackTitle || 'Workspace Recovery Screen'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                An unexpected view state was intercepted. The platform’s defensive resilience layer protected your data from corruption.
              </p>
            </div>

            {this.state.error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[11px] font-mono text-rose-800 dark:text-rose-200 overflow-auto max-h-36 space-y-1">
                <div className="font-bold text-rose-900 dark:text-rose-200">Error: {this.state.error.name}</div>
                <div>{this.state.error.message}</div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="flex-1 py-2.5 px-4 rounded-xl aurora-sidebar-active text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Reload Application</span>
              </button>
              <button
                type="button"
                onClick={this.handleClearAndRecover}
                className="py-2.5 px-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-[#E2E8F0] dark:border-slate-700"
              >
                <Home className="w-4 h-4" />
                <span>Reset View State</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
