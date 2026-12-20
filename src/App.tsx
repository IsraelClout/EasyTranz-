import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar.tsx';
import { LandingPage } from './components/LandingPage.tsx';
const CustomerCheckout = React.lazy(() => import('./components/CustomerCheckout.tsx').then(module => ({ default: module.CustomerCheckout })));
const BusinessPortal = React.lazy(() => import('./components/BusinessPortal.tsx').then(module => ({ default: module.BusinessPortal })));
const DeveloperPortal = React.lazy(() => import('./components/DeveloperPortal.tsx').then(module => ({ default: module.DeveloperPortal })));
const AdminDashboard = React.lazy(() => import('./components/AdminDashboard.tsx').then(module => ({ default: module.AdminDashboard })));
const BusinessRegistrationModal = React.lazy(() => import('./components/BusinessRegistrationModal.tsx').then(module => ({ default: module.BusinessRegistrationModal })));
import { PageNavigationBar } from './components/PageNavigationBar.tsx';
const GoogleWorkspacePanel = React.lazy(() => import('./components/GoogleWorkspacePanel.tsx').then(module => ({ default: module.GoogleWorkspacePanel })));
import { Business, EnvironmentMode } from './types/index.ts';

export default function App() {
  const [currentView, setCurrentView] = useState<'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace'>('home');
  const [currentBusinessId, setCurrentBusinessId] = useState<string>('ETZ-GH-8F29K7X4');
  const [environment, setEnvironment] = useState<EnvironmentMode>('test');
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [isDark, setIsDark] = useState(false);

  // Active in-memory merchant auth state (never persisted in localStorage)
  const [merchantToken, setMerchantToken] = useState<string | null>(null);
  const [activeBusinessSession, setActiveBusinessSession] = useState<{
    companyName: string;
    businessId: string;
    email?: string;
  } | null>(null);
  const [merchantStats, setMerchantStats] = useState<{
    totalVolumeGhs: string;
    transactionCount: number;
  } | null>(null);

  // Parse path or non-sensitive registration redirect on initial load
  useEffect(() => {
    // Purge legacy insecure localStorage session objects from pre-remediation builds
    try {
      localStorage.removeItem('easytranz_business_session');
    } catch {}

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

    const registeredBizStr = localStorage.getItem('easytranz_registered_business');
    if (registeredBizStr) {
      try {
        const parsed = JSON.parse(registeredBizStr);
        if (parsed && parsed.businessId) {
          setCurrentBusinessId(parsed.businessId);
        }
      } catch {}
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentView]);

  // Sync dark class on document element
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  // Verify Firestore connectivity on startup
  useEffect(() => {
    void import('./lib/firebase.ts').then(({ testFirestoreConnection }) => testFirestoreConnection());
  }, []);

  const handleBusinessRegistered = (business: Business, sessionToken?: string) => {
    setCurrentBusinessId(business.businessId);
    if (sessionToken) {
      setMerchantToken(sessionToken);
      setActiveBusinessSession({
        companyName: business.companyName,
        businessId: business.businessId,
        email: business.email,
      });
    }
    setCurrentView('business');
  };

  const handleSelectBusiness = (bId: string) => {
    setCurrentBusinessId(bId);
  };

  const handleMerchantAuthChange = (business: Business | null, token: string | null) => {
    setMerchantToken(token);
    if (business && token) {
      setCurrentBusinessId(business.businessId);
      setActiveBusinessSession({
        companyName: business.companyName,
        businessId: business.businessId,
        email: business.email,
      });
      setMerchantStats((prev) => ({
        totalVolumeGhs: ((business.totalVolume || 0) / 100).toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        transactionCount: prev?.transactionCount || 0,
      }));
    } else {
      setActiveBusinessSession(null);
      setMerchantStats(null);
    }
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
      <main className="flex-1"><React.Suspense fallback={<div role="status" className="et-wrap py-10">Loading workspace…</div>}>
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
            authToken={merchantToken}
            onAuthChange={handleMerchantAuthChange}
            onStatsChange={setMerchantStats}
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

        {currentView === 'workspace' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <GoogleWorkspacePanel
              businessId={currentBusinessId}
              companyName={activeBusinessSession?.companyName}
              totalVolumeGhs={merchantStats?.totalVolumeGhs}
              transactionCount={merchantStats?.transactionCount}
            />
          </div>
        )}
      </React.Suspense></main>

      {/* Business Registration Modal */}
      {showRegisterModal && <React.Suspense fallback={null}><BusinessRegistrationModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={handleBusinessRegistered}
      /></React.Suspense>}
    </div>
  );
}
