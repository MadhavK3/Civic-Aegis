import React, { useEffect, useRef, useState } from 'react';
import { Bell, AlertTriangle, WifiOff, CheckCircle2, ChevronRight, ChevronDown, RefreshCw, Sparkles, Settings } from 'lucide-react';
import type { PoleId } from '../types/telemetry';
import type { ActiveView } from './Sidebar';
import { BannerMark, SkylineArt } from './brand/BrandArt';
import { OPERATOR, colors } from '../theme/tokens';

export interface HeaderProps {
  activeView?: ActiveView;
  downPoles: PoleId[];
  offlinePoles: PoleId[];
  liveHazardsCount?: number;
  isVoltageEmergency?: boolean;
  /** Shows a persistent marker while test data is on screen */
  isSimulated?: boolean;
  mlAnomalyPoles?: PoleId[];
  wsConnected: boolean;
  serialConnected?: boolean;
  mqttConnected?: boolean;
  selectedPort: string;
  packetRate: number;
  unresolvedAlertsCount?: number;
  /** Epoch seconds of the newest telemetry packet, if any arrived */
  lastUpdated?: number | null;
  /** True while at least one pole is reporting */
  telemetryFlowing?: boolean;
  onRefresh?: () => void;
  onNavigateAlerts?: () => void;
  onNavigateSettings?: () => void;
  onOpenAi?: () => void;
}

const VIEW_METADATA: Record<ActiveView, { title: string; subtitle: string[] }> = {
  dashboard: { title: 'CIVIC-AEGIS Dashboard', subtitle: ['Niriksha Prototype', 'Real-Time Monitoring', 'Predictive Insights'] },
  map: { title: 'Live Sensor Map', subtitle: ['Spatial Topology', 'Mesh Links', 'Field Coordinates'] },
  fleet: { title: 'Fleet Nodes', subtitle: ['Field Hardware', 'Sensor Arrays', 'Live Diagnostics'] },
  compare: { title: 'Node Comparison', subtitle: ['Side-by-Side Telemetry', 'Synchronized Curves', 'Differential Analysis'] },
  alerts: { title: 'Alerts & Hazards', subtitle: ['Incident Log', 'Assign → Track → Resolve', 'Siren Controls'] },
  history: { title: 'Telemetry History', subtitle: ['PostgreSQL Time-Series', 'Packet Audit', 'CSV Export'] },
  reports: { title: 'Reports & Audits', subtitle: ['Statistical Summaries', 'Incident Reports', 'Printable Audits'] },
  ai: { title: 'AI Diagnostics', subtitle: ['Offline LLM Reasoning', 'Sensor Safety Heuristics', 'Guided Answers'] },
  settings: { title: 'Settings', subtitle: ['Serial & MQTT Sources', 'Database', 'Calibration Thresholds'] }
};

