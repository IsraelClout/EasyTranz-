import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  Code2,
  Key,
  Webhook,
  Terminal,
  Copy,
  Check,
  Plus,
  Play,
  FileCode,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Loader2,
  Lock,
  User,
  LogIn,
  UserPlus,
  LogOut,
  Sparkles,
  Building,
  Smartphone,
  MessageSquare,
  ArrowRight,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { ApiKey, WebhookEndpoint, WebhookDelivery, DeveloperAccount, SmsMessage } from '../types/index.ts';

export const DeveloperPortal: React.FC = () => {
  // Developer Auth State (Bearer token held strictly in memory)
  const [currentDeveloper, setCurrentDeveloper] = useState<DeveloperAccount | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authFullName, setAuthFullName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authAppName, setAuthAppName] = useState('');
  const [authOrg, setAuthOrg] = useState('');
  const [authWebsite, setAuthWebsite] = useState('');
  const [authIntegrationType, setAuthIntegrationType] = useState('e_commerce');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [devRegistrationSms, setDevRegistrationSms] = useState<SmsMessage | null>(null);
  const [mfaPendingToken, setMfaPendingToken] = useState<string | null>(null);
  const [mfaLoginCode, setMfaLoginCode] = useState('');

  // Self-service password reset state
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

  // Portal tab
  const [activeTab, setActiveTab] = useState<'keys' | 'webhooks' | 'playground' | 'docs' | 'security'>('keys');

  // Security, MFA & Active Sessions state
  const [mfaStatus, setMfaStatus] = useState<any>(null);
  const [mfaEnrollData, setMfaEnrollData] = useState<any>(null);
  const [mfaQrDataUrl, setMfaQrDataUrl] = useState<string>('');
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isEnrollingMfa, setIsEnrollingMfa] = useState(false);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);

  // Keys state
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState('Production Backend Key');
  const [newKeyEnv, setNewKeyEnv] = useState<'test' | 'live'>('test');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['payments:write', 'payments:read']);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [createKeyError, setCreateKeyError] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [regenTotpCode, setRegenTotpCode] = useState('');
  const [regeneratedCodes, setRegeneratedCodes] = useState<string[] | null>(null);

  // Webhooks state
  const [webhooks, setWebhooks] = useState<WebhookEndpoint[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDelivery[]>([]);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);
  const [isSubmittingWebhook, setIsSubmittingWebhook] = useState(false);

  // Playground state
  const [playgroundApiKey, setPlaygroundApiKey] = useState('');
  const [playgroundAmount, setPlaygroundAmount] = useState('2500'); // 25.00 GHS
  const [playgroundEmail, setPlaygroundEmail] = useState('shopper@example.com');
  const [playgroundResponse, setPlaygroundResponse] = useState<string | null>(null);
  const [isRunningPlayground, setIsRunningPlayground] = useState(false);

  // Code example language tab
  const [codeLang, setCodeLang] = useState<'curl' | 'node' | 'python' | 'php'>('curl');

  // Purge any legacy insecure localStorage entries on mount
  useEffect(() => {
    try {
      localStorage.removeItem('easytranz_dev_user');
    } catch {}
  }, []);

  useEffect(() => {
    if (currentDeveloper && devToken) {
      loadKeys(currentDeveloper.id, devToken);
      loadWebhooks(currentDeveloper.id, devToken);
      loadSecurityData(currentDeveloper.id, devToken);
    }
  }, [currentDeveloper, devToken]);

  const loadKeys = async (devId: string, token: string) => {
    setLoadingKeys(true);
    try {
      const res = await fetch(`/api/developer/${encodeURIComponent(devId)}/keys`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleSignOut();
        return;
      }
      const data = await res.json();
      setApiKeys(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingKeys(false);
    }
  };

  const loadWebhooks = async (devId: string, token: string) => {
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [whRes, delRes] = await Promise.all([
        fetch(`/api/developer/${encodeURIComponent(devId)}/webhooks`, { headers }),
        fetch(`/api/developer/webhooks/deliveries`, { headers }),
      ]);
      const whData = await whRes.json();
      const delData = await delRes.json();
      setWebhooks(Array.isArray(whData) ? whData : []);
      setWebhookDeliveries(Array.isArray(delData) ? delData : []);
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeveloperAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);

    try {
      if (authMode === 'signup') {
        if (!authFullName || !authEmail || !authPassword || !authAppName || !authPhone) {
          throw new Error('Please fill in all required fields including phone number for SMS.');
        }
        if (authPassword.length < 8 || !/[A-Z]/.test(authPassword) || !/[a-z]/.test(authPassword) || !/\d/.test(authPassword)) {
          throw new Error('Password must be at least 8 characters with uppercase, lowercase, and a number.');
        }

        const res = await fetch('/api/developer/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: authFullName,
            email: authEmail,
            phone: authPhone,
            password: authPassword,
            organization: authOrg,
            appName: authAppName,
            websiteUrl: authWebsite,
            integrationType: authIntegrationType,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Registration failed');

        setDevToken(data.token);
        setCurrentDeveloper(data.developer);
        if (data.sms) {
          setDevRegistrationSms(data.sms);
        }
        if (data.rawSecretKey) {
          setRevealedSecret(data.rawSecretKey);
          setPlaygroundApiKey(data.rawSecretKey);
          setShowKeyModal(true);
        }
      } else {
        if (!authEmail || !authPassword) {
          throw new Error('Please enter email and password.');
        }

        const res = await fetch('/api/developer/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: authEmail,
            password: authPassword,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Authentication failed');

        if (data.mfaRequired && data.mfaPendingToken) {
          setMfaPendingToken(data.mfaPendingToken);
          setMfaLoginCode('');
          return;
        }

        setAuthPassword('');
        setDevToken(data.token);
        setCurrentDeveloper(data.developer);
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication error.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDevMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaPendingToken || !mfaLoginCode) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/mfa/verify-challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfaPendingToken, code: mfaLoginCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid verification code.');
      setMfaPendingToken(null);
      setMfaLoginCode('');
      setAuthPassword('');
      setDevToken(data.token);
      setCurrentDeveloper(data.developer || null);
    } catch (err: any) {
      setAuthError(err.message || 'MFA verification failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDevResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim()) return;
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountType: 'developer', identifier: resetIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to initiate password reset.');
      setResetChallengeId(data.challengeId || '');
      setResetMaskedDest(data.maskedDestination || 'registered phone');
      setResetMfaEnabled(Boolean(data.mfaEnabled));
      setResetStep('confirm');
      setResetMsg({ type: 'success', text: data.message || 'Verification instructions sent.' });
    } catch (err: any) {
      setResetMsg({ type: 'error', text: err.message || 'Reset request failed.' });
    } finally {
      setResetLoading(false);
    }
  };

  const handleDevResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetIdentifier.trim() || !resetCode.trim() || !resetNewPassword) return;
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountType: 'developer',
          identifier: resetIdentifier.trim(),
          challengeId: resetChallengeId || undefined,
          verificationCode: resetCode.trim(),
          newPassword: resetNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Password reset failed.');
      setResetMsg({ type: 'success', text: 'Password updated! You can now sign in with your new password.' });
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

  const loadSecurityData = async (devId: string, tokenOverride?: string) => {
    const activeTok = tokenOverride || devToken;
    if (!activeTok) return;
    try {
      const [mfaRes, sessRes] = await Promise.all([
        fetch('/api/auth/mfa/status', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeTok}`,
          },
          body: JSON.stringify({ userId: devId, userType: 'developer' }),
        }),
        fetch(`/api/auth/sessions/${encodeURIComponent(devId)}`, {
          headers: { Authorization: `Bearer ${activeTok}` },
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
      console.error('Failed to load developer security settings', err);
    }
  };

  const handleStartMfaEnroll = async () => {
    if (!currentDeveloper || !devToken) return;
    setIsEnrollingMfa(true);
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          userId: currentDeveloper.id,
          email: currentDeveloper.email,
          userType: 'developer',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaEnrollData(data);
        const qrUrl = await QRCode.toDataURL(data.otpauthUrl, { width: 220, margin: 2 });
        setMfaQrDataUrl(qrUrl);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Failed to initiate MFA enrollment.' });
      }
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    } finally {
      setIsEnrollingMfa(false);
    }
  };

  const handleConfirmMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDeveloper || !totpVerifyCode || !devToken) return;
    try {
      const res = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ userId: currentDeveloper.id, code: totpVerifyCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setMfaMsg({ type: 'success', text: 'Two-factor authentication enabled on your developer account!' });
        setMfaEnrollData(null);
        setTotpVerifyCode('');
        loadSecurityData(currentDeveloper.id, devToken);
      } else {
        setMfaMsg({ type: 'error', text: data.error || 'Invalid 6-digit authenticator code.' });
      }
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!devToken || !currentDeveloper) return;
    try {
      await fetch('/api/auth/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ sessionId }),
      });
      loadSecurityData(currentDeveloper.id, devToken);
    } catch (err) {
      console.error(err);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!devToken || !currentDeveloper) return;
    try {
      await fetch('/api/auth/sessions/revoke-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ userId: currentDeveloper.id }),
      });
      loadSecurityData(currentDeveloper.id, devToken);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSignOut = async () => {
    const activeTok = devToken;
    setCurrentDeveloper(null);
    setDevToken(null);
    setMfaPendingToken(null);
    setMfaLoginCode('');
    setApiKeys([]);
    setWebhooks([]);
    setRevealedSecret(null);
    setPlaygroundApiKey('');
    setAuthPassword('');
    if (activeTok) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeTok}` },
      }).catch(() => {});
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDeveloper || !devToken) return;
    setCreateKeyError(null);

    try {
      const res = await fetch(`/api/developer/${encodeURIComponent(currentDeveloper.id)}/keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          name: newKeyName,
          environment: newKeyEnv,
          scopes: newKeyScopes,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setRevealedSecret(data.rawSecretKey);
        setPlaygroundApiKey(data.rawSecretKey);
        loadKeys(currentDeveloper.id, devToken);
      } else {
        setCreateKeyError(data.message || data.error || 'Failed to provision API key.');
      }
    } catch (err: any) {
      setCreateKeyError(err.message || 'Network error provisioning API key.');
    }
  };

  const handleRegenerateBackupCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDeveloper || !devToken || !regenTotpCode) return;
    setMfaMsg(null);
    try {
      const res = await fetch('/api/auth/mfa/backup-codes/regenerate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ code: regenTotpCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate backup codes');
      setRegeneratedCodes(data.backupCodes || []);
      setRegenTotpCode('');
      setMfaMsg({ type: 'success', text: 'New single-use 128-bit backup recovery codes generated.' });
    } catch (err: any) {
      setMfaMsg({ type: 'error', text: err.message });
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!devToken) return;
    try {
      await fetch(`/api/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${devToken}` },
      });
      setConfirmRevokeId(null);
      if (currentDeveloper) loadKeys(currentDeveloper.id, devToken);
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWebhookUrl || !currentDeveloper || !devToken) return;
    setIsSubmittingWebhook(true);
    setWebhookError(null);
    setCreatedWebhookSecret(null);

    try {
      const res = await fetch(`/api/developer/${encodeURIComponent(currentDeveloper.id)}/webhooks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({
          url: newWebhookUrl,
          events: ['transaction.created', 'transaction.successful', 'transaction.failed'],
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setNewWebhookUrl('');
        if (data.secret) {
          setCreatedWebhookSecret(data.secret);
        }
        loadWebhooks(currentDeveloper.id, devToken);
      } else {
        setWebhookError(data.message || data.error || 'Webhook URL rejected by security policy.');
      }
    } catch (e: any) {
      setWebhookError(e.message || 'Failed to add webhook.');
    } finally {
      setIsSubmittingWebhook(false);
    }
  };

  const handleRunPlayground = async () => {
    setIsRunningPlayground(true);
    setPlaygroundResponse(null);

    if (!playgroundApiKey.trim()) {
      setPlaygroundResponse(JSON.stringify({
        error: 'API Key Required',
        message: 'Create an API key under "My API Keys" or paste your secret key above before calling /v1/checkout.',
      }, null, 2));
      setIsRunningPlayground(false);
      return;
    }

    try {
      const res = await fetch('/v1/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${playgroundApiKey.trim()}`,
        },
        body: JSON.stringify({
          amount: Number(playgroundAmount),
          currency: 'GHS',
          customer: {
            email: playgroundEmail,
          },
        }),
      });

      const json = await res.json();
      setPlaygroundResponse(JSON.stringify(json, null, 2));
    } catch (err: any) {
      setPlaygroundResponse(JSON.stringify({ error: err.message }, null, 2));
    } finally {
      setIsRunningPlayground(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  // ========================================================
  // RENDER 1: DEVELOPER AUTHENTICATION GATE
  // ========================================================
  if (!currentDeveloper) {
    return (
      <div className="max-w-md mx-auto my-12 p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          {/* Header */}
          <div className="p-7 text-center border-b border-slate-100 dark:border-slate-800/80">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
              <Code2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">Developer Console</h2>
            <p className="text-xs text-slate-500 mt-1">
              Create an account or sign in to generate REST API keys and webhooks for your website.
            </p>
          </div>

          {/* Form Tabs (Pill style) */}
          <div className="p-3 bg-[#F8FAF9] dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800">
            <div className="flex bg-slate-200/60 dark:bg-slate-800 p-1 rounded-full">
              <button
                onClick={() => {
                  setAuthMode('signin');
                  setAuthError(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-all ${
                  authMode === 'signin'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Sign In
              </button>
              <button
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError(null);
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-all ${
                  authMode === 'signup'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>

          {mfaPendingToken ? (
            <form onSubmit={handleDevMfaVerify} className="p-6 space-y-4">
              {authError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {authError}
                </div>
              )}

              <div className="p-3.5 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40 rounded-2xl text-xs text-purple-800 dark:text-purple-300">
                Two-factor authentication is enabled on this developer account. Enter your 6-digit authenticator or backup recovery code.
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
                  className="w-full px-4 py-2.5 text-sm text-center tracking-widest font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>Verify &amp; Enter Console</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMfaPendingToken(null);
                  setMfaLoginCode('');
                  setAuthError(null);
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
                  <span>Reset Developer Password</span>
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
                <form onSubmit={handleDevResetRequest} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Registered Developer Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="developer@yourcompany.com"
                      className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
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
                <form onSubmit={handleDevResetConfirm} className="space-y-4">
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
            <form onSubmit={handleDeveloperAuth} className="p-6 space-y-4">
              {authError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                  {authError}
                </div>
              )}

              {authMode === 'signup' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Your Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={authFullName}
                      onChange={(e) => setAuthFullName(e.target.value)}
                      placeholder="e.g. Kwame Mensah"
                      className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Mobile Phone (for Instant SMS Notification) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      placeholder="0244123456"
                      className="w-full px-4 py-2 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      A telco SMS will be sent confirming your developer activation and API access.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        App / Website Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={authAppName}
                        onChange={(e) => setAuthAppName(e.target.value)}
                        placeholder="e.g. Accra Shopper"
                        className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Integration Type
                      </label>
                      <select
                        value={authIntegrationType}
                        onChange={(e) => setAuthIntegrationType(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                      >
                        <option value="e_commerce">E-Commerce</option>
                        <option value="mobile_app">Mobile App</option>
                        <option value="pos_system">Physical POS</option>
                        <option value="saas_billing">SaaS Subscription</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Developer Work Email *
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="developer@yourcompany.com"
                  className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Password *
                  </label>
                  {authMode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(authEmail);
                        setShowForgotPassword(true);
                        setResetStep('request');
                        setResetMsg(null);
                      }}
                      className="text-[11px] font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-blue-600 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {authLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : authMode === 'signup' ? (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Create Account & Provision Keys</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>Sign In to Console</span>
                  </>
                )}
              </button>

              {authMode === 'signin' && (
                <div className="pt-2 text-center text-[11px] text-slate-500">
                  Need sandbox or production API credentials?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setAuthError(null);
                    }}
                    className="font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                  >
                    Create a developer account
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    );
  }

  // ========================================================
  // RENDER 2: AUTHENTICATED DEVELOPER DASHBOARD
  // ========================================================
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Vantage-style Header Bar */}
      <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full bg-emerald-700 dark:bg-emerald-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
            {currentDeveloper.appName?.charAt(0) || 'D'}
          </div>
          <div>
            <span className="text-xs text-slate-500 block leading-tight">Developer Console</span>
            <div className="flex items-center gap-2 mt-0.5">
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">{currentDeveloper.appName}</h1>
              <span className="text-[10px] font-mono uppercase bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/40 px-2 py-0.5 rounded-full font-bold">
                {currentDeveloper.integrationType.replace('_', ' ')}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Account: <strong className="text-slate-700 dark:text-slate-300 font-semibold">{currentDeveloper.fullName}</strong> · {currentDeveloper.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-3.5 py-1.5 rounded-full border border-slate-200/80 dark:border-slate-700 hidden sm:inline">
            Base: <strong className="text-blue-600 dark:text-cyan-400">{window.location.origin}/v1</strong>
          </span>

          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-full transition-colors border border-slate-200 dark:border-slate-700"
            title="Sign out of developer account"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Incoming Developer Activation SMS Alert */}
      {devRegistrationSms && (
        <div className="border border-emerald-200 dark:border-emerald-900/50 rounded-3xl overflow-hidden bg-white dark:bg-slate-900 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] animate-in fade-in duration-300">
          <div className="px-5 py-3 bg-emerald-50/80 dark:bg-emerald-950/40 border-b border-emerald-100 dark:border-emerald-900/40 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                <span>Ghana Telco GSM Network · Developer Activation SMS Dispatched</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-full font-bold">
                DELIVERED
              </span>
              <button
                onClick={() => setDevRegistrationSms(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white text-xs px-1"
                title="Dismiss"
              >
                ✕
              </button>
            </div>
          </div>
          <div className="p-5 space-y-2.5 font-sans">
            <div className="flex flex-wrap items-center justify-between text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2 gap-2">
              <div>
                Sender ID: <strong className="text-slate-800 dark:text-slate-200 font-mono">{devRegistrationSms.senderId}</strong>
              </div>
              <div>
                Delivered To: <strong className="text-slate-800 dark:text-slate-200 font-mono">{devRegistrationSms.recipientPhone}</strong> ({devRegistrationSms.recipientName})
              </div>
            </div>
            <div className="p-3.5 bg-[#F8FAF9] dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2.5">
              <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="leading-relaxed">{devRegistrationSms.message}</p>
                <div className="text-[10px] text-slate-400 text-right">
                  {new Date(devRegistrationSms.deliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · Delivered via GSM Telco Gateway
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Segmented Pill Tabs */}
      <div className="flex items-center gap-2 p-1 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-full max-w-fit shadow-xs overflow-x-auto scrollbar-none">
        {[
          { id: 'keys', label: 'My API Keys', icon: Key },
          { id: 'webhooks', label: 'Webhooks & HMAC', icon: Webhook },
          { id: 'playground', label: 'API Playground', icon: Terminal },
          { id: 'docs', label: 'SDK Examples', icon: FileCode },
          { id: 'security', label: 'Security & MFA', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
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

      {/* TAB 1: API KEYS */}
      {activeTab === 'keys' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">API Keys Management</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Authenticate backend requests to <code className="font-mono text-blue-600 font-semibold">/v1/checkout</code> using Bearer tokens.
              </p>
            </div>
            <button
              onClick={() => {
                setShowKeyModal(true);
                setRevealedSecret(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Generate New API Key</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF9] dark:bg-slate-800/60 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="px-6 py-4">Key Name</th>
                  <th className="px-6 py-4">Masked Token</th>
                  <th className="px-6 py-4">Environment</th>
                  <th className="px-6 py-4">Scopes & Permissions</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Created</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {apiKeys.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-slate-400">
                      No API keys yet. Click &quot;Generate New API Key&quot; to provision your first key.
                    </td>
                  </tr>
                ) : (
                  apiKeys.map((key) => (
                    <tr key={key.id} className="hover:bg-[#F8FAF9]/50 dark:hover:bg-slate-800/40">
                      <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">{key.name}</td>
                      <td className="px-6 py-4 font-mono text-slate-700 dark:text-slate-300">
                        {key.maskedKey}
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full font-bold ${
                            key.environment === 'live'
                              ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {key.environment}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap gap-1 max-w-[200px]">
                          {(key.scopes || ['payments:write', 'payments:read']).map((scope) => (
                            <span
                              key={scope}
                              className="text-[9px] font-mono px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-cyan-300 font-bold border border-blue-100 dark:border-blue-900/40"
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {key.status === 'active' ? (
                          <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Active</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-400">Revoked</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-slate-500">{new Date(key.createdAt).toLocaleDateString()}</td>
                      <td className="px-6 py-4 text-right">
                        {key.status === 'active' && (
                          confirmRevokeId === key.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => handleRevokeKey(key.id)}
                                className="px-2.5 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-full"
                              >
                                Confirm
                              </button>
                              <button
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmRevokeId(key.id)}
                              className="text-xs text-red-600 hover:text-red-700 font-semibold"
                            >
                              Revoke
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: WEBHOOKS */}
      {activeTab === 'webhooks' && (
        <div className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">Register Webhook Endpoint</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Receive real-time notifications for payment states like <code className="font-mono text-emerald-600">transaction.successful</code> and <code className="font-mono text-red-600">transaction.failed</code>. All webhooks are signed using HMAC-SHA256 with header <code className="font-mono text-blue-600">x-easytranz-signature</code>.
            </p>

            {webhookError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                {webhookError}
              </div>
            )}

            {createdWebhookSecret && (
              <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
                <div className="font-bold">Webhook Signing Secret (Displayed Once):</div>
                <code className="block font-mono font-bold break-all text-blue-700 dark:text-cyan-300">{createdWebhookSecret}</code>
              </div>
            )}

            <form onSubmit={handleCreateWebhook} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                required
                value={newWebhookUrl}
                onChange={(e) => setNewWebhookUrl(e.target.value)}
                placeholder="https://merchant.example.com/api/webhooks/easytranz"
                className="flex-1 px-4 py-2.5 text-xs font-mono bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={isSubmittingWebhook}
                className="px-6 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors disabled:opacity-50 shadow-sm"
              >
                Add Endpoint
              </button>
            </form>
          </div>

          {/* Webhooks List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl overflow-hidden shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)]">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Active Webhook Endpoints</h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {webhooks.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No webhook endpoints configured yet.
                </div>
              ) : (
                webhooks.map((wh) => (
                  <div key={wh.id} className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="font-mono text-xs font-bold text-slate-900 dark:text-white">{wh.url}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Signing Secret: <code className="text-blue-600 dark:text-cyan-400 font-bold">{wh.secret}</code>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-slate-400 pt-1">
                        <span>Events: {wh.events.join(', ')}</span>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-100 dark:border-emerald-800/40 self-start sm:self-center">
                      Active
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Webhook Security & Verification Guide */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                HMAC-SHA256 Signature Verification & Replay Protection
              </h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed font-sans">
              Every webhook request includes an <code className="text-blue-600 font-mono font-bold">x-easytranz-signature</code> header containing a timestamp and HMAC-SHA256 hash. Compute <code className="text-slate-800 dark:text-slate-200 font-mono font-bold">HMAC_SHA256(secret, timestamp + &apos;.&apos; + raw_body)</code> and compare using a constant-time check (<code className="text-slate-800 dark:text-slate-200 font-mono">crypto.timingSafeEqual</code>). Reject requests with timestamps older than 5 minutes.
            </p>
            <div className="p-3 bg-[#F8FAF9] dark:bg-slate-800/80 rounded-2xl border border-slate-100 dark:border-slate-700 font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto">
              <code>{`// Node.js Express verification example
const computed = crypto.createHmac('sha256', endpointSecret).update(timestamp + '.' + rawBody).digest('hex');
const isValid = crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(signature));`}</code>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PLAYGROUND */}
      {activeTab === 'playground' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-600" />
              <span>Interactive Request Builder: POST /v1/checkout</span>
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Test creating an authoritative checkout session via the EasyTranz v1 REST API.
            </p>

            <div className="space-y-3 font-mono text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Bearer Secret Key (from My API Keys):</label>
                <input
                  type="password"
                  value={playgroundApiKey}
                  onChange={(e) => setPlaygroundApiKey(e.target.value)}
                  placeholder="etz_test_... or etz_live_..."
                  className="w-full px-4 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>

              <div>
                <label className="block text-slate-500 mb-1">Amount (Pesewas): 2500 = GH₵25.00</label>
                <input
                  type="number"
                  value={playgroundAmount}
                  onChange={(e) => setPlaygroundAmount(e.target.value)}
                  className="w-full px-4 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>

              <div>
                <label className="block text-slate-500 mb-1">Customer Email:</label>
                <input
                  type="email"
                  value={playgroundEmail}
                  onChange={(e) => setPlaygroundEmail(e.target.value)}
                  className="w-full px-4 py-2 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                />
              </div>
            </div>

            <button
              onClick={handleRunPlayground}
              disabled={isRunningPlayground}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors shadow-sm disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isRunningPlayground ? 'Executing...' : 'Send Live Request'}</span>
            </button>
          </div>

          <div className="bg-slate-950 text-white rounded-3xl p-6 border border-slate-800 font-mono text-xs space-y-2 shadow-xl">
            <div className="text-slate-400 text-[11px] pb-2 border-b border-slate-800 flex items-center justify-between">
              <span>API Response Payload:</span>
              <span className="text-[10px] text-emerald-400">JSON</span>
            </div>
            {playgroundResponse ? (
              <pre className="text-emerald-400 overflow-x-auto whitespace-pre-wrap">{playgroundResponse}</pre>
            ) : (
              <div className="text-slate-500 py-12 text-center font-sans text-xs">
                Click &quot;Send Live Request&quot; to test the v1 endpoint with your active key.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DOCS & SDK EXAMPLES */}
      {activeTab === 'docs' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 p-1 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-full max-w-fit shadow-xs">
            {(['curl', 'node', 'python', 'php'] as const).map((lang) => (
              <button
                key={lang}
                onClick={() => setCodeLang(lang)}
                className={`px-3 py-1 text-xs font-mono rounded-full uppercase font-bold transition-all ${
                  codeLang === lang
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>

          <div className="bg-slate-950 text-slate-200 rounded-3xl p-6 font-mono text-xs overflow-x-auto border border-slate-800 shadow-xl">
            {codeLang === 'curl' && (
              <pre>{`curl -X POST https://api.easytranz.com/v1/checkout \\
  -H "Authorization: Bearer etz_test_your_secret_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 25000,
    "currency": "GHS",
    "customer": {
      "email": "customer@example.gh",
      "phone": "0244123456"
    },
    "callback_url": "https://merchant.example.gh/checkout/callback"
  }'`}</pre>
            )}

            {codeLang === 'node' && (
              <pre>{`const response = await fetch('https://api.easytranz.com/v1/checkout', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.EASYTRANZ_SECRET_KEY,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    amount: 25000, // 250.00 GHS in pesewas
    currency: 'GHS',
    customer: {
      email: 'customer@example.gh',
      phone: '0244123456'
    }
  })
});
const data = await response.json();
console.log('Checkout URL:', data.data.checkout_url);`}</pre>
            )}

            {codeLang === 'python' && (
              <pre>{`import requests

url = "https://api.easytranz.com/v1/checkout"
headers = {
    "Authorization": "Bearer etz_test_your_secret_key",
    "Content-Type": "application/json"
}
payload = {
    "amount": 25000,
    "currency": "GHS",
    "customer": {
        "email": "customer@example.gh"
    }
}

response = requests.post(url, json=payload, headers=headers)
print(response.json())`}</pre>
            )}

            {codeLang === 'php' && (
              <pre>{`$ch = curl_init('https://api.easytranz.com/v1/checkout');
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    'Authorization: Bearer etz_test_your_secret_key',
    'Content-Type: application/json'
]);
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode([
    'amount' => 25000,
    'currency' => 'GHS',
    'customer' => ['email' => 'customer@example.gh']
]));
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
$response = curl_exec($ch);
curl_close($ch);`}</pre>
            )}
              </div>
        </div>
      )}

      {/* TAB 5: SECURITY, MFA & ACTIVE SESSIONS */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Lock className="w-5 h-5 text-purple-600" />
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Developer Two-Factor Authentication</h2>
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
                  Protect live API secret keys and webhook configurations with RFC 6238 authenticator codes.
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

            {mfaEnrollData && (
              <div className="p-6 bg-[#F8FAF9] dark:bg-slate-800/60 rounded-3xl border border-slate-100 dark:border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Scan Authenticator QR Code</h3>
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  {mfaQrDataUrl && (
                    <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-xs">
                      <img src={mfaQrDataUrl} alt="Developer MFA QR Code" className="w-40 h-40" />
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
                        Enter 6-digit code from your authenticator app:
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
                          Verify &amp; Activate
                        </button>
                      </div>
                    </form>
                  </div>
                </div>

                {mfaEnrollData.backupCodes && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Emergency Backup Recovery Codes (Single-Use):
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                      {mfaEnrollData.backupCodes.map((code: string, i: number) => (
                        <div key={i} className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-center">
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

          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Active Developer Sessions</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review and revoke workstations currently authenticated to this developer account.
                </p>
              </div>
              {activeSessions.length > 1 && (
                <button
                  onClick={handleRevokeAllSessions}
                  className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 rounded-full transition-colors"
                >
                  Logout All Devices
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
                <div className="p-6 text-center text-xs text-slate-400">Current active developer session recognized.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE KEY MODAL */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {revealedSecret ? 'Secret API Key Generated' : 'Generate New API Key'}
            </h3>

            {revealedSecret ? (
              <div className="space-y-3">
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/40 rounded-2xl text-xs text-amber-800 dark:text-amber-300">
                  Save this key now. For security, EasyTranz stores only an HMAC-SHA256 cryptographic digest and will never display this raw key again.
                </div>
                <div className="flex items-center gap-2 p-3.5 bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-xs break-all">
                  <span className="flex-1 text-blue-600 dark:text-cyan-400 font-bold">{revealedSecret}</span>
                  <button
                    onClick={() => copyToClipboard(revealedSecret)}
                    className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                  >
                    {copiedKey ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  onClick={() => setShowKeyModal(false)}
                  className="w-full py-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-colors"
                >
                  I Have Saved My Secret Key
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreateKey} className="space-y-3">
                {createKeyError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                    {createKeyError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Key Description Name</label>
                  <input
                    type="text"
                    required
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="e.g. Mobile App Backend"
                    className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Environment</label>
                  <select
                    value={newKeyEnv}
                    onChange={(e) => setNewKeyEnv(e.target.value as any)}
                    className="w-full px-4 py-2 text-xs bg-[#F8FAF9] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl"
                  >
                    <option value="test">Test Mode (Simulation & Sandbox)</option>
                    <option value="live">Live Mode (Requires Verified Linked Merchant)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Permission Scopes (Least Privilege)
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { id: 'payments:write', label: 'payments:write' },
                      { id: 'payments:read', label: 'payments:read' },
                      { id: 'refunds:write', label: 'refunds:write' },
                      { id: 'settlements:read', label: 'settlements:read' },
                    ].map((s) => (
                      <label key={s.id} className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newKeyScopes.includes(s.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setNewKeyScopes([...newKeyScopes, s.id]);
                            } else {
                              setNewKeyScopes(newKeyScopes.filter((x) => x !== s.id));
                            }
                          }}
                          className="rounded text-blue-600 focus:ring-blue-500"
                        />
                        <span className="font-mono">{s.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowKeyModal(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full shadow-sm"
                  >
                    Create Key
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
