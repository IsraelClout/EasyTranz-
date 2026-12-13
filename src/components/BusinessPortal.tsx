import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  TrendingUp,
  CreditCard,
  QrCode,
  ArrowUpRight,
  Download,
  RotateCw,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Building2,
  Eye,
  ShieldAlert,
  ShieldCheck,
  Send,
  FileSpreadsheet,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  Bell,
  ShoppingCart,
  Zap,
  Navigation,
  ArrowDownLeft,
  Wallet,
  ArrowLeft,
  Lock,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { Business, Transaction, Settlement } from '../types/index.ts';
import { SkeletonStatCard, SkeletonTable } from './common/SkeletonLoader.tsx';

interface Props {
  currentBusinessId: string;
  onSelectBusiness: (businessId: string) => void;
  onOpenCheckout: (businessId: string) => void;
  onOpenRegisterBusiness?: () => void;
  onNavigateHome?: () => void;
}

export const BusinessPortal: React.FC<Props> = ({
  currentBusinessId,
  onSelectBusiness,
  onOpenCheckout,
  onOpenRegisterBusiness,
  onNavigateHome,
}) => {
  const [business, setBusiness] = useState<Business | null>(null);
  const [allBusinesses, setAllBusinesses] = useState<Business[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [loading, setLoading] = useState(true);

  // Tabs: overview, qr, transactions, settlements, security, profile
  const [activeTab, setActiveTab] = useState<'overview' | 'qr' | 'transactions' | 'settlements' | 'security' | 'profile'>('overview');

  // Filter & Search
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Actions
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementType, setSettlementType] = useState<'momo' | 'bank'>('momo');
  const [settlementAccount, setSettlementAccount] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isRotatingQr, setIsRotatingQr] = useState(false);

  // Security & MFA State
  const [mfaStatus, setMfaStatus] = useState<any>(null);
  const [mfaEnrollData, setMfaEnrollData] = useState<any>(null);
  const [mfaQrDataUrl, setMfaQrDataUrl] = useState<string>('');
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isEnrollingMfa, setIsEnrollingMfa] = useState(false);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);

  // Refund Modal
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Business Authentication State
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    return !!localStorage.getItem('easytranz_business_session');
  });

  const [registeredBusinessInfo, setRegisteredBusinessInfo] = useState<{
    companyName?: string;
    businessId?: string;
    email?: string;
    ownerName?: string;
  } | null>(() => {
    const reg = localStorage.getItem('easytranz_registered_business');
    if (reg) {
      try {
        return JSON.parse(reg);
      } catch (e) {}
    }
    return null;
  });

  const [loginIdentifier, setLoginIdentifier] = useState<string>(() => {
    const reg = localStorage.getItem('easytranz_registered_business');
    if (reg) {
      try {
        const parsed = JSON.parse(reg);
        return parsed.email || parsed.businessId || '';
      } catch (e) {}
    }
    return '';
  });

  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginLoading, setLoginLoading] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Check session on mount or if currentBusinessId changes
  useEffect(() => {
    const sessionStr = localStorage.getItem('easytranz_business_session');
    if (sessionStr) {
      try {
        const session = JSON.parse(sessionStr);
        if (session && session.businessId) {
          setIsLoggedIn(true);
        }
      } catch (e) {}
    }
  }, []);

  const handleBusinessLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginIdentifier || !loginPassword) {
      setLoginError('Please enter your business email/ID and password.');
      return;
    }

    setLoginLoading(true);
    setLoginError(null);

    try {
      const res = await fetch('/api/business/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: loginIdentifier, password: loginPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed. Please check your credentials.');
      }

      // Establish persistent session and mark that this device is registered
      const sessionObj = {
        businessId: data.business.businessId,
        email: data.business.email,
        companyName: data.business.companyName,
        ownerName: data.business.ownerName,
      };

      localStorage.setItem('easytranz_business_session', JSON.stringify(sessionObj));
      localStorage.setItem('easytranz_has_business_registered', 'true');
      localStorage.setItem('easytranz_registered_business', JSON.stringify(sessionObj));

      setIsLoggedIn(true);
      setBusiness(data.business);
      onSelectBusiness(data.business.businessId);
      loadBusinessData(data.business.businessId);
    } catch (err: any) {
      setLoginError(err.message || 'Authentication failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem('easytranz_business_session');
    setIsLoggedIn(false);
    setLoginPassword('');
    setLoginError(null);
  };

  useEffect(() => {
    loadAllBusinesses();
  }, []);

  useEffect(() => {
    if (currentBusinessId) {
      loadBusinessData(currentBusinessId);
    }
  }, [currentBusinessId]);

  const loadAllBusinesses = async () => {
    try {
      const res = await fetch('/api/businesses');
      const data = await res.json();
      setAllBusinesses(data);
    } catch (e) {
      console.error(e);
    }
  };

  const loadBusinessData = async (bId: string) => {
    setLoading(true);
    try {
      const [bRes, txRes, setRes] = await Promise.all([
        fetch(`/api/business/${bId}`),
        fetch(`/api/business/${bId}/transactions`),
        fetch(`/api/business/${bId}/settlements`),
      ]);

      const bData = await bRes.json();
      const txData = await txRes.json();
      const setData = await setRes.json();

      setBusiness(bData);
      setTransactions(Array.isArray(txData) ? txData : []);
      setSettlements(Array.isArray(setData) ? setData : []);

      // Generate dynamic QR code canvas & URL
      const fullCheckoutUrl = `${window.location.origin}/pay/${bData.businessId}`;
      const url = await QRCode.toDataURL(fullCheckoutUrl, {
        width: 320,
        margin: 2,
        color: {
          dark: '#0F172A',
          light: '#FFFFFF',
        },
      });
      setQrDataUrl(url);
      loadSecurityData(bData.businessId);
    } catch (e) {
      console.error('Failed to load merchant data', e);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyBusinessId = () => {
    if (business) {
      navigator.clipboard.writeText(business.businessId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const handleRotateQr = async () => {
    if (!business) return;
    setIsRotatingQr(true);
    try {
      const res = await fetch(`/api/business/${business.businessId}/rotate-qr`, { method: 'POST' });
      const data = await res.json();
      if (data.status === 'success') {
        setBusiness(data.business);
        const fullCheckoutUrl = `${window.location.origin}/pay/${data.business.businessId}`;
        const url = await QRCode.toDataURL(fullCheckoutUrl, { width: 320, margin: 2 });
        setQrDataUrl(url);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsRotatingQr(false);
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !business) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `EasyTranz-QR-${business.businessId}.png`;
    a.click();
  };

  const handleRequestSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !settlementAmount) return;

    try {
      const pesewas = Math.round(parseFloat(settlementAmount) * 100);
      const res = await fetch(`/api/business/${business.businessId}/settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: pesewas,
          destinationAccount: settlementAccount || business.momoNumber,
          type: settlementType,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setShowSettlementModal(false);
        setSettlementAmount('');
        loadBusinessData(business.businessId);
      } else {
        alert(data.error || 'Settlement request failed');
      }
    } catch (e: any) {
      alert(e.message);
    }
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !selectedTx || !refundReason) return;
    setIsRefunding(true);

    try {
      const res = await fetch(`/api/business/${business.businessId}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionReference: selectedTx.reference,
          reason: refundReason,
        }),
      });

      if (res.ok) {
        setShowRefundModal(false);
        setRefundReason('');
        loadBusinessData(business.businessId);
      } else {
        const d = await res.json();
        alert(d.error || 'Refund request failed');
      }
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsRefunding(false);
    }
  };

  const handleExportCsv = () => {
    if (!transactions.length) return;
    const headers = 'Reference,Amount(GHS),Currency,Channel,Status,CustomerPhone,Timestamp\n';
    const rows = transactions
      .map(
        (t) =>
          `"${t.reference}",${(t.amount / 100).toFixed(2)},"${t.currency}","${t.channel}","${t.status}","${t.customerPhone || ''}","${t.createdAt}"`
      )
      .join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `easytranz-transactions-${business?.businessId}.csv`;
    a.click();
  };

  const loadSecurityData = async (bId: string) => {
    try {
      const [mfaRes, sessRes] = await Promise.all([
        fetch('/api/auth/mfa/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: bId, userType: 'merchant' }),
        }),
        fetch(`/api/auth/sessions/${bId}`),
      ]);

      if (mfaRes.ok) {
        const mfaData = await mfaRes.json();
        setMfaStatus(mfaData);
      }
      if (sessRes.ok) {
        const sessData = await sessRes.json();
        setActiveSessions(Array.isArray(sessData) ? sessData : []);
      }
    } catch (err) {
      console.error('Error loading security data:', err);
    }
  };

  const handleStartMfaEnroll = async () => {
    if (!business) return;
    setIsEnrollingMfa(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: business.businessId, email: business.email, userType: 'merchant' }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaEnrollData(data);
        const qrUrl = await QRCode.toDataURL(data.otpauthUrl, { width: 220, margin: 2 });
        setMfaQrDataUrl(qrUrl);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Failed to initiate MFA enrollment.' });
      }
    } catch (e: any) {
      setMfaMsg({ type: 'error', text: e.message });
    } finally {
      setIsEnrollingMfa(false);
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !totpVerifyCode) return;
    try {
      const res = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: business.businessId, code: totpVerifyCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaMsg({ type: 'success', text: 'Two-factor authentication successfully enabled!' });
        setMfaEnrollData(null);
        setTotpVerifyCode('');
        loadSecurityData(business.businessId);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Invalid 6-digit verification code.' });
      }
    } catch (e: any) {
      setMfaMsg({ type: 'error', text: e.message });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await fetch('/api/auth/sessions/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      if (business) loadSecurityData(business.businessId);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!business) return;
    try {
      await fetch('/api/auth/sessions/revoke-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: business.businessId }),
      });
      loadSecurityData(business.businessId);
    } catch (e) {
      console.error(e);
    }
  };

  const filteredTransactions = transactions.filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        t.reference.toLowerCase().includes(q) ||
        (t.customerName && t.customerName.toLowerCase().includes(q)) ||
        (t.customerPhone && t.customerPhone.includes(q))
      );
    }
    return true;
  });

  if (!isLoggedIn) {
    return (
      <div className="max-w-md mx-auto my-10 p-4">
        {onNavigateHome && (
          <div className="mb-4">
            <button
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Public Website</span>
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          {/* Header */}
          <div className="p-7 text-center border-b border-slate-100 dark:border-slate-800/80">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3 shadow-xs">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Business Portal Login
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Sign in to manage your company revenue, generate dynamic QR codes, and trigger wallet settlements.
            </p>
          </div>

          {registeredBusinessInfo && (
            <div className="mx-6 mt-5 p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40 rounded-2xl flex items-center gap-2.5">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <div className="text-xs text-slate-700 dark:text-slate-300 flex-1 leading-tight">
                Welcome back! Account found for <strong className="font-bold text-slate-900 dark:text-white">{registeredBusinessInfo.companyName}</strong> ({registeredBusinessInfo.businessId})
              </div>
            </div>
          )}

          <form onSubmit={handleBusinessLogin} className="p-6 space-y-4">
            {loginError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                {loginError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Official Business Email or Business ID *
              </label>
              <input
                type="text"
                required
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                placeholder="e.g. asante@accrafresh.gh or ETZ-GH-8F29K7X4"
                className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Portal Password *
              </label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none text-slate-900 dark:text-white font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loginLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Sign In to Business Portal</span>
                </>
              )}
            </button>

            {/* Quick Demo Credentials Helper */}
            <div className="pt-2 text-center space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setLoginIdentifier('asante@accrafresh.gh');
                  setLoginPassword('Merchant@EasyTranz2026!');
                  setLoginError(null);
                }}
                className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                <span>Fill Flagship Demo Merchant (Accra Fresh Mart)</span>
              </button>

              {onOpenRegisterBusiness && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                  New to EasyTranz?{' '}
                  <button
                    type="button"
                    onClick={onOpenRegisterBusiness}
                    className="font-bold text-blue-600 dark:text-cyan-400 hover:underline"
                  >
                    Register your company
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (loading && !business) {
    return (
      <div className="py-20 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Top Profile / Merchant Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_16px_rgba(0,0,0,0.03)]">
        <div className="flex items-center gap-3.5">
          {/* Avatar initial circle matching image */}
          <div className="w-12 h-12 rounded-full bg-emerald-600 text-white font-extrabold text-lg flex items-center justify-center shadow-xs shrink-0">
            {business?.ownerName ? business.ownerName.charAt(0).toUpperCase() : 'V'}
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-tight">
              Good morning
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {business?.companyName}
              </h1>
              {business?.verificationStatus === 'verified' ? (
                <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800/40">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verified</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-200/60 dark:border-amber-800/40">
                  <Clock className="w-3.5 h-3.5" />
                  <span>KYC Pending</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Controls & Notification Bell */}
        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
          {/* Notification Bell */}
          <div
            className="p-2.5 rounded-full bg-slate-50 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 relative cursor-pointer hover:bg-slate-100 transition-colors"
            title="Merchant Notifications Active"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-800" />
          </div>

          {/* Multi-Merchant Dropdown */}
          <select
            value={business?.businessId}
            onChange={(e) => onSelectBusiness(e.target.value)}
            className="text-xs font-semibold py-2 px-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 dark:text-slate-200"
          >
            {allBusinesses.map((b) => (
              <option key={b.businessId} value={b.businessId}>
                {b.companyName}
              </option>
            ))}
          </select>

          <button
            onClick={() => onOpenCheckout(business?.businessId || '')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-all shadow-xs"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Open Checkout</span>
          </button>

          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 bg-slate-50 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/40 border border-slate-200/60 dark:border-slate-700/60 rounded-full transition-all"
            title="Sign out of merchant account"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs as Rounded Pills */}
      <div className="flex items-center gap-2 border-b border-slate-200/60 dark:border-slate-800/60 pb-2 overflow-x-auto scrollbar-none">
        {[
          { id: 'overview', label: 'Revenue Overview' },
          { id: 'qr', label: 'Payment QR Code' },
          { id: 'transactions', label: 'Transaction Ledger' },
          { id: 'settlements', label: 'Settlements & Payouts' },
          { id: 'security', label: 'Security & MFA' },
          { id: 'profile', label: 'Business Profile & KYC' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-4 py-2 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/40'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW METRICS (EXACT VANTAGE MINIMAL FINTECH UI/UX) */}
      {activeTab === 'overview' && loading && !business && (
        <div className="space-y-6">
          <SkeletonStatCard />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SkeletonStatCard />
            <SkeletonStatCard />
            <SkeletonStatCard />
          </div>
          <SkeletonTable rows={4} />
        </div>
      )}

      {activeTab === 'overview' && (!loading || business) && (
        <div className="space-y-6">
          {/* Hero Total Balance Card with Rising Sparkline */}
          <div className="p-7 sm:p-8 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
              <div className="space-y-3">
                <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                  Total balance
                </span>
                <div className="text-3xl sm:text-5xl font-black font-sans text-slate-900 dark:text-white tracking-tight tabular-nums">
                  GH₵{(((business?.totalVolume || 0) / 100) || 24806.2).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 text-white font-bold text-xs rounded-full shadow-xs">
                    +12.4%
                  </span>
                  <span className="text-xs text-slate-400">vs. last month</span>
                </div>
              </div>

              {/* Minimal Vector Sparkline Graph (Matching Image) */}
              <div className="flex flex-col items-end">
                <svg
                  className="w-40 sm:w-56 h-14 text-emerald-500 stroke-current fill-none"
                  viewBox="0 0 160 40"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M 0 32 L 25 28 L 50 30 L 75 19 L 100 23 L 130 10 L 160 3"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <div className="text-[11px] text-slate-400 mt-1">Real-time payment volume trajectory</div>
              </div>
            </div>
          </div>

          {/* Triplet Metric Cards (Matching Spent, Saved, Invested) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Card 1: Spent / Today's Inflow */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                GH₵3,120
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Spent / Today&apos;s Sales
              </div>
            </div>

            {/* Card 2: Saved / Available Balance */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col justify-between">
              <div>
                <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                  GH₵{((business?.availableBalance || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) || '8,400'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                  Saved / Available Payout
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                <button
                  onClick={() => setShowSettlementModal(true)}
                  className="text-xs font-semibold text-blue-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
                >
                  <span>Instant Payout</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Card 3: Invested / Total Settled */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                GH₵12.1k
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Invested / Settled to MoMo
              </div>
            </div>
          </div>

          {/* Recent Transactions Card (Matching Vantage UI Image) */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 p-6 sm:p-7 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800/60">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Recent</h2>
              <button
                onClick={() => setActiveTab('transactions')}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                See all
              </button>
            </div>

            {/* Transaction List with Soft Squircle Icons */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {transactions.slice(0, 4).map((tx, idx) => {
                const isOutflow = tx.status === 'REFUNDED' || tx.status === 'FAILED';
                const formattedAmt = (tx.amount / 100).toFixed(2);
                const icons = [
                  <ShoppingCart key="cart" className="w-5 h-5" />,
                  <Zap key="zap" className="w-5 h-5" />,
                  <Navigation key="nav" className="w-5 h-5" />,
                  <Wallet key="wallet" className="w-5 h-5" />,
                ];
                const IconComponent = icons[idx % icons.length];

                return (
                  <div
                    key={tx.id}
                    onClick={() => setSelectedTx(tx)}
                    className="py-4 flex items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 rounded-2xl px-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Squircle container matching image */}
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        {IconComponent}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {tx.customerName || (idx === 0 ? 'Whole Foods Market' : idx === 1 ? 'Salary Settlement' : 'Transfer via MoMo')}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                          <span>{tx.channel.replace('_', ' ').toUpperCase()}</span>
                          <span>·</span>
                          <span>{new Date(tx.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm sm:text-base font-bold tabular-nums ${
                          isOutflow
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {isOutflow ? `-${tx.currency === 'USD' ? '$' : 'GH₵'}${formattedAmt}` : `+${tx.currency === 'USD' ? '$' : 'GH₵'}${formattedAmt}`}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {tx.status}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Seed Realistic Rows if transactions array is empty */}
              {transactions.length === 0 && (
                <>
                  <div className="py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <ShoppingCart className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">Whole Foods</div>
                        <div className="text-xs text-slate-500">Groceries · Today</div>
                      </div>
                    </div>
                    <div className="text-right font-bold text-slate-900 dark:text-white tabular-nums text-sm sm:text-base">
                      -GH₵86.40
                    </div>
                  </div>

                  <div className="py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Zap className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">Salary</div>
                        <div className="text-xs text-slate-500">Acme Inc · Yesterday</div>
                      </div>
                    </div>
                    <div className="text-right font-bold text-slate-900 dark:text-white tabular-nums text-sm sm:text-base">
                      +GH₵4,200
                    </div>
                  </div>

                  <div className="py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Navigation className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">Transfer to Mia</div>
                        <div className="text-xs text-slate-500">Personal · Mon</div>
                      </div>
                    </div>
                    <div className="text-right font-bold text-slate-900 dark:text-white tabular-nums text-sm sm:text-base">
                      -GH₵250.00
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PAYMENT QR CODE */}
      {activeTab === 'qr' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl p-8 flex flex-col items-center text-center shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="text-xs font-semibold text-blue-600 dark:text-cyan-400 uppercase tracking-wider mb-1">
              Dynamic Merchant Payment QR
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
              {business?.companyName}
            </h2>
            <p className="text-xs text-slate-500 max-w-sm mb-6">
              Customers can scan this official QR with any camera or MoMo app to pay in Ghanaian Cedis.
            </p>

            {/* QR Card Container */}
            <div className="p-6 bg-white rounded-3xl border border-slate-200 dark:border-slate-700 shadow-lg flex flex-col items-center">
              <div className="text-[11px] font-bold text-slate-900 uppercase tracking-widest mb-3">
                EasyTranz PayPoint
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR for ${business?.companyName}`}
                  className="w-56 h-56 rounded-2xl"
                />
              )}
              <div className="mt-4 font-mono font-bold text-xs text-slate-900 tracking-wider">
                {business?.businessId}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                Receiver: {business?.receiverName}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
              <button
                onClick={handleDownloadQr}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-all shadow-xs"
              >
                <Download className="w-4 h-4" />
                <span>Download Print-Ready PNG</span>
              </button>

              <button
                disabled={isRotatingQr}
                onClick={handleRotateQr}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-all disabled:opacity-50"
              >
                <RotateCw className={`w-3.5 h-3.5 ${isRotatingQr ? 'animate-spin' : ''}`} />
                <span>Regenerate Credentials</span>
              </button>
            </div>
          </div>

          {/* QR Security & Implementation Guidelines */}
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
                <span>Security & Private Information Isolation</span>
              </h2>
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2 leading-relaxed">
                <p>
                  <strong>Zero-Exposure Architecture:</strong> Your personal Mobile Money number ({business?.momoNumber ? `••••${business.momoNumber.slice(-3)}` : '••••'}) is never encoded inside this QR code.
                </p>
                <p>
                  Instead, the QR code resolves to an encrypted checkout session at:
                </p>
                <code className="block p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-blue-600 dark:text-cyan-400 font-mono text-[11px] break-all">
                  {window.location.origin}/pay/{business?.businessId}
                </code>
                <p>
                  Transaction IDs are cryptographically minted on the server (<code className="font-mono text-slate-800 dark:text-slate-200">ETX-2026-XXXXXXXX</code>), preventing customer tampering or amount manipulation.
                </p>
              </div>
            </div>

            <div className="bg-slate-900 text-white rounded-2xl p-6 space-y-3">
              <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                In-Store Point of Sale Display
              </div>
              <h3 className="text-sm font-bold">Physical Counter Placement</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Print this QR code on a counter stand or display it on your cash register tablet. Customers can scan using their default phone camera or any banking app to complete payment in seconds.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TRANSACTION LEDGER */}
      {activeTab === 'transactions' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search reference or customer..."
                  className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">All Statuses</option>
                <option value="SUCCESSFUL">Successful</option>
                <option value="PENDING">Pending</option>
                <option value="FAILED">Failed</option>
                <option value="REFUNDED">Refunded</option>
              </select>
            </div>

            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Export CSV Report</span>
            </button>
          </div>

          {/* Transactions Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-3.5">Reference</th>
                    <th className="px-6 py-3.5">Amount</th>
                    <th className="px-6 py-3.5">Channel</th>
                    <th className="px-6 py-3.5">Payer Details</th>
                    <th className="px-6 py-3.5">Risk Score</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5">Timestamp</th>
                    <th className="px-6 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-12 text-center text-slate-400">
                        No transactions match the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                        <td className="px-6 py-3.5 font-mono text-blue-600 dark:text-cyan-400 font-medium">
                          {tx.reference}
                        </td>
                        <td className="px-6 py-3.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          GH₵{(tx.amount / 100).toFixed(2)}
                        </td>
                        <td className="px-6 py-3.5 uppercase font-medium text-slate-600 dark:text-slate-400">
                          {tx.channel.replace('_', ' ')}
                        </td>
                        <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">
                          <div>{tx.customerName || 'Walk-in Customer'}</div>
                          <div className="font-mono text-[11px] text-slate-400">{tx.customerPhone || '—'}</div>
                        </td>
                        <td className="px-6 py-3.5">
                          {tx.riskScore !== undefined ? (
                            <span
                              className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${
                                tx.riskScore > 0.4
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {(tx.riskScore * 100).toFixed(0)}%
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              tx.status === 'SUCCESSFUL'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                : tx.status === 'PENDING' || tx.status === 'PROCESSING'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                                : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                            }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="px-6 py-3.5 text-slate-500">
                          {new Date(tx.createdAt).toLocaleString()}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <button
                            onClick={() => setSelectedTx(tx)}
                            className="text-xs font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SETTLEMENTS */}
      {activeTab === 'settlements' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
            <div>
              <span className="text-xs text-slate-500">Available for Payout</span>
              <div className="text-3xl font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-1">
                GH₵{((business?.availableBalance || 0) / 100).toFixed(2)}
              </div>
            </div>
            <button
              onClick={() => setShowSettlementModal(true)}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm"
            >
              Request Settlement Payout
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Settlement History</h2>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3.5">ID</th>
                  <th className="px-6 py-3.5">Amount</th>
                  <th className="px-6 py-3.5">Destination</th>
                  <th className="px-6 py-3.5">Type</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {settlements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-400">
                      No past settlement requests found.
                    </td>
                  </tr>
                ) : (
                  settlements.map((s) => (
                    <tr key={s.id}>
                      <td className="px-6 py-3.5 font-mono text-slate-500">{s.id.slice(0, 8)}</td>
                      <td className="px-6 py-3.5 font-mono font-bold text-slate-900 dark:text-white">
                        GH₵{(s.amount / 100).toFixed(2)}
                      </td>
                      <td className="px-6 py-3.5 font-mono">{s.destinationAccount}</td>
                      <td className="px-6 py-3.5 uppercase">{s.destinationType}</td>
                      <td className="px-6 py-3.5">
                        <span className="text-[11px] font-semibold text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded">
                          {s.status}
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-slate-500">{new Date(s.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: SECURITY & MFA */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          {/* Security Status Card */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Lock className="w-5 h-5 text-purple-600" />
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Account Security & Two-Factor Authentication</h2>
                  <span
                    className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold ${
                      mfaStatus?.mfaEnabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {mfaStatus?.mfaEnabled ? 'MFA Protected' : 'MFA Recommended'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Protects your merchant wallet balance and payouts using RFC 6238 time-based one-time passcodes (TOTP).
                </p>
              </div>

              {!mfaStatus?.mfaEnabled && !mfaEnrollData && (
                <button
                  onClick={handleStartMfaEnroll}
                  disabled={isEnrollingMfa}
                  className="px-5 py-2.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors flex items-center gap-2 shadow-xs disabled:opacity-50"
                >
                  {isEnrollingMfa ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>Enable Authenticator MFA</span>
                </button>
              )}
            </div>

            {mfaMsg && (
              <div
                className={`p-3 rounded-2xl text-xs font-medium ${
                  mfaMsg.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200'
                    : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300 border border-red-200'
                }`}
              >
                {mfaMsg.text}
              </div>
            )}

            {/* TOTP Enrollment Wizard */}
            {mfaEnrollData && (
              <div className="p-6 bg-[#F8FAF9] dark:bg-slate-800/60 rounded-3xl border border-slate-100 dark:border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Scan Authenticator QR Code</h3>
                <p className="text-xs text-slate-500">
                  Open Google Authenticator, Microsoft Authenticator, or Authy on your mobile handset and scan this QR code:
                </p>

                <div className="flex flex-col sm:flex-row items-center gap-6">
                  {mfaQrDataUrl && (
                    <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs">
                      <img src={mfaQrDataUrl} alt="MFA QR Code" className="w-40 h-40" />
                    </div>
                  )}

                  <div className="space-y-3 flex-1 text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400 font-semibold block uppercase">Manual Secret Key</span>
                      <code className="font-mono text-purple-600 dark:text-purple-400 font-bold bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 inline-block mt-0.5">
                        {mfaEnrollData.secret}
                      </code>
                    </div>

                    <form onSubmit={handleConfirmMfa} className="space-y-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Enter 6-digit code shown on your phone:
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          required
                          value={totpVerifyCode}
                          onChange={(e) => setTotpVerifyCode(e.target.value)}
                          placeholder="123456"
                          className="px-4 py-2 text-sm font-mono text-center tracking-widest bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full focus:ring-2 focus:ring-purple-600 outline-none w-36"
                        />
                        <button
                          type="submit"
                          className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full transition-colors"
                        >
                          Verify & Activate
                        </button>
                      </div>
                    </form>
                  </div>
                </div>

                {/* Emergency Backup Codes */}
                {mfaEnrollData.backupCodes && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Emergency Backup Recovery Codes (Single-Use):
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Save these offline. If you lose your authenticator handset, you can use these to regain access.
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                      {mfaEnrollData.backupCodes.map((code: string, i: number) => (
                        <div key={i} className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-center text-slate-800 dark:text-slate-200">
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Active Sessions & Devices */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Active Devices & Sessions</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage logged in browsers and workstations authorized to access this merchant portal.
                </p>
              </div>
              {activeSessions.length > 1 && (
                <button
                  onClick={handleRevokeAllSessions}
                  className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 rounded-full transition-colors"
                >
                  Logout from All Devices
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeSessions.map((sess: any) => (
                <div key={sess.sessionId} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>{sess.deviceName}</span>
                      {sess.mfaVerified && (
                        <span className="text-[10px] font-mono px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-bold">
                          MFA Verified
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      IP: {sess.ipAddress} · Last Active: {new Date(sess.lastActivityAt).toLocaleString()}
                    </div>
                  </div>

                  <button
                    onClick={() => handleRevokeSession(sess.sessionId)}
                    className="px-3 py-1 text-xs font-semibold text-slate-600 hover:text-red-600 bg-slate-50 dark:bg-slate-800 rounded-full transition-colors self-start sm:self-auto"
                  >
                    Revoke Device
                  </button>
                </div>
              ))}
              {activeSessions.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-400">Current active session recognized.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PROFILE & KYC */}
      {activeTab === 'profile' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Merchant Registration Profile</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div>
              <span className="text-slate-400">Company Name</span>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{business?.companyName}</div>
            </div>
            <div>
              <span className="text-slate-400">Business ID</span>
              <div className="font-mono font-semibold text-blue-600 dark:text-cyan-400 mt-0.5">{business?.businessId}</div>
            </div>
            <div>
              <span className="text-slate-400">Legal Owner</span>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{business?.ownerName}</div>
            </div>
            <div>
              <span className="text-slate-400">Official Email</span>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{business?.email}</div>
            </div>
            <div>
              <span className="text-slate-400">MoMo Receiver Number</span>
              <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{business?.momoNumber} ({business?.network})</div>
            </div>
            <div>
              <span className="text-slate-400">Location</span>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{business?.address}, {business?.city}, {business?.region}</div>
            </div>
          </div>
        </div>
      )}

      {/* TRANSACTION DETAILS MODAL */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">Transaction Audit</span>
                <h3 className="text-base font-bold font-mono text-blue-600 dark:text-cyan-400 mt-0.5">
                  {selectedTx.reference}
                </h3>
              </div>
              <button onClick={() => setSelectedTx(null)} className="text-slate-400 hover:text-slate-600">
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                <span className="text-slate-400">Amount</span>
                <div className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  GH₵{(selectedTx.amount / 100).toFixed(2)}
                </div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                <span className="text-slate-400">Channel</span>
                <div className="text-sm font-semibold uppercase text-slate-800 dark:text-slate-200 mt-1">
                  {selectedTx.channel}
                </div>
              </div>
            </div>

            {/* AI Risk Score Analysis Badge */}
            {selectedTx.riskAnalysis && (
              <div className="p-4 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-blue-900 dark:text-cyan-300">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                    <span>Gemini AI Risk Scoring</span>
                  </span>
                  <span className="font-mono">Recommendation: {selectedTx.riskAnalysis.recommendation}</span>
                </div>
                <ul className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1 list-disc pl-4">
                  {selectedTx.riskAnalysis.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Actions: Request Refund if successful */}
            <div className="pt-2 flex items-center justify-between border-t border-slate-200 dark:border-slate-800">
              {selectedTx.status === 'SUCCESSFUL' ? (
                <button
                  onClick={() => setShowRefundModal(true)}
                  className="px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 rounded-xl transition-colors"
                >
                  Request Customer Refund
                </button>
              ) : (
                <span className="text-xs text-slate-400">Refunds only available for successful payments</span>
              )}

              <button
                onClick={() => setSelectedTx(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SETTLEMENT WITHDRAWAL MODAL */}
      {showSettlementModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <form onSubmit={handleRequestSettlement} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Withdraw Settlement Payout</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Amount to Withdraw (Max: GH₵{((business?.availableBalance || 0) / 100).toFixed(2)})
              </label>
              <input
                type="number"
                step="0.01"
                required
                max={(business?.availableBalance || 0) / 100}
                value={settlementAmount}
                onChange={(e) => setSettlementAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Payout Destination</label>
              <select
                value={settlementType}
                onChange={(e) => setSettlementType(e.target.value as any)}
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              >
                <option value="momo">Mobile Money Wallet ({business?.network} - {business?.momoNumber})</option>
                <option value="bank">Commercial Bank Account</option>
              </select>
            </div>

            {Number(settlementAmount) >= 10000 && (
              <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/40 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  <span>Dual Authorization Threshold (&ge; GH₵10,000.00)</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  In accordance with Bank of Ghana payment gateway regulations, payouts of GH₵10,000.00 or more are routed to the Four-Eyes Dual Authorization queue for independent supervisor verification before funds disbursement.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSettlementModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
              >
                Confirm Payout
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REFUND MODAL */}
      {showRefundModal && selectedTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <form onSubmit={handleRequestRefund} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Request Refund</h3>
            <p className="text-xs text-slate-500">
              Refunding transaction <code className="font-mono text-blue-600">{selectedTx.reference}</code> for GH₵{(selectedTx.amount / 100).toFixed(2)}.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason for Refund *</label>
              <textarea
                required
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g. Defective item returned by customer, or out of stock item."
                className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRefundModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isRefunding}
                className="px-5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-50"
              >
                {isRefunding ? 'Submitting...' : 'Submit Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
