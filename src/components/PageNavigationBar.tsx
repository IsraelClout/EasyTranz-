import React from 'react';
import { ChevronRight } from 'lucide-react';
import { EnvironmentMode } from '../types/index.ts';
type View = 'home' | 'business' | 'developer' | 'checkout' | 'admin' | 'workspace';
interface Props { currentView: View; onChangeView: (view: View) => void; environment: EnvironmentMode; }
const labels: Record<View,string> = { home: 'Overview', business: 'Merchant workspace', checkout: 'QR checkout', developer: 'Developer workspace', admin: 'Admin console', workspace: 'Google Workspace' };
export const PageNavigationBar: React.FC<Props> = ({currentView, onChangeView, environment}) => {
  if (currentView === 'home') return null;
  return <div className="et-context"><div className="et-wrap et-context-inner">
    <nav aria-label="Breadcrumb"><button onClick={() => onChangeView('home')}>Overview</button><ChevronRight size={15}/><span aria-current="page">{labels[currentView]}</span></nav>
    <span className="et-context-mode">{environment} environment</span>
  </div></div>;
};
