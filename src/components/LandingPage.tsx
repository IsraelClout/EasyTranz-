import React, { useState } from 'react';
import {
  QrCode,
  Smartphone,
  ShieldCheck,
  Code2,
  ArrowRight,
  TrendingUp,
  CheckCircle2,
  Zap,
  Lock,
  Building2,
  CreditCard,
  Sparkles,
  ExternalLink,
  Bell,
  ShoppingCart,
  Navigation,
  ArrowUpRight,
  Wallet,
} from 'lucide-react';

interface Props {
  onOpenRegister: () => void;
  onOpenCheckout: () => void;
  onOpenDeveloper: () => void;
  onOpenAdmin: () => void;
  onOpenBusinessPortal: () => void;
}

export const LandingPage: React.FC<Props> = ({
  onOpenRegister,
  onOpenCheckout,
  onOpenDeveloper,
  onOpenAdmin,
  onOpenBusinessPortal,
}) => {
  const [mockCurrency, setMockCurrency] = useState<'USD' | 'GHS'>('USD');

  return (
    <div className="space-y-24 pb-20">
      {/* 1. HERO SECTION WITH VANTAGE MINIMAL FINTECH MOCKUP */}
      <section className="relative pt-6 sm:pt-12 pb-8 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left Column: Value Proposition */}
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 rounded-full border border-emerald-200/60 dark:border-emerald-800/40 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Next-Gen Financial Infrastructure · Ghana & Global</span>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-slate-900 dark:text-white tracking-tight leading-[1.08] text-balance">
                Payments made easier. Designed for clarity.
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Accept mobile money and card transactions through dynamic point-of-sale QR codes, clean online checkouts, and developer APIs with real-time balance intelligence.
              </p>

              {/* CTAs */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={onOpenRegister}
                  className="px-6 py-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full transition-all shadow-sm flex items-center gap-2 hover:scale-[1.02]"
                >
                  <span>Create Business Account</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={onOpenBusinessPortal}
                  className="px-5 py-3.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 rounded-full transition-all shadow-xs flex items-center gap-2 hover:scale-[1.02]"
                >
                  <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Business Sign In</span>
                </button>

                <button
                  onClick={onOpenCheckout}
                  className="px-5 py-3.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 rounded-full transition-all shadow-xs flex items-center gap-2 hover:scale-[1.02]"
                >
                  <QrCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Try Customer QR Checkout</span>
                </button>

                <button
                  onClick={onOpenDeveloper}
                  className="px-4 py-3.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors flex items-center gap-1.5"
                >
                  <Code2 className="w-4 h-4" />
                  <span>Developer APIs</span>
                </button>
              </div>

              {/* Trust Metrics Strip */}
              <div className="pt-6 border-t border-slate-200/60 dark:border-slate-800/60 grid grid-cols-3 gap-6 text-xs">
                <div>
                  <div className="font-extrabold text-2xl text-slate-900 dark:text-white tabular-nums tracking-tight">1.5%</div>
                  <div className="text-slate-500 font-sans text-xs mt-0.5">Capped local fee</div>
                </div>
                <div>
                  <div className="font-extrabold text-2xl text-blue-600 dark:text-cyan-400 tabular-nums tracking-tight">0.00 GHS</div>
                  <div className="text-slate-500 font-sans text-xs mt-0.5">Hardware setup cost</div>
                </div>
                <div>
                  <div className="font-extrabold text-2xl text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight">99.98%</div>
                  <div className="text-slate-500 font-sans text-xs mt-0.5">Telco gateway uptime</div>
                </div>
              </div>
            </div>

            {/* Right Column: Exact Vantage Minimal Fintech UI Device Mockup */}
            <div className="lg:col-span-6 flex justify-center lg:justify-end">
              <div className="w-full max-w-[340px] sm:max-w-[360px] rounded-[50px] p-3.5 bg-slate-950 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.3)] border-[6px] border-slate-900 select-none">
                {/* Phone Screen Container */}
                <div className="rounded-[40px] bg-gradient-to-b from-[#EDF5F1] via-[#F4F8F6] to-[#F8FAF9] dark:from-[#091210] dark:via-[#0C1714] dark:to-[#0F1C18] p-5 pt-3 overflow-hidden text-slate-900 dark:text-white space-y-4">
                  {/* Status Bar */}
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-800 dark:text-slate-200 px-2 pt-1">
                    <span>9:41</span>
                    {/* Dynamic Island Pill */}
                    <div className="w-20 h-4 rounded-full bg-black mx-auto" />
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-[10px]">5G</span>
                      <div className="w-4 h-2 rounded-xs border border-current flex items-center p-0.5">
                        <div className="w-full h-full bg-current rounded-2xs" />
                      </div>
                    </div>
                  </div>

                  {/* App Header (EasyTranz Preview) */}
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center shadow-xs">
                        ET
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
                          Good morning
                        </div>
                        <div className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                          EasyTranz
                        </div>
                      </div>
                    </div>
                    <div className="w-9 h-9 rounded-full bg-white dark:bg-slate-800/90 shadow-xs border border-slate-100 dark:border-slate-800 flex items-center justify-center relative">
                      <Bell className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                      <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-800" />
                    </div>
                  </div>

                  {/* Total Balance Card */}
                  <div className="p-5 bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-[0_2px_12px_rgba(0,0,0,0.03)] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Total balance</span>
                      <button
                        onClick={() => setMockCurrency(mockCurrency === 'USD' ? 'GHS' : 'USD')}
                        className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 rounded-full hover:underline"
                        title="Click to toggle currency display"
                      >
                        {mockCurrency}
                      </button>
                    </div>

                    <div className="text-3xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
                      {mockCurrency === 'USD' ? '$24,806.20' : 'GH₵24,806.20'}
                    </div>

                    <div className="flex items-end justify-between pt-0.5">
                      <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 text-white font-bold text-xs rounded-full shadow-xs">
                        +12.4%
                      </span>
                      {/* Rising Sparkline */}
                      <svg className="w-32 h-9 text-emerald-500 stroke-current fill-none stroke-[2.5]" viewBox="0 0 140 36">
                        <path d="M 0 30 L 22 26 L 45 28 L 68 17 L 90 20 L 115 8 L 140 2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                  </div>

                  {/* Triplet Metric Cards (Spent, Saved, Invested) */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="p-3 bg-white dark:bg-slate-900/90 rounded-2xl border border-slate-100 dark:border-slate-800 text-center shadow-xs">
                      <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        {mockCurrency === 'USD' ? '$3,120' : 'GH₵3,120'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Spent</div>
                    </div>

                    <div className="p-3 bg-white dark:bg-slate-900/90 rounded-2xl border border-slate-100 dark:border-slate-800 text-center shadow-xs">
                      <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        {mockCurrency === 'USD' ? '$8,400' : 'GH₵8,400'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Saved</div>
                    </div>

                    <div className="p-3 bg-white dark:bg-slate-900/90 rounded-2xl border border-slate-100 dark:border-slate-800 text-center shadow-xs">
                      <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                        {mockCurrency === 'USD' ? '$12.1k' : 'GH₵12.1k'}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Invested</div>
                    </div>
                  </div>

                  {/* Recent Transactions Card (Matching Image) */}
                  <div className="p-4 bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-[0_2px_12px_rgba(0,0,0,0.03)] space-y-3">
                    <div className="flex items-center justify-between pb-1">
                      <span className="text-xs font-black text-slate-900 dark:text-white">Recent</span>
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer">
                        See all
                      </span>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      {/* Item 1: Whole Foods */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <ShoppingCart className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white text-xs leading-none">
                              Whole Foods
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Groceries · Today</div>
                          </div>
                        </div>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white text-xs">
                          {mockCurrency === 'USD' ? '-$86.40' : '-GH₵86.40'}
                        </span>
                      </div>

                      {/* Item 2: Salary */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Zap className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white text-xs leading-none">
                              Salary
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Acme Inc · Yesterday</div>
                          </div>
                        </div>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white text-xs">
                          {mockCurrency === 'USD' ? '+$4,200' : '+GH₵4,200'}
                        </span>
                      </div>

                      {/* Item 3: Transfer to Mia */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Navigation className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white text-xs leading-none">
                              Transfer to Mia
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">Personal · Mon</div>
                          </div>
                        </div>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white text-xs">
                          {mockCurrency === 'USD' ? '-$250.00' : '-GH₵250.00'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Navigation Bar inside Phone */}
                  <div className="pt-2 flex items-center justify-around text-slate-400 text-[10px]">
                    <div className="flex flex-col items-center text-emerald-600 font-bold">
                      <div className="w-5 h-5 flex items-center justify-center">⌂</div>
                      <span>Home</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <div className="w-5 h-5 flex items-center justify-center">📊</div>
                      <span>Stats</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <div className="w-5 h-5 flex items-center justify-center">➕</div>
                      <span>Add</span>
                    </div>
                    <div className="flex flex-col items-center">
                      <div className="w-5 h-5 flex items-center justify-center">👤</div>
                      <span>Profile</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. LIVE INTERACTIVE QR DEMO SECTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="p-8 bg-slate-900 text-white rounded-3xl border border-slate-800 shadow-xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-3">
            <span className="text-xs font-mono font-bold text-cyan-400 uppercase tracking-wider">
              Experience The Checkout Engine
            </span>
            <h2 className="text-2xl font-bold">Ready to see how fast mobile payments work?</h2>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              Experience the end-to-end customer QR checkout right now: load verified merchant data for Accra Fresh Mart Ltd, initiate a 50.00 GHS transaction, simulate the telco USSD push prompt, and download a verifiable payment receipt.
            </p>
          </div>

          <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-3 justify-center">
            <button
              onClick={onOpenCheckout}
              className="w-full py-3 px-5 text-xs font-semibold text-slate-900 bg-emerald-400 hover:bg-emerald-300 rounded-full transition-all font-mono flex items-center justify-center gap-2 shadow-xs"
            >
              <QrCode className="w-4 h-4" />
              <span>Launch Live Checkout (GH₵50.00)</span>
            </button>
            <button
              onClick={onOpenBusinessPortal}
              className="w-full py-3 px-5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-full transition-all border border-slate-700 flex items-center justify-center gap-2"
            >
              <Building2 className="w-4 h-4" />
              <span>Inspect Merchant Dashboard</span>
            </button>
          </div>
        </div>
      </section>

      {/* 3. FOUR CORE CAPABILITIES */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Comprehensive Payment Infrastructure
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            A cohesive suite designed for merchants, retail customers, and software developers.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1 */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-cyan-400 flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Dynamic Business QR</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Every approved merchant receives an encrypted dynamic QR code. Personal phone numbers remain protected and never leak into URLs.
            </p>
          </div>

          {/* Card 2 */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-yellow-50 dark:bg-yellow-950/60 text-yellow-600 dark:text-yellow-400 flex items-center justify-center">
              <Smartphone className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">All Telco Mobile Money</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Native prompt support for MTN MoMo, Telecel Cash, and AT Money, alongside international Visa and Mastercard collection.
            </p>
          </div>

          {/* Card 3 */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Code2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Developer REST API v1</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Versioned endpoints, test/live credentials, HMAC-signed webhooks with automated retries, and code samples in 4 languages.
            </p>
          </div>

          {/* Card 4 */}
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Gemini AI Risk Scoring</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Low-latency fraud scoring powered by Gemini 3.1 Flash Lite. Detects abnormal velocity, outlier basket values, and dispute anomalies.
            </p>
          </div>
        </div>
      </section>

      {/* 4. MERCHANDISING SHOWCASE WITH PRODUCT IMAGE */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-slate-900 text-white rounded-3xl overflow-hidden border border-slate-800 grid grid-cols-1 lg:grid-cols-12 items-center shadow-lg">
          <div className="lg:col-span-6 p-8 sm:p-12 space-y-6">
            <div className="text-xs font-mono font-bold text-cyan-400 uppercase tracking-widest">
              Zero Hardware Rental Fees
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">
              Turn any counter or smartphone into a bank-grade payment terminal.
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Traditional card machines demand costly monthly rentals, paper roll restocking, and tedious merchant banking setup. With EasyTranz, your Business ID and dynamic QR code are ready immediately upon KYC verification.
            </p>

            <ul className="space-y-2 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                <span>Instant automated unique Business ID: <code className="font-mono text-cyan-300">ETZ-GH-XXXXXXXX</code></span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                <span>Printable and high-resolution digital QR export (SVG & PNG)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                <span>Automated settlement payouts straight to your registered Mobile Money wallet</span>
              </li>
            </ul>

            <button
              onClick={onOpenRegister}
              className="px-6 py-3 text-xs font-semibold text-slate-950 bg-white hover:bg-slate-100 rounded-full transition-colors"
            >
              Get Started as a Merchant &rarr;
            </button>
          </div>

          <div className="lg:col-span-6 relative h-full min-h-[300px]">
            <img
              src="/src/assets/images/merchant_qr_terminal_1796421156113.jpg"
              alt="High-end sleek minimalist merchant payment terminal"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover max-h-[460px]"
            />
          </div>
        </div>
      </section>

      {/* 5. TRANSPARENT PRICING */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-2 max-w-xl mx-auto">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Simple, Honest Pricing</h2>
          <p className="text-xs text-slate-500">
            No hidden maintenance charges, no monthly terminal rentals, no surprise fees.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
          <div className="p-7 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Retail Merchants</span>
            <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono">
              1.5% <span className="text-xs font-normal text-slate-500">per transaction</span>
            </div>
            <p className="text-xs text-slate-500">
              Capped at GH₵25.00 for local Mobile Money payments. Free settlement to MTN, Telecel, and AT wallets.
            </p>
            <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <li>✓ Dynamic QR generation</li>
              <li>✓ Real-time transaction dashboard</li>
              <li>✓ Instant receipt issuance</li>
            </ul>
          </div>

          <div className="p-7 bg-slate-900 text-white rounded-3xl border-2 border-blue-500 space-y-4 relative shadow-xl">
            <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider">Developers & E-Commerce</span>
            <div className="text-3xl font-extrabold font-mono">
              1.5% <span className="text-xs font-normal text-slate-400">+ 0.00 GHS API fee</span>
            </div>
            <p className="text-xs text-slate-300">
              For web and mobile platforms integrating EasyTranz REST APIs and hosted checkout sessions.
            </p>
            <ul className="text-xs text-slate-300 space-y-2 pt-2 border-t border-slate-800">
              <li>✓ REST API v1 access</li>
              <li>✓ HMAC signed webhooks</li>
              <li>✓ Sandbox test simulator</li>
            </ul>
          </div>

          <div className="p-7 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.02)] space-y-4">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Enterprise & Multi-Branch</span>
            <div className="text-3xl font-extrabold text-slate-900 dark:text-white font-mono">
              Custom <span className="text-xs font-normal text-slate-500">volume discounts</span>
            </div>
            <p className="text-xs text-slate-500">
              For high-volume retail chains, universities, utility companies, and fuel stations.
            </p>
            <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <li>✓ Dedicated account manager</li>
              <li>✓ Custom ERP & POS integration</li>
              <li>✓ Priority settlement batches</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 6. FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 pt-10 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-xs">
              ET
            </div>
            <span className="font-bold text-slate-900 dark:text-white">EasyTranz Financial Technologies</span>
            <span>·</span>
            <span>Accra, Ghana</span>
          </div>

          <div className="flex items-center gap-4">
            <button onClick={onOpenAdmin} className="hover:text-blue-600 transition-colors">
              Platform Admin
            </button>
            <button onClick={onOpenDeveloper} className="hover:text-blue-600 transition-colors">
              API Documentation
            </button>
            <button onClick={onOpenCheckout} className="hover:text-blue-600 transition-colors">
              Customer Payment
            </button>
          </div>
        </div>
        <div className="text-center text-[11px] text-slate-400 pt-4">
          © {new Date().getFullYear()} EasyTranz. All rights reserved. Designed for Ghanaian financial infrastructure and international expansion.
        </div>
      </footer>
    </div>
  );
};
