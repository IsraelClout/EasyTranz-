import React, { useState } from 'react';
import { Menu, X, Moon, Sun, ArrowRight } from 'lucide-react';
import { EnvironmentMode } from '../types/index.ts';

type View = 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace';
interface Props {
  currentView: View;
  onChangeView: (view: View) => void;
  environment: EnvironmentMode;
  onToggleEnvironment: () => void;
  onOpenRegisterBusiness: () => void;
  isDark: boolean;
  onToggleDark: () => void;
  activeBusinessSession?: { companyName: string; businessId: string } | null;
}
const links: { id: View; label: string }[] = [
  { id: 'home', label: 'Overview' }, { id: 'business', label: 'Merchant' },
  { id: 'checkout', label: 'Checkout' }, { id: 'developer', label: 'Developers' },
  { id: 'workspace', label: 'Workspace' }, { id: 'admin', label: 'Admin' },
];
export const Navbar: React.FC<Props> = ({currentView, onChangeView, onOpenRegisterBusiness, isDark, onToggleDark, environment, onToggleEnvironment, activeBusinessSession}) => {
  const [menu, setMenu] = useState(false);
  const navigate = (view: View) => { onChangeView(view); setMenu(false); };
  return <header className="et-header">
    <div className="et-wrap et-header-inner">
      <button className="et-brand" onClick={() => navigate('home')} aria-label="EasyTranz home"><span className="et-mark">ET</span><span>EasyTranz</span></button>
      <nav className="et-desktop-nav" aria-label="Main navigation">{links.map(l => <button key={l.id} aria-current={currentView === l.id ? 'page' : undefined} onClick={() => navigate(l.id)}>{l.label}</button>)}</nav>
      <div className="et-header-actions">
        <button className="et-mode" onClick={onToggleEnvironment} aria-label={"Switch environment, current: " + environment}>{environment}</button>
        <button className="et-icon-button" onClick={onToggleDark} aria-label={isDark ? 'Use light theme' : 'Use dark theme'}>{isDark ? <Sun size={19}/> : <Moon size={19}/>}</button>
        <button className="et-header-cta" onClick={activeBusinessSession ? () => navigate('business') : onOpenRegisterBusiness}>{activeBusinessSession ? "My workspace" : "Get started"} <ArrowRight size={15}/></button>
        <button className="et-icon-button et-menu-toggle" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={menu ? 'Close menu' : 'Open menu'}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
      </div>
    </div>
    {menu && <nav className="et-mobile-nav et-wrap" aria-label="Mobile navigation">{links.map(l => <button key={l.id} aria-current={currentView === l.id ? 'page' : undefined} onClick={() => navigate(l.id)}>{l.label}</button>)}<span>Environment · {environment}</span></nav>}
  </header>;
};
