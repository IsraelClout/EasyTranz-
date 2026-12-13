import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { CustomerCheckout } from './components/CustomerCheckout.tsx';
import { BusinessPortal } from './components/BusinessPortal.tsx';
import { DeveloperPortal } from './components/DeveloperPortal.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { BusinessRegistrationModal } from './components/BusinessRegistrationModal.tsx';
import { PageNavigationBar } from './components/PageNavigationBar.tsx';
import { Business, EnvironmentMode } from './types/index.ts';

export default function App() {
  const [currentView, setCurrentView] = useState<'home' | 'business' | 'developer' | 'checkout' | 'admin'>('home');
  const [currentBusinessId, setCurrentBusinessId] = useState<string>('ETZ-GH-8F29K7X4');
  const [environment, setEnvironment] = useState<EnvironmentMode>('test');
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [isDark, setIsDark] = useState(false);

  // Active business session state
  const [activeBusinessSession, setActiveBusinessSession] = useState<{
    companyName: string;
    businessId: string;
    email?: string;
  } | null>(() => {
    try {
      const sessionStr = localStorage.getItem('easytranz_business_session');
      if (sessionStr) {
        return JSON.parse(sessionStr);
      }
    } catch (e) {}
    return null;
  });

  // Parse path or auto-redirect on initial load / website reopen
  useEffect(() => {
    const pathname = window.location.pathname;
    if (pathname.startsWith('/pay/')) {
      const parts = pathname.split('/');
      const bId = parts[2];
      if (bId && bId !== 'simulator') {
        setCurrentBusinessId(bId);
      }
      setCurrentView('checkout');
      return;
    }

    // Direct redirection for businesses:
    // If a business is logged in or has registered previously on this device,
    // directly take them to their business portal login / account page upon reopening the website!
    const activeSessionStr = localStorage.getItem('easytranz_business_session');
    const hasRegistered = localStorage.getItem('easytranz_has_business_registered');
    const registeredBizStr = localStorage.getItem('easytranz_registered_business');

    if (activeSessionStr) {
      try {
        const parsed = JSON.parse(activeSessionStr);
        if (parsed && parsed.businessId) {
          setCurrentBusinessId(parsed.businessId);
          setActiveBusinessSession(parsed);
          setCurrentView('business'); // Directly on account page!
          return;
        }
      } catch (e) {}
    }

    if (hasRegistered === 'true' || registeredBizStr) {
      if (registeredBizStr) {
        try {
          const parsed = JSON.parse(registeredBizStr);
          if (parsed && parsed.businessId) {
            setCurrentBusinessId(parsed.businessId);
          }
        } catch (e) {}
      }
      // Directs them straight to login to their portal or account page
      setCurrentView('business');
      return;
    }
  }, []);

  // Sync dark class on document element
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const handleBusinessRegistered = (business: Business) => {
    setCurrentBusinessId(business.businessId);
    const sessionObj = {
      companyName: business.companyName,
      businessId: business.businessId,
      email: business.email,
    };
    setActiveBusinessSession(sessionObj);
    setCurrentView('business'); // Directly directed to their account page!
  };

  const handleSelectBusiness = (bId: string) => {
    setCurrentBusinessId(bId);
    try {
      const sessionStr = localStorage.getItem('easytranz_business_session');
      if (sessionStr) {
        const parsed = JSON.parse(sessionStr);
        if (parsed.businessId === bId) {
          setActiveBusinessSession(parsed);
        }
      }
    } catch (e) {}
  };

  const handleOpenCheckout = (bId?: string) => {
    if (bId) setCurrentBusinessId(bId);
    setCurrentView('checkout');
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors selection:bg-blue-600 selection:text-white">
      {/* Unified Top Bar */}
      <Navbar
        currentView={currentView}
        onChangeView={setCurrentView}
        environment={environment}
        onToggleEnvironment={() =>
          setEnvironment((prev) => (prev === 'test' ? 'live' : 'test'))
        }
        onOpenRegisterBusiness={() => setShowRegisterModal(true)}
        isDark={isDark}
        onToggleDark={() => setIsDark((prev) => !prev)}
        activeBusinessSession={activeBusinessSession}
      />

      {/* Universal Page Navigation Bar (Persistent on all pages) */}
      <PageNavigationBar
        currentView={currentView}
        onChangeView={setCurrentView}
        environment={environment}
      />

      {/* Main View Router */}
      <main className="flex-1">
        {currentView === 'home' && (
          <LandingPage
            onOpenRegister={() => setShowRegisterModal(true)}
            onOpenCheckout={() => handleOpenCheckout(currentBusinessId)}
            onOpenDeveloper={() => setCurrentView('developer')}
            onOpenAdmin={() => setCurrentView('admin')}
            onOpenBusinessPortal={() => setCurrentView('business')}
          />
        )}

        {currentView === 'business' && (
          <BusinessPortal
            currentBusinessId={currentBusinessId}
            onSelectBusiness={handleSelectBusiness}
            onOpenCheckout={(bId) => handleOpenCheckout(bId)}
            onOpenRegisterBusiness={() => setShowRegisterModal(true)}
            onNavigateHome={() => setCurrentView('home')}
          />
        )}

        {currentView === 'checkout' && (
          <div className="py-6">
            <CustomerCheckout
              businessId={currentBusinessId}
              environment={environment}
              onToggleEnvironment={() =>
                setEnvironment((prev) => (prev === 'test' ? 'live' : 'test'))
              }
              onNavigateHome={() => setCurrentView('home')}
            />
          </div>
        )}

        {currentView === 'developer' && <DeveloperPortal />}

        {currentView === 'admin' && <AdminDashboard />}
      </main>

      {/* Business Registration Modal */}
      <BusinessRegistrationModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={handleBusinessRegistered}
      />
    </div>
  );
}
