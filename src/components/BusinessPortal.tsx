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
  KeyRound,
  FileText,
  Save,
} from 'lucide-react';
import { Business, Transaction, Settlement } from '../types/index.ts';
import { SkeletonStatCard, SkeletonTable } from './common/SkeletonLoader.tsx';

interface Props {
  currentBusinessId: string;
  authToken?: string | null;
  onAuthChange?: (business: Business | null, token: string | null) => void;
  onStatsChange?: (stats: { totalVolumeGhs: string; transactionCount: number } | null) => void;
  onSelectBusiness: (businessId: string) => void;
  onOpenCheckout: (businessId: string) => void;
  onOpenRegisterBusiness?: () => void;
  onNavigateHome?: () => void;
}

export const BusinessPortal: React.FC<Props> = ({
  currentBusinessId,
  authToken,
  onAuthChange,
  onStatsChange,
  onSelectBusiness,
  onOpenCheckout,
  onOpenRegisterBusiness,
  onNavigateHome,
}) => {
  const [business, setBusiness] = useState<Business | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [loading, setLoading] = useState(false);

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
  const [settlementError, setSettlementError] = useState<string | null>(null);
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
  const [regenTotpCode, setRegenTotpCode] = useState('');
  const [regeneratedCodes, setRegeneratedCodes] = useState<string[] | null>(null);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);

  // Refund Modal
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isRefunding, setIsRefunding] = useState(false);

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // In-memory Merchant Bearer Token Authentication (never stored in localStorage)
  const [token, setToken] = useState<string | null>(authToken || null);
  const isLoggedIn = Boolean(token);

  const [registeredBusinessInfo] = useState<{
    companyName?: string;
    businessId?: string;
  } | null>(() => {
    const reg = localStorage.getItem('easytranz_registered_business');
    if (reg) {
      try {
        return JSON.parse(reg);
      } catch {}
    }
    return null;
  });

  const [loginIdentifier, setLoginIdentifier] = useState<string>(() => {
    const reg = localStorage.getItem('easytranz_registered_business');
    if (reg) {
      try {
        const parsed = JSON.parse(reg);
        return parsed.businessId || '';
      } catch {}
    }
    return '';
  });

  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginLoading, setLoginLoading] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [mfaPendingToken, setMfaPendingToken] = useState<string | null>(null);
  const [mfaLoginCode, setMfaLoginCode] = useState<string>('');

  // Merchant Self-Service Password Reset
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetChallengeId, setResetChallengeId] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetMaskedDest, setResetMaskedDest] = useState('');
  const [resetMfaEnabled, setResetMfaEnabled] = useState(false);
  const [resetMsg, setResetMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [resetLoading, setResetLoading] = useState(false);

  // KYC Submission State
  const [kycRecord, setKycRecord] = useState<any>(null);
  const [kycDocType, setKycDocType] = useState<'GHANA_CARD' | 'PASSPORT' | 'DRIVERS_LICENSE' | 'BUSINESS_CERTIFICATE'>('GHANA_CARD');
  const [kycDocNumber, setKycDocNumber] = useState('');
  const [kycTinNumber, setKycTinNumber] = useState('');
  const [kycSubmitting, setKycSubmitting] = useState(false);
  const [kycMsg, setKycMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Notification Preferences State
  const [notifPrefs, setNotifPrefs] = useState<{
    whatsappOptIn: boolean;
    smsOptIn: boolean;
    emailOptIn: boolean;
    receiptsChannel: 'WHATSAPP' | 'SMS' | 'EMAIL';
    securityAlertsChannel: 'WHATSAPP' | 'SMS';
    dailySummaryOptIn: boolean;
  } | null>(null);
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifMsg, setNotifMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Purge legacy localStorage session if present & sync external authToken prop (e.g. after modal registration)
  useEffect(() => {
    try {
      localStorage.removeItem('easytranz_business_session');
    } catch {}
  }, []);

  useEffect(() => {
    if (authToken && authToken !== token) {
      setToken(authToken);
    }
  }, [authToken]);

  useEffect(() => {
    if (token && currentBusinessId) {
      loadBusinessData(currentBusinessId, token);
    }
  }, [token, currentBusinessId]);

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
        throw new Error(data.error || data.message || 'Login failed. Please check your credentials.');
      }

      if (data.mfaRequired && data.mfaPendingToken) {
        setMfaPendingToken(data.mfaPendingToken);
        setMfaLoginCode('');
        return;
      }

      if (!data.token || !data.business) {
        throw new Error('Authentication server did not issue a valid session token.');
      }

      setToken(data.token);
      setBusiness(data.business);
      setLoginPassword('');
      onSelectBusiness(data.business.businessId);
      onAuthChange?.(data.business, data.token);
      loadBusinessData(data.business.businessId, data.token);
    } catch (err: any) {
      setLoginError(err.message || 'Authentication failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleMfaLoginVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaPendingToken || !mfaLoginCode) return;

    setLoginLoading(true);
    setLoginError(null);

    try {
      const res = await fetch('/api/auth/mfa/verify-challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaPendingToken, code: mfaLoginCode }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid authenticator code.');
      }

      setMfaPendingToken(null);
      setMfaLoginCode('');
      setLoginPassword('');
      setToken(data.token);
      setBusiness(data.business || null);
      if (data.business) {
        onSelectBusiness(data.business.businessId);
        onAuthChange?.(data.business, data.token);
        loadBusinessData(data.business.businessId, data.token);
      }
    } catch (err: any) {
      setLoginError(err.message || 'MFA verification failed.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = () => {
    const activeTok = token;
    setToken(null);
    setBusiness(null);
    setTransactions([]);
    setSettlements([]);
    setMfaPendingToken(null);
    setMfaLoginCode('');
    setLoginPassword('');
    setLoginError(null);
    onAuthChange?.(null, null);
    if (activeTok) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeTok}` },
      }).catch(() => {});
    }
  };

  const loadBusinessData = async (bId: string, activeTok: string) => {
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${activeTok}` };
      const [bRes, txRes, setRes] = await Promise.all([
        fetch(`/api/business/${encodeURIComponent(bId)}`, { headers }),
        fetch(`/api/business/${encodeURIComponent(bId)}/transactions`, { headers }),
        fetch(`/api/business/${encodeURIComponent(bId)}/settlements`, { headers }),
      ]);

      if (bRes.status === 401) {
        handleSignOut();
        return;
      }

      if (!bRes.ok) {
        return;
      }

      const bData = await bRes.json();
      const txData = txRes.ok ? await txRes.json() : [];
      const setData = setRes.ok ? await setRes.json() : [];

      const txArray = Array.isArray(txData) ? txData : [];
      setBusiness(bData);
      setTransactions(txArray);
      setSettlements(Array.isArray(setData) ? setData : []);
      onStatsChange?.({
        totalVolumeGhs: ((bData.totalVolume || 0) / 100).toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        transactionCount: txArray.length,
      });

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
      loadSecurityData(bData.businessId, activeTok);
      loadKycAndNotificationPrefs(bData.businessId, activeTok);
    } catch (e) {
      console.error('Failed to load merchant data', e);
    } finally {
      setLoading(false);
    }
  };

  const loadKycAndNotificationPrefs = async (bId: string, activeTok: string) => {
    try {
      const headers = { Authorization: `Bearer ${activeTok}` };
      const [kycRes, prefsRes] = await Promise.all([
        fetch(`/api/business/${encodeURIComponent(bId)}/kyc`, { headers }),
        fetch(`/api/notifications/preferences/${encodeURIComponent(bId)}`, { headers }),
      ]);
      if (kycRes.ok) {
        const kData = await kycRes.json();
        setKycRecord(kData.kycRecord || null);
      }
      if (prefsRes.ok) {
        setNotifPrefs(await prefsRes.json());
      }
    } catch (err) {
      console.error('Failed to load KYC/notification preferences', err);
    }
  };

  const handleBusinessResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) return;
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountType: 'merchant', identifier: resetIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to initiate password reset.');
      setResetChallengeId(data.challengeId || '');
      setResetMaskedDest(data.maskedDestination || 'registered MoMo number');
      setResetMfaEnabled(Boolean(data.mfaEnabled));
      setResetStep('confirm');
      setResetMsg({ type: 'success', text: data.message || 'Recovery instructions dispatched.' });
    } catch (err: any) {
      setResetMsg({ type: 'error', text: err.message || 'Password reset failed.' });
    } finally {
      setResetLoading(false);
    }
  };

  const handleBusinessResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim() || !resetCode.trim() || !resetNewPassword) return;
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountType: 'merchant',
          identifier: resetIdentifier.trim(),
          challengeId: resetChallengeId || undefined,
          verificationCode: resetCode.trim(),
          newPassword: resetNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Password reset failed.');
      setResetMsg({ type: 'success', text: 'Portal password updated! Please sign in with your new password.' });
      setResetCode('');
      setResetNewPassword('');
      setTimeout(() => {
        setShowForgotPassword(false);
        setResetStep('request');
      }, 1500);
    } catch (err: any) {
      setResetMsg({ type: 'error', text: err.message || 'Password reset failed.' });
    } finally {
      setResetLoading(false);
    }
  };

  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !token || !kycDocNumber.trim()) return;
    setKycSubmitting(true);
    setKycMsg(null);
    try {
      const res = await fetch(`/api/business/${encodeURIComponent(business.businessId)}/kyc`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          documentType: kycDocType,
          documentNumber: kycDocNumber.trim(),
          tinNumber: kycTinNumber.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'KYC submission failed');
      setKycRecord(data.kycRecord);
      setKycDocNumber('');
      setKycMsg({ type: 'success', text: 'KYC identity document encrypted and submitted for compliance review.' });
    } catch (err: any) {
      setKycMsg({ type: 'error', text: err.message || 'Failed to submit KYC document.' });
    } finally {
      setKycSubmitting(false);
    }
  };

  const handleSaveNotifPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !token || !notifPrefs) return;
    setNotifSaving(true);
    setNotifMsg(null);
    try {
      const res = await fetch(`/api/notifications/preferences/${encodeURIComponent(business.businessId)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(notifPrefs),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update preferences');
      setNotifPrefs(data.preferences || notifPrefs);
      setNotifMsg({ type: 'success', text: 'Notification routing preferences saved.' });
    } catch (err: any) {
      setNotifMsg({ type: 'error', text: err.message || 'Unable to save preferences.' });
    } finally {
      setNotifSaving(false);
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
    if (!business || !token) return;
    setIsRotatingQr(true);
    try {
      const res = await fetch(`/api/business/${encodeURIComponent(business.businessId)}/rotate-qr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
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
    if (!business || !settlementAmount || !token) return;
    setSettlementError(null);

    try {
      const pesewas = Math.round(parseFloat(settlementAmount) * 100);
      const res = await fetch(`/api/business/${encodeURIComponent(business.businessId)}/settlement`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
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
        loadBusinessData(business.businessId, token);
      } else {
        setSettlementError(data.error || 'Settlement request failed');
      }
    } catch (e: any) {
      setSettlementError(e.message || 'Settlement request failed');
    }
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !selectedTx || !refundReason || !token) return;
    setIsRefunding(true);
    setRefundError(null);

    try {
      const res = await fetch(`/api/business/${encodeURIComponent(business.businessId)}/refund`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          transactionReference: selectedTx.reference,
          reason: refundReason,
        }),
      });

      if (res.ok) {
        setShowRefundModal(false);
        setRefundReason('');
        loadBusinessData(business.businessId, token);
      } else {
        const d = await res.json();
        setRefundError(d.error || 'Refund request failed');
      }
    } catch (e: any) {
      setRefundError(e.message || 'Refund request failed');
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

  const loadSecurityData = async (bId: string, activeTok?: string) => {
    const authTok = activeTok || token;
    if (!authTok) return;
    try {
      const [mfaRes, sessRes] = await Promise.all([
        fetch('/api/auth/mfa/status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authTok}`,
          },
          body: JSON.stringify({ userId: bId, userType: 'merchant' }),
        }),
        fetch(`/api/auth/sessions/${encodeURIComponent(bId)}`, {
          headers: { Authorization: `Bearer ${authTok}` },
        }),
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
    if (!business || !token) return;
    setIsEnrollingMfa(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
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
    if (!business || !totpVerifyCode || !token) return;
    try {
      const res = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: business.businessId, code: totpVerifyCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaMsg({ type: 'success', text: 'Two-factor authentication successfully enabled!' });
        setMfaEnrollData(null);
        setTotpVerifyCode('');
        loadSecurityData(business.businessId, token);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Invalid 6-digit verification code.' });
      }
    } catch (e: any) {
      setMfaMsg({ type: 'error', text: e.message });
    }
  };

  const handleRegenerateBackupCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business || !token || !regenTotpCode) return;
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/backup-codes/regenerate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: regenTotpCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate backup codes');
      setRegeneratedCodes(data.backupCodes || []);
      setRegenTotpCode('');
      setMfaMsg({ type: 'success', text: 'New single-use 128-bit recovery codes generated. Prior codes are invalidated.' });
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!token) return;
    try {
      await fetch('/api/auth/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sessionId }),
      });
      if (business) loadSecurityData(business.businessId, token);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!business || !token) return;
    try {
      await fetch('/api/auth/sessions/revoke-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: business.businessId }),
      });
      loadSecurityData(business.businessId, token);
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

          {mfaPendingToken ? (
            <form onSubmit={handleMfaLoginVerify} className="p-6 space-y-4">
              {loginError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {loginError}
                </div>
              )}

              <div className="p-3.5 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40 rounded-2xl text-xs text-purple-800 dark:text-purple-300">
                Two-factor authentication is enabled on this merchant account. Enter your 6-digit authenticator or single-use recovery code.
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Authenticator Verification Code *
                </label>
                <input
                  type="text"
                  required
                  value={mfaLoginCode}
                  onChange={(e) => setMfaLoginCode(e.target.value)}
                  placeholder="000000"
                  className="w-full px-4 py-2.5 text-sm text-center tracking-widest bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none text-slate-900 dark:text-white font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={loginLoading}
                className="w-full py-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loginLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Verify &amp; Enter Portal</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMfaPendingToken(null);
                  setMfaLoginCode('');
                  setLoginError(null);
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Back to Password Sign In
              </button>
            </form>
          ) : showForgotPassword ? (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-blue-600" />
                  <span>Reset Business Password</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotPassword(false);
                    setResetStep('request');
                    setResetMsg(null);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Back to Sign In
                </button>
              </div>

              {resetMsg && (
                <div
                  className={`p-3 rounded-2xl text-xs border ${
                    resetMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 text-red-700 dark:text-red-400'
                  }`}
                >
                  {resetMsg.text}
                </div>
              )}

              {resetStep === 'request' ? (
                <form onSubmit={handleBusinessResetRequest} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Registered Email or Business ID *
                    </label>
                    <input
                      type="text"
                      required
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="merchant@company.gh or ETZ-GH-..."
                      className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetLoading}
                    className="w-full py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send Recovery Code</span>}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleBusinessResetConfirm} className="space-y-4">
                  <div className="p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 rounded-2xl text-[11px] text-blue-800 dark:text-blue-300">
                    Enter the 6-digit SMS code sent to <strong>{resetMaskedDest}</strong>
                    {resetMfaEnabled ? ' or your 6-digit Authenticator / backup code.' : '.'}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Verification Code *
                    </label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="000000"
                      className="w-full px-4 py-2 text-xs font-mono text-center tracking-widest bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      New Strong Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, digit"
                      className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetLoading}
                    className="w-full py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Confirm Password Reset</span>}
                  </button>
                </form>
              )}
            </div>
          ) : (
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
                  placeholder="e.g. merchant@company.gh or ETZ-GH-8F29K7X4"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Portal Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetIdentifier(loginIdentifier);
                      setShowForgotPassword(true);
                      setResetStep('request');
                      setResetMsg(null);
                    }}
                    className="text-[11px] font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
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

              {onOpenRegisterBusiness && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-500">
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
            </form>
          )}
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
          {/* Notification Bell — opens Profile & Notification Preferences */}
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="p-2.5 rounded-full bg-slate-50 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 relative cursor-pointer hover:bg-slate-100 transition-colors"
            title="Configure Notification Preferences & KYC"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-800" />
          </button>

          <button
            type="button"
            onClick={handleCopyBusinessId}
            className="text-xs font-mono font-semibold py-2 px-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 rounded-full text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
            title="Copy verified Business ID"
          >
            <span>{business?.businessId}</span>
            {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
          </button>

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
          {/* Hero Total Live Real-Money Balance Card */}
          <div className="p-7 sm:p-8 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                    Live Real-Money Volume (Paystack Verified)
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    business?.isLiveEnabled
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  }`}>
                    {business?.isLiveEnabled ? 'Live Active' : 'Sandbox Only'}
                  </span>
                </div>
                <div className="text-3xl sm:text-5xl font-black font-sans text-slate-900 dark:text-white tracking-tight tabular-nums">
                  GH₵{(((business?.liveTotalVolume ?? business?.totalVolume ?? 0) / 100)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="flex items-center gap-3 pt-1 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-3 py-1 bg-amber-100 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 font-bold text-xs rounded-full">
                    Test Sandbox Volume: GH₵{(((business?.testTotalVolume ?? 0) / 100)).toFixed(2)}
                  </span>
                  <span className="text-xs text-slate-400">Strictly isolated from live payouts</span>
                </div>
              </div>

              {/* Minimal Vector Sparkline Graph */}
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
                <div className="text-[11px] text-slate-400 mt-1">Real-time clearing trajectory</div>
              </div>
            </div>
          </div>

          {/* Triplet Metric Cards (Isolated Live vs Test Balances) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Card 1: Live Pending / Clearing */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                GH₵{((business?.livePendingBalance ?? business?.pendingBalance ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                Pending Clearing (Live)
              </div>
            </div>

            {/* Card 2: Live Available Balance for Payout */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col justify-between">
              <div>
                <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums tracking-tight">
                  GH₵{((business?.liveAvailableBalance ?? business?.availableBalance ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                  Live Available for Payout
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                <button
                  onClick={() => setShowSettlementModal(true)}
                  disabled={!business?.isLiveEnabled || business?.verificationStatus !== 'verified'}
                  className="text-xs font-semibold text-blue-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1 disabled:opacity-40 disabled:no-underline"
                >
                  <span>Instant Live Payout</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Card 3: Test Sandbox Balance (Non-Withdrawable) */}
            <div className="p-5 sm:p-6 bg-amber-50/40 dark:bg-amber-950/20 rounded-3xl border border-amber-200/60 dark:border-amber-900/40 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
              <div className="text-2xl sm:text-3xl font-extrabold text-amber-900 dark:text-amber-300 tabular-nums tracking-tight">
                GH₵{((business?.testAvailableBalance ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="text-xs text-amber-700 dark:text-amber-400 mt-1 font-medium">
                Test Sandbox Balance (Simulated Only)
              </div>
            </div>
          </div>

          {/* Recent Transactions Card */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-100 dark:border-slate-800/80 p-6 sm:p-7 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800/60">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Recent Transactions</h2>
              <button
                onClick={() => setActiveTab('transactions')}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                See all
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {transactions.slice(0, 5).map((tx, idx) => {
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
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        {IconComponent}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-2">
                          <span>{tx.customerName || tx.reference}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono uppercase ${
                            tx.environment === 'live'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}>
                            {tx.environment}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                          <span>{tx.channel.replace('_', ' ').toUpperCase()}</span>
                          <span>·</span>
                          <span>{new Date(tx.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm sm:text-base font-bold tabular-nums text-slate-900 dark:text-white">
                        {isOutflow ? `-${tx.currency === 'USD' ? '$' : 'GH₵'}${formattedAmt}` : `+${tx.currency === 'USD' ? '$' : 'GH₵'}${formattedAmt}`}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {tx.status}
                      </div>
                    </div>
                  </div>
                );
              })}

              {transactions.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">
                  No transactions recorded yet for this merchant. Share your payment link or test via Sandbox Checkout.
                </div>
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
            <div>
              <span className="text-xs text-slate-500">Live Real-Money Balance Available for Payout</span>
              <div className="text-3xl font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-1">
                GH₵{((business?.liveAvailableBalance ?? business?.availableBalance ?? 0) / 100).toFixed(2)}
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                Test sandbox funds (GH₵{((business?.testAvailableBalance ?? 0) / 100).toFixed(2)}) cannot be withdrawn.
                {(!business?.isLiveEnabled || !business?.payoutEnabled || business?.verificationStatus !== 'verified') &&
                  ' Requires KYC approval and Live Payout activation by compliance.'}
              </p>
            </div>
            <button
              onClick={() => setShowSettlementModal(true)}
              disabled={!business?.isLiveEnabled || !business?.payoutEnabled || business?.verificationStatus !== 'verified'}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm disabled:opacity-50"
            >
              Request Live Payout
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
                          placeholder="000000"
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

            {mfaStatus?.mfaEnabled && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <form onSubmit={handleRegenerateBackupCodes} className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Rotate 128-bit Backup Recovery Codes:
                  </span>
                  <input
                    type="text"
                    maxLength={6}
                    required
                    value={regenTotpCode}
                    onChange={(e) => setRegenTotpCode(e.target.value)}
                    placeholder="Current TOTP"
                    className="px-3 py-1.5 text-xs font-mono text-center bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full w-32"
                  />
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full"
                  >
                    Regenerate Codes
                  </button>
                </form>

                {regeneratedCodes && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs pt-2">
                    {regeneratedCodes.map((code, idx) => (
                      <div key={idx} className="p-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-center">
                        {code}
                      </div>
                    ))}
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

      {/* TAB 5: PROFILE, KYC & NOTIFICATION PREFERENCES */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* KYC Document Submission Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>KYC Identity Verification</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Submit government-issued ID or Registrar General certificate to unlock higher daily payout limits.
                  </p>
                </div>
                {kycRecord && (
                  <span
                    className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold ${
                      kycRecord.status === 'APPROVED'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : kycRecord.status === 'REJECTED'
                        ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {kycRecord.status}
                  </span>
                )}
              </div>

              {kycRecord && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Submitted Document:</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {kycRecord.documentType} ({kycRecord.documentMasked})
                    </span>
                  </div>
                  {kycRecord.tinNumber && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">GRA TIN:</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">{kycRecord.tinNumber}</span>
                    </div>
                  )}
                  {kycRecord.rejectionReason && (
                    <div className="text-red-600 dark:text-red-400 pt-1">
                      Review Note: {kycRecord.rejectionReason}
                    </div>
                  )}
                </div>
              )}

              {kycMsg && (
                <div
                  className={`p-3 rounded-xl text-xs border ${
                    kycMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                  }`}
                >
                  {kycMsg.text}
                </div>
              )}

              <form onSubmit={handleSubmitKyc} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Document Type *</label>
                  <select
                    value={kycDocType}
                    onChange={(e) => setKycDocType(e.target.value as any)}
                    className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    <option value="GHANA_CARD">Ghana Card (NIA)</option>
                    <option value="PASSPORT">Valid Passport</option>
                    <option value="DRIVERS_LICENSE">Driver&apos;s License (DVLA)</option>
                    <option value="BUSINESS_CERTIFICATE">Registrar General Business Certificate</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Document ID Number * (Encrypted AES-256-GCM at rest)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={kycDocNumber}
                    onChange={(e) => setKycDocNumber(e.target.value)}
                    placeholder="e.g. GHA-728391045-2"
                    className="w-full px-3.5 py-2 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    GRA Tax Identification Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={kycTinNumber}
                    onChange={(e) => setKycTinNumber(e.target.value)}
                    placeholder="e.g. C004920192X"
                    className="w-full px-3.5 py-2 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                <button
                  type="submit"
                  disabled={kycSubmitting}
                  className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-xs disabled:opacity-50"
                >
                  {kycSubmitting ? 'Encrypting & Submitting...' : 'Submit KYC Document'}
                </button>
              </form>
            </div>

            {/* Notification Routing Preferences Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-emerald-600" />
                  <span>Notification Channel Preferences</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose whether customer receipts, fraud alerts, and daily summaries route over WhatsApp, SMS, or Email.
                </p>
              </div>

              {notifMsg && (
                <div
                  className={`p-3 rounded-xl text-xs border ${
                    notifMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                  }`}
                >
                  {notifMsg.text}
                </div>
              )}

              {notifPrefs ? (
                <form onSubmit={handleSaveNotifPrefs} className="space-y-4 text-xs">
                  <div className="space-y-2.5">
                    <label className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl cursor-pointer">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">WhatsApp Business Notifications</span>
                      <input
                        type="checkbox"
                        checked={notifPrefs.whatsappOptIn}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, whatsappOptIn: e.target.checked })}
                        className="w-4 h-4 text-emerald-600 rounded"
                      />
                    </label>
                    <label className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl cursor-pointer">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Ghana Telco SMS Alerts</span>
                      <input
                        type="checkbox"
                        checked={notifPrefs.smsOptIn}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, smsOptIn: e.target.checked })}
                        className="w-4 h-4 text-emerald-600 rounded"
                      />
                    </label>
                    <label className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl cursor-pointer">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Daily Settlement Email Summary</span>
                      <input
                        type="checkbox"
                        checked={notifPrefs.dailySummaryOptIn}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, dailySummaryOptIn: e.target.checked })}
                        className="w-4 h-4 text-emerald-600 rounded"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Payment Receipts Channel
                      </label>
                      <select
                        value={notifPrefs.receiptsChannel}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, receiptsChannel: e.target.value as any })}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                      >
                        <option value="WHATSAPP">WhatsApp</option>
                        <option value="SMS">SMS</option>
                        <option value="EMAIL">Email</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Security &amp; Fraud Alerts
                      </label>
                      <select
                        value={notifPrefs.securityAlertsChannel}
                        onChange={(e) => setNotifPrefs({ ...notifPrefs, securityAlertsChannel: e.target.value as any })}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                      >
                        <option value="SMS">SMS</option>
                        <option value="WHATSAPP">WhatsApp</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={notifSaving}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full transition-colors shadow-xs disabled:opacity-50"
                  >
                    {notifSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save Notification Preferences</span>
                  </button>
                </form>
              ) : (
                <div className="text-xs text-slate-400 py-4">Loading notification preferences...</div>
              )}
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
            {settlementError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-xs text-red-700 dark:text-red-400">
                {settlementError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Amount to Withdraw (Max Live: GH₵{((business?.liveAvailableBalance ?? business?.availableBalance ?? 0) / 100).toFixed(2)})
              </label>
              <input
                type="number"
                step="0.01"
                required
                max={(business?.liveAvailableBalance ?? business?.availableBalance ?? 0) / 100}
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
            {refundError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-xs text-red-700 dark:text-red-400">
                {refundError}
              </div>
            )}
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
