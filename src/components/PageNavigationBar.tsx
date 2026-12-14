import React from 'react';
import {
  Home,
  Building2,
  QrCode,
  Code2,
  ShieldAlert,
  ChevronRight,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { EnvironmentMode } from '../types/index.ts';

interface Props {
  currentView: 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace';
  onChangeView: (view: 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace') => void;
  environment: EnvironmentMode;
}

export const PageNavigationBar: React.FC<Props> = ({
  currentView,
  onChangeView,
  environment,
}) => {
  const pages: Array<{
    id: 'home' | 'business' | 'checkout' | 'workspace' | 'developer' | 'admin';
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'home',
      label: 'Home & Overview',
      description: 'Public Website',
      icon: Home,
    },
    {
      id: 'business',
      label: 'Merchant Portal',
      description: 'QR & Transactions',
      icon: Building2,
    },
    {
      id: 'checkout',
      label: 'Customer QR Checkout',
      description: 'Live MoMo Payment',
      icon: QrCode,
    },
    {
      id: 'workspace',
      label: 'Google Workspace',
      description: 'Docs, Drive, Gmail, Forms',
      icon: Sparkles,
    },
    {
      id: 'developer',
      label: 'Developer API',
      description: 'Keys & Webhooks',
      icon: Code2,
    },
    {
      id: 'admin',
      label: 'Admin Console',
      description: 'KYC & AI Risk',
      icon: ShieldAlert,
    },
  ];

  const currentPage = pages.find((p) => p.id === currentView) || pages[0];

  return (
    <div className="bg-white/70 dark:bg-slate-900/70 border-b border-slate-200/60 dark:border-slate-800/60 backdrop-blur-md sticky top-16 z-30 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Breadcrumb & Current Context */}
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-400 dark:text-slate-500">EasyTranz</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" />
            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <currentPage.icon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{currentPage.label}</span>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:inline">
              {currentPage.description}
            </span>
          </div>

          {/* Quick-Switch Segmented Navigation Bar */}
          <div className="flex items-center gap-1 p-1 bg-slate-100/80 dark:bg-slate-800/80 rounded-full border border-slate-200/60 dark:border-slate-700/60 overflow-x-auto scrollbar-none">
            {pages.map((page) => {
              const Icon = page.icon;
              const isActive = currentView === page.id;
              return (
                <button
                  key={page.id}
                  onClick={() => onChangeView(page.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title={`Navigate to ${page.label}`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                  <span>{page.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