const formatUpdated = (epochSeconds: number): string => {
  const d = new Date(epochSeconds * 1000);
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${time}`;
};

export const Header: React.FC<HeaderProps> = ({
  activeView = 'dashboard',
  downPoles,
  offlinePoles,
  liveHazardsCount = 0,
  isVoltageEmergency = false,
  isSimulated = false,
  mlAnomalyPoles = [],
  wsConnected,
  unresolvedAlertsCount = 0,
  lastUpdated = null,
  telemetryFlowing = false,
  onRefresh,
  onNavigateAlerts,
  onNavigateSettings,
  onOpenAi
}) => {
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [userMenuOpen, setUserMenuOpen] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const alertsRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  // Hazards that are live right now (offline poles are reported separately)
  const totalAlerts = Math.max(liveHazardsCount - offlinePoles.length, unresolvedAlertsCount, 0);
  const popoverItems = totalAlerts + offlinePoles.length;
  const currentMeta = VIEW_METADATA[activeView] || VIEW_METADATA.dashboard;

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) setDropdownOpen(false);
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const live = !wsConnected
    ? { label: 'Backend Offline', dot: colors.critical, bg: '#ffe8ec', fg: '#9f1239' }
    : telemetryFlowing
      ? { label: 'Live System', dot: '#22c55e', bg: '#dcfce7', fg: '#166534' }
      : { label: 'Awaiting Telemetry', dot: colors.warning, bg: '#fff5e0', fg: '#92400e' };

  const handleRefresh = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <header className="nk-topbar" style={{ position: 'relative', marginBottom: '18px' }}>
      <SkylineArt />

      {/* Top bar */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '16px 28px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '18px', minWidth: 0 }}>
          <span
            role="status"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '7px 16px', borderRadius: '9999px', backgroundColor: live.bg, color: live.fg, fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            <span style={{ width: '11px', height: '11px', borderRadius: '50%', backgroundColor: live.dot, boxShadow: `0 0 0 3px ${live.dot}33` }} />
            {live.label}
          </span>
          {isSimulated && (
            <span style={{ padding: '7px 14px', borderRadius: '9999px', backgroundColor: '#ede9fe', color: '#5b21b6', fontSize: '13px', fontWeight: 800, whiteSpace: 'nowrap' }}>
              SIMULATED DATA
            </span>
          )}
          <span className="nk-topbar-meta" style={{ width: '1px', height: '22px', backgroundColor: colors.borderStrong }} />
          <span className="nk-topbar-meta" style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', fontSize: '14px', color: colors.text, whiteSpace: 'nowrap' }}>
            <span>
              <strong style={{ fontWeight: 600 }}>Last Updated:</strong>{' '}
              {lastUpdated ? formatUpdated(lastUpdated) : 'No telemetry received'}
            </span>
            {onRefresh && (
              <button type="button" className="nk-icon-btn" onClick={handleRefresh} title="Refresh data" aria-label="Refresh data" style={{ color: colors.textMuted }}>
                <RefreshCw size={17} style={{ animation: refreshing ? 'nk-spin 0.8s linear infinite' : undefined }} />
              </button>
            )}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {onOpenAi && (
            <button
              type="button"
              className="nk-icon-btn"
              onClick={onOpenAi}
              title="Open AI diagnostic assistant"
              aria-label="Open AI diagnostic assistant"
              style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#ffffff', boxShadow: '0 2px 8px rgba(15,45,90,0.10)', color: colors.blue }}
            >
              <Sparkles size={19} />
            </button>
          )}

          <div ref={alertsRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="nk-icon-btn"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              title="Alerts"
              aria-label={`Alerts (${totalAlerts})`}
              aria-expanded={dropdownOpen}
              style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#ffffff', boxShadow: '0 2px 8px rgba(15,45,90,0.10)', color: colors.textMuted, position: 'relative' }}
            >
              <Bell size={19} />
              {totalAlerts > 0 && (
                <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '19px', height: '19px', padding: '0 5px', borderRadius: '9999px', backgroundColor: '#ef4444', color: '#ffffff', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #ffffff' }}>
                  {totalAlerts}
                </span>
              )}
            </button>

        {/* Right Corner Alert Popover Dropdown */}
        {dropdownOpen && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 10px)',
              right: 0,
              width: '320px',
              backgroundColor: '#ffffff',
              border: '1px solid #d5dfeb',
              borderRadius: '14px',
              boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.06)',
              zIndex: 100,
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#0f172a' }}>System Alerts</span>
              <span style={{ fontSize: '11px', color: '#64748b' }}>
                {popoverItems > 0 ? `${totalAlerts} active / unresolved, ${offlinePoles.length} offline` : 'All normal'}
              </span>
            </div>

            {popoverItems === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px', color: '#059669', fontSize: '12px' }}>
                <CheckCircle2 style={{ width: '16px', height: '16px' }} />
                <span>All nodes upright & connected</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' }}>
                {isVoltageEmergency && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px',
                    borderRadius: '8px',
                    backgroundColor: '#fff1f2',
                    border: '1px solid #fecdd3',
                    fontSize: '11px',
                    color: '#9f1239'
                  }}>
                    <AlertTriangle style={{ width: '14px', height: '14px', color: '#e11d48', flexShrink: 0 }} />
                    <div>
                      <strong>Water Electrification (&gt;5V)</strong>: Active Live Hazard
                    </div>
                  </div>
                )}

                {downPoles.length > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px',
                    borderRadius: '8px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    fontSize: '11px',
                    color: '#991b1b'
                  }}>
                    <AlertTriangle style={{ width: '14px', height: '14px', color: '#dc2626', flexShrink: 0 }} />
                    <div>
                      <strong>Pole Tilt/Fallen:</strong> Pole {downPoles.join(', ')}
                    </div>
                  </div>
                )}

                {mlAnomalyPoles.length > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px',
                    borderRadius: '8px',
                    backgroundColor: '#faf5ff',
                    border: '1px solid #e9d5ff',
                    fontSize: '11px',
                    color: '#7e22ce'
                  }}>
                    <AlertTriangle style={{ width: '14px', height: '14px', color: '#9333ea', flexShrink: 0 }} />
                    <div>
                      <strong>ML Isolation Forest Anomaly:</strong> Pole {mlAnomalyPoles.join(', ')}
                    </div>
                  </div>
                )}

                {offlinePoles.length > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px',
                    borderRadius: '8px',
                    backgroundColor: '#fffbeb',
                    border: '1px solid #fde68a',
                    fontSize: '11px',
                    color: '#92400e'
                  }}>
                    <WifiOff style={{ width: '14px', height: '14px', color: '#d97706', flexShrink: 0 }} />
                    <div>
                      <strong>Offline Node:</strong> Pole {offlinePoles.join(', ')}
                    </div>
                  </div>
                )}

                {unresolvedAlertsCount > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px',
                    borderRadius: '8px',
                    backgroundColor: '#f5f8fc',
                    border: '1px solid #e6edf5',
                    fontSize: '11px',
                    color: '#475569'
                  }}>
                    <Bell style={{ width: '14px', height: '14px', color: '#64748b', flexShrink: 0 }} />
                    <div>
                      <strong>{unresolvedAlertsCount} Unresolved Historical Actions</strong> in DB
                    </div>
                  </div>
                )}
              </div>
            )}

            {onNavigateAlerts && (
              <button
                onClick={() => {
                  setDropdownOpen(false);
                  onNavigateAlerts();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  marginTop: '4px',
                  padding: '6px 10px',
                  backgroundColor: '#f5f8fc',
                  border: '1px solid #e6edf5',
                  borderRadius: '8px',
                  fontSize: '11px',
                  fontWeight: '600',
                  color: '#2563eb',
                  cursor: 'pointer'
                }}
              >
                <span>View Full Alerts Log</span>
                <ChevronRight style={{ width: '12px', height: '12px' }} />
              </button>
            )}
          </div>
        )}
          </div>

          <div ref={userRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="nk-icon-btn"
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              aria-expanded={userMenuOpen}
              style={{ gap: '10px', padding: '4px 12px 4px 4px', borderRadius: '9999px', backgroundColor: '#ffffff', boxShadow: '0 2px 8px rgba(15,45,90,0.10)', color: colors.ink }}
            >
              <span style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: colors.primary, color: '#ffffff', fontSize: '14px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                {OPERATOR.initials}
              </span>
              <span className="nk-topbar-meta" style={{ fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap' }}>{OPERATOR.name}</span>
              <ChevronDown size={16} color={colors.textMuted} />
            </button>
            {userMenuOpen && (
              <div className="nk-card" style={{ position: 'absolute', right: 0, top: 'calc(100% + 10px)', width: '200px', padding: '6px', zIndex: 100, boxShadow: '0 12px 32px rgba(15,45,90,0.14)' }}>
                <div style={{ padding: '8px 10px', fontSize: '12px', color: colors.textMuted, borderBottom: `1px solid ${colors.border}` }}>
                  Signed in as operator
                </div>
                {onNavigateSettings && (
                  <button
                    type="button"
                    className="nk-icon-btn"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigateSettings();
                    }}
                    style={{ width: '100%', justifyContent: 'flex-start', gap: '8px', padding: '9px 10px', fontSize: '13px', color: colors.text, borderRadius: '8px' }}
                  >
                    <Settings size={15} /> Settings
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Page title banner */}
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: '18px', padding: '26px 28px 34px' }}>
        <BannerMark size={86} />
        <div>
          <h1 style={{ fontSize: '30px', fontWeight: 800, color: colors.ink, letterSpacing: '-0.02em', lineHeight: 1.15, margin: 0 }}>
            {currentMeta.title}
          </h1>
          <p style={{ fontSize: '15px', color: colors.text, margin: '6px 0 0', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {currentMeta.subtitle.map((part, idx) => (
              <React.Fragment key={part}>
                {idx > 0 && <span aria-hidden="true" style={{ color: colors.textFaint }}>•</span>}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </p>
        </div>
      </div>
    </header>
  );
};
