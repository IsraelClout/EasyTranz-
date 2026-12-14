import React, { useState } from 'react';
import {
  CreditCard,
  Building2,
  Code2,
  ShieldCheck,
  Moon,
  Sun,
  Smartphone,
  Menu,
  X,
  Home,
  ShieldAlert,
  QrCode,
  Bell,
  Sparkles,
} from 'lucide-react';
import { EnvironmentMode } from '../types/index.ts';

interface Props {
  currentView: 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace';
  onChangeView: (view: 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace') => void;
  environment: EnvironmentMode;
  onToggleEnvironment: () => void;
  onOpenRegisterBusiness: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  activeBusinessSession?: { companyName: string; businessId: string } | null;
}

export const Navbar: React.FC<Props> = ({
  currentView,
  onChangeView,
  environment,
  onToggleEnvironment,
  onOpenRegisterBusiness,
  isDark,
  onToggleDark,
  activeBusinessSession,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (view: 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace') => {
    onChangeView(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/60 dark:border-slate-800/60 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark with circular avatar badge */}
        <button
          onClick={() => handleNavClick('home')}
          className="flex items-center gap-3 text-slate-900 dark:text-white font-bold text-base tracking-tight whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
        >
          <div className="w-9 h-9 rounded-full bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center text-white font-extrabold text-sm shadow-xs">
            ET
          </div>
          <div className="text-left leading-none">
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 block mb-0.5">
              Fintech Platform
            </span>
            <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white">
              EasyTranz
            </span>
          </div>
        </button>

        {/* Zone 2: Navigation Links (Desktop) */}
        <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <button
            onClick={() => handleNavClick('home')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'home' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => handleNavClick('business')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'business' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            Merchant Portal
          </button>
          <button
            onClick={() => handleNavClick('checkout')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'checkout' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            QR Checkout
          </button>
          <button
            onClick={() => handleNavClick('workspace')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'workspace' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            Google Workspace
          </button>
          <button
            onClick={() => handleNavClick('developer')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'developer' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            Developer API
          </button>
          <button
            onClick={() => handleNavClick('admin')}
            className={`hover:text-blue-600 dark:hover:text-cyan-400 transition-colors whitespace-nowrap shrink-0 ${
              currentView === 'admin' ? 'text-blue-600 dark:text-cyan-400 font-bold' : ''
            }`}
          >
            Admin Console
          </button>
        </nav>

        {/* Zone 3: Actions & Mobile Hamburger */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {/* Notification Bell with Mint Dot (Matching Vantage UI) */}
          <div
            className="relative p-2 rounded-full bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 border border-slate-200/60 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
            title="System & Payment Notifications Active"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-800" />
          </div>

          {/* Environment Mode Toggle */}
          <button
            onClick={onToggleEnvironment}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono font-bold rounded-full border transition-all ${
              environment === 'live'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800'
            }`}
            title="Toggle Test/Live Mode"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            <span className="uppercase">{environment}</span>
          </button>

          {/* Dark / Light Toggle */}
          <button
            onClick={onToggleDark}
            className="p-2 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border border-slate-200/60 dark:border-slate-700/60"
            title="Toggle Theme"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Primary CTA / Active Session */}
          {activeBusinessSession ? (
            <button
              onClick={() => handleNavClick('business')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all shadow-xs"
              title="Open My Business Portal"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="max-w-[130px] truncate">{activeBusinessSession.companyName}</span>
            </button>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <button
                onClick={() => handleNavClick('business')}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-cyan-400 rounded-full transition-colors"
              >
                Sign In
              </button>
              <button
                onClick={onOpenRegisterBusiness}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-all shadow-xs whitespace-nowrap shrink-0 hover:scale-[1.02]"
              >
                Register Business
              </button>
            </div>
          )}

          {/* Mobile Hamburger Toggle Button */}
          <button
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Dropdown Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 pt-3 pb-5 space-y-1 shadow-lg animate-in slide-in-from-top-2 duration-150">
          <div className="text-[11px] font-semibold text-slate-400 px-3 py-1 uppercase tracking-wider">
            Navigation Menu
          </div>
          <button
            onClick={() => handleNavClick('home')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'home'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Home className="w-4 h-4" />
            <span>Home & Overview</span>
          </button>

          <button
            onClick={() => handleNavClick('business')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'business'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Merchant Portal (QR & Revenue)</span>
          </button>

          <button
            onClick={() => handleNavClick('checkout')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'checkout'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>Customer QR Checkout</span>
          </button>

          <button
            onClick={() => handleNavClick('workspace')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'workspace'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-4 h-4 text-blue-600" />
            <span>Google Workspace Hub</span>
          </button>

          <button
            onClick={() => handleNavClick('developer')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'developer'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>Developer REST API & Webhooks</span>
          </button>

          <button
            onClick={() => handleNavClick('admin')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-xl text-left transition-colors ${
              currentView === 'admin'
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            <span>Administrator Console</span>
          </button>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            {activeBusinessSession ? (
              <button
                onClick={() => {
                  handleNavClick('business');
                }}
                className="w-full py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl transition-colors text-center border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center gap-2"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>My Portal ({activeBusinessSession.companyName})</span>
              </button>
            ) : (
              <>
                <button
                  onClick={() => {
                    handleNavClick('business');
                  }}
                  className="w-full py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-xl transition-colors text-center"
                >
                  Sign In to Business Portal
                </button>
                <button
                  onClick={() => {
                    onOpenRegisterBusiness();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors text-center"
                >
                  Register Business Account
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
