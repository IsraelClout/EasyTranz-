import React, { useState } from 'react';
import { X, CheckCircle2, ShieldCheck, Building2, Smartphone, ArrowRight, Loader2, MessageSquare, Copy, Check, QrCode, Sparkles } from 'lucide-react';
import { Business, SmsMessage } from '../types/index.ts';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (business: Business, sessionToken?: string) => void;
}

export const BusinessRegistrationModal: React.FC<Props> = ({ isOpen, onClose, onSuccess }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registeredResult, setRegisteredResult] = useState<{ business: Business; sms: SmsMessage; token?: string } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const [formData, setFormData] = useState({
    ownerName: '',
    receiverName: '',
    email: '',
    companyName: '',
    businessType: 'limited_liability' as Business['businessType'],
    category: 'retail' as Business['category'],
    momoNumber: '',
    network: 'MTN' as Business['network'],
    country: 'Ghana',
    region: 'Greater Accra',
    city: 'Accra',
    address: '',
    description: '',
    password: '',
    confirmPassword: '',
  });

  if (!isOpen) return null;

  const handleCopyBusinessId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleDone = () => {
    if (registeredResult) {
      onSuccess(registeredResult.business, registeredResult.token);
      setRegisteredResult(null);
      setStep(1);
      onClose();
    }
  };

  const isStrongPassword = (pw: string): string | null => {
    if (!pw || pw.length < 8) return 'Password must be at least 8 characters long.';
    if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/\d/.test(pw)) {
      return 'Password must include uppercase, lowercase, and at least one number.';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.ownerName || !formData.email || !formData.companyName || !formData.momoNumber) {
      setError('Please fill in all required fields marked with *');
      return;
    }

    const pwError = isStrongPassword(formData.password);
    if (pwError) {
      setError(pwError);
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match. Please ensure both passwords match.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/business/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to register business');
      }

      // Store only non-sensitive merchant identifier hint for UX convenience (never auth tokens or credentials)
      localStorage.setItem('easytranz_has_business_registered', 'true');
      localStorage.setItem('easytranz_registered_business', JSON.stringify({
        businessId: data.business.businessId,
        companyName: data.business.companyName,
      }));
      localStorage.removeItem('easytranz_business_session');

      setRegisteredResult({
        business: data.business,
        sms: data.sms,
        token: data.token,
      });
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred during registration.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* If Registered, Show SMS & Success Modal */}
        {registeredResult ? (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Merchant Account Activated</span>
                  </span>
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                  Registration & SMS Confirmation Dispatched
                </h2>
              </div>
              <button
                onClick={handleDone}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Unique Business ID Display */}
              <div className="p-4 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-blue-600 dark:text-cyan-400 tracking-wider">
                    Assigned Unique Business ID
                  </div>
                  <div className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {registeredResult.business.businessId}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {registeredResult.business.companyName} · {registeredResult.business.network} MoMo
                  </div>
                </div>
                <button
                  onClick={() => handleCopyBusinessId(registeredResult.business.businessId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-800 text-blue-600 dark:text-cyan-400 border border-blue-200 dark:border-slate-700 rounded-xl hover:bg-blue-50 transition-colors shrink-0 self-start sm:self-center"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId ? 'Copied ID' : 'Copy Business ID'}</span>
                </button>
              </div>

              {/* Telco SMS Gateway Live Delivery Preview */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-900 text-white shadow-lg">
                <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-xs font-semibold tracking-wide flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Ghana Telco SMS Gateway · Instant Notification</span>
                    </span>
                  </div>
                  <span className="text-[10px] font-mono uppercase bg-emerald-950/80 text-emerald-400 border border-emerald-800/60 px-2 py-0.5 rounded font-bold">
                    DELIVERED TO PHONE
                  </span>
                </div>

                <div className="p-4 space-y-3 font-sans">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800/80 pb-2">
                    <div>
                      Sender ID: <strong className="text-cyan-400 font-mono">EasyTranz</strong>
                    </div>
                    <div>
                      Recipient: <strong className="text-white font-mono">{registeredResult.business.momoNumber}</strong> ({registeredResult.business.ownerName})
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-800/70 rounded-xl border border-slate-700/60 relative">
                    <div className="flex items-center gap-1.5 text-[10px] text-cyan-400 font-semibold mb-1">
                      <MessageSquare className="w-3 h-3" />
                      <span>INCOMING SMS MESSAGE</span>
                    </div>
                    <p className="text-xs text-slate-100 leading-relaxed font-mono">
                      {registeredResult.sms.message}
                    </p>
                    <div className="text-[10px] text-slate-400 mt-2 text-right">
                      {new Date(registeredResult.sms.deliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · Delivered via {registeredResult.business.network} SMS Gateway
                    </div>
                  </div>
                </div>
              </div>

              {/* Next Steps Card */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>Dynamic QR Code Generated</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your payment checkout page is hosted at <code className="font-mono text-blue-600 dark:text-cyan-400">/pay/{registeredResult.business.businessId}</code>. You can download and print high-resolution QR posters directly from your business portal.
                </p>
              </div>
            </div>

            <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-end">
              <button
                onClick={handleDone}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm"
              >
                <span>Launch Business Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-blue-600 dark:text-cyan-400 uppercase tracking-wider">
                    EasyTranz Merchant Onboarding
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-xs text-slate-500">Step {step} of 2</span>
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                  {step === 1 ? 'Business & Company Information' : 'Settlement & Receiving MoMo Wallet'}
                </h2>
              </div>
              <button
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content Form */}
            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-xs text-red-700 dark:text-red-400">
                  {error}
                </div>
              )}

          {step === 1 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company / Business Legal Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.companyName}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                    placeholder="e.g. Accra Harvest Mart Ltd"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Structure *
                  </label>
                  <select
                    value={formData.businessType}
                    onChange={(e) => setFormData({ ...formData, businessType: e.target.value as any })}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="sole_proprietorship">Sole Proprietorship</option>
                    <option value="limited_liability">Limited Liability Company (LLC)</option>
                    <option value="partnership">Partnership</option>
                    <option value="registered_business">Registered Business Name (BN)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Full Legal Owner Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.ownerName}
                    onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
                    placeholder="e.g. Kofi Mensah"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Official Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="merchant@accraharvest.gh"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Create Portal Password * (min. 8 chars, upper, lower, digit)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Portal Password *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Industry Category *
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value as any })}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="retail">Retail & Fashion</option>
                    <option value="supermarket">Supermarket & Groceries</option>
                    <option value="restaurant">Restaurant & Food</option>
                    <option value="ecommerce">Online & E-commerce</option>
                    <option value="healthcare">Pharmacy & Healthcare</option>
                    <option value="services">Professional Services</option>
                    <option value="other">General Merchant</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Region (Ghana) *
                  </label>
                  <select
                    value={formData.region}
                    onChange={(e) => setFormData({ ...formData, region: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Greater Accra">Greater Accra</option>
                    <option value="Ashanti">Ashanti (Kumasi)</option>
                    <option value="Western">Western (Takoradi)</option>
                    <option value="Central">Central (Cape Coast)</option>
                    <option value="Eastern">Eastern (Koforidua)</option>
                    <option value="Northern">Northern (Tamale)</option>
                    <option value="Volta">Volta (Ho)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Business Physical Address & Location *
                </label>
                <input
                  type="text"
                  required
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="e.g. Osu Oxford Street, House No. 24, Accra"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Business Description
                </label>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Short summary of goods or services provided."
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </>
          ) : (
            <>
              <div className="p-4 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300 text-xs font-semibold">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>Settlement Security & Privacy Guarantee</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your Mobile Money receiver number is used exclusively for merchant payouts and settlements. EasyTranz never exposes your phone number to customers or in public QR codes.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Settlement MoMo Network *
                  </label>
                  <select
                    value={formData.network}
                    onChange={(e) => setFormData({ ...formData, network: e.target.value as any })}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="MTN">MTN Mobile Money (MoMo)</option>
                    <option value="Telecel">Telecel Cash (Vodafone Cash)</option>
                    <option value="AT">AT Money (AirtelTigo)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    MoMo Receiver Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={formData.momoNumber}
                    onChange={(e) => setFormData({ ...formData, momoNumber: e.target.value })}
                    placeholder="0244123456"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Public Receiver Name Displayed to Customers *
                </label>
                <input
                  type="text"
                  required
                  value={formData.receiverName}
                  onChange={(e) => setFormData({ ...formData, receiverName: e.target.value })}
                  placeholder="e.g. Accra Harvest Mart / K. Mensah"
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  This is the trusted receiver name customers will see on the secure checkout screen before confirming payment.
                </p>
              </div>

              <div className="pt-2">
                <div className="flex items-center gap-2 p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    A unique EasyTranz Business ID (<code className="font-mono text-blue-600 dark:text-cyan-400">ETZ-GH-XXXXXXXX</code>) and dynamic QR code will be generated immediately.
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            {step === 2 ? (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 transition-colors"
              >
                Back to Business Info
              </button>
            ) : (
              <div />
            )}

            {step === 1 ? (
              <button
                type="button"
                onClick={() => {
                  if (!formData.companyName || !formData.ownerName || !formData.email || !formData.password) {
                    setError('Please fill in company name, owner name, email, and password.');
                    return;
                  }
                  const pwErr = isStrongPassword(formData.password);
                  if (pwErr) {
                    setError(pwErr);
                    return;
                  }
                  if (formData.password !== formData.confirmPassword) {
                    setError('Passwords do not match. Please ensure both passwords match.');
                    return;
                  }
                  setError(null);
                  setStep(2);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm"
              >
                <span>Continue to Wallet Setup</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registering Merchant...</span>
                  </>
                ) : (
                  <>
                    <span>Complete Registration & Generate QR</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </form>
        </>
      )}
      </div>
    </div>
  );
};
