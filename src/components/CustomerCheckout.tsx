import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Transaction, PaymentChannel } from '../types/index.ts';
import { Skeleton } from './common/SkeletonLoader.tsx';

interface Props {
  businessId?: string;
  onNavigateHome?: () => void;
}

export const CustomerCheckout: React.FC<Props> = ({ businessId = 'ETZ-GH-8F29K7X4', onNavigateHome }) => {
  const [business, setBusiness] = useState<any>(null);
  const [loadingBusiness, setLoadingBusiness] = useState(true);

  // Form states
  const [amountInput, setAmountInput] = useState<string>('50');
  const [selectedChannel, setSelectedChannel] = useState<PaymentChannel>('mtn_momo');
  const [customerPhone, setCustomerPhone] = useState('0244123456');
  const [customerName, setCustomerName] = useState('Kojo Antwi');
  const [customerEmail, setCustomerEmail] = useState('kojo@example.com');

  // Checkout flow state
  const [isInitializing, setIsInitializing] = useState(false);
  const [activeTransaction, setActiveTransaction] = useState<Transaction | null>(null);
  const [showUssdModal, setShowUssdModal] = useState(false);
  const [ussdPin, setUssdPin] = useState('');
  const [isAuthorizing, setIsAuthorizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Load business info
  useEffect(() => {
    fetchBusiness();
  }, [businessId]);

  const fetchBusiness = async () => {
    setLoadingBusiness(true);
    try {
      const res = await fetch(`/api/checkout/info/${businessId}`);
      if (!res.ok) throw new Error('Merchant not found');
      const data = await res.json();
      setBusiness(data);
    } catch (e: any) {
      console.error(e);
      // Fallback display
      setBusiness({
        businessId,
        companyName: 'Accra Fresh Mart Ltd',
        receiverName: 'Kwame Asante / Accra Fresh Mart',
        category: 'supermarket',
        network: 'MTN',
        verificationStatus: 'verified',
        isLiveEnabled: true,
      });
    } finally {
      setLoadingBusiness(false);
    }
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
          environment: 'test',
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to initialize payment.');

      setActiveTransaction(data.transaction);
      setShowUssdModal(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Initialization failed.');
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
      if (!res.ok) throw new Error(data.error || 'Payment failed');

      setActiveTransaction(data.transaction);
      setShowUssdModal(false);

      if (data.transaction.status === 'SUCCESSFUL') {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#2563EB', '#059669', '#10B981'],
        });
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsAuthorizing(false);
    }
  };

  const resetCheckout = () => {
    setActiveTransaction(null);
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

  return (
    <div className="max-w-md mx-auto my-6 p-4 sm:p-0">
      {/* Return button */}
      <div className="mb-4 flex items-center justify-between text-xs px-1">
        <button
          onClick={onNavigateHome}
          className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>EasyTranz Gateway</span>
        </button>
        <span className="text-[11px] text-slate-400 font-mono">
          Terminal · {business?.businessId}
        </span>
      </div>

      {/* Main Card with high-radius corners & minimal shadow */}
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

            <div className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-full border border-emerald-100 dark:border-emerald-800/40">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified</span>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-100 dark:border-slate-800/60">
            <span>Receiver: <strong className="text-slate-700 dark:text-slate-300 font-medium">{business?.receiverName}</strong></span>
            <span className="flex items-center gap-1 text-[11px] text-slate-400 font-mono">
              <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              256-Bit SSL
            </span>
          </div>
        </div>

        {/* Active Payment Form or Result Receipt */}
        {!activeTransaction || activeTransaction.status === 'CREATED' || activeTransaction.status === 'PENDING' ? (
          <form onSubmit={handleStartPayment} className="p-6 space-y-6">
            {errorMsg && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-2xl text-xs text-red-700 dark:text-red-400">
                {errorMsg}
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
                  className="w-48 text-center text-4xl font-extrabold font-mono text-slate-900 dark:text-white bg-transparent focus:outline-none border-b-2 border-slate-200 dark:border-slate-700 focus:border-blue-600 transition-colors"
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

            {/* Payment Channel Selection with Squircles */}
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
                  <div className="w-10 h-10 rounded-2xl bg-yellow-100 dark:bg-yellow-950/60 text-yellow-700 dark:text-yellow-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">MTN MoMo</div>
                    <div className="text-[10px] text-slate-500 truncate">USSD Push</div>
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
                  <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">Telecel Cash</div>
                    <div className="text-[10px] text-slate-500 truncate">Vodafone OTP</div>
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
                  <div className="w-10 h-10 rounded-2xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">AT Money</div>
                    <div className="text-[10px] text-slate-500 truncate">AirtelTigo Prompt</div>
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
                  className="w-full px-4 py-2.5 text-sm font-mono bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                  className="w-full px-4 py-2.5 text-sm bg-[#F8FAF9] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {/* Submit Action */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isInitializing}
                className="w-full py-3.5 px-6 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-all shadow-sm hover:shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isInitializing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting to Network...</span>
                  </>
                ) : (
                  <>
                    <span>Authorize GH₵{amountInput || '0.00'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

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
                <span className="text-blue-600 dark:text-cyan-400 font-semibold">
                  {activeTransaction.reference}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500">
                <span>Network</span>
                <span className="uppercase font-semibold text-slate-800 dark:text-slate-200">
                  {activeTransaction.channel.replace('_', ' ')}
                </span>
              </div>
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

      {/* Interactive Ghana USSD Prompt Simulation Modal */}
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
                  <span className="text-[10px] text-slate-400">Ghana Telco Simulator</span>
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
