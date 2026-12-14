import React, { useEffect, useRef, useState } from 'react';
import { Bell, AlertTriangle, CheckCircle2, ChevronRight, ChevronDown, RefreshCw, Sparkles, Settings } from 'lucide-react';
import type { PersistentAlert } from '../types/telemetry';
import { nodeLabel, useNodes } from '../state/nodes';
import type { ActiveView } from '../routes';
import { LIVE_HAZARDS_LABEL, LOGGED_ALERTS_LABEL } from '../hooks/liveHazards';
import { BannerMark, SkylineArt } from './brand/BrandArt';
import { colors } from '../theme/tokens';
import { OPERATOR } from '../constants/operator';

export interface HeaderProps {
  activeView?: ActiveView;
  wsConnected: boolean;
  /** PostgreSQL status from the backend; false means nothing is being stored */
  databaseOk?: boolean | null;
  /** Logged alerts that are not resolved yet. The bell, KPI and sidebar all count these. */
  openAlerts: PersistentAlert[];
  /** Live hazards from the latest readings, counted the same way as the dashboard banner */
  liveHazardCount?: number;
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
  alerts: { title: 'Alerts & Hazards', subtitle: ['Incident Log', 'Assign, track and resolve', 'Siren Controls'] },
  history: { title: 'Telemetry History', subtitle: ['PostgreSQL Time-Series', 'Packet Audit', 'CSV Export'] },
  reports: { title: 'Reports & Audits', subtitle: ['Statistical Summaries', 'Incident Reports', 'Printable Audits'] },
  setup: { title: 'Site Setup', subtitle: ['Networks', 'Node Placement', 'Fitted Sensors'] },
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
  wsConnected,
  databaseOk = null,
  openAlerts,
  liveHazardCount = 0,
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

  useNodes(); // alert rows are labelled by node number
  const newestFirst = [...openAlerts].sort((a, b) => Date.parse(b.triggered_at) - Date.parse(a.triggered_at));
  const currentMeta = VIEW_METADATA[activeView] || VIEW_METADATA.dashboard;

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) setDropdownOpen(false);
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setDropdownOpen(false);
      setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const live = !wsConnected
    ? { label: 'Backend Offline', dot: colors.critical, bg: '#ffe8ec', fg: '#9f1239', title: 'The dashboard cannot reach the backend.' }
    : databaseOk === false
      ? { label: 'Database Offline', dot: colors.critical, bg: '#ffe8ec', fg: '#9f1239', title: 'PostgreSQL is not connected: readings are not stored and the alert log cannot be read.' }
      : telemetryFlowing
        ? { label: 'Live System', dot: '#22c55e', bg: '#dcfce7', fg: '#166534', title: undefined }
        : { label: 'Awaiting Telemetry', dot: colors.warning, bg: '#fff5e0', fg: '#92400e', title: undefined };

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
            title={live.title}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '7px 16px', borderRadius: '9999px', backgroundColor: live.bg, color: live.fg, fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            <span aria-hidden="true" style={{ width: '11px', height: '11px', borderRadius: '50%', backgroundColor: live.dot, boxShadow: `0 0 0 3px ${live.dot}33` }} />
            {live.label}
          </span>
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
              title="Open the assistant"
              aria-label="Open the assistant"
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
              title={`${LOGGED_ALERTS_LABEL}: ${openAlerts.length}. ${LIVE_HAZARDS_LABEL}: ${liveHazardCount}`}
              aria-label={`${LOGGED_ALERTS_LABEL} (${openAlerts.length})`}
              aria-expanded={dropdownOpen}
              aria-haspopup="true"
              style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#ffffff', boxShadow: '0 2px 8px rgba(15,45,90,0.10)', color: colors.textMuted, position: 'relative' }}
            >
              <Bell size={19} />
              {openAlerts.length > 0 && (
                <span style={{ position: 'absolute', top: '-4px', right: '-4px', minWidth: '19px', height: '19px', padding: '0 5px', borderRadius: '9999px', backgroundColor: '#ef4444', color: '#ffffff', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #ffffff' }}>
                  {openAlerts.length}
                </span>
              )}
            </button>

        {dropdownOpen && (
          <div className="nk-card nk-alert-popover">
            <div className="nk-alert-popover__head">
              <strong>{LOGGED_ALERTS_LABEL}</strong>
              <span className="nk-muted">{databaseOk === false ? 'unavailable' : openAlerts.length}</span>
            </div>
            {liveHazardCount > 0 && (
              <div className="nk-badge nk-badge--critical" style={{ alignSelf: 'flex-start' }}>
                {LIVE_HAZARDS_LABEL}: {liveHazardCount}, see the dashboard
              </div>
            )}

            {databaseOk === false ? (
              <div className="nk-alert-popover__empty">
                <AlertTriangle size={16} aria-hidden="true" />
                Database offline: the alert log cannot be read
              </div>
            ) : openAlerts.length === 0 ? (
              <div className="nk-alert-popover__empty">
                <CheckCircle2 size={16} aria-hidden="true" />
                No open logged alerts
              </div>
            ) : (
              <ul>
                {newestFirst.map((alert) => (
                  <li key={alert.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onNavigateAlerts?.();
                      }}
                    >
                      <AlertTriangle size={15} color={alert.severity === 'critical' ? colors.critical : colors.warning} />
                      <span>
                        <b>{alert.title}</b>
                        <small>
                          {nodeLabel(alert.pole_id)}, {alert.severity}, {new Date(alert.triggered_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {onNavigateAlerts && (
              <button
                type="button"
                className="nk-link"
                onClick={() => {
                  setDropdownOpen(false);
                  onNavigateAlerts();
                }}
              >
                View all alerts <ChevronRight size={14} />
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
              aria-haspopup="true"
              aria-label={`${OPERATOR.name} menu`}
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
                  No sign-in yet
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
                {idx > 0 && <span aria-hidden="true" style={{ width: '4px', height: '4px', borderRadius: '50%', alignSelf: 'center', backgroundColor: colors.textFaint }} />}
                <span>{part}</span>
              </React.Fragment>
            ))}
          </p>
        </div>
      </div>
    </header>
  );
};
