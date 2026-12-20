import React, { useState } from 'react';
import { ArrowRight, ArrowUpRight, Building2, Code2, QrCode, Smartphone, Wallet, Activity, ChevronDown } from 'lucide-react';

interface Props {
  onOpenRegister: () => void;
  onOpenCheckout: () => void;
  onOpenDeveloper: () => void;
  onOpenAdmin: () => void;
  onOpenBusinessPortal: () => void;
}

export const LandingPage: React.FC<Props> = ({ onOpenRegister, onOpenCheckout, onOpenDeveloper, onOpenBusinessPortal }) => {
  const [expanded, setExpanded] = useState<number | null>(null);
  const questions = [
    ['How do I get started?', 'Create a business account, then open the Merchant Portal to manage your business details and payment activity.'],
    ['Which checkout options are available?', 'Open QR Checkout to explore the payment methods offered for the selected business. Availability depends on the connected payment service.'],
    ['Where can developers find integration tools?', 'Open Developer API to access the developer workspace and integration tools.'],
  ];
  const paths = [
    { icon: Building2, label: 'For businesses', title: 'Merchant workspace', detail: 'Manage your business profile and follow payment activity in one place.', action: onOpenBusinessPortal },
    { icon: QrCode, label: 'For customers', title: 'QR checkout', detail: 'Open a business checkout and follow the payment steps.', action: onOpenCheckout },
    { icon: Code2, label: 'For developers', title: 'Developer tools', detail: 'Explore the integration workspace for your application.', action: onOpenDeveloper },
  ];
  return (
    <div className="et-home">
      <section className="et-hero">
        <div className="et-wrap et-hero-grid">
          <div className="et-hero-copy">
            <div className="et-eyebrow"><span className="et-dot" /> Ghanaian payments platform</div>
            <h1>Payments that move <em>business forward.</em></h1>
            <p>Bring mobile money, QR checkout and merchant tools together in one clear workspace for your business.</p>
            <div className="et-actions">
              <button className="et-primary" onClick={onOpenRegister}>Create business account <ArrowRight size={18} /></button>
              <button className="et-secondary" onClick={onOpenBusinessPortal}>Business sign in <ArrowUpRight size={17} /></button>
            </div>
          </div>
          <div className="et-visual" aria-label="Illustration of a merchant payment workspace">
            <div className="et-visual-top"><span>EasyTranz / Workspace</span><Activity size={17} /></div>
            <div className="et-visual-card">
              <div className="et-visual-icon"><Wallet size={23} /></div>
              <div className="et-visual-caption">Merchant workspace</div>
              <strong>Payment overview</strong>
              <div className="et-chart" aria-hidden="true">
                {[30,44,37,57,49,65,55,73,64,82,71,94].map((height, i) => <span key={i} style={{height: height + '%'}} />)}
              </div>
              <div className="et-visual-foot"><span>Illustrative preview</span><span>GHS</span></div>
            </div>
            <div className="et-channel"><Smartphone size={20} /><span>Mobile money</span><span className="et-dot" /></div>
          </div>
        </div>
      </section>
      <section className="et-wrap et-section">
        <div className="et-section-heading"><div><div className="et-kicker">Explore EasyTranz</div><h2>Choose your workspace</h2></div><p>Go straight to the tools you need.</p></div>
        <div className="et-paths">{paths.map(({icon: Icon, label, title, detail, action}) => (
          <button className="et-path" key={title} onClick={action}>
            <span className="et-path-icon"><Icon size={22} /></span>
            <span className="et-kicker">{label}</span><strong>{title}</strong><span className="et-path-detail">{detail}</span>
            <span className="et-path-link">Open workspace <ArrowUpRight size={16} /></span>
          </button>
        ))}</div>
      </section>
      <section className="et-wrap et-section et-faq">
        <div><div className="et-kicker">Getting started</div><h2>Common questions</h2></div>
        <div>{questions.map(([q,a],i) => <div className="et-question" key={q}>
          <button aria-expanded={expanded === i} onClick={() => setExpanded(expanded === i ? null : i)}>{q}<ChevronDown size={19} className={expanded === i ? 'rotate-180' : ''} /></button>
          {expanded === i && <p>{a}</p>}
        </div>)}</div>
      </section>
      <footer className="et-footer"><div className="et-wrap"><strong>EasyTranz</strong><span>Payments workspace · Ghana</span></div></footer>
    </div>
  );
};
