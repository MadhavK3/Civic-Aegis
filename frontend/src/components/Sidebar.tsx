import React from 'react';
import {
  Home,
  MapPin,
  Radio,
  ArrowLeftRight,
  TriangleAlert,
  History,
  FileText,
  Bot,
  Settings,
  ChevronsLeft,
  ChevronsRight,
  Heart
} from 'lucide-react';
import type { PoleId } from '../types/telemetry';
import { NirikshaShield, CampusArt } from './brand/BrandArt';
import { OPERATOR } from '../theme/tokens';

export type ActiveView = 'dashboard' | 'compare' | 'fleet' | 'map' | 'history' | 'reports' | 'ai' | 'alerts' | 'settings';

interface SidebarProps {
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  downPoles: PoleId[];
  offlinePoles: PoleId[];
  wsConnected: boolean;
  selectedPort: string;
  packetRate: number;
  unresolvedAlertsCount?: number;
}

const NAV_ITEMS: Array<{ id: ActiveView; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'map', label: 'Live Map', icon: MapPin },
  { id: 'fleet', label: 'Fleet Nodes', icon: Radio },
  { id: 'compare', label: 'Node Comparison', icon: ArrowLeftRight },
  { id: 'alerts', label: 'Alerts', icon: TriangleAlert },
  { id: 'history', label: 'Telemetry History', icon: History },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'ai', label: 'AI Diagnostics', icon: Bot },
  { id: 'settings', label: 'Settings', icon: Settings }
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  setActiveView,
  collapsed,
  setCollapsed,
  downPoles,
  offlinePoles,
  unresolvedAlertsCount = 0
}) => {
  const alertCount = Math.max(downPoles.length, unresolvedAlertsCount);
  const offlineCount = offlinePoles.length;

  return (
    <aside className={`nk-sidebar${collapsed ? ' nk-sidebar--collapsed' : ''}`} aria-label="Primary navigation">
      {/* Brand */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: collapsed ? '22px 0 18px' : '26px 18px 22px', position: 'relative' }}>
        <NirikshaShield size={collapsed ? 40 : 70} />
        <div className="nk-hide-collapsed" style={{ display: collapsed ? 'none' : 'block', textAlign: 'center', marginTop: '10px' }}>
          <div style={{ fontSize: '25px', fontWeight: 800, letterSpacing: '0.02em', lineHeight: 1.1 }}>NIRIKSHA</div>
          <div style={{ fontSize: '12px', color: 'rgba(226,236,248,0.85)', marginTop: '6px', lineHeight: 1.4 }}>
            Smart Flood &amp; Electrical
            <br />
            Hazard Monitoring
          </div>
        </div>
        <button
          type="button"
          className="nk-icon-btn nk-hide-collapsed"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          style={{
            position: collapsed ? 'static' : 'absolute',
            top: '10px',
            right: '10px',
            marginTop: collapsed ? '10px' : 0,
            width: '24px',
            height: '24px',
            borderRadius: '8px',
            color: 'rgba(226,236,248,0.7)',
            background: 'rgba(255,255,255,0.06)'
          }}
        >
          {collapsed ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
        </button>
      </div>

      <div style={{ height: '1px', margin: '0 18px 14px', background: 'linear-gradient(90deg, transparent, rgba(56,189,248,0.35), transparent)' }} />

      {/* Navigation */}
      <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeView === id;
          const badge = id === 'alerts' ? alertCount : id === 'fleet' ? offlineCount : 0;
          const badgeColor = id === 'alerts' ? '#ef4444' : '#f59e0b';
          return (
            <button
              key={id}
              type="button"
              className={`nk-nav-item${isActive ? ' nk-nav-item--active' : ''}`}
              onClick={() => setActiveView(id)}
              title={collapsed ? label : undefined}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={21} strokeWidth={isActive ? 2.2 : 1.9} />
              {!collapsed && <span className="nk-hide-collapsed" style={{ flex: 1, whiteSpace: 'nowrap' }}>{label}</span>}
              {badge > 0 && (
                <span
                  aria-label={id === 'alerts' ? `${badge} active alerts` : `${badge} nodes offline`}
                  title={id === 'fleet' ? `${badge} node(s) offline` : undefined}
                  style={{
                    position: collapsed ? 'absolute' : 'static',
                    top: '8px',
                    right: '14px',
                    minWidth: '22px',
                    height: '22px',
                    padding: '0 6px',
                    borderRadius: '9999px',
                    backgroundColor: badgeColor,
                    color: '#ffffff',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Team card */}
      {!collapsed && (
        <div className="nk-hide-collapsed" style={{ padding: '16px 14px 14px' }}>
          <div
            style={{
              borderRadius: '12px',
              overflow: 'hidden',
              background: 'linear-gradient(160deg, #1a3c63 0%, #12304f 100%)',
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: '0 8px 20px rgba(0,0,0,0.25)'
            }}
          >
            <div style={{ padding: '14px 16px 4px' }}>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>{OPERATOR.team}</div>
              <div style={{ fontSize: '12px', color: 'rgba(226,236,248,0.8)', marginTop: '2px' }}>{OPERATOR.institute}</div>
            </div>
            <CampusArt />
          </div>
          <div style={{ marginTop: '14px', fontSize: '12px', color: 'rgba(226,236,248,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            Built for a Safer Tomorrow
            <Heart size={13} fill="#3b82f6" color="#3b82f6" />
          </div>
        </div>
      )}
    </aside>
  );
};
