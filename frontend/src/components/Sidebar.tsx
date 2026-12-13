import React, { useSyncExternalStore } from 'react';
import {
  Home,
  Radio,
  ArrowLeftRight,
  TriangleAlert,
  History,
  FileText,
  Settings,
  Map,
  Wrench,
  ChevronsLeft,
  ChevronsRight,
  Heart
} from 'lucide-react';
import type { PoleId } from '../types/telemetry';
import { NirikshaShield, CampusArt } from './brand/BrandArt';
import { OPERATOR } from '../constants/operator';

export type ActiveView = 'dashboard' | 'compare' | 'fleet' | 'map' | 'history' | 'reports' | 'setup' | 'alerts' | 'settings';

interface SidebarProps {
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  offlinePoles: PoleId[];
  wsConnected: boolean;
  selectedPort: string;
  packetRate: number;
  unresolvedAlertsCount?: number;
}

const NAV_ITEMS: Array<{ id: ActiveView; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'fleet', label: 'Fleet Nodes', icon: Radio },
  { id: 'map', label: 'Live Map', icon: Map },
  { id: 'compare', label: 'Node Comparison', icon: ArrowLeftRight },
  { id: 'alerts', label: 'Alerts', icon: TriangleAlert },
  { id: 'history', label: 'Telemetry History', icon: History },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'setup', label: 'Site Setup', icon: Wrench },
  { id: 'settings', label: 'Settings', icon: Settings }
];

/** Matches the narrow-window breakpoint in niriksha.css. */
const NARROW_QUERY = '(max-width: 900px)';

const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia?.(NARROW_QUERY);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
const isNarrow = () => window.matchMedia?.(NARROW_QUERY).matches ?? false;

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  setActiveView,
  collapsed: userCollapsed,
  setCollapsed,
  offlinePoles,
  unresolvedAlertsCount = 0
}) => {
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  const collapsed = userCollapsed || narrow;
  const alertCount = unresolvedAlertsCount;
  const offlineCount = offlinePoles.length;

  return (
    <aside className={`nk-sidebar${collapsed ? ' nk-sidebar--collapsed' : ''}`} aria-label="Primary navigation">
      {/* Brand */}
      <div
        style={{
          display: 'flex',
          flexDirection: collapsed ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: collapsed ? '10px' : '10px',
          padding: collapsed ? '16px 0 12px' : '16px 14px 14px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <NirikshaShield size={collapsed ? 34 : 36} />
          {!collapsed && (
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '16px', fontWeight: 800, letterSpacing: '0.02em', lineHeight: 1.15, whiteSpace: 'nowrap' }}>
                CIVIC-AEGIS
              </div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: '#7dd3fc', marginTop: '2px', whiteSpace: 'nowrap' }}>
                Niriksha Prototype
              </div>
            </div>
          )}
        </div>
        {!narrow && <button
          type="button"
          className="nk-icon-btn"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          style={{
            flexShrink: 0,
            width: collapsed ? '32px' : '26px',
            height: '24px',
            borderRadius: '8px',
            color: 'rgba(226,236,248,0.75)',
            background: 'rgba(255,255,255,0.06)'
          }}
        >
          {collapsed ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
        </button>}
      </div>

      <div style={{ height: '1px', margin: '0 14px 10px', background: 'linear-gradient(90deg, transparent, rgba(56,189,248,0.35), transparent)' }} />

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
              {!collapsed && <span style={{ flex: 1, whiteSpace: 'nowrap' }}>{label}</span>}
              {badge > 0 && (
                <span
                  aria-label={id === 'alerts' ? `${badge} active alerts` : `${badge} nodes offline`}
                  title={id === 'fleet' ? `${badge} node(s) offline` : undefined}
                  style={{
                    position: collapsed ? 'absolute' : 'static',
                    top: '6px',
                    right: '14px',
                    minWidth: collapsed ? '16px' : '22px',
                    height: collapsed ? '16px' : '22px',
                    padding: collapsed ? '0 4px' : '0 6px',
                    borderRadius: '9999px',
                    backgroundColor: badgeColor,
                    color: '#ffffff',
                    fontSize: collapsed ? '10px' : '12px',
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
        <div style={{ padding: '16px 14px 14px' }}>
          {(OPERATOR.team || OPERATOR.institute) && (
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
          )}
          <div style={{ marginTop: '14px', fontSize: '12px', color: 'rgba(226,236,248,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            Built for a Safer Tomorrow
            <Heart size={13} fill="#3b82f6" color="#3b82f6" />
          </div>
        </div>
      )}
    </aside>
  );
};
