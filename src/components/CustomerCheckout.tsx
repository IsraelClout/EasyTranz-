import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Smartphone,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Download,
  Share2,
  RefreshCw,
  Lock,
  Building2,
  Loader2,
  XCircle,
  Receipt,
  Sparkles,
  ExternalLink,
  Flame,
  Radio,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Transaction, PaymentChannel, EnvironmentMode } from '../types/index.ts';
import { Skeleton } from './common/SkeletonLoader.tsx';

interface Props {
  businessId?: string;
  environment?: EnvironmentMode;
  onToggleEnvironment?: () => void;
  onNavigateHome?: () => void;
}

export const CustomerCheckout: React.FC<Props> = ({
  businessId = 'ETZ-GH-8F29K7X4',
  environment: propEnvironment,
  onToggleEnvironment,
  onNavigateHome,
}) => {
  const [business, setBusiness] = useState<any>(null);
  const [loadingBusiness, setLoadingBusiness] = useState(true);

  // Environment state (can be controlled by prop or toggled locally)
  const [localEnvironment, setLocalEnvironment] = useState<EnvironmentMode>(propEnvironment || 'test');
  const currentEnv = propEnvironment || localEnvironment;

  // Form states
  const [amountInput, setAmountInput] = useState<string>('50');
  const [selectedChannel, setSelectedChannel] = useState<PaymentChannel>('mtn_momo');
  const [customerPhone, setCustomerPhone] = useState('0244123456');
  const [customerName, setCustomerName] = useState('Kojo Antwi');
  const [customerEmail, setCustomerEmail] = useState('kojo@example.com');

  // Checkout flow state
  const [isInitializing, setIsInitializing] = useState(false);
  const [activeTransaction, setActiveTransaction] = useState<Transaction | null>(null);
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  const [showUssdModal, setShowUssdModal] = useState(false);
  const [ussdPin, setUssdPin] = useState('');
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live polling timer ref
  const pollingRef = useRef<NodeJS.Timeout | null>(null);

  // Sync prop changes
  useEffect(() => {
    if (propEnvironment) {
      setLocalEnvironment(propEnvironment);
    }
  }, [propEnvironment]);

  // Load business info
  useEffect(() => {
    fetchBusiness();
  }, [businessId]);

  // Polling for live transaction completion
  useEffect(() => {
    if (activeTransaction && activeTransaction.environment === 'live' && activeTransaction.status === 'PENDING') {
      pollingRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/checkout/verify/${activeTransaction.reference}`, {
            method: 'POST',
          });
          const data = await res.json();
          if (data.transaction && data.transaction.status === 'SUCCESSFUL') {
            setActiveTransaction(data.transaction);
            if (pollingRef.current) clearInterval(pollingRef.current);
            confetti({
              particleCount: 80,
              spread: 70,
              origin: { y: 0.6 },
              colors: ['#059669', '#10B981', '#34D399'],
            });
          }
        } catch (e) {
          console.error('Polling error:', e);
        }
      }, 3500);

      return () => {
        if (pollingRef.current) clearInterval(pollingRef.current);
      };
    }
  }, [activeTransaction]);

  const fetchBusiness = async () => {
    setLoadingBusiness(true);
    try {
      const res = await fetch(`/api/checkout/info/${encodeURIComponent(businessId)}`);
      if (!res.ok) throw new Error('Merchant storefront could not be loaded');
      const data = await res.json();
      setBusiness(data);
    } catch (e: any) {
      console.error(e);
      setBusiness(null);
      setErrorMsg(e?.message || 'Merchant not found.');
    } finally {
      setLoadingBusiness(false);
    }
  };

  const toggleMode = () => {
    if (onToggleEnvironment) {
      onToggleEnvironment();
    } else {
      setLocalEnvironment((prev) => (prev === 'test' ? 'live' : 'test'));
    }
    setErrorMsg(null);
  };

  const handleStartPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const ghs = parseFloat(amountInput);
    if (isNaN(ghs) || ghs <= 0) {
      setErrorMsg('Please enter a valid amount greater than 0.');
      return;
    }

    const pesewas = Math.round(ghs * 100);
    setIsInitializing(true);
    setErrorMsg(null);
    setAuthorizationUrl(null);

    try {
      const res = await fetch('/api/checkout/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessId,
          amount: pesewas,
          currency: 'GHS',
          channel: selectedChannel,
          customerName,
          customerEmail,
          customerPhone,
          environment: currentEnv,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to initialize payment.');
      }

      setActiveTransaction(data.transaction);

      if (currentEnv === 'live') {
        if (
          typeof data.authorization_url === 'string' &&
          (data.authorization_url.startsWith('https://') ||
            (data.authorization_url.startsWith('/') && !data.authorization_url.startsWith('//')))
        ) {
          setAuthorizationUrl(data.authorization_url);
        } else if (data.authorization_url) {
          setErrorMsg('Blocked unsafe redirect URL returned by provider.');
        }
      } else {
        // Test mode opens interactive USSD prompt modal
        setShowUssdModal(true);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Payment initialization failed.');
    } finally {
      setIsInitializing(false);
    }
  };

  const handleAuthorizeUssd = async (simulateFail: boolean = false) => {
    if (!activeTransaction) return;
    setIsAuthorizing(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/checkout/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: activeTransaction.reference,
          pinOrOtp: ussdPin || '1234',
          simulateFailure: simulateFail,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Payment failed');

      setActiveTransaction(data.transaction);
      setShowUssdModal(false);

      if (data.transaction.status === 'SUCCESSFUL') {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#059669', '#10B981', '#34D399'],
        });
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsAuthorizing(false);
    }
  };

  const resetCheckout = () => {
    if (pollingRef.current) clearInterval(pollingRef.current);
    setActiveTransaction(null);
    setAuthorizationUrl(null);
    setShowUssdModal(false);
    setUssdPin('');
    setErrorMsg(null);
  };

  if (loadingBusiness) {
    return (
      <div className="max-w-md mx-auto my-6 p-4 sm:p-0 space-y-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 space-y-6 shadow-sm">
          <div className="flex items-center gap-3">
            <Skeleton variant="circular" className="w-12 h-12" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-14 w-full rounded-2xl" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-12 rounded-2xl" />
              <Skeleton className="h-12 rounded-2xl" />
            </div>
          </div>
          <Skeleton className="h-12 w-full rounded-full" />
        </div>
      </div>
    );
  }

  const isLiveMode = currentEnv === 'live';

  return (
    <div className="max-w-md mx-auto my-6 p-4 sm:p-0">
      {/* Top Header & Environment Mode Switcher */}
      <div className="mb-4 flex items-center justify-between text-xs px-1">
        <button
          onClick={onNavigateHome}
          className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>EasyTranz Gateway</span>
        </button>

        {/* Mode Toggle Button */}
        <button
          onClick={toggleMode}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all shadow-sm ${
            isLiveMode
              ? 'bg-emerald-600 text-white hover:bg-emerald-700 ring-2 ring-emerald-500/20'
              : 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300 hover:bg-amber-200'
          }`}
          title="Click to toggle between Sandbox Test and Live Real-Money mode"
        >
          <span className={`w-2 h-2 rounded-full ${isLiveMode ? 'bg-white animate-pulse' : 'bg-amber-500'}`} />
          <span>{isLiveMode ? 'LIVE (Real-Money)' : 'TEST (Sandbox)'}</span>
        </button>
      </div>

      {/* Main Checkout Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
        {/* Vantage-style Header */}
        <div className="p-6 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-emerald-700 dark:bg-emerald-600 text-white flex items-center justify-center font-bold text-base shadow-sm">
                {business?.companyName?.charAt(0) || 'E'}
              </div>
              <div>
                <span className="text-xs text-slate-500 block leading-tight">Paying merchant</span>
                <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                  {business?.companyName}
                </h2>
              </div>
            </div>

            {business?.verificationStatus === 'verified' && business?.isLiveEnabled ? (
              <div className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-100 dark:border-emerald-800/40">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verified Live Merchant</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300 font-semibold bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-full border border-amber-200/60 dark:border-amber-800/40">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Sandbox Only</span>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-100 dark:border-slate-800/60">
            <span>Receiver: <strong className="text-slate-700 dark:text-slate-300 font-medium">{business?.receiverName}</strong></span>
            <span className="flex items-center gap-1 text-[11px] text-slate-400 font-mono">
              <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              256-Bit SSL
            </span>
          </div>
        </div>

        {/* Live / Test Mode Notice */}
        <div
          className={`px-6 py-2.5 text-[11px] font-medium flex items-center justify-between border-b ${
            isLiveMode
              ? 'bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 border-emerald-100 dark:border-emerald-900/30'
              : 'bg-amber-50/70 text-amber-900 dark:bg-amber-950/30 dark:text-amber-300 border-amber-100 dark:border-amber-900/30'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isLiveMode
                ? 'Production Mode: Connected to Bank & Telco Clearing Interconnect'
                : 'Sandbox Mode: Safe simulation without charging real mobile money'}
            </span>
          </span>
          <button
            onClick={toggleMode}
            className="text-[10px] underline font-bold hover:opacity-80 shrink-0 ml-2"
          >
            Switch to {isLiveMode ? 'Test' : 'Live'}
          </button>
        </div>

        {/* Active Payment Form or Result Receipt */}
        {!activeTransaction || activeTransaction.status === 'CREATED' || activeTransaction.status === 'PENDING' ? (
          <form onSubmit={handleStartPayment} className="p-6 space-y-6">
            {isLiveMode && business && (business.verificationStatus !== 'verified' || !business.isLiveEnabled) && (
              <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-2xl text-xs text-amber-900 dark:text-amber-200 space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Live Processing Disabled for This Merchant</span>
                </div>
                <p className="text-[11px]">
                  This merchant has not completed KYC verification and Live Mode activation. Switch to Test Sandbox Mode to run test payments.
                </p>
                <button
                  type="button"
                  onClick={toggleMode}
                  className="w-full py-1.5 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 transition-colors"
                >
                  Switch to Test Sandbox Mode
                </button>
              </div>
            )}
            {errorMsg && (
              <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">{errorMsg}</p>
                    {isLiveMode && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                        Tip: You can switch to Test Mode to test the full checkout and USSD prompt flow with sandbox simulation.
                      </p>
                    )}
                  </div>
                </div>
                {isLiveMode && (
                  <button
                    type="button"
                    onClick={toggleMode}
                    className="w-full py-1.5 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 transition-colors"
                  >
                    Switch to Test Sandbox Mode
                  </button>
                )}
              </div>
            )}

            {/* Total Balance / Amount Hero Box */}
            <div className="bg-[#F8FAF9] dark:bg-slate-800/40 rounded-2xl p-5 border border-slate-100 dark:border-slate-800/60 text-center">
              <span className="text-xs text-slate-500 font-medium uppercase tracking-wider block mb-1">
                Enter Amount (GHS)
              </span>
              <div className="flex items-center justify-center gap-1.5 my-1">
                <span className="text-2xl font-bold text-slate-400">GH₵</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.50"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-48 text-center text-4xl font-extrabold font-mono text-slate-900 dark:text-white bg-transparent focus:outline-none border-b-2 border-slate-200 dark:border-slate-700 focus:border-emerald-600 transition-colors"
                />
              </div>

              {/* Quick Preset Pills */}
              <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
                {['10', '25', '50', '100', '250'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(preset)}
                    className={`px-3 py-1 text-xs font-mono font-semibold rounded-full border transition-all ${
                      amountInput === preset
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    GH₵{preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Channel Selection */}
            <div>
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2.5">
                Select Payment Channel
              </span>
              <div className="grid grid-cols-2 gap-3">
                {/* MTN MoMo */}
                <button
                  type="button"
                  onClick={() => setSelectedChannel('mtn_momo')}
                  className={`p-3.5 text-left rounded-2xl border transition-all flex items-center gap-3 ${
                    selectedChannel === 'mtn_momo'
                      ? 'border-yellow-500 bg-yellow-50/50 dark:bg-yellow-950/20 shadow-sm ring-1 ring-yellow-500'
                      : 'border-slate-100 dark:border-slate-800 bg-[#FBFDFD] dark:bg-slate-800/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-yellow-400 text-slate-950 font-black flex items-center justify-center text-xs shrink-0 shadow-sm">
                    MTN
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">MTN MoMo</div>
                    <div className="text-[10px] text-slate-500 truncate">Instant Prompt</div>
                  </div>
                </button>

                {/* Telecel Cash */}
                <button
                  type="button"
                  onClick={() => setSelectedChannel('telecel_cash')}
                  className={`p-3.5 text-left rounded-2xl border transition-all flex items-center gap-3 ${
                    selectedChannel === 'telecel_cash'
                      ? 'border-red-500 bg-red-50/50 dark:bg-red-950/20 shadow-sm ring-1 ring-red-500'
                      : 'border-slate-100 dark:border-slate-800 bg-[#FBFDFD] dark:bg-slate-800/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-red-600 text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                    TC
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">Telecel Cash</div>
                    <div className="text-[10px] text-slate-500 truncate">Voucher / USSD</div>
                  </div>
                </button>

                {/* AT Money */}
                <button
                  type="button"
                  onClick={() => setSelectedChannel('at_money')}
                  className={`p-3.5 text-left rounded-2xl border transition-all flex items-center gap-3 ${
                    selectedChannel === 'at_money'
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 shadow-sm ring-1 ring-blue-500'
                      : 'border-slate-100 dark:border-slate-800 bg-[#FBFDFD] dark:bg-slate-800/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-sm">
                    AT
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">AT Money</div>
                    <div className="text-[10px] text-slate-500 truncate">AirtelTigo</div>
                  </div>
                </button>

                {/* Bank Card */}
                <button
                  type="button"
                  onClick={() => setSelectedChannel('card')}
                  className={`p-3.5 text-left rounded-2xl border transition-all flex items-center gap-3 ${
                    selectedChannel === 'card'
                      ? 'border-slate-900 dark:border-white bg-slate-100 dark:bg-slate-800 shadow-sm ring-1 ring-slate-900 dark:ring-white'
                      : 'border-slate-100 dark:border-slate-800 bg-[#FBFDFD] dark:bg-slate-800/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">Bank Card</div>
                    <div className="text-[10px] text-slate-500 truncate">Visa / Master</div>
                  </div>
                </button>
              </div>
            </div>

            {/* Payer Details */}
            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {selectedChannel === 'card' ? 'Phone Number (for SMS confirmation)' : 'Mobile Money Number *'}
                </label>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="0244123456"
                  className="w-full px-4 py-2.5 text-sm font-mono bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Your Full Name
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Kojo Antwi"
                  className="w-full px-4 py-2.5 text-sm bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Submit Action */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isInitializing}
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-full transition-all shadow-sm hover:shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isInitializing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting to Network...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {isLiveMode ? 'Pay' : 'Authorize Test'} GH₵{amountInput || '0.00'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            {/* Live Mode Provider Redirect Box (if initialized) */}
            {isLiveMode && activeTransaction && authorizationUrl && (
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40 space-y-3 animate-fadeIn">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  <span>Real-Money Checkout Ready</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Transaction ref <code className="font-mono font-bold">{activeTransaction.reference}</code> is initialized. Complete the real payment on Paystack:
                </p>
                <a
                  href={authorizationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <span>Open Paystack Checkout</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <div className="flex items-center justify-center gap-2 text-[10px] text-slate-400">
                  <RefreshCw className="w-3 h-3 animate-spin text-emerald-600" />
                  <span>Awaiting authoritative provider confirmation...</span>
                </div>
              </div>
            )}

            <div className="text-center text-[11px] text-slate-400">
              Protected by EasyTranz Instant Payment Infrastructure · 0% fee for buyers
            </div>
          </form>
        ) : (
          /* Payment Result Receipt View */
          <div className="p-7 space-y-6">
            {activeTransaction.status === 'SUCCESSFUL' ? (
              <div className="text-center space-y-3">
                <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 mb-2">
                    <ShieldCheck className="w-3 h-3" />
                    <span>
                      {activeTransaction.environment === 'live' ? 'LIVE PAYMENT VERIFIED' : 'SANDBOX TEST PASSED'}
                    </span>
                  </div>
                  <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">Payment Successful</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Funds transferred to <span className="font-semibold text-slate-800 dark:text-slate-200">{activeTransaction.companyName}</span>
                  </p>
                </div>
              </div>
            ) : (
              <div className="text-center space-y-3">
                <div className="w-16 h-16 bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                  <XCircle className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">Payment Failed</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {activeTransaction.errorMessage || 'Transaction could not be authorized by provider.'}
                  </p>
                </div>
              </div>
            )}

            {/* Triplet-style receipt breakdown */}
            <div className="bg-[#F8FAF9] dark:bg-slate-800/50 rounded-2xl p-4 border border-slate-100 dark:border-slate-800/80 space-y-3 font-mono text-xs">
              <div className="flex justify-between items-center text-slate-500">
                <span>Amount Paid</span>
                <span className="font-extrabold text-base text-slate-900 dark:text-white font-mono">
                  GH₵{(activeTransaction.amount / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>Reference</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold truncate max-w-[200px]">
                  {activeTransaction.reference}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>Environment</span>
                <span className="font-semibold uppercase text-slate-800 dark:text-slate-200">
                  {activeTransaction.environment}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>Network</span>
                <span className="uppercase font-semibold text-slate-800 dark:text-slate-200">
                  {activeTransaction.channel.replace('_', ' ')}
                </span>
              </div>
              {activeTransaction.providerReference && (
                <div className="flex justify-between items-center text-slate-500">
                  <span>Provider Ref</span>
                  <span className="truncate max-w-[180px] font-mono text-[11px] text-slate-600 dark:text-slate-400">
                    {activeTransaction.providerReference}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center text-slate-500">
                <span>Timestamp</span>
                <span>{new Date(activeTransaction.updatedAt).toLocaleTimeString()}</span>
              </div>
            </div>

            {/* Action buttons */}
            <div className="space-y-2.5 pt-1">
              <button
                onClick={() => window.print()}
                className="w-full py-3 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-full border border-slate-200 dark:border-slate-700 transition-colors flex items-center justify-center gap-2"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save / Print Digital Receipt</span>
              </button>

              <button
                onClick={resetCheckout}
                className="w-full py-3.5 px-4 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 rounded-full transition-colors"
              >
                Make Another Payment
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Ghana USSD Prompt Simulation Modal (Test Mode Only) */}
      {showUssdModal && activeTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-3xl border border-slate-100 dark:border-slate-800 shadow-2xl p-6 overflow-hidden">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-yellow-100 dark:bg-yellow-950/60 flex items-center justify-center text-yellow-700 dark:text-yellow-400">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white block">
                    MoMo USSD Prompt
                  </span>
                  <span className="text-[10px] text-slate-400">Ghana Telco Sandbox Simulator</span>
                </div>
              </div>
            </div>

            {/* Handset USSD Prompt Screen */}
            <div className="my-5 p-4 bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-2xl font-mono text-xs leading-relaxed space-y-3">
              <div className="font-bold text-slate-900 dark:text-white">
                Authorize EasyTranz Payment
              </div>
              <p className="text-slate-600 dark:text-slate-300 text-[11px]">
                Approve payment of <strong className="text-slate-900 dark:text-white">GH₵{(activeTransaction.amount / 100).toFixed(2)}</strong> to <span className="font-semibold">{activeTransaction.companyName}</span>?
              </p>
              <div className="text-[10px] text-slate-400">
                Ref: {activeTransaction.reference} · Fee: GH₵0.00
              </div>

              <div className="pt-2">
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Enter 4-Digit Mobile Money PIN:
                </label>
                <input
                  type="password"
                  maxLength={4}
                  value={ussdPin}
                  onChange={(e) => setUssdPin(e.target.value)}
                  placeholder="••••"
                  className="w-full text-center tracking-[0.6em] text-xl font-bold py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 text-emerald-600 font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isAuthorizing}
                onClick={() => handleAuthorizeUssd(false)}
                className="w-full py-3 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-50 shadow-sm"
              >
                {isAuthorizing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying with Network...</span>
                  </>
                ) : (
                  <span>Approve & Complete Payment</span>
                )}
              </button>

              <button
                type="button"
                disabled={isAuthorizing}
                onClick={() => handleAuthorizeUssd(true)}
                className="w-full py-2.5 text-xs font-semibold text-slate-500 hover:text-red-500 transition-colors"
              >
                Simulate Reject / Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
