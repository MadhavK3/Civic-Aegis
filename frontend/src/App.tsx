import { useState, useEffect } from 'react';
import type { PoleId, TimeRangeOption, TelemetryPacket } from './types/telemetry';
import { useWebSocketTelemetry } from './hooks/useWebSocketTelemetry';
import { useHazardDetection } from './hooks/useHazardDetection';
import { useEmergencyAudio } from './hooks/useEmergencyAudio';
import { useEmergencyAlarm } from './hooks/useEmergencyAlarm';
import { useAlerts } from './hooks/useAlerts';
import { Sidebar, type ActiveView } from './components/Sidebar';
import { Header } from './components/Header';
import { DashboardOverview } from './components/dashboard/overview/DashboardOverview';
import { VoltageEmergencyModal } from './components/modals/VoltageEmergencyModal';
import { SettingsView } from './components/views/SettingsView';
import { FleetNodesView } from './components/views/FleetNodesView';
import { AlertsHistoryView } from './components/views/AlertsHistoryView';
import { CompareDashboardView } from './components/views/CompareDashboardView';
import { LiveMapView } from './components/views/LiveMapView';
import { ReportsView } from './components/views/ReportsView';
import { HistoryView } from './components/views/HistoryView';
import { SiteSetupView } from './components/views/SiteSetupView';
import { AssistantPanel } from './components/assistant/AssistantPanel';
import { nodeLabel, useNodes } from './state/nodes';
import { fromWireList } from './utils/wire';
import { API_BASE } from './constants/api';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [aiOpen, setAiOpen] = useState<boolean>(false);
  const [activePoleTab, setActivePoleTab] = useState<PoleId>(1);
  const [timeRange, setTimeRange] = useState<TimeRangeOption>('realtime');
  const [historicalData, setHistoricalData] = useState<TelemetryPacket[]>([]);
  const [, setIsLoadingHistory] = useState<boolean>(false);

  const [audioMuted, setAudioMuted] = useState<boolean>(false);

  const nodes = useNodes();
  const uids = nodes.map((n) => n.uid);

  const {
    alerts: persistentAlerts,
    unresolvedAlerts,
    unresolvedCount,
    isLoading: isLoadingAlerts,
    fetchAlerts: refreshAlerts,
    assignAlert,
    updateAlertStatus,
    resolveAlert,
    resolveSelectedAlerts,
    resolveAllAlerts,
    handleWsAlertEvent
  } = useAlerts();

  // Real-time WebSocket hook with alert event dispatch
  const {
    telemetryHistory,
    latestByNode,
    latestAny,
    latestForecastByPole,
    ports,
    selectedPort,
    serialConnected,
    mqttConnected,
    wsConnected,
    packetRate,
    streamSource,
    scanPorts,
    handleConfigUpdate,
    handleResetData
  } = useWebSocketTelemetry(handleWsAlertEvent);

  const {
    poleStateMap,
    downPoles,
    offlinePoles,
    voltageHazardPoles,
    mlAnomalyPoles
  } = useHazardDetection(latestByNode, uids);

  const {
    emergencies,
    unacknowledged,
    acknowledge,
    reset: resetEmergencies
  } = useEmergencyAlarm(latestByNode, streamSource);

  // A latched emergency stays on screen even after its pole goes quiet
  const voltagePoles = uids.filter(
    (id) => voltageHazardPoles.includes(id) || emergencies.some((e) => e.kind === 'voltage' && e.poleId === id)
  );
  const isVoltageEmergency = voltagePoles.length > 0;
  const silentEmergencies = emergencies.filter((e) => e.acknowledged && e.signalLost);

  // Synthesized emergency audio hook
  const { startAlarm, stopAlarm } = useEmergencyAudio(audioMuted);

  const sirenOn = unacknowledged.length > 0 && !audioMuted;

  useEffect(() => {
    if (sirenOn) startAlarm();
    else stopAlarm();
    return () => {
      stopAlarm();
    };
  }, [sirenOn, startAlarm, stopAlarm]);

  // Escape acknowledges the open emergency dialog
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Ignore key events when typing inside inputs, textareas, selects, or editable fields
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'Escape') acknowledge();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [acknowledge]);

  // A time range loaded from one stream must not stay on screen under another
  const [rangeStream, setRangeStream] = useState(streamSource);
  if (rangeStream !== streamSource) {
    setRangeStream(streamSource);
    setTimeRange('realtime');
    setHistoricalData([]);
  }

  // Fetch data for a selected historical time range (1h, 6h, 24h)
  const handleTimeRangeChange = async (range: TimeRangeOption) => {
    setTimeRange(range);
    if (range === 'realtime') {
      setHistoricalData([]);
      return;
    }

    setIsLoadingHistory(true);
    try {
      const now = Date.now() / 1000;
      let durationSeconds = 3600; // default 1 hour
      if (range === '6h') durationSeconds = 6 * 3600;
      else if (range === '24h') durationSeconds = 24 * 3600;

      const sinceTimestamp = now - durationSeconds;
      const res = await fetch(`${API_BASE}/api/telemetry/series?since_timestamp=${sinceTimestamp}`);
      const json = await res.json();
      if (json.data && Array.isArray(json.data)) {
        setHistoricalData(fromWireList(json.data));
      }
    } catch (err) {
      console.error('Failed to load time range data', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const onFullReset = async () => {
    await handleResetData();
    setHistoricalData([]);
    resetEmergencies();
  };

  const handleSelectPoleFromOtherViews = (poleId: PoleId) => {
    setActivePoleTab(poleId);
    setActiveView('dashboard');
  };

  const silentBanner = silentEmergencies.length > 0 && (
    <div role="alert" style={{ marginBottom: activeView === 'map' || activeView === 'setup' ? 0 : '16px', padding: '12px 16px', borderRadius: '10px', border: '1px solid #fca5a5', backgroundColor: '#fef2f2', color: '#991b1b', fontSize: '13px', fontWeight: 700 }}>
      {silentEmergencies.map((e) => `${nodeLabel(e.poleId)}: ${e.kind} hazard, then signal lost`).join('; ')}. Treat as still live.
    </div>
  );

  return (
    <div className={aiOpen ? 'nk-app nk-app--assistant' : 'nk-app'}>
      {/* The full map and site setup take the whole window, without the sidebar or header */}
      {activeView === 'map' ? (
        <LiveMapView
          latestByNode={latestByNode}
          poleStateMap={poleStateMap}
          forecastByPole={latestForecastByPole}
          selectedPoleId={activePoleTab}
          onSelectPole={setActivePoleTab}
          onBack={() => setActiveView('dashboard')}
          onViewDetails={handleSelectPoleFromOtherViews}
          onSetUpSite={() => setActiveView('setup')}
          notice={silentBanner}
        />
      ) : activeView === 'setup' ? (
        <SiteSetupView latestByNode={latestByNode} onBack={() => setActiveView('settings')} notice={silentBanner} />
      ) : (
      <>
        {/* Sidebar Navigation */}
        <Sidebar
          activeView={activeView}
          setActiveView={setActiveView}
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          offlinePoles={offlinePoles}
          wsConnected={wsConnected}
          selectedPort={selectedPort}
          packetRate={packetRate}
          unresolvedAlertsCount={unresolvedCount}
        />

        {/* Main Content Area */}
        <main className="nk-main">
          <div className="nk-content">

            {/* Header Bar */}
            <Header
              activeView={activeView}
              wsConnected={wsConnected}
              serialConnected={serialConnected}
              mqttConnected={mqttConnected}
              selectedPort={selectedPort}
              packetRate={packetRate}
              openAlerts={unresolvedAlerts}
              onNavigateAlerts={() => setActiveView('alerts')}
              onOpenAi={() => setAiOpen((open) => !open)}
              lastUpdated={latestAny?.timestamp ?? null}
              telemetryFlowing={uids.some((id) => !poleStateMap[id].isOffline)}
              onRefresh={() => {
                refreshAlerts();
                scanPorts();
              }}
              onNavigateSettings={() => setActiveView('settings')}
            />

            {silentBanner}

            {/* VIEW: Dashboard (Main Telemetry View) */}
            {activeView === 'dashboard' && (
              <DashboardOverview
                key={streamSource ?? 'connecting'}
                latestByNode={latestByNode}
                poleStateMap={poleStateMap}
                forecastByPole={latestForecastByPole}
                telemetryHistory={telemetryHistory}
                alerts={persistentAlerts}
                unresolvedCount={unresolvedCount}
                selectedPoleId={activePoleTab}
                onSelectPole={setActivePoleTab}
                wsConnected={wsConnected}
                serialConnected={serialConnected}
                mqttConnected={mqttConnected}
                onViewAlerts={() => setActiveView('alerts')}
                onViewMap={() => setActiveView('map')}
                onSetUpSite={() => setActiveView('setup')}
              />
            )}

            {/* VIEW: Dual-Node Comparison Dashboard */}
            {activeView === 'compare' && (
              <CompareDashboardView
                latestByNode={latestByNode}
                telemetryHistory={telemetryHistory}
                historicalData={historicalData}
                timeRange={timeRange}
                onTimeRangeChange={handleTimeRangeChange}
                poleStateMap={poleStateMap}
              />
            )}

            {/* VIEW: Fleet Nodes */}
            {activeView === 'fleet' && (
              <FleetNodesView
                poleStateMap={poleStateMap}
                latestByNode={latestByNode}
                onSelectPole={handleSelectPoleFromOtherViews}
              />
            )}

            {/* VIEW: Historical Telemetry Log Explorer */}
            {activeView === 'history' && (
              <HistoryView />
            )}

            {/* VIEW: Reports & Audit Generator */}
            {activeView === 'reports' && (
              <ReportsView
                persistentAlerts={persistentAlerts}
              />
            )}

            {/* VIEW: Alerts & Event Log */}
            {activeView === 'alerts' && (
              <AlertsHistoryView
                downPoles={downPoles}
                offlinePoles={offlinePoles}
                poleStateMap={poleStateMap}
                voltageHazardPoles={voltagePoles}
                mlAnomalyPoles={mlAnomalyPoles}
                isVoltageEmergency={isVoltageEmergency}
                audioMuted={audioMuted}
                onToggleMute={() => setAudioMuted(!audioMuted)}
                onSelectPole={handleSelectPoleFromOtherViews}
                persistentAlerts={persistentAlerts}
                unresolvedAlerts={unresolvedAlerts}
                onAssignAlert={assignAlert}
                onUpdateAlertStatus={updateAlertStatus}
                onResolveAlert={resolveAlert}
                onResolveSelected={resolveSelectedAlerts}
                onResolveAll={resolveAllAlerts}
                onRefreshAlerts={refreshAlerts}
                isLoadingAlerts={isLoadingAlerts}
              />
            )}

            {/* VIEW: Settings & Calibration */}
            {activeView === 'settings' && (
              <SettingsView
                selectedPort={selectedPort}
                ports={ports}
                onConfigUpdate={handleConfigUpdate}
                onScanPorts={scanPorts}
                onResetData={onFullReset}
                onOpenSiteSetup={() => setActiveView('setup')}
                audioMuted={audioMuted}
                onToggleMute={() => setAudioMuted(!audioMuted)}
              />
            )}

          </div>
        </main>
      </>
      )}

      <VoltageEmergencyModal
        emergencies={unacknowledged}
        onAcknowledge={acknowledge}
        audioMuted={audioMuted}
        onToggleMute={() => setAudioMuted(!audioMuted)}
        onNavigateToLocation={(poleId) => {
          setActivePoleTab(poleId);
          setActiveView('map');
          acknowledge();
        }}
      />

      {aiOpen && (
        <AssistantPanel
          onClose={() => setAiOpen(false)}
          page={activeView}
          nodeUid={uids.includes(activePoleTab) ? activePoleTab : null}
        />
      )}
    </div>
  );
}
