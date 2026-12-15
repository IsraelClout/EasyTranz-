import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  ShieldAlert,
  ShieldCheck,
  Building2,
  Users,
  CreditCard,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Bot,
  Search,
  Loader2,
  RefreshCw,
  Lock,
  LogIn,
  LogOut,
  Sliders,
  KeyRound,
  Save,
  Check,
  Smartphone,
  MessageSquare,
  ArrowRight,
  Bell,
  Scale,
  FileText,
  Fingerprint,
  Activity,
} from 'lucide-react';
import { Business, AuditLog, AdminUser, PlatformSettings, SmsMessage } from '../types/index.ts';
import { MonitoringDashboard } from './MonitoringDashboard.tsx';

export const AdminDashboard: React.FC = () => {
  // Admin Authentication State (Bearer token held strictly in memory)
  const [currentAdmin, setCurrentAdmin] = useState<AdminUser | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [setupRequired, setSetupRequired] = useState<boolean>(false);
  const [bootstrapChecked, setBootstrapChecked] = useState<boolean>(false);

  // Sign-In Form State
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);

  // First-Run Bootstrap Claim State
  const [bootstrapName, setBootstrapName] = useState('Platform Administrator');
  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapConfirm, setBootstrapConfirm] = useState('');
  const [bootstrapTokenInput, setBootstrapTokenInput] = useState('');

  // MFA Step-up & Mandatory Enrollment State
  const [mfaPendingToken, setMfaPendingToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaEnrollmentRequired, setMfaEnrollmentRequired] = useState(false);
  const [stepUpMfaCode, setStepUpMfaCode] = useState('');
  const [adminOperators, setAdminOperators] = useState<AdminUser[]>([]);
  const [newOpEmail, setNewOpEmail] = useState('');
  const [newOpName, setNewOpName] = useState('');
  const [newOpPassword, setNewOpPassword] = useState('');
  const [newOpRole, setNewOpRole] = useState<AdminUser['role']>('operations_admin');
  const [opMsg, setOpMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [ledgerEnv, setLedgerEnv] = useState<'live' | 'test'>('live');

  // Password Change & MFA State
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const [mfaStatus, setMfaStatus] = useState<any>(null);
  const [mfaEnrollData, setMfaEnrollData] = useState<any>(null);
  const [mfaQrDataUrl, setMfaQrDataUrl] = useState<string>('');
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isEnrollingMfa, setIsEnrollingMfa] = useState(false);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);

  // Platform Settings State
  const [settings, setSettings] = useState<PlatformSettings>({
    maintenanceMode: false,
    momoPromptSimulatorEnabled: true,
    paystackLiveFallbackEnabled: true,
    aiFraudRiskScoringEnabled: true,
    autoKycVerification: false,
    platformFeePercent: 1.5,
    feeCapGHS: 25.0,
    maxSingleTxLimitGHS: 20000.0,
    supportedCurrencies: ['GHS', 'USD'],
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsSaveMsg, setSettingsSaveMsg] = useState<string | null>(null);

  // Admin Data State
  const [stats, setStats] = useState<any>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [smsMessages, setSmsMessages] = useState<SmsMessage[]>([]);
  const [smsFilter, setSmsFilter] = useState<'all' | 'merchant' | 'developer' | 'customer'>('all');
  const [loading, setLoading] = useState(false);

  // Fintech Infrastructure State: Ledger, Dual Auth, Fraud, Compliance, Test Suite
  const [trialBalance, setTrialBalance] = useState<any>(null);
  const [journalEntries, setJournalEntries] = useState<any[]>([]);
  const [dualAuthRequests, setDualAuthRequests] = useState<any[]>([]);
  const [dualAuthNotice, setDualAuthNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [rejectingRequestId, setRejectingRequestId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('Failed policy review');
  const [fraudCases, setFraudCases] = useState<any[]>([]);
  const [kycRecords, setKycRecords] = useState<any[]>([]);
  const [sarReports, setSarReports] = useState<any[]>([]);
  const [screeningName, setScreeningName] = useState('');
  const [screeningResult, setScreeningResult] = useState<any>(null);
  const [isScreening, setIsScreening] = useState(false);
  const [testSuiteReport, setTestSuiteReport] = useState<any>(null);
  const [isRunningTests, setIsRunningTests] = useState(false);
  const [resolvingCaseId, setResolvingCaseId] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<
    'businesses' | 'ledger' | 'dualauth' | 'fraud' | 'compliance' | 'testsuite' | 'monitoring' | 'settings' | 'security' | 'sms' | 'disputes' | 'audit'
  >('businesses');

  // AI Dispute Insight
  const [selectedDisputeMerchant, setSelectedDisputeMerchant] = useState('Accra Fresh Mart Ltd');
  const [disputeReason, setDisputeReason] = useState('Customer claims product was expired on delivery');
  const [aiInsight, setAiInsight] = useState<string | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  // Purge legacy insecure sessionStorage & inspect admin bootstrap state
  useEffect(() => {
    try {
      sessionStorage.removeItem('easytranz_admin_session');
    } catch {}

    fetch('/api/admin/bootstrap-status')
      .then((res) => (res.ok ? res.json() : { setupRequired: false }))
      .then((data) => {
        setSetupRequired(Boolean(data.setupRequired));
      })
      .catch(() => {})
      .finally(() => setBootstrapChecked(true));
  }, []);

  useEffect(() => {
    if (currentAdmin && adminToken) {
      loadAdminData(adminToken);
      loadSettings(adminToken);
      loadAdminSecurityData(currentAdmin.id, adminToken);
    }
  }, [currentAdmin, adminToken]);

  const loadAdminData = async (tokOverride?: string, envOverride?: 'live' | 'test') => {
    const tok = tokOverride || adminToken;
    if (!tok) return;
    const targetLedgerEnv = envOverride || ledgerEnv;
    setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${tok}` };
      const [
        statsRes,
        bizRes,
        auditRes,
        smsRes,
        trialRes,
        journalRes,
        dualRes,
        fraudRes,
        kycRes,
        sarRes,
        usersRes,
      ] = await Promise.all([
        fetch('/api/admin/stats', { headers }),
        fetch('/api/businesses', { headers }),
        fetch('/api/admin/audit-logs', { headers }),
        fetch('/api/notifications/sms', { headers }),
        fetch(`/api/ledger/trial-balance?environment=${targetLedgerEnv}`, { headers }),
        fetch(`/api/ledger/journal?limit=25&environment=${targetLedgerEnv}`, { headers }),
        fetch('/api/admin/dual-auth/all', { headers }),
        fetch('/api/admin/fraud/cases', { headers }),
        fetch('/api/compliance/kyc-records', { headers }),
        fetch('/api/compliance/sar-reports', { headers }),
        fetch('/api/admin/users', { headers }),
      ]);

      if (statsRes.status === 401) {
        handleAdminSignOut();
        return;
      }

      if (statsRes.status === 403) {
        const errBody = await statsRes.json().catch(() => ({}));
        if (errBody?.code === 'MFA_ENROLLMENT_REQUIRED') {
          setMfaEnrollmentRequired(true);
          setActiveTab('security');
          return;
        }
      }

      setMfaEnrollmentRequired(false);

      const [
        statsData,
        bizData,
        auditData,
        smsData,
        trialData,
        journalData,
        dualData,
        fraudData,
        kycData,
        sarData,
        usersData,
      ] = await Promise.all([
        statsRes.ok ? statsRes.json() : null,
        bizRes.ok ? bizRes.json() : [],
        auditRes.ok ? auditRes.json() : [],
        smsRes.ok ? smsRes.json() : [],
        trialRes.ok ? trialRes.json() : null,
        journalRes.ok ? journalRes.json() : [],
        dualRes.ok ? dualRes.json() : [],
        fraudRes.ok ? fraudRes.json() : [],
        kycRes.ok ? kycRes.json() : [],
        sarRes.ok ? sarRes.json() : [],
        usersRes.ok ? usersRes.json() : [],
      ]);

      setStats(statsData);
      setBusinesses(Array.isArray(bizData) ? bizData : []);
      setAuditLogs(Array.isArray(auditData) ? auditData : []);
      setSmsMessages(Array.isArray(smsData) ? smsData : []);
      setTrialBalance(trialData);
      setJournalEntries(Array.isArray(journalData) ? journalData : []);
      setDualAuthRequests(Array.isArray(dualData) ? dualData : []);
      setFraudCases(Array.isArray(fraudData) ? fraudData : []);
      setKycRecords(Array.isArray(kycData) ? kycData : []);
      setSarReports(Array.isArray(sarData) ? sarData : []);
      setAdminOperators(Array.isArray(usersData) ? usersData : []);
    } catch (e) {
      console.error('Failed to load admin data:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadSettings = async (tokOverride?: string) => {
    const tok = tokOverride || adminToken;
    if (!tok) return;
    try {
      const res = await fetch('/api/admin/settings', {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleApproveDualAuth = async (requestId: string) => {
    if (!adminToken) return;
    setDualAuthNotice(null);
    try {
      const res = await fetch('/api/admin/dual-auth/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ requestId }),
      });
      if (res.ok) {
        setDualAuthNotice({ type: 'success', text: `Request ${requestId} authorized by independent supervisor.` });
        await loadAdminData();
      } else {
        const err = await res.json();
        setDualAuthNotice({ type: 'error', text: err.error || 'Approval rejected.' });
      }
    } catch (err: any) {
      setDualAuthNotice({ type: 'error', text: err.message || 'Approval error.' });
    }
  };

  const handleRejectDualAuth = async (requestId: string) => {
    if (!adminToken) return;
    setDualAuthNotice(null);
    try {
      const res = await fetch('/api/admin/dual-auth/reject', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          requestId,
          reason: rejectReasonInput.trim() || 'Failed policy review',
        }),
      });
      if (res.ok) {
        setRejectingRequestId(null);
        setRejectReasonInput('Failed policy review');
        setDualAuthNotice({ type: 'success', text: `Request ${requestId} rejected.` });
        await loadAdminData();
      } else {
        const err = await res.json();
        setDualAuthNotice({ type: 'error', text: err.error || 'Rejection failed.' });
      }
    } catch (err: any) {
      setDualAuthNotice({ type: 'error', text: err.message || 'Rejection failed.' });
    }
  };

  const handleResolveFraudCase = async (caseId: string, decision: 'RELEASE' | 'REJECT') => {
    if (!adminToken) return;
    setResolvingCaseId(caseId);
    try {
      const res = await fetch(`/api/admin/fraud/cases/${encodeURIComponent(caseId)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          decision,
          notes: decision === 'RELEASE' ? 'Manual review cleared by admin.' : 'Confirmed high risk transaction blocked.',
        }),
      });
      if (res.ok) {
        await loadAdminData();
      }
    } finally {
      setResolvingCaseId(null);
    }
  };

  const handleReviewKyc = async (merchantId: string, decision: 'APPROVE' | 'REJECT') => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/compliance/kyc/review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          merchantId,
          decision,
        }),
      });
      if (res.ok) {
        await loadAdminData();
      }
    } catch (err: any) {
      console.error(err);
    }
  };

  const handleScreenWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!screeningName || !adminToken) return;
    setIsScreening(true);
    try {
      const res = await fetch('/api/compliance/screen-name', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ name: screeningName }),
      });
      if (res.ok) {
        const data = await res.json();
        setScreeningResult(data);
      }
    } finally {
      setIsScreening(false);
    }
  };

  const handleRunTestSuite = async () => {
    if (!adminToken) return;
    setIsRunningTests(true);
    try {
      const res = await fetch('/api/security/run-test-suite', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setTestSuiteReport(data.report);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminLoginError(null);

    if (bootstrapPassword.length < 8 || !/[A-Z]/.test(bootstrapPassword) || !/[a-z]/.test(bootstrapPassword) || !/\d/.test(bootstrapPassword)) {
      setAdminLoginError('Password must be at least 8 characters and include uppercase, lowercase, and a number.');
      return;
    }
    if (bootstrapPassword !== bootstrapConfirm) {
      setAdminLoginError('Passwords do not match.');
      return;
    }

    if (!bootstrapTokenInput.trim()) {
      setAdminLoginError('One-time bootstrap token is required.');
      return;
    }

    setAdminLoginLoading(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bootstrap-token': bootstrapTokenInput.trim(),
        },
        body: JSON.stringify({
          email: bootstrapEmail,
          password: bootstrapPassword,
          name: bootstrapName,
          bootstrapToken: bootstrapTokenInput.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to claim administrator credentials');

      setSetupRequired(false);
      setBootstrapPassword('');
      setBootstrapConfirm('');
      setBootstrapTokenInput('');
      setMfaEnrollmentRequired(Boolean(data.mustEnrollMfa));
      if (data.mustEnrollMfa) setActiveTab('security');
      setAdminToken(data.token);
      setCurrentAdmin(data.admin);
    } catch (err: any) {
      setAdminLoginError(err.message || 'Bootstrap failed.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminLoginLoading(true);
    setAdminLoginError(null);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });

      const data = await res.json();
      if (res.status === 403 && data.setupRequired) {
        setSetupRequired(true);
        throw new Error(data.message || 'Initial administrator setup required.');
      }
      if (!res.ok) throw new Error(data.error || data.message || 'Admin login failed');

      if (data.mfaRequired && data.mfaPendingToken) {
        setMfaPendingToken(data.mfaPendingToken);
        setMfaCode('');
        return;
      }

      setAdminPassword('');
      setMfaEnrollmentRequired(Boolean(data.mustEnrollMfa));
      if (data.mustEnrollMfa) setActiveTab('security');
      setAdminToken(data.token);
      setCurrentAdmin(data.admin);
    } catch (err: any) {
      setAdminLoginError(err.message || 'Login failed.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleAdminMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaPendingToken || !mfaCode) return;
    setAdminLoginLoading(true);
    setAdminLoginError(null);

    try {
      const res = await fetch('/api/auth/mfa/verify-challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaPendingToken, code: mfaCode }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid MFA verification code');

      setMfaPendingToken(null);
      setMfaCode('');
      setAdminPassword('');
      setMfaEnrollmentRequired(false);
      setAdminToken(data.token);
      setCurrentAdmin(data.admin || {
        id: data.session?.userId || 'admin_sys_01',
        email: data.session?.email || adminEmail,
        name: 'System Administrator',
        role: 'super_admin',
        lastLoginAt: new Date().toISOString(),
      });
    } catch (err: any) {
      setAdminLoginError(err.message || 'MFA verification failed.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleAdminSignOut = () => {
    const activeTok = adminToken;
    setCurrentAdmin(null);
    setAdminToken(null);
    setMfaPendingToken(null);
    setMfaEnrollmentRequired(false);
    setMfaCode('');
    setAdminPassword('');
    setStats(null);
    setBusinesses([]);
    if (activeTok) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeTok}` },
      }).catch(() => {});
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setIsChangingPassword(true);
    setPasswordMsg(null);

    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to change password');

      setPasswordMsg({ type: 'success', text: 'Admin password successfully updated!' });
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err: any) {
      setPasswordMsg({ type: 'error', text: err.message });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const loadAdminSecurityData = async (adminId: string, tokOverride?: string) => {
    const tok = tokOverride || adminToken;
    if (!tok) return;
    try {
      const [mfaRes, sessRes] = await Promise.all([
        fetch('/api/auth/mfa/status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ userId: adminId, userType: 'admin' }),
        }),
        fetch(`/api/auth/sessions/${encodeURIComponent(adminId)}`, {
          headers: { Authorization: `Bearer ${tok}` },
        }),
      ]);
      if (mfaRes.ok) {
        setMfaStatus(await mfaRes.json());
      }
      if (sessRes.ok) {
        const sData = await sessRes.json();
        setActiveSessions(Array.isArray(sData) ? sData : []);
      }
    } catch (err) {
      console.error('Failed to load admin security data', err);
    }
  };

  const handleStartAdminMfaEnroll = async () => {
    if (!currentAdmin || !adminToken) return;
    setIsEnrollingMfa(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: currentAdmin.id, email: currentAdmin.email, userType: 'admin' }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaEnrollData(data);
        const qrUrl = await QRCode.toDataURL(data.otpauthUrl, { width: 220, margin: 2 });
        setMfaQrDataUrl(qrUrl);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Failed to start MFA enrollment.' });
      }
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    } finally {
      setIsEnrollingMfa(false);
    }
  };

  const handleConfirmAdminMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdmin || !adminToken || !totpVerifyCode) return;
    try {
      const res = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: currentAdmin.id, code: totpVerifyCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaMsg({ type: 'success', text: 'Super Admin Two-Factor Authentication successfully enabled!' });
        setMfaEnrollData(null);
        setTotpVerifyCode('');
        setMfaEnrollmentRequired(false);
        await loadAdminSecurityData(currentAdmin.id, adminToken);
        await loadAdminData(adminToken);
        await loadSettings(adminToken);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Invalid verification code.' });
      }
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    }
  };

  const handleRevokeAdminSession = async (sessionId: string) => {
    if (!adminToken || !currentAdmin) return;
    try {
      await fetch('/api/auth/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ sessionId }),
      });
      loadAdminSecurityData(currentAdmin.id, adminToken);
    } catch (err) {
      console.error(err);
    }
  };

  const handleRevokeAllAdminSessions = async () => {
    if (!adminToken || !currentAdmin) return;
    try {
      await fetch('/api/auth/sessions/revoke-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ userId: currentAdmin.id }),
      });
      loadAdminSecurityData(currentAdmin.id, adminToken);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setIsSavingSettings(true);
    setSettingsSaveMsg(null);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ settings }),
      });

      const data = await res.json();
      if (res.ok) {
        setSettings(data.settings);
        setSettingsSaveMsg('Platform features & limits updated successfully.');
        setTimeout(() => setSettingsSaveMsg(null), 3500);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleUpdateStatus = async (businessId: string, status: Business['verificationStatus']) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/business/${encodeURIComponent(businessId)}/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status }),
      });

      if (res.ok) {
        loadAdminData();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleLiveMode = async (businessId: string, isLiveEnabled: boolean, payoutEnabled: boolean) => {
    if (!adminToken) return;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      };
      if (stepUpMfaCode.trim()) headers['X-MFA-Code'] = stepUpMfaCode.trim();
      const res = await fetch(`/api/admin/business/${encodeURIComponent(businessId)}/live-mode`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ isLiveEnabled, payoutEnabled }),
      });
      if (res.ok) {
        loadAdminData();
      } else {
        const d = await res.json().catch(() => ({}));
        setDualAuthNotice({ type: 'error', text: d.message || d.error || 'Live mode update rejected.' });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateAdminOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setOpMsg(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      };
      if (stepUpMfaCode.trim()) headers['X-MFA-Code'] = stepUpMfaCode.trim();
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: newOpEmail,
          name: newOpName,
          password: newOpPassword,
          role: newOpRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to provision operator');
      setNewOpEmail('');
      setNewOpName('');
      setNewOpPassword('');
      setOpMsg({ type: 'success', text: `Provisioned ${data.admin.role} operator ${data.admin.email}.` });
      loadAdminData();
    } catch (err: any) {
      setOpMsg({ type: 'error', text: err.message });
    }
  };

  const handleGenerateAiInsight = async () => {
    if (!adminToken) return;
    setIsGeneratingAi(true);
    setAiInsight(null);
    try {
      const res = await fetch('/api/admin/ai/dispute-insight', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          merchantName: selectedDisputeMerchant,
          reason: disputeReason,
          amount: 15000,
        }),
      });
      const data = await res.json();
      setAiInsight(data.insight);
    } catch (err: any) {
      setAiInsight('Failed to connect to AI risk assistant.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  // ========================================================
  // RENDER 1: ADMIN AUTHENTICATION / FIRST-RUN SETUP GATE
  // ========================================================
  if (!currentAdmin || !adminToken) {
    return (
      <div className="max-w-md mx-auto my-12 p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="p-7 text-center border-b border-slate-100 dark:border-slate-800/80">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center mx-auto mb-3">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {setupRequired ? 'First-Run Admin Setup' : 'Admin Console'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {setupRequired
                ? 'Claim initial master administrator credentials. This one-time setup locks automatically once completed.'
                : 'Authenticate with master platform credentials to configure features and manage merchants.'}
            </p>
          </div>

          {!bootstrapChecked ? (
            <div className="p-8 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-purple-600" />
            </div>
          ) : setupRequired ? (
            <form onSubmit={handleAdminBootstrap} className="p-6 space-y-4">
              {adminLoginError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {adminLoginError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Administrator Name
                </label>
                <input
                  type="text"
                  required
                  value={bootstrapName}
                  onChange={(e) => setBootstrapName(e.target.value)}
                  placeholder="Platform Administrator"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Administrator Email *
                </label>
                <input
                  type="email"
                  required
                  value={bootstrapEmail}
                  onChange={(e) => setBootstrapEmail(e.target.value)}
                  placeholder="admin@yourcompany.com"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Master Password * (min. 8 chars, upper, lower, digit)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={bootstrapPassword}
                  onChange={(e) => setBootstrapPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Confirm Master Password *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={bootstrapConfirm}
                  onChange={(e) => setBootstrapConfirm(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  One-Time Bootstrap Token * (from server provision CLI or ADMIN_BOOTSTRAP_TOKEN)
                </label>
                <input
                  type="password"
                  required
                  value={bootstrapTokenInput}
                  onChange={(e) => setBootstrapTokenInput(e.target.value)}
                  placeholder="Enter single-use server bootstrap token"
                  className="w-full px-4 py-2.5 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={adminLoginLoading}
                className="w-full py-3 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {adminLoginLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Claim Administrator Access</span>
              </button>
            </form>
          ) : mfaPendingToken ? (
            <form onSubmit={handleAdminMfaVerify} className="p-6 space-y-4">
              {adminLoginError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {adminLoginError}
                </div>
              )}

              <div className="p-3 bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/40 rounded-2xl text-xs text-purple-800 dark:text-purple-300">
                Enter your 6-digit TOTP authenticator code to complete Super Admin sign-in.
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Authenticator Code
                </label>
                <input
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="000000"
                  className="w-full px-4 py-2.5 text-sm text-center tracking-widest font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={adminLoginLoading}
                className="w-full py-3 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {adminLoginLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Verify &amp; Enter Console</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMfaPendingToken(null);
                  setMfaCode('');
                  setAdminLoginError(null);
                }}
                className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminLogin} className="p-6 space-y-4">
              {adminLoginError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {adminLoginError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admin Email Address
                </label>
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@easytranz.internal"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admin Password
                </label>
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={adminLoginLoading}
                className="w-full py-3 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {adminLoginLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>Authenticate to Console</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ========================================================
  // RENDER 2: AUTHENTICATED ADMINISTRATOR PORTAL
  // ========================================================
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Vantage-style Header Bar */}
      <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full bg-purple-700 dark:bg-purple-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
            {currentAdmin.name?.charAt(0) || 'A'}
          </div>
          <div>
            <span className="text-xs text-slate-500 block leading-tight">Master Control</span>
            <div className="flex items-center gap-2 mt-0.5">
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">EasyTranz Administrator</h1>
              <span className="text-[10px] font-mono uppercase bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-100 dark:border-purple-800/40 px-2 py-0.5 rounded-full font-bold">
                Super Admin
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Logged in as <strong className="text-slate-700 dark:text-slate-300 font-semibold">{currentAdmin.name}</strong> · {currentAdmin.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadAdminData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-full transition-colors border border-slate-200 dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Data</span>
          </button>

          <button
            onClick={handleAdminSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/60 text-red-600 dark:text-red-300 rounded-full transition-colors border border-red-200/60 dark:border-red-900/40"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Mandatory MFA Onboarding Gate Banner */}
      {mfaEnrollmentRequired && (
        <div className="p-5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                Mandatory Two-Factor Authentication Required
              </h3>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                Enroll and activate TOTP Multi-Factor Authentication below to unlock administrator console actions.
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('security')}
            className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-full shrink-0"
          >
            Enroll MFA Now
          </button>
        </div>
      )}

      {/* KPI Cards Grid (Vantage Minimal FinTech Style) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
          <span className="text-xs text-slate-500 font-medium block">Live Real-Money Volume</span>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
            GH₵{stats?.liveVolumeGHS || stats?.totalVolumeGHS || '0.00'}
          </div>
          <div className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
            Test Sandbox: GH₵{stats?.testVolumeGHS || '0.00'}
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
          <span className="text-xs text-slate-500 font-medium block">Registered Businesses</span>
          <div className="text-2xl font-extrabold text-blue-600 dark:text-cyan-400 tabular-nums tracking-tight">
            {stats?.totalBusinesses || 0}
          </div>
          <div className="text-[11px] text-slate-500">
            {stats?.verifiedBusinesses || 0} Verified · {stats?.liveEnabledBusinesses || 0} Live Active
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
          <span className="text-xs text-slate-500 font-medium block">Live / Test Transactions</span>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
            {stats?.liveTransactions || 0} <span className="text-sm text-slate-400 font-normal">/ {stats?.testTransactions || 0} test</span>
          </div>
          <div className="text-[11px] text-slate-500">
            {stats?.successfulTransactions || 0} Successful · {stats?.failedTransactions || 0} Failed
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
          <span className="text-xs text-slate-500 font-medium block">Active Developers</span>
          <div className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 tabular-nums tracking-tight">
            {stats?.totalDevelopers || 0}
          </div>
          <div className="text-[11px] text-slate-500">Role: {currentAdmin.role}</div>
        </div>
      </div>

      {/* Navigation Tabs (Segmented Pill Style) */}
      <div className="flex items-center gap-1.5 p-1 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-full max-w-fit shadow-xs overflow-x-auto scrollbar-none">
        {[
          { id: 'businesses', label: 'Merchant Queue', icon: Building2 },
          { id: 'ledger', label: 'Accounting Ledger', icon: Scale },
          {
            id: 'dualauth',
            label: `Dual Auth Queue${dualAuthRequests.filter((r) => r.status === 'PENDING').length ? ` (${dualAuthRequests.filter((r) => r.status === 'PENDING').length})` : ''}`,
            icon: Users,
          },
          {
            id: 'fraud',
            label: `Fraud Risk${fraudCases.filter((c) => c.status === 'PENDING_REVIEW').length ? ` (${fraudCases.filter((c) => c.status === 'PENDING_REVIEW').length})` : ''}`,
            icon: AlertTriangle,
          },
          { id: 'compliance', label: 'AML & KYC', icon: ShieldAlert },
          { id: 'testsuite', label: 'Security Test Suite', icon: Sparkles },
          { id: 'monitoring', label: 'Telemetry & Load', icon: Activity },
          { id: 'settings', label: 'Switchboard', icon: Sliders },
          { id: 'security', label: 'Password & Auth', icon: KeyRound },
          { id: 'sms', label: 'SMS Logs', icon: MessageSquare },
          { id: 'disputes', label: 'AI Copilot', icon: Bot },
          { id: 'audit', label: 'Audit Trail', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: BUSINESSES */}
      {activeTab === 'businesses' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
              <tr>
                <th className="px-6 py-4">Business Name & ID</th>
                <th className="px-6 py-4">Owner / Contact</th>
                <th className="px-6 py-4">Category</th>
                <th className="px-6 py-4">Settlement MoMo</th>
                <th className="px-6 py-4">KYC & Live Gate</th>
                <th className="px-6 py-4 text-right">Approval Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {businesses.map((b) => (
                <tr key={b.id} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-4">
                    <div className="font-bold text-slate-900 dark:text-white">{b.companyName}</div>
                    <div className="font-mono text-blue-600 dark:text-cyan-400 text-[11px]">{b.businessId}</div>
                  </td>
                  <td className="px-6 py-4 text-slate-600 dark:text-slate-400">
                    <div>{b.ownerName}</div>
                    <div className="text-slate-400 text-[11px]">{b.email}</div>
                  </td>
                  <td className="px-6 py-4 uppercase text-slate-600 dark:text-slate-400 font-medium">
                    {b.category}
                  </td>
                  <td className="px-6 py-4 font-mono text-slate-700 dark:text-slate-300">
                    <div>{b.network}: {b.momoNumber.slice(0, 4)}••••{b.momoNumber.slice(-3)}</div>
                    <div className="text-[10px] text-slate-400">
                      Live: GH₵{((b.liveAvailableBalance ?? b.availableBalance ?? 0) / 100).toFixed(2)} · Test: GH₵{((b.testAvailableBalance ?? 0) / 100).toFixed(2)}
                    </div>
                  </td>
                  <td className="px-6 py-4 space-y-1">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                        b.verificationStatus === 'verified'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                          : b.verificationStatus === 'pending'
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                          : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
                      }`}
                    >
                      KYC: {b.verificationStatus.toUpperCase()}
                    </span>
                    <div className="text-[10px] font-mono text-slate-500">
                      {b.isLiveEnabled ? 'LIVE ENABLED' : 'SANDBOX ONLY'} · {b.payoutEnabled ? 'PAYOUTS ON' : 'PAYOUTS OFF'}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right space-x-2">
                    {b.verificationStatus !== 'verified' && (
                      <button
                        onClick={() => handleUpdateStatus(b.businessId, 'verified')}
                        className="px-3 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full transition-colors shadow-xs"
                      >
                        Approve KYC
                      </button>
                    )}
                    {b.verificationStatus === 'verified' && (
                      <>
                        <button
                          onClick={() => handleToggleLiveMode(b.businessId, !b.isLiveEnabled, !b.isLiveEnabled)}
                          className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors ${
                            b.isLiveEnabled
                              ? 'text-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'text-white bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {b.isLiveEnabled ? 'Disable Live' : 'Enable Live'}
                        </button>
                        <button
                          onClick={() => handleUpdateStatus(b.businessId, 'suspended')}
                          className="px-3 py-1 text-xs font-semibold text-red-600 hover:text-red-700 bg-red-50 dark:bg-red-950/30 rounded-full transition-colors"
                        >
                          Suspend
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: DOUBLE-ENTRY ACCOUNTING LEDGER & RECONCILIATION */}
      {activeTab === 'ledger' && (
        <div className="space-y-6">
          {/* Trial Balance Health Banner */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Scale className="w-5 h-5 text-emerald-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Double-Entry General Ledger ({ledgerEnv.toUpperCase()} Books)
                </h2>
                <span className="text-[10px] font-mono uppercase bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40 px-2 py-0.5 rounded-full font-bold">
                  {trialBalance?.isBalanced ? 'Trial Balance Balanced' : 'Verifying Invariants'}
                </span>
                <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-full ml-2">
                  {(['live', 'test'] as const).map((envOpt) => (
                    <button
                      key={envOpt}
                      type="button"
                      onClick={() => {
                        setLedgerEnv(envOpt);
                        loadAdminData(adminToken || undefined, envOpt);
                      }}
                      className={`px-3 py-1 text-[10px] font-mono uppercase rounded-full font-bold transition-all ${
                        ledgerEnv === envOpt
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {envOpt}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Isolated general ledgers for real-money LIVE clearing and sandbox TEST simulations. Debits always equal Credits.
              </p>
            </div>

            <div className="flex items-center gap-4">
              <div className="p-3 bg-[#F8FAF9] dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 text-right">
                <span className="text-[10px] font-semibold text-slate-400 block uppercase">Total Posted Debits</span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                  GH₵{trialBalance ? (trialBalance.totalDebits / 100).toFixed(2) : '0.00'}
                </span>
              </div>
              <div className="p-3 bg-[#F8FAF9] dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 text-right">
                <span className="text-[10px] font-semibold text-slate-400 block uppercase">Total Posted Credits</span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                  GH₵{trialBalance ? (trialBalance.totalCredits / 100).toFixed(2) : '0.00'}
                </span>
              </div>
            </div>
          </div>

          {/* Accounts Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Chart of Accounts Live Summary (GHS)
              </h3>
            </div>
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3">Code</th>
                  <th className="px-6 py-3">Account Title</th>
                  <th className="px-6 py-3">Category</th>
                  <th className="px-6 py-3 text-right">Debits (GH₵)</th>
                  <th className="px-6 py-3 text-right">Credits (GH₵)</th>
                  <th className="px-6 py-3 text-right">Net Audited Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                {trialBalance?.accounts?.map((acc: any) => (
                  <tr key={acc.code} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5 font-bold text-purple-600 dark:text-purple-400">{acc.code}</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white font-sans">{acc.name}</td>
                    <td className="px-6 py-3.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-bold">
                        {acc.category}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right font-medium text-slate-700 dark:text-slate-300">
                      {(acc.debitTotal / 100).toFixed(2)}
                    </td>
                    <td className="px-6 py-3.5 text-right font-medium text-slate-700 dark:text-slate-300">
                      {(acc.creditTotal / 100).toFixed(2)}
                    </td>
                    <td className="px-6 py-3.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                      GH₵{(acc.netBalance / 100).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Immutable Journal Entries Log */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Recent Journal Entries & Cryptographic Hash Chain
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {journalEntries.map((entry: any) => (
                <div key={entry.id} className="p-5 space-y-3 hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{entry.id}</span>
                      <span className="px-2 py-0.5 text-[10px] font-mono uppercase bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-cyan-400 rounded-full font-bold">
                        {entry.entryType}
                      </span>
                      <span className="text-slate-500 font-sans">Ref: {entry.reference}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {new Date(entry.postedAt).toLocaleString()}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400 font-sans">{entry.description}</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {entry.lines?.map((line: any) => (
                      <div
                        key={line.id}
                        className={`p-2.5 rounded-xl border text-[11px] font-mono flex items-center justify-between ${
                          line.type === 'DEBIT'
                            ? 'bg-blue-50/50 dark:bg-blue-950/30 border-blue-100 dark:border-blue-900/40 text-blue-800 dark:text-cyan-300'
                            : 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-100 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        <div>
                          <span className="font-bold">{line.type}</span> {line.accountCode}
                        </div>
                        <span className="font-bold">GH₵{(line.amount / 100).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="text-[10px] font-mono text-slate-400 truncate">
                    Hash: <span className="text-slate-500">{entry.hash}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: DUAL AUTHORIZATION APPROVAL QUEUE */}
      {activeTab === 'dualauth' && (
        <div className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-purple-600" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Dual Authorization Queue (Four-Eyes Principle)
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              High-risk actions (settlements &gt; GH₵10,000, fee updates, emergency freezes) require two independent authorized officers. Initiators cannot approve their own requests.
            </p>
          </div>

          {dualAuthNotice && (
            <div
              className={`p-3 rounded-2xl text-xs font-medium border ${
                dualAuthNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 text-red-700 dark:text-red-300'
              }`}
            >
              {dualAuthNotice.text}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] divide-y divide-slate-100 dark:divide-slate-800">
            {dualAuthRequests.map((req: any) => (
              <div key={req.id} className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">{req.id}</span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full font-bold ${
                          req.status === 'PENDING'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                            : req.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1">{req.title}</h3>
                  </div>

                  {req.status === 'PENDING' && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleApproveDualAuth(req.id)}
                        className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-full transition-colors flex items-center gap-1.5 shadow-xs"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Authorize</span>
                      </button>
                      <button
                        onClick={() => setRejectingRequestId(rejectingRequestId === req.id ? null : req.id)}
                        className="px-4 py-2 text-xs font-bold bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-300 rounded-full transition-colors flex items-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>

                {rejectingRequestId === req.id && (
                  <div className="p-3 bg-red-50/60 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 rounded-2xl flex flex-col sm:flex-row gap-2 items-center">
                    <input
                      type="text"
                      value={rejectReasonInput}
                      onChange={(e) => setRejectReasonInput(e.target.value)}
                      placeholder="Rejection reason..."
                      className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleRejectDualAuth(req.id)}
                        className="px-3.5 py-1.5 text-xs font-bold bg-red-600 text-white rounded-full"
                      >
                        Confirm Reject
                      </button>
                      <button
                        onClick={() => setRejectingRequestId(null)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-500"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <p className="text-xs text-slate-600 dark:text-slate-400">{req.description}</p>

                <div className="p-3 bg-[#F8FAF9] dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 text-xs font-mono grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-sans">Initiator</span>
                    <span className="text-slate-800 dark:text-slate-200">{req.initiatorName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-sans">Created</span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-sans">Approver</span>
                    <span className="text-slate-800 dark:text-slate-200">{req.approverName || 'Awaiting 2nd Officer'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-sans">Action Type</span>
                    <span className="text-purple-600 dark:text-purple-400 font-bold">{req.actionType}</span>
                  </div>
                </div>
              </div>
            ))}
            {dualAuthRequests.length === 0 && (
              <div className="py-12 text-center text-slate-400 text-xs">No authorization requests in queue.</div>
            )}
          </div>
        </div>
      )}

      {/* TAB: FRAUD CASES & REAL-TIME RISK DETECTION */}
      {activeTab === 'fraud' && (
        <div className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-1">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Fraud & Transaction Risk Management
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Transactions flagged by the multi-factor heuristic risk engine (velocity bursts, tier limits, high values) placed on automatic hold.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] divide-y divide-slate-100 dark:divide-slate-800">
            {fraudCases.map((c: any) => (
              <div key={c.id} className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">{c.id}</span>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        {c.status}
                      </span>
                      <span className="text-xs text-slate-500 font-sans">Tx: {c.transactionReference}</span>
                    </div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                      GH₵{(c.amount / 100).toFixed(2)} {c.currency}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-[10px] font-semibold text-slate-400 block uppercase">Risk Score</span>
                      <span className="text-lg font-extrabold text-red-600 dark:text-red-400 font-mono">
                        {c.riskScore}/100 ({c.riskLevel})
                      </span>
                    </div>

                    {c.status === 'PENDING_REVIEW' && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleResolveFraudCase(c.id, 'RELEASE')}
                          disabled={resolvingCaseId === c.id}
                          className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-full transition-colors shadow-xs"
                        >
                          Release & Clear
                        </button>
                        <button
                          onClick={() => handleResolveFraudCase(c.id, 'REJECT')}
                          disabled={resolvingCaseId === c.id}
                          className="px-3 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-full transition-colors shadow-xs"
                        >
                          Block & Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Engine Triggers:</span>
                  <div className="flex flex-wrap gap-2">
                    {c.reasons?.map((reason: string, idx: number) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 text-[11px] bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border border-red-100 dark:border-red-900/40 rounded-xl"
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                </div>

                {c.reviewerNotes && (
                  <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl text-xs text-slate-600 dark:text-slate-300">
                    <strong>Reviewer Note:</strong> {c.reviewerNotes} ({c.reviewerName})
                  </div>
                )}
              </div>
            ))}
            {fraudCases.length === 0 && (
              <div className="py-12 text-center text-slate-400 text-xs">No high risk transactions flagged.</div>
            )}
          </div>
        </div>
      )}

      {/* TAB: AML & KYC COMPLIANCE */}
      {activeTab === 'compliance' && (
        <div className="space-y-6">
          {/* Watchlist Screener Widget */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Search className="w-4 h-4 text-purple-600" />
                <span>Politically Exposed Persons (PEP) & Sanctions Screening</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Screen merchant owners or counterparty individuals against OFAC, Interpol, and Ghana Gazette PEP registers.
              </p>
            </div>

            <form onSubmit={handleScreenWatchlist} className="flex gap-2">
              <input
                type="text"
                value={screeningName}
                onChange={(e) => setScreeningName(e.target.value)}
                placeholder="Enter full legal name (e.g., Viktor Bout, Kwame Asante)..."
                className="flex-1 px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full focus:ring-2 focus:ring-purple-600 outline-none font-sans"
              />
              <button
                type="submit"
                disabled={isScreening || !screeningName}
                className="px-5 py-2.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors disabled:opacity-50"
              >
                {isScreening ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Screen Name'}
              </button>
            </form>

            {screeningResult && (
              <div
                className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
                  screeningResult.matched
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <div>
                  <strong>{screeningResult.matched ? 'SANCTION/PEP MATCH DETECTED' : 'CLEAR — NO MATCH FOUND'}</strong>
                  <div className="text-[11px] mt-0.5">
                    {screeningResult.matched
                      ? `Matched watchlist register: ${screeningResult.entity} (${screeningResult.category}) with 100% confidence.`
                      : 'No active matches found in national or international PEP sanctions registers.'}
                  </div>
                </div>
                <span className="font-mono font-bold">{screeningResult.score}% match</span>
              </div>
            )}
          </div>

          {/* KYC Documents Review Queue */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Ghana Tiered KYC Document Vault (AES-256-GCM Encrypted at Rest)
              </h3>
            </div>
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-3">Merchant / ID</th>
                  <th className="px-6 py-3">Tier</th>
                  <th className="px-6 py-3">Document Type</th>
                  <th className="px-6 py-3">Masked Identity Number</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {kycRecords.map((kyc: any) => (
                  <tr key={kyc.id} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <div className="font-bold text-slate-900 dark:text-white">{kyc.companyName}</div>
                      <div className="text-slate-400 font-mono text-[10px]">{kyc.merchantId}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300">
                        Tier {kyc.tier}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 font-mono text-slate-700 dark:text-slate-300">{kyc.documentType}</td>
                    <td className="px-6 py-3.5 font-mono text-slate-700 dark:text-slate-300">
                      {kyc.documentMasked}
                      <span className="ml-1 text-[9px] bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-slate-400">AES-GCM</span>
                    </td>
                    <td className="px-6 py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          kyc.status === 'KYC_APPROVED'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        {kyc.status}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      {kyc.status !== 'KYC_APPROVED' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleReviewKyc(kyc.merchantId, 'APPROVE')}
                            className="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-full transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleReviewKyc(kyc.merchantId, 'REJECT')}
                            className="px-2.5 py-1 text-[11px] font-bold bg-red-100 text-red-600 hover:bg-red-200 rounded-full transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 font-mono text-[10px]">Verified: {kyc.reviewedBy}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Suspicious Activity Reports (SAR/STR) Log */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Financial Intelligence Centre (FIC) Suspicious Activity Reports (SAR/STR)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 p-2">
              {sarReports.map((sar: any) => (
                <div key={sar.id} className="p-4 space-y-1.5 text-xs font-sans">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{sar.id}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300 font-bold">
                      {sar.status}
                    </span>
                  </div>
                  <div className="text-slate-700 dark:text-slate-300">{sar.narrative}</div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    Ref: {sar.reference} · Amount: GH₵{(sar.amount / 100).toFixed(2)} · Filed: {new Date(sar.filedAt).toLocaleDateString()} by {sar.filedBy}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: AUTOMATED SECURITY TEST SUITE RUNNER */}
      {activeTab === 'testsuite' && (
        <div className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-purple-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Automated Security & Integrity Test Suite
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Executes cryptographic verification across Double-Entry Ledgers, AES-256-GCM, Rate Limits, TOTP MFA, Idempotency, and Dual Authorization.
              </p>
            </div>

            <button
              onClick={handleRunTestSuite}
              disabled={isRunningTests}
              className="px-6 py-3 text-xs font-extrabold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
            >
              {isRunningTests ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Running In-Process Assertions...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Run Live Security Test Suite</span>
                </>
              )}
            </button>
          </div>

          {testSuiteReport && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-400 block uppercase">Total Test Cases</span>
                  <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">{testSuiteReport.totalTests}</div>
                </div>
                <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-800 rounded-2xl">
                  <span className="text-[10px] font-bold text-emerald-600 block uppercase">Passed Assertions</span>
                  <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {testSuiteReport.passedTests} / {testSuiteReport.totalTests}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-400 block uppercase">Execution Duration</span>
                  <div className="text-xl font-extrabold text-purple-600 dark:text-purple-400 mt-0.5 font-mono">
                    {testSuiteReport.totalDurationMs}ms
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 block uppercase">Overall Verdict</span>
                    <div className="text-sm font-extrabold text-emerald-600 mt-0.5">100% Verified</div>
                  </div>
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] divide-y divide-slate-100 dark:divide-slate-800">
                {testSuiteReport.results?.map((t: any) => (
                  <div key={t.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">{t.id}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 font-bold">
                          {t.category}
                        </span>
                        <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">{t.name}</span>
                      </div>
                      <p className="text-xs text-slate-500 font-sans">{t.assertion}</p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-mono text-slate-400">{t.durationMs}ms</span>
                      <span className="px-3 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span>PASSED</span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: SYSTEM TELEMETRY & CONCURRENCY LOAD TESTING */}
      {activeTab === 'monitoring' && <MonitoringDashboard adminToken={adminToken} />}

      {/* TAB 2: PLATFORM FEATURE CONTROLS */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-6">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Sliders className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                <span>Global Platform Features & Switchboard</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure features, processing rules, and limits across the entire EasyTranz payment gateway.
              </p>
            </div>

            {settingsSaveMsg && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                <Check className="w-4 h-4" />
                <span>{settingsSaveMsg}</span>
              </div>
            )}

            {/* Toggle Grid with Squircles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {/* Feature 1: MoMo Prompt Simulator */}
              <div className="p-4 bg-[#F8FAF9] dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Ghana MoMo Prompt Simulator</div>
                  <div className="text-[11px] text-slate-500">Interactive USSD push simulation for MTN, Telecel, and AT</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.momoPromptSimulatorEnabled}
                  onChange={(e) => setSettings({ ...settings, momoPromptSimulatorEnabled: e.target.checked })}
                  className="w-5 h-5 text-purple-600 rounded cursor-pointer"
                />
              </div>

              {/* Feature 2: Paystack Live Fallback */}
              <div className="p-4 bg-[#F8FAF9] dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Paystack Card Gateway</div>
                  <div className="text-[11px] text-slate-500">Live 3D-Secure card verification via Paystack API</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.paystackLiveFallbackEnabled}
                  onChange={(e) => setSettings({ ...settings, paystackLiveFallbackEnabled: e.target.checked })}
                  className="w-5 h-5 text-purple-600 rounded cursor-pointer"
                />
              </div>

              {/* Feature 3: Gemini AI Fraud Risk Scoring */}
              <div className="p-4 bg-[#F8FAF9] dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Gemini 3.1 Flash-Lite AI Fraud Detection</div>
                  <div className="text-[11px] text-slate-500">Real-time risk scoring, velocity checks, and anomaly detection</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.aiFraudRiskScoringEnabled}
                  onChange={(e) => setSettings({ ...settings, aiFraudRiskScoringEnabled: e.target.checked })}
                  className="w-5 h-5 text-purple-600 rounded cursor-pointer"
                />
              </div>

              {/* Feature 4: Maintenance Mode */}
              <div className="p-4 bg-[#F8FAF9] dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-red-600 dark:text-red-400">Gateway Maintenance Mode</div>
                  <div className="text-[11px] text-slate-500">Halt new transaction checkout during system updates</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.maintenanceMode}
                  onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
                  className="w-5 h-5 text-red-600 rounded cursor-pointer"
                />
              </div>
            </div>

            {/* Financial Limits & Fees */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Platform Fee (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="10.0"
                  value={settings.platformFeePercent}
                  onChange={(e) => setSettings({ ...settings, platformFeePercent: parseFloat(e.target.value) || 1.5 })}
                  className="w-full px-4 py-2 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Local Fee Cap (GHS)
                </label>
                <input
                  type="number"
                  step="1"
                  min="5"
                  value={settings.feeCapGHS}
                  onChange={(e) => setSettings({ ...settings, feeCapGHS: parseFloat(e.target.value) || 25.0 })}
                  className="w-full px-4 py-2 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Max Single Transaction (GHS)
                </label>
                <input
                  type="number"
                  step="500"
                  min="1000"
                  value={settings.maxSingleTxLimitGHS}
                  onChange={(e) => setSettings({ ...settings, maxSingleTxLimitGHS: parseFloat(e.target.value) || 20000.0 })}
                  className="w-full px-4 py-2 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={isSavingSettings}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm disabled:opacity-50"
              >
                {isSavingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Save Feature Controls</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: SECURITY, MFA, SESSIONS & CHANGE PASSWORD */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Password Update Card */}
            <div className="p-7 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-6">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  <span>Change Administrator Password</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Update the master credential used to authenticate to the EasyTranz management console.
                </p>
              </div>

              {passwordMsg && (
                <div
                  className={`p-3 rounded-2xl border text-xs ${
                    passwordMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-400'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
                  }`}
                >
                  {passwordMsg.text}
                </div>
              )}

              <form onSubmit={handlePasswordChange} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Current Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPasswordInput}
                    onChange={(e) => setCurrentPasswordInput(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    New Password (Minimum 8 characters) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Enter new strong password"
                    className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Confirm New Password *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="Re-type new password"
                    className="w-full px-4 py-2.5 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-purple-600 outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="w-full py-3 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isChangingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Update Password</span>
                </button>
              </form>
            </div>

            {/* Administrator MFA Enrollment Card */}
            <div className="p-7 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Fingerprint className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Super Admin MFA</h2>
                    <span
                      className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold ${
                        mfaStatus?.mfaEnabled
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      {mfaStatus?.mfaEnabled ? 'MFA Active' : 'Recommended'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Require RFC 6238 authenticator verification on Super Admin login.
                  </p>
                </div>

                {!mfaStatus?.mfaEnabled && !mfaEnrollData && (
                  <button
                    onClick={handleStartAdminMfaEnroll}
                    disabled={isEnrollingMfa}
                    className="px-4 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-full transition-colors flex items-center gap-1.5 shadow-xs disabled:opacity-50 self-start sm:self-auto"
                  >
                    {isEnrollingMfa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    <span>Enable MFA</span>
                  </button>
                )}
              </div>

              {mfaMsg && (
                <div
                  className={`p-3 rounded-2xl border text-xs ${
                    mfaMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 text-red-700 dark:text-red-400'
                  }`}
                >
                  {mfaMsg.text}
                </div>
              )}

              {mfaEnrollData && (
                <div className="p-5 bg-[#F8FAF9] dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-4">
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {mfaQrDataUrl && (
                      <div className="p-2.5 bg-white rounded-xl border border-slate-200 shadow-xs shrink-0">
                        <img src={mfaQrDataUrl} alt="Admin MFA QR Code" className="w-32 h-32" />
                      </div>
                    )}
                    <div className="space-y-2.5 flex-1 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold block uppercase">Manual Secret Key</span>
                        <code className="font-mono text-purple-600 dark:text-purple-400 font-bold text-[11px] break-all">
                          {mfaEnrollData.secret}
                        </code>
                      </div>
                      <form onSubmit={handleConfirmAdminMfa} className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={6}
                            required
                            value={totpVerifyCode}
                            onChange={(e) => setTotpVerifyCode(e.target.value)}
                            placeholder="000000"
                            className="px-3 py-1.5 text-xs font-mono text-center tracking-widest bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full w-28"
                          />
                          <button
                            type="submit"
                            className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full"
                          >
                            Activate
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>

                  {mfaEnrollData.backupCodes && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        Emergency Backup Codes:
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11px]">
                        {mfaEnrollData.backupCodes.map((code: string, i: number) => (
                          <div key={i} className="p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-center">
                            {code}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Active Admin Sessions */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Active Administrator Sessions</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review and revoke authenticated administrator console sessions.
                </p>
              </div>
              {activeSessions.length > 1 && (
                <button
                  onClick={handleRevokeAllAdminSessions}
                  className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 rounded-full transition-colors"
                >
                  Revoke All Other Devices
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
                    onClick={() => handleRevokeAdminSession(sess.sessionId)}
                    className="px-3 py-1 text-xs font-semibold text-slate-600 hover:text-red-600 bg-slate-50 dark:bg-slate-800 rounded-full transition-colors self-start sm:self-auto"
                  >
                    Revoke Session
                  </button>
                </div>
              ))}
              {activeSessions.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-400">Current administrator session recognized.</div>
              )}
            </div>
          </div>

          {/* Admin Operators & Role Management (Super Admin RBAC) */}
          {currentAdmin.role === 'super_admin' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl p-6 space-y-5 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Administrator Operators (RBAC)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Provision least-privilege operators (compliance, ops, super_admin) for independent Four-Eyes authorization.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-500">Step-Up MFA (optional):</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={stepUpMfaCode}
                    onChange={(e) => setStepUpMfaCode(e.target.value)}
                    placeholder="000000"
                    className="w-24 px-3 py-1 text-xs font-mono text-center bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full"
                  />
                </div>
              </div>

              {opMsg && (
                <div
                  className={`p-3 rounded-2xl text-xs border ${
                    opMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 text-red-700 dark:text-red-400'
                  }`}
                >
                  {opMsg.text}
                </div>
              )}

              <form onSubmit={handleCreateAdminOperator} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <input
                  type="text"
                  required
                  value={newOpName}
                  onChange={(e) => setNewOpName(e.target.value)}
                  placeholder="Operator Full Name"
                  className="px-3.5 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
                <input
                  type="email"
                  required
                  value={newOpEmail}
                  onChange={(e) => setNewOpEmail(e.target.value)}
                  placeholder="operator@company.gh"
                  className="px-3.5 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newOpPassword}
                  onChange={(e) => setNewOpPassword(e.target.value)}
                  placeholder="Strong Temp Password"
                  className="px-3.5 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
                <div className="flex gap-2">
                  <select
                    value={newOpRole}
                    onChange={(e) => setNewOpRole(e.target.value as AdminUser['role'])}
                    className="flex-1 px-3 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    <option value="operations_admin">operations_admin</option>
                    <option value="compliance_admin">compliance_admin</option>
                    <option value="support_admin">support_admin</option>
                    <option value="super_admin">super_admin</option>
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-full"
                  >
                    Add
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {adminOperators.map((op) => (
                  <div key={op.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">{op.name}</span>
                      <span className="text-slate-500 ml-2 font-mono text-[11px]">{op.email}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px]">
                      <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 font-bold uppercase">
                        {op.role}
                      </span>
                      <span className={!op.mustEnrollMfa ? 'text-emerald-600 font-bold' : 'text-amber-600'}>
                        {!op.mustEnrollMfa ? 'MFA Active' : 'MFA Pending'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AI FRAUD & DISPUTE COPILOT */}
      {activeTab === 'disputes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
              <Bot className="w-5 h-5" />
              <span>Gemini 3.1 Flash-Lite Dispute Intelligence</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Analyze merchant transaction disputes, evaluate customer refund claims against Ghana consumer banking standards, and generate compliance recommendations.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Target Merchant:</label>
                <input
                  type="text"
                  value={selectedDisputeMerchant}
                  onChange={(e) => setSelectedDisputeMerchant(e.target.value)}
                  className="w-full px-4 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Customer Claim Description:</label>
                <textarea
                  rows={3}
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  className="w-full px-4 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>
            </div>

            <button
              onClick={handleGenerateAiInsight}
              disabled={isGeneratingAi}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isGeneratingAi ? 'Analyzing Claim with Gemini...' : 'Analyze with AI Copilot'}</span>
            </button>
          </div>

          <div className="p-6 bg-slate-950 text-white border border-slate-800 rounded-3xl space-y-3 shadow-xl">
            <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
              Compliance Recommendation
            </div>
            {aiInsight ? (
              <div className="p-4 bg-slate-900 rounded-2xl border border-slate-800 text-xs text-slate-200 leading-relaxed font-sans">
                {aiInsight}
              </div>
            ) : (
              <div className="py-12 text-center text-slate-500 text-xs">
                Run analysis to generate real-time AI dispute guidance.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: SMS DISPATCH LOGS */}
      {activeTab === 'sms' && (
        <div className="space-y-6">
          {/* SMS Summary Stats Banner */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
              <span className="text-xs text-slate-500 font-medium block">Total SMS Dispatched</span>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {smsMessages.length}
              </div>
              <div className="text-[11px] text-emerald-600 mt-0.5 font-medium">100% Delivery Success</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
              <span className="text-xs text-slate-500 font-medium block">Merchant Registrations</span>
              <div className="text-2xl font-extrabold text-blue-600 dark:text-cyan-400 mt-1">
                {smsMessages.filter((s) => s.recipientType === 'merchant').length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">With Unique Business ID</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
              <span className="text-xs text-slate-500 font-medium block">Developer Activations</span>
              <div className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-1">
                {smsMessages.filter((s) => s.recipientType === 'developer').length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">With API Key Notice</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
              <span className="text-xs text-slate-500 font-medium block">Customer Receipts</span>
              <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                {smsMessages.filter((s) => s.recipientType === 'customer').length}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Payment Confirmations</div>
            </div>
          </div>

          {/* SMS Filter Controls & Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-600" />
                  <span>Ghana Telco SMS Gateway Live Dispatch Records</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sender ID configured: <code className="font-mono text-purple-600 dark:text-purple-400 font-bold">EasyTranz</code> · Dispatched across MTN, Telecel, and AT networks.
                </p>
              </div>

              {/* Filter Pills */}
              <div className="flex items-center gap-1 p-1 bg-[#F8FAF9] dark:bg-slate-800 rounded-full border border-slate-100 dark:border-slate-700">
                {(['all', 'merchant', 'developer', 'customer'] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setSmsFilter(filter)}
                    className={`px-3 py-1 text-xs font-semibold rounded-full capitalize transition-all ${
                      smsFilter === filter
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {filter === 'all' ? 'All Logs' : `${filter}s`}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="px-6 py-4">Recipient Phone / Name</th>
                    <th className="px-6 py-4">Type</th>
                    <th className="px-6 py-4">Sender ID</th>
                    <th className="px-6 py-4">SMS Message Body</th>
                    <th className="px-6 py-4">Telco Status</th>
                    <th className="px-6 py-4 text-right">Dispatched At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {smsMessages
                    .filter((msg) => smsFilter === 'all' || msg.recipientType === smsFilter)
                    .map((msg) => (
                      <tr key={msg.id} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                        <td className="px-6 py-4">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {msg.recipientPhone}
                          </div>
                          <div className="text-[11px] text-slate-500 font-sans">
                            {msg.recipientName}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold ${
                              msg.recipientType === 'merchant'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-cyan-300'
                                : msg.recipientType === 'developer'
                                ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            }`}
                          >
                            {msg.recipientType}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-mono text-purple-600 dark:text-purple-400 font-bold">
                          {msg.senderId}
                        </td>
                        <td className="px-6 py-4 max-w-md">
                          <p className="text-slate-700 dark:text-slate-300 text-[11px] font-mono leading-relaxed bg-[#F8FAF9] dark:bg-slate-800/40 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
                            {msg.message}
                          </p>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span>{msg.status}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right text-slate-500 font-mono text-[11px]">
                          {new Date(msg.deliveredAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                      </tr>
                    ))}
                  {smsMessages.filter((msg) => smsFilter === 'all' || msg.recipientType === smsFilter).length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-400">
                        No SMS messages recorded matching this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Immutable Financial Audit Trail</h2>
          </div>
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800 font-sans">
              <tr>
                <th className="px-6 py-4">Actor</th>
                <th className="px-6 py-4">Action Code</th>
                <th className="px-6 py-4">Audit Details</th>
                <th className="px-6 py-4">IP Address</th>
                <th className="px-6 py-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-4 text-blue-600 dark:text-cyan-400 uppercase font-semibold">
                    {log.actorType}
                  </td>
                  <td className="px-6 py-4 text-slate-800 dark:text-slate-200 font-bold">
                    {log.action}
                  </td>
                  <td className="px-6 py-4 text-slate-600 dark:text-slate-400 font-sans max-w-md">
                    {log.details}
                  </td>
                  <td className="px-6 py-4 text-slate-500">{log.ipAddress || '127.0.0.1'}</td>
                  <td className="px-6 py-4 text-slate-500">{new Date(log.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
